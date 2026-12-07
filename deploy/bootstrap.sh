#!/usr/bin/env bash
set -euo pipefail

if [[ ! -r /etc/os-release ]]; then
  echo '服务器需要 Ubuntu 22.04、24.04 或 Debian 12。' >&2
  exit 1
fi
# shellcheck source=/dev/null
source /etc/os-release
case "$ID:$VERSION_ID" in
  ubuntu:22.04|ubuntu:24.04|debian:12) ;;
  *) echo "不支持的系统 $ID $VERSION_ID，需要 Ubuntu 22.04、24.04 或 Debian 12。" >&2; exit 1 ;;
esac
if (( EUID != 0 )); then echo '请以 root 执行服务器初始化。' >&2; exit 1; fi
# shellcheck source=deploy/common.sh
source "$(dirname "$0")/common.sh"
load_config
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
export DEBIAN_FRONTEND=noninteractive

echo '检查 TCP 80/443 的监听进程……'
if ! command -v ss >/dev/null; then
  apt-get update
  apt-get install -y iproute2
fi
listeners="$(ss -ltnp)"
# 同一监听套接字可能有多个持有者。无法识别的监听者也要交给负责人核实。
conflicts="$(awk '$4 ~ /:(80|443)$/ {
  owners = $0
  if (!gsub(/\("caddy",pid=[0-9]+,fd=[0-9]+\)/, "", owners) || owners ~ /\("/) print
}' <<< "$listeners")"
if [[ -n "$conflicts" ]]; then
  printf '80/443 端口存在非 Caddy 或无法识别的监听者：\n%s\n' "$conflicts" >&2
  echo '请先安排 nginx、Apache 等现有服务的迁移，或沿用现有反向代理；初始化已停止。' >&2
  exit 1
fi

echo '安装系统工具和官方 Caddy 软件源……'
main_config=/etc/caddy/Caddyfile
# 首次安装 Caddy 的 deb 包也会创建示例 Caddyfile。
existing_main=false
if [[ -e "$main_config" || -L "$main_config" ]]; then existing_main=true; fi
apt-get update
apt-get install -y ca-certificates curl gnupg unzip rsync sudo debian-keyring debian-archive-keyring apt-transport-https
if [[ "${ARENA_SKIP_FIREWALL:-0}" != 1 ]]; then apt-get install -y ufw; fi
repo='https://dl.cloudsmith.io/public/caddy/stable'
curl -fsSL --retry 3 "$repo/gpg.key" -o "$work/caddy.key"
gpg --batch --dearmor --output "$work/caddy.gpg" "$work/caddy.key"
curl -fsSL --retry 3 "$repo/debian.deb.txt" -o "$work/caddy.list"
install -m 0644 "$work/caddy.gpg" /usr/share/keyrings/caddy-stable-archive-keyring.gpg
install -m 0644 "$work/caddy.list" /etc/apt/sources.list.d/caddy-stable.list
apt-get update
apt-get -o Dpkg::Options::=--force-confold install -y --no-upgrade caddy

echo '检查并安装固定版本的 Bun……'
bun_version=1.4.5
if [[ ! -x /usr/local/bin/bun || "$(/usr/local/bin/bun --version)" != "$bun_version" ]]; then
  case "$(dpkg --print-architecture)" in
    amd64) asset=bun-linux-x64; if ! grep -qw avx2 /proc/cpuinfo; then asset=bun-linux-x64-baseline; fi ;;
    arm64) asset=bun-linux-aarch64 ;;
    *) echo 'Bun 安装仅支持 amd64 和 arm64。' >&2; exit 1 ;;
  esac
  curl -fsSL --retry 3 "https://github.com/oven-sh/bun/releases/download/bun-v$bun_version/$asset.zip" -o "$work/bun.zip"
  unzip -q "$work/bun.zip" -d "$work"
  [[ "$("$work/$asset/bun" --version)" == "$bun_version" ]]
  install -m 0755 "$work/$asset/bun" /usr/local/bin/bun
fi

echo '配置服务账号、代码及数据目录……'
getent group arena >/dev/null || groupadd --system arena
if ! id -u arena >/dev/null 2>&1; then
  useradd --system --gid arena --home-dir /var/lib/arena --no-create-home --shell /usr/sbin/nologin arena
fi
usermod --shell /usr/sbin/nologin arena
install -d -o arena -g arena -m 0755 /opt/arena
install -d -o arena -g arena -m 0700 /var/lib/arena
install -d -o root -g root -m 0750 /etc/arena

echo '检查交换空间……'
if [[ -z "$(swapon --noheadings --show=NAME)" ]]; then
  swap_file=/arena.swap
  if [[ ! -e "$swap_file" ]]; then
    # 写满文件，避免稀疏文件被 swapon 拒绝。完整初始化后才移到最终路径。
    swap_tmp="$(mktemp /.arena-swap.XXXXXX)"
    trap 'rm -rf -- "$work"; rm -f -- "$swap_tmp"' EXIT
    dd if=/dev/zero of="$swap_tmp" bs=1M count=1024 status=none
    chmod 0600 "$swap_tmp"
    mkswap "$swap_tmp"
    mv -- "$swap_tmp" "$swap_file"
  fi
  if [[ "$(blkid -s TYPE -o value "$swap_file")" != swap ]]; then
    echo "$swap_file 已存在且不是 swap，请先核实文件用途。" >&2; exit 1
  fi
  chmod 0600 "$swap_file"
  if ! awk -v path="$swap_file" '$1 == path && $3 == "swap" { found=1 } END { exit !found }' /etc/fstab; then
    printf '\n%s none swap sw 0 0\n' "$swap_file" >> /etc/fstab
  fi
  swapon "$swap_file"
fi

if [[ "${ARENA_SKIP_FIREWALL:-0}" == 1 ]]; then
  echo '已跳过 UFW 配置，请手动确认 SSH 和 TCP 80/443 的入站规则。'
else
  echo '检查 UFW 状态和 SSH 端口……'
  ufw_status="$(LC_ALL=C ufw status)"
  case "${ufw_status%%$'\n'*}" in
    'Status: active') enable_ufw=false ;;
    'Status: inactive') enable_ufw=true ;;
    *) echo '无法确认 UFW 状态，已停止防火墙配置。' >&2; exit 1 ;;
  esac
  if ! ports="$(sshd -T | awk '$1 == "port" && $2 ~ /^[0-9]+$/ && $2 >= 1 && $2 <= 65535 {print $2}' | sort -nu)" || [[ -z "$ports" ]]; then
    echo '警告：无法从 sshd -T 读取 SSH 端口，退回 TCP 22。' >&2
    ports=22
  fi
  # 同时保护当前会话的服务端口，兼容 SSH socket 激活或命令行指定端口。
  session_port="${SSH_CONNECTION:-}"
  ports="$(printf '%s\n' "$ports" "${session_port##* }" 80 443 | awk '/^[0-9]+$/ && $1 >= 1 && $1 <= 65535' | sort -nu)"
  printf '将放行的 TCP 端口：%s\n' "$(paste -sd ',' <<< "$ports")"
  echo '如果云厂商有安全组，也要放行 80/443'
  while IFS= read -r port; do ufw allow "$port/tcp"; done <<< "$ports"
  if [[ "$enable_ufw" == true ]]; then
    ufw default deny incoming
    ufw --force enable
  fi
fi

echo '安装服务配置并校验 Caddyfile……'
if [[ ! -e /etc/arena/arena.env ]]; then
  sed -e "s/{WEB_DOMAIN}/$WEB_DOMAIN/g" -e "s/{PAGES_PROJECT}/$PAGES_PROJECT/g" \
    "$deploy_dir/arena.env.template" > "$work/arena.env"
  install -o root -g root -m 0600 "$work/arena.env" /etc/arena/arena.env
fi
chown root:root /etc/arena/arena.env
chmod 0600 /etc/arena/arena.env
install -m 0644 "$deploy_dir/arena.service" /etc/systemd/system/arena.service
systemctl daemon-reload
configure_caddy() (
  marker='# managed-by: arena bootstrap'
  site=/etc/caddy/arena.caddy
  import_line="import $site"
  main_backup=''
  main_changed=false
  site_changed=false
  # 候选主配置与原文件同目录，让原站点的相对 import 正确解析。
  candidate="$(mktemp /etc/caddy/.arena-bootstrap.XXXXXXXX)"
  rollback_caddy() {
    local status="$?"
    if (( status != 0 )); then
      if [[ "$main_changed" == true ]]; then
        if [[ -n "$main_backup" ]]; then cp -p -- "$main_backup" "$main_config"; else rm -f -- "$main_config"; fi
      fi
      if [[ "$site_changed" == true ]]; then
        if [[ -f "$work/old-site" ]]; then cp -p -- "$work/old-site" "$site"; else rm -f -- "$site"; fi
      fi
      echo 'Caddy 配置未生效，已撤销本次配置文件更改。' >&2
    fi
    rm -f -- "$candidate"
  }
  trap rollback_caddy EXIT
  trap 'exit 1' HUP INT TERM

  {
    printf '%s\n' "$marker"
    sed 's/[{][$]API_DOMAIN[}]/'"$API_DOMAIN"'/g' "$deploy_dir/Caddyfile.template"
  } > "$work/new-site"
  if [[ "$existing_main" == true && "$(head -n 1 "$main_config")" != "$marker" ]]; then
    main_backup="$main_config.bak.$(date -u +%Y%m%dT%H%M%S%NZ)"
    cp -pL -- "$main_config" "$main_backup"
    echo "已备份现有站点配置到 $main_backup"
    cp -- "$main_backup" "$candidate"
    if ! grep -Eq '^[[:space:]]*import[[:space:]]+/etc/caddy/arena\.caddy[[:space:]]*(#.*)?$' "$candidate"; then
      printf '\n%s\n' "$import_line" >> "$candidate"
    fi
    if [[ -e "$site" || -L "$site" ]]; then
      if [[ "$(head -n 1 "$site")" != "$marker" ]]; then
        echo "$site 已有其他用途，请先核实该文件。" >&2; exit 1
      fi
      cp -pL -- "$site" "$work/old-site"
    fi
    site_changed=true
    if [[ -f "$site" ]]; then cat "$work/new-site" > "$site"; else install -m 0644 "$work/new-site" "$site"; fi
  else
    cp -- "$work/new-site" "$candidate"
    if [[ -f "$main_config" ]]; then
      main_backup="$work/old-main"
      cp -pL -- "$main_config" "$main_backup"
    fi
  fi
  caddy validate --config "$candidate" --adapter caddyfile
  if ! cmp -s "$candidate" "$main_config"; then
    main_changed=true
    if [[ -f "$main_config" ]]; then cat "$candidate" > "$main_config"; else install -m 0644 "$candidate" "$main_config"; fi
  fi
  systemctl enable arena caddy
  systemctl reload-or-restart caddy
)
configure_caddy
echo '下一步：以 root 编辑 /etc/arena/arena.env，填入 LLM_API_KEY 并确认 WEB_ORIGIN，再从本地部署。'
