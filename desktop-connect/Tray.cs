using System;
using System.Threading;
using System.Windows;
using System.Windows.Threading;
using Forms = System.Windows.Forms;
using Drawing = System.Drawing;

partial class DeskLink {
    const string AppName = "ChatGPT多端互联";
    Forms.NotifyIcon tray;
    Forms.ContextMenu trayMenu;
    Forms.MenuItem trayState, trayShow, trayHide, trayStop, trayExit;
    Drawing.Icon trayImage;
    bool quitting, exitAfterStop, hinted;
    WindowState restoredState = WindowState.Normal;
    DispatcherTimer exitTimer;

    // A second launch may only request that the existing panel be shown.
    // The preview never takes this handle or creates a notification icon.
    static EventWaitHandle PanelSignal(out bool first) {
        string user;
        using (var identity = System.Security.Principal.WindowsIdentity.GetCurrent())
            user = identity.User.Value;
        string name = @"Local\TaiYiang.ChatGPTDeskLink.Panel." + user;
#if !INSTALLED
        name += ".Development";
#endif
        return new EventWaitHandle(false, EventResetMode.AutoReset, name, out first);
    }

    void RestorePanel() {
        if (ending || quitting || exitAfterStop) return;
        if (!ui.IsVisible) ui.Show();
        if (ui.WindowState == WindowState.Minimized) ui.WindowState = restoredState;
        ui.Activate();
        Overview();
    }

    void HidePanel() {
        if (ending || quitting || tray == null || !tray.Visible || !ui.IsVisible) return;
        ui.Hide();
        if (hinted || sample) return;
        hinted = true;
        try {
            tray.ShowBalloonTip(3500, AppName,
                "窗口已隐藏，已有连接将保持。双击图标恢复窗口，右键可停止连接或退出。",
                Forms.ToolTipIcon.Info);
        } catch (System.ComponentModel.Win32Exception) { }
    }

    void UpdateTray() {
        if (tray == null) return;
        string state = (busy ? (Wireless ? "局域网 · " : "远程 · ") : "") + Label("Mode").Text;
        string text = AppName + " · " + state;
        if (tray.Text != text) tray.Text = text;
        trayState.Text = state;
        trayShow.Enabled = !exitAfterStop;
        trayHide.Enabled = ui.IsVisible && ui.WindowState != WindowState.Minimized && !exitAfterStop;
        trayStop.Enabled = busy && Btn("Stop").IsEnabled && !exitAfterStop;
        trayExit.Text = exitAfterStop ? "正在退出…" : busy ? "断开并退出(&X)" : "退出(&X)";
        trayExit.Enabled = !exitAfterStop;
    }

    void StartTray() {
        try {
            using (var stream = typeof(DeskLink).Assembly.GetManifestResourceStream("desk.ico"))
            using (var icon = new Drawing.Icon(stream, Forms.SystemInformation.SmallIconSize))
                trayImage = (Drawing.Icon)icon.Clone();
            trayState = new Forms.MenuItem("") { Enabled = false };
            trayShow = new Forms.MenuItem("打开主窗口(&O)", (s,e) => RestorePanel()) { DefaultItem = true };
            trayHide = new Forms.MenuItem("隐藏到托盘(&H)", (s,e) => HidePanel());
            trayStop = new Forms.MenuItem("停止连接(&S)", (s,e) => StopConnection());
            trayExit = new Forms.MenuItem("退出(&X)", (s,e) => RequestExit());
            trayMenu = new Forms.ContextMenu(new[] {
                trayState, new Forms.MenuItem("-"), trayShow, trayHide,
                trayStop, new Forms.MenuItem("-"), trayExit
            });
            trayMenu.Popup += (s,e) => UpdateTray();
            tray = new Forms.NotifyIcon { Icon = trayImage, ContextMenu = trayMenu };
            tray.MouseDoubleClick += (s,e) => { if (e.Button == Forms.MouseButtons.Left) RestorePanel(); };
            tray.BalloonTipClicked += (s,e) => RestorePanel();
            UpdateTray();
            tray.Visible = true;
        } catch {
            DisposeTray();
            Label("Footer").Text = "系统托盘不可用。关闭窗口将退出程序并停止分享。";
            return;
        }
        ui.StateChanged += (s,e) => {
            if (ui.WindowState != WindowState.Minimized) restoredState = ui.WindowState;
        };
        ui.Closing += (s,e) => {
            if (quitting || ending || ui.Dispatcher.HasShutdownStarted || tray == null || !tray.Visible) return;
            e.Cancel = true;
            HidePanel();
        };
    }

    void StopConnection() {
        if (ending || !busy || !Btn("Stop").IsEnabled) return;
        Btn("Stop").IsEnabled = false;
        Label("Mode").Text = "正在断开";
        UpdateTray();
        Pipe(new {action="stop"});
    }

    void RequestExit() {
        if (ending || quitting || exitAfterStop) return;
        if (!busy) { FinishExit(); return; }
        // Revoke access immediately and give the phone time to receive the
        // normal close acknowledgement. A failed host must not trap the UI.
        exitAfterStop = true;
        exitTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(6) };
        exitTimer.Tick += (s,e) => FinishExit();
        exitTimer.Start();
        // Stop first. Disabling the WPF window also disables its Stop button.
        StopConnection();
        if (ending) return;
        ui.IsEnabled = false;
        UpdateTray();
    }

    void FinishExit() {
        if (ending || quitting) return;
        quitting = true;
        ui.Close();
    }

    void DisposeTray() {
        if (exitTimer != null) { exitTimer.Stop(); exitTimer = null; }
        if (tray != null) { tray.Visible = false; tray.Dispose(); tray = null; }
        if (trayMenu != null) { trayMenu.Dispose(); trayMenu = null; }
        if (trayImage != null) { trayImage.Dispose(); trayImage = null; }
    }
}
