#!/usr/bin/env bash
set -euo pipefail

install_rpm_tools() {
  echo '使用 dnf 安装部署工具……'
  local pkg
  local required=(curl tar unzip rsync sudo shadow-utils util-linux iproute)
  if ! dnf install -y "${required[@]}"; then
    # 精简镜像可能已用 curl-minimal 提供 curl。逐项确认必需命令。
    for pkg in "${required[@]}"; do
      if ! dnf install -y "$pkg"; then
        echo "警告：dnf 无法安装 ${pkg}，将检查镜像已有命令。" >&2
      fi
    done
  fi
  local cmd
  for cmd in curl tar unzip rsync sudo groupadd useradd usermod swapon mkswap blkid ss ip sha256sum sha512sum; do
    if ! command -v "$cmd" >/dev/null; then echo "缺少部署必需命令 ${cmd}，请核对上述 dnf 输出。" >&2; return 1; fi
  done
  if ! dnf install -y policycoreutils-python-utils; then
    echo '警告：可选包 policycoreutils-python-utils 安装失败，将使用已有 SELinux 工具。' >&2
  fi
}

install_static_caddy() {
  local version=2.11.9 arch="$1" archive release sha256
  archive="caddy_${version}_linux_${arch}.tar.gz"
  release="https://github.com/caddyserver/caddy/releases/download/v$version"
  # GitHub 发布资产的 SHA-256；同版 checksums.txt 另提供 SHA-512。
  case "$arch" in
    amd64) sha256=5b8cb7faf8726a2028ad96a66e54e6e81e8f361bc6175e5d22bbd997cc5177fb ;;
    arm64) sha256=5e377cff994fc9362a6fcf695c53f226cfca3a3ef85bd3a3687cf252d6310165 ;;
    *) echo "不支持的 Caddy 架构 $arch" >&2; return 1 ;;
  esac
  echo "下载并校验 Caddy $version ($arch)……"
  if ! curl -fsSL --retry 3 "$release/$archive" -o "$work/$archive" ||
     ! curl -fsSL --retry 3 "$release/caddy_${version}_checksums.txt" -o "$work/checksums"; then
    echo '下载 Caddy 失败，请检查到 GitHub 官方 Release 的连接后重试。' >&2; return 1
  fi
  (
    cd "$work"
    printf '%s  %s\n' "$sha256" "$archive" | sha256sum -c -
    awk -v name="$archive" '$2 == name && length($1) == 128 && $1 ~ /^[[:xdigit:]]+$/ { print; n++ } END { exit n != 1 }' checksums > selected.sha512
    sha512sum -c selected.sha512
    tar -xzf "$archive" caddy
  )
  if ! cmp -s "$work/caddy" /usr/local/bin/caddy; then
    install -m 0755 "$work/caddy" /usr/local/bin/caddy
    caddy_action=restart
  fi
  ensure_service_user caddy /var/lib/caddy
  install -d -o caddy -g caddy -m 0700 /var/lib/caddy
  if [[ ! -d /etc/caddy ]]; then install -d -m 0755 /etc/caddy; fi
  install -m 0644 "$deploy_dir/caddy.service" /etc/systemd/system/caddy.service
}

# 仅在重载不会覆盖临时规则时重载。复杂配置仍可分别追加运行时及永久规则。
firewall_reload_safe() {
  local option live saved
  for option in --list-all-zones --list-all-policies; do
    live="$(firewall-cmd "$option" | sed -E 's/ \(active\)$//')" || return 1
    saved="$(firewall-cmd --permanent "$option" | sed -E 's/ \(active\)$//')" || return 1
    [[ "$live" == "$saved" ]] || return 1
  done
  for option in --get-all-chains --get-all-rules --get-all-passthroughs; do
    live="$(firewall-cmd --direct "$option")" || return 1
    saved="$(firewall-cmd --permanent --direct "$option")" || return 1
    [[ "$live" == "$saved" ]] || return 1
  done
  # ipset 可能含有仅存在于运行时的成员。
  live="$(firewall-cmd --get-ipsets)" && [[ -z "$live" ]]
}

configure_firewalld() {
  local zone iface bound_zone ports port reload=true
  echo '请在阿里云控制台的安全组中放行 TCP 80、443（以及 SSH 端口）'
  if ! systemctl is-active --quiet firewalld; then
    echo 'firewalld 未运行，保留当前状态。'; return 0
  fi
  firewall-cmd --state
  zone="$(firewall-cmd --get-default-zone)"
  iface="$(ip -o route show default | awk 'NR==1 { for (i=1;i<NF;i++) if ($i=="dev") print $(i+1) }')"
  if [[ -n "$iface" ]] && bound_zone="$(firewall-cmd --get-zone-of-interface="$iface")" && [[ -n "$bound_zone" && "$bound_zone" != 'no zone' ]]; then
    zone="$bound_zone"
  fi
  ports="$(ssh_ports)"
  echo "向 firewalld 区域 $zone 添加 HTTP、HTTPS 和 SSH 端口 $(paste -sd ',' - <<< "$ports")……"
  if ! firewall_reload_safe; then reload=false; fi
  firewall-cmd --permanent --zone="$zone" --add-service=http --add-service=https
  while IFS= read -r port; do firewall-cmd --permanent --zone="$zone" --add-port="$port/tcp"; done <<< "$ports"
  if [[ "$reload" == true ]]; then
    firewall-cmd --reload
  else
    echo '为保留现有运行时配置，同时追加运行时规则，跳过全局重载。'
    firewall-cmd --zone="$zone" --add-service=http --add-service=https
    while IFS= read -r port; do firewall-cmd --zone="$zone" --add-port="$port/tcp"; done <<< "$ports"
  fi
}

restore_selinux_contexts() {
  local state
  if command -v getenforce >/dev/null; then state="$(getenforce)"
  elif [[ -r /sys/fs/selinux/enforce ]]; then
    if [[ "$(cat /sys/fs/selinux/enforce)" == 1 ]]; then state=Enforcing; else state=Permissive; fi
  else state='无法检测（未挂载 selinuxfs）'
  fi
  echo "SELinux 当前状态：$state"
  if [[ "$state" == Enforcing ]]; then
    if command -v restorecon >/dev/null; then restorecon -v /usr/local/bin/caddy /usr/local/bin/bun
    else echo '警告：未找到 restorecon，请安装 policycoreutils 后核对两个二进制的上下文。' >&2
    fi
  fi
}
