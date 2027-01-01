# ChatGPT多端互联 Android 0.7.0

[直接下载安卓安装包](https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.7.0.apk) · [GitHub 下载](https://github.com/TaiYiang/desklink-android/releases/latest/download/DeskLink-Android.apk) · [版本记录](https://github.com/TaiYiang/desklink-android/releases)

## 本次更新

- 「桌面连接」更名为「ChatGPT多端互联」。电脑和手机使用同一枚显示器与手机图标。
- 安卓在「连接 → 主题」选择「跟随系统」「浅色」或「深色」。无需配对即可设置。项目列表、会话、输入框、弹窗和附件预览支持深浅两套配色。图片和 PDF 内容保留原色。
- Windows 0.7.0 的主题选项在面板右上角。两端默认跟随各自的系统，分别记住选择。切换主题无需重启或重新配对。

## 如何更新

1. 保存草稿，打开原应用的「连接」页，点「检查并安装更新」，按安卓提示确认覆盖安装。取消后可点「继续安装」。无需卸载旧版。
2. 如果应用内下载失败，用系统浏览器打开[安卓直链](https://desklink-taiyiang.pages.dev/android/DeskLink-Android-0.7.0.apk)，在浏览器「下载管理」中打开 DeskLink-Android-0.7.0.apk。应用内下载也支持「另存安装包」。
3. 只更新手机时，电脑仍在分享即可沿用原配对。更换电脑面板时，先保存草稿、停止旧连接，再在新版面板生成配对码并用手机重新扫码。

## 主要功能

在「连接」页扫码，通过同一 Wi-Fi 或 HTTPS 中转连接电脑。核对两端数字一致后，在电脑端允许配对。在「会话」页按项目查看本机 Codex 桌面端的未归档会话，支持搜索、筛选、最近完成置顶、回复、回答选择题、切换模型和压缩上下文。普通 ChatGPT 云端聊天暂未接入。权限审批和密码仍在电脑处理。

使用 Windows 0.6.0 或更高版本时，点输入框左侧「＋」可发送图片、文档或文本。每个附件最大 12 MiB。已提交文件保存在电脑的 %LOCALAPPDATA%\DeskLink\Inbox 下。

本项目是独立开发的配对工具。请勿分享配对码。发送消息可能触发电脑任务和费用。安装包沿用 app.desklink.mobile 包名和原签名，下载文件名保留 DeskLink 以兼容旧版更新。GitHub 发布页提供 SHA256SUMS.txt。
