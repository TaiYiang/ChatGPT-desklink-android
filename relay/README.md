# DeskLink 外网中转部署

手机走流量时，安卓 App 和家里的 Windows 面板都主动连接同一个 HTTPS 域名。家里的电脑无需公网 IPv4，也无需在路由器开放端口。电脑必须保持联网、唤醒，Codex 和 DeskLink 面板都要开着。同一 Wi-Fi 直连无需部署中转。若没有服务器，请使用 [Cloudflare 方案](../cloudflare/README.md)。

## 准备公网主机

1. 使用一台能从手机和电脑访问的 Linux 服务器，准备一个自己控制的子域名。下文示例为 `relay.example.org`，请全部替换为实际域名。
2. 将子域名的 A 记录指向服务器的公网 IPv4。仅在服务器能通过公网 IPv6 访问时添加 AAAA 记录。初次配置建议直接解析到服务器。
3. 允许服务器安全组和系统防火墙接收 TCP 80 和 443，确保这两个端口可由 Caddy 使用。不要开放 8787。Caddy 负责申请和续期证书。
4. 服务器需要已运行的 Docker Engine、Compose 插件、OpenSSL 和 curl。在服务器运行 `docker info` 和 `docker compose version` 检查 Docker。可以直接用服务器的文件管理器和终端完成以下步骤。

## 上传和启动

在服务器新建专用目录，例如 `~/desklink-relay`。仅上传本目录的四个文件，保留文件名和 Linux 换行。无需上传 Windows 程序、安卓安装包、项目、聊天或本机配置。

- [deploy.sh](deploy.sh)
- [compose.yaml](compose.yaml)
- [Caddyfile](Caddyfile)
- [server.mjs](server.mjs)

进入服务器终端执行以下命令。脚本参数只填小写域名，省略协议、端口和路径。

```sh
cd ~/desklink-relay
chmod 644 server.mjs Caddyfile
sh deploy.sh relay.example.org --check
sh deploy.sh relay.example.org
curl -fsS https://relay.example.org/healthz
```

首次检查会在服务器本地创建权限为 600 的 `.env`，生成随机密钥并静默校验 Compose 配置。检查阶段不会启动容器。第二条脚本命令启动服务，等待 HTTPS 就绪。重复执行时保留原密钥。域名与原配置不符时脚本会停止，防止误改。

最后应看到 `desklink-ok`。关闭手机 Wi-Fi，在手机浏览器中访问同一健康检查地址，也应看到相同结果。域名首页返回 404 属于预期行为。健康检查只验证服务能否访问，配对和消息收发仍需单独测试。

## 手机流量试连

1. 在服务器的私人终端用 `less .env` 查看配置。只将 `DESKLINK_RELAY_KEY=` 后的值填入电脑面板的密码框。不要把密钥、二维码或配置文件发到聊天里。手机不需要输入中转密钥。
2. 电脑打开[桌面面板](../README.md)，选择「远程连接」。首次使用时填入实际 HTTPS 域名和密钥，省略端口与路径。中转验证成功并生成配对码后，将在当前 Windows 账户下加密保存密钥。
3. 确认使用可信的中转，点击「生成配对码 · 同步全部项目」。手机关闭 Wi-Fi，用安卓应用 的「扫码连接」扫码。仅在两端六位数字完全一致时允许连接。
4. 手机会同步全部项目、未归档会话和新增内容，可续聊并执行任务。连接不设时限。电脑点「停止连接」、退出程序或手机在线点「断开连接」均可撤销分享。Windows 0.13.0 点 × 只隐藏窗口，仍会共享。若未收到确认，请检查电脑面板。升级自建中转时请同步更新 server.mjs。

## 排查与维护

| 现象 | 操作 |
| --- | --- |
| 域名无法解析、连接超时或证书报错 | 核对 A 和 AAAA 记录、80 和 443 端口、DNS 生效情况。检查 `docker compose ps` 和 `docker compose logs --tail=50 https`。不要忽略证书错误。 |
| 健康检查返回 502 | 查看 `docker compose logs --tail=50 relay`。确认容器可读取挂载的 server.mjs。 |
| 服务可达但电脑提示密钥错误 | 核对域名和该服务器的 .env。复制密钥值时去掉引号、空格及变量名。 |
| 手机配对过期 | 在已连接中转的电脑上重新生成二维码。使用 App 内置扫码，确保手机和电脑可访问该域名。 |

停止中转可在服务器部署目录执行 `docker compose down`。更新文件后可执行 `docker compose up -d --force-recreate`，这会断开现有连接。需要轮换密钥时，用 `openssl rand -hex 32` 生成新值，在私有终端修改 .env 后重新运行部署脚本并配对。请保留证书数据卷，勿公开 .env、请求头或完整日志。

已有 HTTPS 反向代理时，可单独设置环境变量 DESKLINK_RELAY_KEY 后运行 `node server.mjs`。默认监听 127.0.0.1:8787。代理应转发 GET /healthz 和 POST /d/ 下的请求，保留 Authorization、Content-Type 和 X-DeskLink-Client 请求头，禁用缓存，响应超时至少 30 秒。避免记录请求体、授权头和完整路径。

## 数据与验证范围

这是单用户中转。手机与电脑间的配对和消息载荷采用 AES-GCM 加密。中转能看到连接地址、房间标识、请求类型、时间和消息大小。中转程序在内存中转发请求，不保存聊天历史或离线消息，无法唤醒电脑。若提交回执不明，请先核对原会话。
