#!/usr/bin/env bash
set -euo pipefail

if (( $# < 1 || $# > 2 )) || [[ "$1" == -* || -z "$1" || ( $# == 2 && "${2:-}" != --dry-run ) ]]; then
  echo '用法：./deploy/deploy.sh <SSH 目标> [--dry-run]' >&2; exit 2
fi
target="$1"
dry_run="${2:-}"
# shellcheck source=deploy/common.sh
source "$(dirname "$0")/common.sh"
load_config
cd "$deploy_dir/.."

# 仅用于展示；实际调用保留原参数边界。
print_command() {
  local arg separator=''
  for arg in "$@"; do
    printf '%s' "$separator"
    case "$arg" in
      *"'"*) printf '%q' "$arg" ;;
      *[!a-zA-Z0-9_./@:=+-]*) printf "'%s'" "$arg" ;;
      *) printf '%s' "$arg" ;;
    esac
    separator=' '
  done
  printf '\n'
}
run() {
  print_command "$@"
  if [[ "$dry_run" != --dry-run ]]; then "$@"; fi
}
logs=(ssh "$target" 'sudo -n journalctl -u arena -n 50 --no-pager')

echo '运行本地全量检查……'
run bun run check
echo '同步后端代码和锁文件到 /opt/arena……'
run rsync -az --delete --rsync-path='sudo -n -H -u arena rsync' \
  --exclude=.git --exclude=node_modules --include=.env.example --exclude='.env*' \
  --exclude=data/ --exclude=dist/ --exclude=.bun-cache --exclude=/apps/web/ \
  --exclude=/deploy/config.sh ./ "$target:/opt/arena/"
echo '使用 arena 账号安装锁定的生产依赖……'
run ssh "$target" 'cd /opt/arena && sudo -n -H -u arena /usr/local/bin/bun install --frozen-lockfile --production'
echo '重启 arena 服务……'
if ! run ssh "$target" 'sudo -n systemctl restart arena'; then run "${logs[@]}"; exit 1; fi
echo '检查 HTTPS 健康接口……'
health=(curl --fail --silent --show-error --connect-timeout 5 --max-time 10 --retry 5 --retry-connrefused
  --retry-delay 2 --output /dev/null --write-out '%{http_code}' "https://$API_DOMAIN/api/health")
print_command "${health[@]}"
if [[ "$dry_run" == --dry-run ]]; then
  echo '若重启或健康检查失败，执行：'
  print_command "${logs[@]}"
else
  if ! status="$("${health[@]}")" || [[ "$status" != 200 ]]; then
    echo "健康检查失败，HTTP $status。" >&2
    run "${logs[@]}"; exit 1
  fi
  echo '健康接口返回 HTTP 200，后端部署完成。'
fi
