# ChatGPT 多端互聯｜Windows 與 Android

[简体中文](../README.md) · **繁體中文** · [English](en.md) · [한국어](ko.md) · [Español](es.md) · [Français](fr.md) · [Deutsch](de.md) · [Português (Brasil)](pt-BR.md) · [Русский](ru.md)

用手機查看電腦上 Codex 的工作進度，開啟原本的對話並接著傳送訊息。這是獨立開發的第三方工具，僅同步 Windows 電腦上 Codex 桌面版可讀取的專案與未封存對話，不含一般 ChatGPT 雲端聊天。

**[下載 Windows x64（MSI）](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/ChatGPT-DeskLink-Windows-x64.msi)** · **[下載 Android（APK）](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/DeskLink-Android.apk)** · [SHA-256 校驗值](https://github.com/TaiYiang/ChatGPT-desklink-android/releases/latest/download/SHA256SUMS.txt) · [版本紀錄](https://github.com/TaiYiang/ChatGPT-desklink-android/releases)

## 初次安裝

兩端介面目前使用簡體中文。下文保留畫面上的按鈕原文，方便對照。請下載同一版本的 MSI 和 APK。從 v0.13.0 起，Windows、Android 與中繼服務的原始碼以 [MIT 授權條款](../LICENSE)公開。詳見[建置指南](../BUILD.md)。

- **Windows 10 / 11 x64**　請先確認 Codex 桌面版可以正常使用。MSI **未經發行者簽署**，請先確認來源並依文末步驟核對檔案。安裝後，在「開始」功能表搜尋 **ChatGPT多端互联**。程式會安裝在目前的使用者帳戶下，無須另裝 Node.js、CLI 或註冊 DeskLink 帳戶。
- **Android 8.0 以上**　在「下載」中開啟 APK，依系統提示安裝。若無法從 GitHub 下載，請用 [Android 0.13.0 備用下載](https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.13.0.apk)。掃描含有 IPv6 位址的區域網路配對碼前，請先將手機版更新至 0.12.2 以上。

## 1. 在電腦上產生配對碼

在圖中 **①** 選擇連線方式。

- **同一個可信任的 Wi-Fi**　選 `局域网连接`（區域網路連線）。無須中繼伺服器。連線失敗時也不會自動轉到外網。
- **行動網路或不同網路**　選預設的 `远程连接`（遠端連線）。請輸入兩端都能存取的 HTTPS 中繼服務網址與金鑰。安裝檔未附金鑰。設定成功並產生配對碼後，Windows 會為目前使用者加密儲存金鑰。按 `更改配置` 可變更設定。

**只與自己的可信任手機配對。** 手機可看到所有專案及未封存對話的真實名稱，包含日後新增的對話，也能傳送訊息和執行工作。電腦上的搜尋只會篩選清單。按 **②** `生成配对码 · 同步全部项目`，閱讀並確認授權範圍。

![Windows 面板右上方可選擇連線方式，右下方可產生配對碼](../images/desktop.png)

## 2. 在手機上掃碼並核對

1. 進入 `连接`（連線），點 `扫码连接`（掃碼連線）並允許使用相機。在 **3 分鐘**內掃描電腦上的 QR Code，輕點預覽畫面即可重新對焦。
2. 在 **2 分鐘**內核對兩端的六位數字。完全一致才在電腦按 `数字一致，允许连接`。數字不同請取消並重新產生配對碼。請勿分享配對碼或核對數字，下圖數字僅為範例。
3. 點 `会话`（對話），選擇專案與對話。請讓電腦保持喚醒，並讓 Codex 與連線面板持續執行。

![手機依序掃碼、核對數字、選擇專案與對話](../images/mobile.png)

## 手機操作

| 功能 | 操作方式 |
| --- | --- |
| 查看進度 | `会话` 也會列出暫時沒有活動的對話。清單約每兩秒更新一次，`最新完成` 標示最近完成的工作。 |
| 傳送訊息與附件 | 點 ↑ 直接傳送。用 `图片` 或 `文件` 加入一個非空白附件，上限 12 MiB。電腦會將已提交的檔案保留在 `%LOCALAPPDATA%\DeskLink\Inbox`。 |
| 撤回排隊訊息 | 執行工作時可先傳送下一則訊息。點 `撤回排队消息` 可撤回本次配對中仍在排隊的訊息，以電腦確認為準。已上傳的附件仍會留在電腦上。 |
| 停止工作 | 清空輸入框，若出現 ■，點選後核對標題。已執行的操作仍然有效。 |
| 切換模型或壓縮內容 | 等待對話閒置後，點 `切换模型` 或 `压缩`。標題重複或選項無法使用時，請在電腦操作。 |
| 回答問題 | 在 `待确认` 的對話中逐題選擇並確認送出。文字輸入、權限要求和系統核准請在電腦處理。 |
| 設定外觀 | 在 `连接` → `主题` 選擇跟隨系統、淺色或深色。電腦與手機會各自儲存偏好設定。 |

操作可能呼叫工具並消耗模型額度。若無法確定是否送達，請先在電腦查看原對話。一般切回應用程式時會保留頁面與草稿，若 Android 結束程序，草稿可能遺失，且需重新配對。

## 更新與中斷連線

- 先儲存草稿。在手機點 `连接` → `检查并安装更新`。應用程式會檢查 Pages 和 GitHub 兩個來源，驗證安裝檔與簽章後，請依 Android 提示確認安裝。
- Windows v0.13.0 按 × 或 Alt+F4 會將視窗隱藏至系統匣，分享仍會繼續。連按兩下圖示可還原視窗，按右鍵可停止分享或結束程式。
- 要停止分享，請在電腦按 `停止连接`。在手機點 `断开连接` 會清除配對與尚未傳送的草稿。若網路已中斷，請回到電腦確認分享已停止。
- 更新 Windows 版時，先停止分享並結束程式，安裝新版 MSI 後再重新配對。

## 連線排查與檔案驗證

- **Wi-Fi**　確認手機已開啟 Wi-Fi，兩端可互相連線。趁電腦仍顯示配對碼時，點 `用浏览器检测`。看到 `desklink-ok` 只代表可透過 IPv4 存取電腦。若失敗，點 `打开应用设置` 檢查網路權限，並確認訪客網路隔離與 Windows 防火牆設定。更換網路後請產生新碼。
- **遠端**　請檢查中繼網址、憑證及手機時間，勿略過憑證警告。點 `重试连接` 可重試，切換連線模式後請重新掃碼。
- **檔案**　在下載資料夾開啟 PowerShell，執行下列命令，逐一對照同一版本的 `SHA256SUMS.txt`。校驗值只能確認檔案是否一致。若不符，請停止安裝。

```powershell
Get-FileHash .\ChatGPT-DeskLink-Windows-x64.msi -Algorithm SHA256
Get-FileHash .\DeskLink-Android.apk -Algorithm SHA256
```
