# 新加坡部署手册

前端从本地上传 Cloudflare Pages。API 运行在专用的 2 核 1G 服务器上，Caddy 终止 HTTPS 并把请求转发到本机 8787。以下本地命令均从仓库根目录执行，需要 Bun 1.4.5、curl、rsync 和 SSH。

## 1. 确定域名和 DNS

复制 `deploy/config.example.sh` 为 `deploy/config.sh`，填写 `WEB_DOMAIN`、`API_DOMAIN`、`PAGES_PROJECT`。两个域名各用主域名下的一级子域，例如 `snow` 和 `snow-api`，以便前端使用 Cloudflare 的免费证书。在本地终端设置 `SSH_TARGET` 为服务器的 SSH 目标，下文通过该变量部署。

| 记录名 | 类型、目标 | Cloudflare 代理 |
| --- | --- | --- |
| `API_DOMAIN` | A → 服务器公网 IPv4；清除冲突记录和无对应服务的 AAAA | DNS only（灰云），Caddy 自动申请和续期证书 |
| `WEB_DOMAIN` | CNAME → `<PAGES_PROJECT>.pages.dev`，在第 3 步绑定自定义域名时创建或确认 | Proxied（橙云），由 Pages 提供证书 |

等待 API 的 A 记录生效。服务器需使用 Alibaba Cloud Linux 4、Ubuntu 22.04、24.04 或 Debian 12，并为新增 swap 预留至少 1 GiB 可用磁盘空间。

## 2. 初始化服务器并部署 API

### Alibaba Cloud Linux 4

1. 在阿里云 ECS 控制台为实例的安全组放行入方向 TCP 80、443，并确认管理员来源可以访问实际 SSH 端口。
2. 登录实例运行 `cat /etc/os-release`，核对 `ID`、`VERSION_ID` 和 `ID_LIKE`。脚本对 `ID=alinux` 且版本号以 4 开头的镜像选择 dnf。若标识不同，将输出交给负责人核实；确认 RHEL 兼容后，可用 `ARENA_ASSUME_RHEL=1 bash /root/arena-deploy/bootstrap.sh` 强制选择 dnf。
3. 脚本从 Caddy 官方 GitHub Release 下载 amd64 或 arm64 的 2.11.9 压缩包，核对固定 SHA-256 和同版校验清单中的 SHA-512，再安装到 `/usr/local/bin/caddy`。下载失败时退出，恢复连接后可重跑。systemd 以 caddy 用户运行服务，证书数据位于 `/var/lib/caddy`。
4. firewalld 未运行时保持原状。若正在运行，脚本在默认路由网卡所属区域添加 HTTP、HTTPS 和实际 SSH 端口，再重载永久配置；若发现运行时规则尚未持久化或不能确认重载安全，则分别追加永久和运行时规则。共用服务器仍可用 `ARENA_SKIP_FIREWALL=1` 跳过。
5. 初始化会打印 SELinux 状态。在 Enforcing 模式下，脚本用 `restorecon` 恢复 Caddy 和 Bun 的默认安全上下文。若镜像缺少该命令，可安装 `policycoreutils` 后执行 `restorecon -v /usr/local/bin/caddy /usr/local/bin/bun`。

### 首次部署

**部署前自查**

1. 在服务器上运行 `sudo sshd -T | grep ^port`，核对所有 SSH 端口和当前连接使用的端口。使用自定义端口时，在本机 SSH 配置中设置对应的 Host 和 Port，供 ssh、scp 和 rsync 共用。
2. 运行 `sudo ss -ltnp | grep -E ':(80|443) '`，查看 TCP 80/443 的监听进程。若有 nginx、Apache 或宝塔管理的服务，脚本会在安装 Caddy 前列出占用者并退出。需要切换到 Caddy 时，先安排现有站点迁移；如决定保留 nginx 等入口，就在现有反代中为 API 域名配置 HTTPS、转发到 `127.0.0.1:8787`、传入可信的客户端地址并关闭 SSE 缓冲，后端运行环境和 systemd 单元需单独配置。
3. 在云厂商控制台确认安全组已放行 TCP 80、443，并允许从管理端连接实际 SSH 端口。

**防火墙**　服务器上还有其他服务时，建议设置 `ARENA_SKIP_FIREWALL=1`，按现有防火墙策略手动放行 SSH、80/tcp、443/tcp 和其他业务端口。在 Debian/Ubuntu 上，脚本保留所有 UFW 规则，追加 SSH 和 Web 端口；若 `sshd -T` 读取失败，会警告并退回 22，同时保留可识别的当前 SSH 会话端口。仅在首次启用 UFW 时设置默认拒绝入站。保持当前 SSH 会话，另开一个终端确认可以重新登录。

**已有 Caddy 站点**　脚本按首行 `# managed-by: arena bootstrap` 识别自己管理的主配置。有其他站点时，先将主配置备份为 `/etc/caddy/Caddyfile.bak.<时间戳>`，再将新站点写入 `/etc/caddy/arena.caddy`，主配置末尾只需一条 import。脚本校验合并后的配置，通过才重载；校验失败会撤销本次配置文件更改。若当前主配置缺失或由脚本管理，则直接生成带标记的主配置。

在本地仓库根目录填写 `deploy/config.sh`，首次上传整个 deploy 目录，其中包含 config.sh、服务单元、脚本及模板。将下方的 `<IP>` 换成实例公网地址。首次上传假设 `/root/arena-deploy` 尚不存在。

```bash
scp -r deploy root@<IP>:/root/arena-deploy
ssh root@<IP> 'bash /root/arena-deploy/bootstrap.sh'
ssh -t root@<IP> 'vi /etc/arena/arena.env'
```

再次上传时使用 `scp -r deploy/. "$SSH_TARGET:/root/arena-deploy/"`，避免额外嵌套一层 deploy。共用服务器时，将初始化命令替换为 `ssh "$SSH_TARGET" 'ARENA_SKIP_FIREWALL=1 bash /root/arena-deploy/bootstrap.sh'`。可在本地运行 `bash deploy/test/os-detect.test.sh` 验证系统识别；在 ECS 上运行 `bash /root/arena-deploy/bootstrap.sh --detect-os` 可仅查看分支。

填入 `LLM_API_KEY`，核对 `WEB_ORIGIN` 中的前端域名和 Pages 来源。模板已加入项目的 `pages.dev` 地址和 `preview` 分支别名；如使用其他预览部署，把实际访问的 HTTPS 源逐个用英文逗号追加。应用按完整源匹配。保持 `PORT=8787`、`DATA_DIR=/var/lib/arena`、`TRUST_PROXY=1`。Caddy 直接接收公网连接，API 仅在对端为本机回环地址时采用转发链最后一个非空地址。8787 只供本机代理使用。

在本地安装仓库的开发依赖，再发布后端。SSH 部署账号需能无交互 sudo；也可沿用首次初始化的 root SSH 目标。rsync 和生产依赖安装均以 arena 身份执行，systemd 也使用 arena 启动应用。

```bash
bun install --frozen-lockfile
./deploy/deploy.sh "$SSH_TARGET" --dry-run
./deploy/deploy.sh "$SSH_TARGET"
```

脚本先运行全量检查，通过后同步到 `/opt/arena`，安装锁定的生产依赖、重启并检查公网健康接口。SQLite 和配置分别保存在 `/var/lib/arena` 和 `/etc/arena`，独立于代码同步。重复初始化会保留现有 env；更换域名时也需手动更新其中的 `WEB_ORIGIN`，再重启 arena。

## 3. 发布前端和验收

在本地首次使用 Wrangler 时先登录；为新项目选择 Pages 的直接上传，项目名与配置一致，生产分支设为 `main`。可在控制台创建，也可以运行以下命令（已有项目跳过 create）。

```bash
source deploy/config.sh
bunx wrangler login
bunx wrangler@4.54.0 pages project create "$PAGES_PROJECT" --production-branch main
./deploy/deploy-web.sh
```

前端在本地以 `VITE_API_BASE=https://<API_DOMAIN>` 构建，只上传 `apps/web/dist`。在 Cloudflare Pages 项目的 **Custom domains** 添加 `WEB_DOMAIN`，确认第 1 步的 CNAME，等待域名和证书变为 Active。执行冒烟测试：

```bash
./deploy/smoke.sh
./deploy/smoke.sh --generate
```

第一条检查 API、跨域、HTTPS 跳转和前端。第二条额外提交一次真实生成，会占用配额和 LLM 费用（约 1 分钱，以实际用量为准），等待 SSE 的 done，打印成功状态、尝试次数和耗时。

## 4. 日常更新和回滚

- 后端更新运行 `./deploy/deploy.sh "$SSH_TARGET"`；前端更新运行 `./deploy/deploy-web.sh`。更新后执行 `./deploy/smoke.sh`。
- 后端回滚时，在单独的 worktree 检出已知可用的提交。下例选择上一提交，使用当前部署工具和本地配置发布旧源码，保留当前工作区。期间若发布过数据库结构变更，请先确认旧版本兼容现有数据。

```bash
rollback_root="$(mktemp -d)"
git worktree add --detach "$rollback_root/release" HEAD~1
mkdir -p "$rollback_root/release/deploy"
cp deploy/{common.sh,deploy.sh,config.sh} "$rollback_root/release/deploy/"
(cd "$rollback_root/release" && bun install --frozen-lockfile && ./deploy/deploy.sh "$SSH_TARGET")
git worktree remove --force "$rollback_root/release"
rmdir "$rollback_root"
```

- 前端回滚时，在 Pages 项目的 **Deployments** 中找到此前验证过的生产部署，选择 **Rollback to this deployment**，再执行冒烟测试。

## 5. 排查和维护

在服务器上以管理员身份执行：

```bash
systemctl status arena caddy --no-pager
journalctl -u arena -f
journalctl -u caddy -n 100 --no-pager
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
curl --fail http://127.0.0.1:8787/api/health
ufw status verbose                 # Debian / Ubuntu
firewall-cmd --get-active-zones    # RPM，firewalld 运行时
free -h
swapon --show
systemctl show arena -p MemoryCurrent -p MemoryMax -p NRestarts
journalctl -k -g 'oom|Out of memory'
```

公网健康检查失败时先检查本机 8787，再查看 Caddy 日志、API 灰云记录和 80/443 入站规则。浏览器提示跨域时，核对地址栏中的完整源与 `WEB_ORIGIN`，调整 env 后运行 `systemctl restart arena`。Caddy 访问日志与 API 日志均进入 journald。

生产 key 只放在服务器的 `/etc/arena/arena.env`（root 所有、0600），由 systemd 读取。应用账号 arena 禁止交互登录，内存上限 600M。定期在维护窗口执行系统更新（Debian/Ubuntu 用 `apt update && apt upgrade`，Alibaba Cloud Linux 用 `dnf upgrade`），按提示重启，再检查服务状态并执行冒烟测试。
