# ChatGPT DeskLink for Windows and Android

[简体中文](../README.md) · [繁體中文](zh-TW.md) · **English** · [한국어](ko.md) · [Español](es.md) · [Français](fr.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md) · [Русский](ru.md)

Check on a Codex task from your phone, open the original conversation and send a follow-up. DeskLink is an independent third-party tool. It reads projects and unarchived conversations available to Codex on your PC. Regular ChatGPT cloud chats are outside its scope.

**[Windows x64 (MSI)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/ChatGPT-DeskLink-Windows-x64.msi)** · **[Android (APK)](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/DeskLink-Android.apk)** · [SHA-256 checksums](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/SHA256SUMS.txt) · [All releases](https://github.com/TaiYiang/ChatGPT-desklink-android/releases)

## Install on both devices

The apps use Simplified Chinese. The labels below match the buttons on screen. Download the MSI and APK from the same release. From v0.13.0, the Windows, Android and relay source is available under the [MIT license](../LICENSE). See the [build guide](../BUILD.md).

- **Windows 10 or 11 x64** — Open Codex and make sure it works. The MSI is **unsigned**. Check the source and verify the file as described below before running it. Install for the current user, then search for **ChatGPT多端互联** in Start. No separate DeskLink account, CLI or Node.js installation is required.
- **Android 8.0 or later** — Open the APK from Downloads and follow the Android prompts. If GitHub is unavailable, use the [Android 0.13.0 mirror](https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.13.0.apk). Update Android to 0.12.2 or later before scanning a LAN code that includes IPv6.

## 1. Create a pairing code on Windows

Choose a connection mode at **①** in the illustration.

- **Same trusted Wi-Fi** — Select `局域网连接` (local network). No relay is required. The app stays on the local network even if pairing fails.
- **Mobile data or another network** — Select `远程连接` (remote, the default). Enter your own HTTPS relay URL and key. Both devices must be able to reach the relay. Windows saves the key encrypted for the current user after successful setup. Use `更改配置` to change it. No key is bundled.

**Pair only a phone you trust.** It can see real titles, access all projects and unarchived conversations, including new ones, send messages and start tasks. Searching on the PC only filters the list. At **②**, click `生成配对码 · 同步全部项目` (generate a code for all projects) and review the access prompt.

![Windows panel with the connection selector at the top right and the pairing button at the bottom right](../images/desktop.png)

## 2. Scan and verify on Android

1. Under `连接` (Connect), tap `扫码连接` (Scan), allow camera access and scan the PC’s QR code within **3 minutes**. Tap the preview to refocus.
2. Compare all six digits within **2 minutes**. Only if they match, click `数字一致，允许连接` (Allow connection) on Windows. If they differ, cancel and generate a new code. Never share the QR code or digits. The numbers below are an example.
3. Open `会话` (Chats), then a project and a conversation. Keep the PC awake with Codex and DeskLink running.

![Phone screens showing where to scan, compare digits and open a project](../images/mobile.png)

## Use the phone

| Task | What to do |
| --- | --- |
| Check progress | `会话` includes inactive conversations. The list refreshes about every two seconds. `最新完成` marks the most recent completion. |
| Send a message | Tap ↑ to send immediately. Use `图片` (image) or `文件` (file) for one nonempty attachment up to 12 MiB. Submitted files remain in `%LOCALAPPDATA%\DeskLink\Inbox` on the PC. |
| Manage the queue | During a task, send to queue a follow-up. Tap `撤回排队消息` to withdraw a message still queued from this pairing. Wait for PC confirmation. Uploaded files remain on disk. |
| Stop work | Clear the input, tap ■ if available and verify the title. Stopping leaves completed actions in place. |
| Change models or compact context | When the chat is idle, use `切换模型` or `压缩`. If titles conflict or the control is unavailable, use the PC. |
| Answer a question | In `待确认` (pending), choose the answers and confirm. Handle free text, permissions and system approvals on the PC. |
| Change appearance | Under `连接` → `主题`, select system, light or dark. The PC saves its own preference. |

Actions may run tools and consume model quota. If delivery is uncertain, check the desktop conversation before sending again. Returning to the app normally restores the page and draft. If Android ends the process, you may lose drafts and need to pair again.

## Update or disconnect

- Save drafts first. On Android choose `连接` → `检查并安装更新`. The app checks Pages and GitHub, verifies the package and signature, then asks Android to install it. Confirm the system prompt.
- In Windows v0.13.0, × and Alt+F4 hide the panel in the system tray. Sharing continues. Double-click the icon to restore the panel, or right-click it to stop sharing or quit.
- To end access, click `停止连接` on the PC. On the phone, `断开连接` clears the pairing and unsent drafts. If the network dropped, confirm on the PC that sharing stopped.
- To upgrade Windows, stop sharing, exit DeskLink, install the new MSI and pair again.

## Troubleshooting and file checks

- **Wi-Fi** — Make sure Wi-Fi is on and both devices can reach each other. While the code is visible, tap `用浏览器检测`. A response of `desklink-ok` confirms IPv4 reachability only. Otherwise check `打开应用设置` (network permissions), guest isolation and the Windows firewall. Generate a new code after changing networks.
- **Remote** — Check the relay URL, certificate and phone clock. Keep certificate checks enabled. Tap `重试连接` to retry. Scan a new code if you switch modes.
- **Files** — Run these commands in PowerShell in the download folder. Compare each hash with `SHA256SUMS.txt` from the same release. A match confirms file integrity only. Stop if either value differs.

```powershell
Get-FileHash .\ChatGPT-DeskLink-Windows-x64.msi -Algorithm SHA256
Get-FileHash .\DeskLink-Android.apk -Algorithm SHA256
```
