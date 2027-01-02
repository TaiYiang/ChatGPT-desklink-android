# Cloudflare 中转与安卓备用下载

同一 Wi-Fi 使用「局域网连接」即可。外出连接时，手机和电脑必须都能访问自己的 HTTPS 中转。也可以选择[自建服务器](../relay/README.md)。

## 部署自己的 Worker

1. 使用自己的 Cloudflare 账户和 Wrangler。在本目录核对 [wrangler.jsonc](wrangler.jsonc) 中的服务名、Durable Object 绑定及迁移声明。部署到已有服务前请先确认目标，避免误覆盖。
2. 在本地密码管理器生成 32 至 128 个字符的随机密钥，只使用大小写字母、数字、下划线或连字符。请在 Wrangler 的交互提示中粘贴密钥，勿写入仓库、命令参数或公开日志。
3. 在本目录执行以下命令。首次部署至设置密钥之前，中转不接受配对。

```sh
wrangler login
wrangler deploy
wrangler secret put DESKLINK_RELAY_KEY
```

4. 用两个设备分别在浏览器打开自己域名下的 `/healthz`，应看到 `desklink-ok`。在 Windows 面板选择「远程连接」，输入 HTTPS 根地址和密钥，生成配对码。核对六位数字后才允许手机连接。只使用 Worker 时无需部署 Pages。

Worker 的 [实现](worker.mjs) 使用 Durable Object 转发请求。中转会处理房间标识、连接时间及请求大小等元数据。请勿记录请求头、完整路径或消息体。分享权限与实际覆盖范围见[使用指南](../README.md)。

## 可选的 Pages 网关

[pages/public/_worker.js](pages/public/_worker.js) 通过名为 `RELAY` 的服务绑定访问 Worker。修改 [pages/wrangler.jsonc](pages/wrangler.jsonc) 中的示例项目名，将 `service` 与上面的 Worker 名对齐。使用自己的 Pages 项目，在 `cloudflare/pages` 运行 `wrangler pages deploy public --project-name <项目名>`。Pages 无需保存中转密钥。

桌面和手机只会对预设的域名组合启用双入口。自建 Worker 直接使用自己的地址即可。若要在自己的分支启用双入口，请同步检查 `desktop-connect/RelaySettings.cs`、`DeskLink.cs`、`relay.mjs`、`pages.enabled`、`packaging/windows.ps1` 与 `android-app/src/Wire.java` 中的域名和对应测试。

## 维护安卓镜像

仅在维护自己的更新源时使用。在本地 `pages/public/android/` 中放置以下公开文件，分发前核对 APK 签名和校验值。发布新版本时保留仍需服务的旧版本文件。

| 文件 | 内容 |
| --- | --- |
| `DeskLink-Android-0.13.0.apk` | 与对应 GitHub Release 完全相同的 APK |
| `SHA256SUMS-0.13.0.txt` | SHA-256、两个空格及固定文件名 `DeskLink-Android.apk` |
| `latest.txt` | 纯版本号，例如 `0.13.0` |

应用从 GitHub 和 Pages 查询版本。独立分发请同步修改自己的更新地址和允许访问的域名，并用自己的签名持续发布。部署 Pages 会替换该项目的静态资源，发布前请检查完整目录。
