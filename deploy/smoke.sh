#!/usr/bin/env bash
set -euo pipefail

if (( $# > 1 )) || [[ $# == 1 && "$1" != --generate ]]; then
  echo '用法：./deploy/smoke.sh [--generate]' >&2; exit 2
fi
# shellcheck source=deploy/common.sh
source "$(dirname "$0")/common.sh"
load_config
api="https://$API_DOMAIN"
web="https://$WEB_DOMAIN"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
http=(curl --silent --show-error --connect-timeout 5 --max-time 20)
fail() { echo "$1" >&2; exit 1; }

echo '检查健康接口的 200 响应和公开字段……'
status="$("${http[@]}" -o "$work/health" -w '%{http_code}' "$api/api/health")"
[[ "$status" == 200 ]] || fail "健康接口返回 $status"
bun -e '
  const h = await Bun.file(process.argv[1]).json();
  if (Object.keys(h).sort().join(",") !== "llmProvider,ok,version" || h.ok !== true ||
      !/^\d+\.\d+\.\d+$/.test(h.version) || !["openai", "mock"].includes(h.llmProvider)) {
    throw new Error("健康接口包含未预期的字段或值");
  }' "$work/health"

preflight() {
  "${http[@]}" -X OPTIONS -H "Origin: $1" -H 'Access-Control-Request-Method: POST' \
    -H 'Access-Control-Request-Headers: content-type' -D "$work/headers" -o /dev/null \
    -w '%{http_code}' "$api/api/generate"
}
header() {
  awk -F ': *' -v name="$1" 'tolower($1) == name { sub(/^[^:]*:[[:space:]]*/, ""); sub(/\r$/, ""); print }' "$work/headers"
}
echo '验证前端来源的 CORS 预检……'
status="$(preflight "$web")"
[[ "$status" == 2?? && "$(header access-control-allow-origin)" == "$web" ]] || fail '前端来源未获准。'
header access-control-allow-methods | grep -Eiq '(^|,)[[:space:]]*POST[[:space:]]*(,|$)' || fail '预检未允许 POST。'
header access-control-allow-headers | grep -Eiq '(^|,)[[:space:]]*content-type[[:space:]]*(,|$)' || fail '预检未允许 Content-Type。'
echo '验证未授权来源的 CORS 预检……'
status="$(preflight 'https://evil.example')"
case "$status" in
  2??) [[ -z "$(header access-control-allow-origin)" ]] || fail '未授权来源收到允许跨域的响应头。' ;;
  403) ;;
  *) fail "未授权来源的预检异常，HTTP $status" ;;
esac

echo '检查 API 的 HTTP 请求跳转到相同地址的 HTTPS……'
redirect="$("${http[@]}" -o /dev/null -w '%{http_code} %{redirect_url}' "http://$API_DOMAIN/api/health")"
case "$redirect" in
  30[1278]" $api/api/health") ;;
  *) fail 'HTTP 请求没有正确跳转。' ;;
esac
echo '检查前端首页返回 200……'
status="$("${http[@]}" -o /dev/null -w '%{http_code}' "$web/")"
[[ "$status" == 200 ]] || fail "前端首页返回 $status"

if [[ "${1:-}" == --generate ]]; then
  echo '提交一次真实生成，并等待 SSE 的 done 事件……'
  bun - "$api" <<'BUN'
const api = process.argv.at(-1);
const start = performance.now();
const signal = AbortSignal.timeout(15 * 60_000);
const job = await fetch(api + "/api/generate", {method: "POST", signal,
  headers: {"Content-Type": "application/json"}, body: JSON.stringify({tactic: "一名队员守雪堡，另一名寻找松林掩护。"})});
if (job.status !== 202) throw new Error("提交生成失败，HTTP " + job.status);
const {jobId} = await job.json();
if (!jobId) throw new Error("缺少 jobId");
const events = await fetch(api + "/api/generate/" + encodeURIComponent(jobId) + "/events", {signal, headers: {Accept: "text/event-stream"}});
if (!events.ok || !events.headers.get("Content-Type")?.startsWith("text/event-stream")) throw new Error("未能打开 SSE");
let buffer = "";
for await (const chunk of events.body.pipeThrough(new TextDecoderStream())) {
  buffer += chunk;
  let boundary;
  while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
    const lines = buffer.slice(0, boundary.index).split(/\r?\n/);
    buffer = buffer.slice(boundary.index + boundary[0].length);
    if (!lines.some(line => /^event: *done$/.test(line))) continue;
    const done = JSON.parse(lines.filter(l => l.startsWith("data:")).map(l => l.slice(5).trimStart()).join("\n"));
    if (done.type !== "done" || typeof done.ok !== "boolean" || !Number.isInteger(done.attempts)) throw new Error("done 事件无效");
    console.log("ok=%s attempts=%d 耗时=%s 秒", done.ok, done.attempts, ((performance.now() - start) / 1000).toFixed(1));
    process.exit(done.ok ? 0 : 1);
  }
}
throw new Error("SSE 已结束但没有收到 done");
BUN
fi
echo '冒烟测试通过。'
