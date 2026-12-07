#!/usr/bin/env bash
set -euo pipefail

bootstrap="$(cd "$(dirname "$0")/.." && pwd)/bootstrap.sh"
fixture="$(mktemp)"
trap 'rm -f -- "$fixture"' EXIT
check() {
  local id="$1" version="$2" like="$3" expected="$4" force="${5:-0}" out
  printf 'ID=%s\nVERSION_ID="%s"\nID_LIKE="%s"\n' "$id" "$version" "$like" > "$fixture"
  if out="$(ARENA_OS_RELEASE="$fixture" ARENA_ASSUME_RHEL="$force" bash "$bootstrap" --detect-os 2>&1)"; then
    [[ "$out" == "$expected" ]] || { echo "期望 $expected，得到 $out" >&2; return 1; }
  else
    [[ "$expected" == 拒绝 && "$out" == *"ID=$id VERSION_ID=$version ID_LIKE=$like"* ]] || { echo "$out" >&2; return 1; }
  fi
  printf '通过 %s %s（ARENA_ASSUME_RHEL=%s）→ %s\n' "$id" "$version" "$force" "$expected"
}
check alinux 4 'rhel anolis' dnf
check alinux 4.0.1 'rhel anolis' dnf
check ubuntu 22.04 debian apt
check ubuntu 24.04 debian apt
check debian 12 '' apt
check centos 7 rhel 拒绝
check alinux 3 rhel 拒绝
check centos 7 rhel dnf 1
