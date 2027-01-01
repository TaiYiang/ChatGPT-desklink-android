# 桌面连接 Android 0.6.1

[直接下载 DeskLink-Android-0.6.1.apk](https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.6.1.apk) · [GitHub 下载](https://github.com/TaiYiang/desklink-android/releases/latest/download/DeskLink-Android.apk) · [版本记录](https://github.com/TaiYiang/desklink-android/releases)

## 本次更新

- 「连接」页显示下载进度、安装包位置和错误原因。取消安装或重启应用后可以点「继续安装」，也可点「另存安装包」。
- 从 0.6.1 开始，应用内下载并验证的新版在 Android 10 及以上会尝试同时保存到「文件管理 → 下载 → DeskLink」。保存到公共目录失败时，应用内仍会保留可安装的副本。Android 8 和 9 可以手动另存。
- GitHub 下载遇到网络故障时尝试备用入口。安装前核验 SHA-256、包名、签名和版本。

## 这次如何安装

1. 保存草稿，在手机系统浏览器打开上方直链。下载后打开浏览器菜单中的「下载管理」，找到 DeskLink-Android-0.6.1.apk。浏览器保存位置由浏览器设置决定。
2. 点安装包，按安卓提示确认覆盖安装。无需卸载已有版本。已有 0.6.0 桌面面板可继续使用。若只是更新手机且原分享仍在运行，可保留原配对。
3. 若原版本仍是 0.5.x，或 0.6.0 无法调起安装，请使用本页直链完成这次更新。后续在「连接」页点「检查并安装更新」即可。

## 主要功能

从「连接」页顶部扫码，用同一 Wi-Fi 或 HTTPS 中转连接电脑。确认两端数字一致后，在电脑端允许配对。「会话」页按项目显示未归档会话，支持搜索、筛选、最近完成置顶、回复、选择题、切换模型和压缩上下文。权限审批和密码仍在电脑处理。

使用 Windows 0.6.0 面板配对后，点输入框左侧「＋」选择一张图片或一个文件，添加说明后发送。每个附件最大 12 MiB。支持 JPG、PNG、GIF、WebP、PDF、DOCX、XLSX、PPTX 和常见 UTF-8 文本。短文本随消息附上正文，文档和大文件附本地引用，读取受桌面会话权限限制。已提交文件保存在电脑的 %LOCALAPPDATA%\DeskLink\Inbox 下。

配对手机可以查看和操作电脑分享的项目与会话。发送可能触发任务和费用。请勿分享配对码。应用包名为 app.desklink.mobile，GitHub 发布页提供 SHA256SUMS.txt。
