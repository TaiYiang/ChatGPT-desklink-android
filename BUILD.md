# Build ChatGPT DeskLink · 从源码构建

[安装与配对](README.md) · [English user guide](docs/en.md) · [发布记录](CHANGELOG.md)

当前源码从 v0.13.0 开始与安装包使用同一版本标签。只想使用程序时，请从 [Releases](https://github.com/TaiYiang/ChatGPT-desklink-android/releases) 下载 MSI 和 APK。开发者可切换到相应标签后执行下列步骤。

## Build environment · 构建环境

| Component | Tested toolchain |
| --- | --- |
| Windows host | Windows x64, PowerShell 7, Windows PowerShell 5.1, .NET Framework 4.8 with WPF |
| JavaScript | Node.js 25.6.1 and npm. The lockfile pins the Windows x64 runtime and native modules. |
| Windows installer | WiX CLI 5.0.2 on PATH. The preparation script checks Obfuscar 2.2.49 and the license for the bundled Node.js version. |
| Android | JDK 21, Android SDK Platform 35, Build Tools 35.0.1. Set `JAVA_HOME` and `ANDROID_HOME`. The script verifies ZXing Core 3.5.3. |

Use PowerShell 7 at the repository root. The development tools are required only to build the app. The installed Windows panel uses its bundled runtime. For live chats you also need a working Codex desktop app on the same Windows user account.

## Quick build · 快速构建

```powershell
npm ci --ignore-scripts
npm test
.\packaging\prepare.ps1
npm run build:desktop
.\android-app\check\local.ps1
npm run build:android
npm run build:msi
```

- 桌面开发版只需安装 npm 依赖并运行 `npm run build:desktop`。运行时需保留目录结构和依赖。托盘测试使用 `powershell.exe -NoProfile -STA -File desktop-connect/check-tray.ps1`。
- 只构建一个安装包时可为准备脚本指定 `-Target Android` 或 `-Target Windows`。准备脚本从 Maven Central、Node.js 源码仓库和 NuGet 下载固定版本文件，再比对 SHA-256。离线构建可以传入 `-CacheDirectory`，缓存根目录下需保留脚本中的相对路径。
- `android-app/check/local.ps1` 使用模拟数据和本机回环验证扫码配对、重复请求、排队撤回、附件和会话控制。安装 Python 和 cryptography 后可额外运行 `python android-app/check/https.py`，使用临时证书验证 HTTPS 中转。
- 安卓产物位于 `android-app/DeskLink-Android-<version>.apk`。MSI 位于 `artifacts/windows-<version>-<id>/`，可在 `artifacts/windows-current.txt` 查看最新构建目录。Windows MSI 未做发布者签名。

**Android signing** — The build creates a local signing identity for the current Windows user if one does not already exist. Save your own signing identity securely. A build signed by a different key cannot update the published app in place. Keep the store, encrypted password and R8 mappings private. The published APK signing key is excluded from this repository.

**安卓签名**　首次构建会为当前 Windows 用户生成本地签名。自行构建的签名与公开版不同，无法直接覆盖公开版，也不能直接使用公开版签名的更新。请勿提交密钥、签名库、密码文件或混淆映射。

## Source layout · 源码目录

| Directory | Role |
| --- | --- |
| [desktop-connect](desktop-connect/) | WPF panel, tray, pairing, message handling and session controls |
| [src](src/) | Windows integration, local project and chat index, desktop queue |
| [android-app](android-app/) | Android client, scanner, in-app update checks and Java tests |
| [cloudflare](cloudflare/README.md) | Worker, Durable Object and optional Pages gateway |
| [relay](relay/README.md) | Self-hosted Node.js relay, Docker Compose and Caddy |
| [packaging](packaging/) | Dependency preparation, Windows bundling and MSI |
| [test](test/) | Node.js regression tests using local fixtures |

## Forks and releases · 分支与分发

- Change the application ID, provider authority and Windows installer identifiers if distributing an independent app alongside this one. Set your own update sources and trusted hosts in `android-app/src/Release.java`. The original signing key and deployment credentials stay with the publisher.
- 版本号集中在 `desktop-connect/release-tag.txt`、安卓清单和 `package.json`。发布前同步版本、递增安卓 versionCode、更新 npm 锁文件，并验证签名与上一版一致。
- GitHub 每个版本的附件为 `ChatGPT-DeskLink-Windows-x64.msi`、`DeskLink-Android.apk` 和 `SHA256SUMS.txt`。校验文件每行由 SHA-256、两个空格和对应文件名组成。Pages 的版本文件和校验文件见 [Cloudflare 说明](cloudflare/README.md)。
- 不要把个人项目数据、聊天、二维码、配对数字、部署凭据、私钥或完整调试日志放进提交、Issue 和附件。只使用合成示例。请在提交前检查 Git 暂存区。

## License · 许可

DeskLink source and documentation are available under [MIT](LICENSE). Dependencies retain their own licenses. The Windows package includes `ThirdPartyNotices.txt`. The APK includes [ZXing notices](android-app/assets/NOTICE.txt), [Apache 2.0](android-app/assets/LICENSE-2.0.txt) and the DeskLink license. Codex itself is installed separately.
