#!/usr/bin/env bash
set -euo pipefail

# 各入口均从自身所在目录加载配置，支持在仓库外调用。
deploy_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
load_config() {
  if [[ ! -r "$deploy_dir/config.sh" ]]; then
    echo '请先把 deploy/config.example.sh 复制为 deploy/config.sh，并填写域名和 Pages 项目名。' >&2
    return 1
  fi
  # shellcheck disable=SC1091
  source "$deploy_dir/config.sh"
  local label domain_re
  label='[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?'
  domain_re="^($label\.)+$label$"
  if [[ ! "${WEB_DOMAIN:-}" =~ $domain_re || ! "${API_DOMAIN:-}" =~ $domain_re ||
        "$WEB_DOMAIN" == "$API_DOMAIN" || ! "${PAGES_PROJECT:-}" =~ ^[a-z0-9]([a-z0-9-]{0,56}[a-z0-9])?$ ]]; then
    echo '请在 config.sh 中填写两个不同的完整域名和有效的 Pages 项目名。' >&2
    return 1
  fi
}
