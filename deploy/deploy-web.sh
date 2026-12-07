#!/usr/bin/env bash
set -euo pipefail

# shellcheck source=deploy/common.sh
source "$(dirname "$0")/common.sh"
load_config
cd "$deploy_dir/.."
echo "在本地构建前端，API 地址为 https://${API_DOMAIN}……"
VITE_API_BASE="https://$API_DOMAIN" bun run web:build
echo "上传静态文件到 Pages 项目 $PAGES_PROJECT 的生产分支 main……"
bunx wrangler@4.54.0 pages deploy apps/web/dist --project-name "$PAGES_PROJECT" --branch main
echo '前端部署完成。'
