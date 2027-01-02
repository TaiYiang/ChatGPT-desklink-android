using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

partial class DeskLink {
    class Row {
        public int number {get;set;}
        public bool empty {get;set;}
        public bool ungrouped {get;set;}
        public bool unavailable {get;set;}
        public string @event {get;set;}
        public string project {get;set;}
        public string group {get;set;}
        public string title {get;set;}
        public bool hint {get;set;}
    }
    class Message {
        public string phase {get;set;}
        public Row[] rows {get;set;}
        public bool available {get;set;}
        public string reason {get;set;}
        public string qr {get;set;}
        public string check {get;set;}
        public string match {get;set;}
        public long deadline {get;set;}
        public long lastSeen {get;set;}
    }
    readonly string root=AppDomain.CurrentDomain.BaseDirectory;
    readonly JavaScriptSerializer codec=new JavaScriptSerializer {MaxJsonLength=16777216};
    Window ui;
    Process host;
    Row[] rows=new Row[0];
    bool ready, busy, ending, sample, refreshing, checkingLan;
    string previousRows="";
    DateTime nextCheck;
    string lanAddress, savedOrigin;
    string RelayOrigin {get{return Get<TextBox>("RelayURL").Text.Trim().TrimEnd('/').ToLowerInvariant();}}
    bool UsingSavedRelay {get{return !editingRelay&&savedOrigin!=null&&RelayOrigin==savedOrigin;}}
    void RestoreRelay(){
        editingRelay=false;
        Get<TextBox>("RelayURL").Text=savedOrigin??"";
        RelayFields();
    }
    void RelayFields(){
        bool saved=UsingSavedRelay;
        Get<TextBox>("RelayURL").IsReadOnly=saved;
        Show("EditRelay",savedOrigin!=null);
        Btn("EditRelay").Content=saved?"更改配置":"取消更改";
        Label("KeyHint").Text=saved?"密钥已保存 · 当前 Windows 账户自动使用":"中转密钥 · 验证成功后自动保存";
        Get<PasswordBox>("RelayKey").Clear();
        Show("RelayKey",!saved);
        bool local=RelayOrigin==WorkerOrigin;
        bool deployed=false;
        if(local){
            try{
                string marker=Path.Combine(root,"pages.enabled");
                deployed=File.Exists(marker)&&new FileInfo(marker).Length<160&&
                    File.ReadAllText(marker).Trim()=="https://desklink-taiyiang.pages.dev";
            }catch{}
        }
        if(!local||!deployed)Get<CheckBox>("Pages").IsChecked=false;
        else if(Get<CheckBox>("Pages").Visibility!=Visibility.Visible)Get<CheckBox>("Pages").IsChecked=true;
        Show("Pages",local&&deployed);
        #if INSTALLED
        Show("SetupPages",false);
#else
        Show("SetupPages",local&&!deployed);
#endif
    }
    string Provider {get{return (string)((ComboBoxItem)Get<ComboBox>("Provider").SelectedItem).Tag;}}
    bool Wireless {get{return Provider=="lan";}}
    void ShowProvider(){
        Show("RelayPanel",!Wireless);
        Show("NetworkPanel",Wireless);
        if(ready)Label("Error").Text="";
    }
    string match, phase;
    DateTime expires, seen;
    T Get<T>(string name) where T:class {return (T)ui.FindName(name);}
    Button Btn(string name){return Get<Button>(name);}
    TextBlock Label(string name){return Get<TextBlock>(name);}
    void Show(string name,bool value){Get<UIElement>(name).Visibility=value?Visibility.Visible:Visibility.Collapsed;}
    static DateTime Clock(long ms){return new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(ms).ToLocalTime();}
    static string Record(string kind){
        switch(kind){
            case "recent":return "刚有进展";
            case "started":return "未见结束";
            case "completed":return "已完成";
            case "aborted":return "已中止";
            case "failed":return "失败";
            default:return "未知";
        }
    }
    void Pipe(object msg){
        if(sample)return;
        try{host.StandardInput.WriteLine(codec.Serialize(msg));host.StandardInput.Flush();}
        catch{if(!ending)Unavailable();}
    }
    void Unavailable(){
        ready=refreshing=false;rows=new Row[0];
        SetBusy(false);
        Label("Mode").Text="已断开";
        Label("Error").Text="本机读取组件已关闭，请退出程序再重新启动。";
        Btn("Refresh").IsEnabled=false;
        UpdateTray();
        if(exitAfterStop)FinishExit();
    }
    void Boot(){
#if INSTALLED
        string exe=Path.Combine(root,"DeskLink.Host.exe");
        var info=new ProcessStartInfo(exe){
#else
        string exe=Path.GetFullPath(Path.Combine(root,@"..\node_modules\node-win-x64\bin\node.exe"));
        var info=new ProcessStartInfo(exe,"--no-warnings host.mjs"){
#endif
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,
            RedirectStandardOutput=true,RedirectStandardInput=true,RedirectStandardError=true,
            StandardOutputEncoding=new UTF8Encoding(false)
        };
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables.Remove("NODE_PATH");
        // Respect an existing local Windows proxy for the configured relay.
        // Localhost and LAN requests never need this HTTPS proxy.
        if(savedOrigin!=null){
            try{
                var proxy=System.Net.WebRequest.GetSystemWebProxy().GetProxy(new Uri(savedOrigin));
                if(proxy!=null&&proxy.IsLoopback&&proxy.Scheme=="http"&&proxy.UserInfo.Length==0){
                    info.EnvironmentVariables["HTTPS_PROXY"]=proxy.GetLeftPart(UriPartial.Authority);
                    info.EnvironmentVariables["NO_PROXY"]="127.0.0.1,localhost,::1,desklink-taiyiang.pages.dev";
                    info.EnvironmentVariables["NODE_USE_ENV_PROXY"]="1";
                }
            }catch{}
        }
        host=new Process{StartInfo=info};
        host.OutputDataReceived+=(s,e)=>{
            if(ending || ui.Dispatcher.HasShutdownStarted)return;
            string line=e.Data;
            ui.Dispatcher.BeginInvoke(new Action(()=>{
                if(ending)return;
                if(line==null){Unavailable();return;}
                try{Receive(codec.Deserialize<Message>(line));UpdateTray();}
                catch{Pipe(new{action="stop"});Unavailable();}
            }));
        };
        host.Start();
        host.BeginOutputReadLine();
        host.BeginErrorReadLine();
    }
    void Draw(){
        var panel=Get<StackPanel>("Rows");
        panel.Children.Clear();
        string term=Get<TextBox>("Search").Text.Trim();
        Show("Placeholder",term.Length==0);
        var filtered=rows.Where(t=>(t.project+" "+t.title).IndexOf(term,StringComparison.OrdinalIgnoreCase)>=0);
        foreach(var group in filtered.GroupBy(t=>t.group)){
            var members=group.ToArray();
            var wrap=new DockPanel{Margin=new Thickness(1,14,9,5)};
            var count=new TextBlock{Text=members.Count(t=>!t.empty).ToString(),Foreground=Ink("Body"),VerticalAlignment=VerticalAlignment.Center};
            DockPanel.SetDock(count,Dock.Right);wrap.Children.Add(count);
            wrap.Children.Add(new TextBlock{Text=members[0].project,FontSize=16,FontWeight=FontWeights.SemiBold,
                Foreground=Ink("Blue"),TextTrimming=TextTrimming.CharacterEllipsis});
            panel.Children.Add(wrap);
            foreach(var item in members){
                var line=new DockPanel{Margin=new Thickness(13,6,8,6)};
                string kind=item.@event;
                string color=kind=="recent"?"Recent":kind=="failed"||kind=="aborted"?"Warning":kind=="completed"?"Success":"Body";
                var badge=new TextBlock{Text=item.empty?"":item.unavailable?"记录不可用":Record(kind),FontSize=12,
                    Foreground=Ink(color),VerticalAlignment=VerticalAlignment.Center,Margin=new Thickness(8,0,0,0)};
                DockPanel.SetDock(badge,Dock.Right);line.Children.Add(badge);
                line.Children.Add(new TextBlock{Text=item.empty?"暂无未归档会话":item.title,ToolTip=item.title,
                    TextTrimming=TextTrimming.CharacterEllipsis,Foreground=Ink(item.empty?"Body":"Text")});
                panel.Children.Add(line);
            }
        }
        if(panel.Children.Count==0)panel.Children.Add(new TextBlock{Text=rows.Length==0?"暂无项目与会话":"没有匹配的项目或会话。",Margin=new Thickness(1,20,1,0)});
        int projects=rows.Where(t=>!t.ungrouped).Select(t=>t.group).Distinct().Count();
        Label("Count").Text=String.Format("{0} 个项目 · {1} 条会话{2}",projects,rows.Count(t=>!t.empty),
            rows.Any(t=>t.ungrouped)?"（含未分组）":"");
        Label("Hint").Text="含空闲、未加载及旁聊。搜索仅影响本机显示。";
        Btn("Start").IsEnabled=ready&&!busy;
    }
    void Overview(){
        if(refreshing||sample||ending)return;
        refreshing=true;
        Pipe(new{action="overview"});
    }
    void SetBusy(bool value){
        busy=value;
        if(!busy)pendingRelay=null;
        Btn("Stop").IsEnabled=true;Btn("Stop").Content="停止连接";
        Get<ScrollViewer>("Options").ScrollToTop();
        if(value)Label("Error").Text="";
        Show("Setup",!busy);Show("Live",busy);Show("Start",!busy);Show("Stop",busy);
        Show("Allow",false);Show("QR",false);Show("Match",false);
        Label("Last").Text=Label("PairTime").Text=Label("Match").Text="";
        Label("Mode").Text=busy?"准备连接":"仅本机";
        Get<Image>("QR").Source=null;
        Get<ScrollViewer>("Scroller").IsEnabled=true;
        match=null;Draw();
    }
    void Tick(){
        if(DateTime.UtcNow>=nextCheck){if(preference=="System")RefreshTheme();nextCheck=DateTime.UtcNow.AddSeconds(2);Overview();}
        if(!busy||!Btn("Stop").IsEnabled)return;
        if(phase=="invited"||phase=="pending"){
            Label("PairTime").Text="剩余 "+Math.Max(0,(int)(expires-DateTime.Now).TotalSeconds)+" 秒";
        }else if(phase=="active"){
            Label("PairTime").Text="保持连接，直到任一端断开";
            var fresh=seen!=DateTime.MinValue&&(DateTime.Now-seen).TotalSeconds<25;
            Label("Mode").Text=fresh?"手机已连接":"已授权 · 等待手机";
            Label("Last").Text=seen==DateTime.MinValue?"等待手机首次读取…":
                "上次读取  "+seen.ToString("HH:mm:ss")+(fresh?"":"\n暂未收到更新，请检查手机 App 和网络。");
        }
    }
    void DisplayCode(string code){
        var image=new BitmapImage();
        using(var stream=new MemoryStream(Convert.FromBase64String(code))){
            image.BeginInit();image.CacheOption=BitmapCacheOption.OnLoad;image.StreamSource=stream;image.EndInit();
        }
        image.Freeze();Get<Image>("QR").Source=image;Show("QR",true);
    }
    void Receive(Message m){
        if(m.phase=="contact"){
            if(phase=="invited"&&Wireless)Label("Mode").Text="收到局域网连接 · 等待配对";
            return;
        }
        if(m.phase=="reachable"){
            if(phase=="invited"&&Wireless)Label("Mode").Text="局域网可达 · 等待配对";
            return;
        }
        if(m.phase=="overview"){
            refreshing=false;
            ready=m.available;
            Btn("Start").IsEnabled=ready&&!busy;
            Label("Monitor").Text=ready?"自动同步 · "+DateTime.Now.ToString("HH:mm:ss"):"暂时无法读取本机项目，正在重试";
            string signature=codec.Serialize(m.rows);
            if(signature!=previousRows){previousRows=signature;rows=m.rows;Draw();}
            return;
        }
        phase=m.phase;
        switch(phase){
            case "list":
                refreshing=false;
                ready=m.available;
                Label("Error").Text=ready?"":"无法读取本机 Codex 项目索引。";
                SetBusy(false);Overview();break;
            case "opening":
                Label("Title").Text="正在建立连接";
                Label("Notice").Text=Wireless?"正在准备安卓局域网配对…":"正在连接 HTTPS 中转，等待手机配对。";
                break;
            case "invited":
                expires=Clock(m.deadline);
                Label("Mode").Text="等待扫码";
                Label("Title").Text="用「ChatGPT多端互联」App 扫码";
                Label("Notice").Text=Wireless?"同一 Wi-Fi 下用 App 扫码。连接失败时可在手机点「用浏览器检测」。":"请用安卓 App 内置扫码。可使用手机流量。请勿转发二维码。";
                Label("Last").Text=Wireless&&m.check!=null?m.check+"\n显示 desklink-ok 表示网络可达。":"";
                DisplayCode(m.qr);
                SaveVerifiedRelay();
                Tick();break;
            case "pending":
                match=m.match;expires=Clock(m.deadline);
                Label("Last").Text="";
                Get<Image>("QR").Source=null;Show("QR",false);
                Label("Title").Text="核对两端的数字";
                Label("Mode").Text="等待确认";
                Label("Notice").Text="仅当本人手机上的数字与下方完全一致时才允许连接。不一致请立即停止。";
                Label("Match").Text=match.Substring(0,3)+" "+match.Substring(3);
                Show("Match",true);Show("Allow",true);Btn("Allow").IsEnabled=true;Tick();break;
            case "active":
                seen=m.lastSeen==0?DateTime.MinValue:Clock(m.lastSeen);
                Show("Match",false);Show("Allow",false);match=null;
                Label("Title").Text="手机可查看并续聊";
                Label("Notice").Text="同步全部项目和未归档会话，包括新增内容。手机可发送图片、文件，执行或停止任务。"+
                    (tray==null?"":"点 × 隐藏到托盘后仍在分享。")+"可在手机断开、电脑停止连接或退出程序来结束分享。";
                Tick();break;
            case "closing":
                Show("Allow",false);Show("Match",false);
                Label("Mode").Text="正在断开";
                Label("Title").Text="已停止分享";
                Label("Notice").Text="正在通知另一端…";
                Label("PairTime").Text=Label("Last").Text="";
                Btn("Stop").IsEnabled=false;
                break;
            case "closed":
                SetBusy(false);
                var reasons=new Dictionary<string,string>{
                    {"relay","请填写 https:// 开头的中转域名和 32 至 128 位的中转密钥。"},
                    {"relay-key","中转服务拒绝了密钥，请重新核对。"},
                    {"desktop","无法连接桌面队列，请先打开 Codex 桌面端并保持原会话已加载。"},
                    {"expired","配对码或数字确认已过期，请重新生成。"},{"phone","手机已断开，分享已停止。"},{"stopped","已停止分享。"},
                    {"changed","会话已移动、已归档或无法核对，请刷新列表。"},
                    {"lan","当前局域网地址无效，请连接 Wi-Fi 后重新检测。"},
                    {"connector","请选择局域网连接或远程连接。"},
                    {"network","无法连接中转服务，请检查网络和中转地址。"},
                    {"timeout","连接超时，请检查网络后重试。"}
                };
                Label("Error").Text=reasons.ContainsKey(m.reason)?reasons[m.reason]:"连接不可用或已断开，请稍后重试。";
                if(exitAfterStop)FinishExit();
                break;
        }
    }
    #if !INSTALLED
    async void SetupPages(){
        if(busy||sample||!Btn("SetupPages").IsEnabled)return;
        var button=Btn("SetupPages");
        button.IsEnabled=false;
        button.Content="请在浏览器确认 Cloudflare 授权…";
        try{
            string script=Path.GetFullPath(Path.Combine(root,@"..\cloudflare\pages\deploy.ps1"));
            string shell=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System),@"WindowsPowerShell\v1.0\powershell.exe");
            var info=new ProcessStartInfo(shell,"-NoProfile -NonInteractive -File \""+script+"\""){
                WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardOutput=true,RedirectStandardError=true
            };
            bool ok=await System.Threading.Tasks.Task.Run(()=>{
                using(var p=new Process{StartInfo=info}){
                    p.Start();p.BeginOutputReadLine();p.BeginErrorReadLine();p.WaitForExit();
                    return p.ExitCode==0;
                }
            });
            if(!ok||!File.Exists(Path.Combine(root,"pages.enabled")))throw new InvalidOperationException();
            RelayFields();
            Get<CheckBox>("Pages").IsChecked=true;
            Label("Error").Text="备用入口健康检查通过。请生成新配对码并核对手机连接。";
        }catch{
            Label("Error").Text="部署未完成。请核对浏览器授权、网络和本机 Wrangler 组件后重试。";
        }finally{
            button.Content="授权并部署 Pages 备用入口";button.IsEnabled=true;
        }
    }
    #endif
    async void Start(){
        if(busy||!ready||checkingLan)return;
        if(sample)return;
        if(Wireless){
            checkingLan=true;
            Label("Info").Text="正在核对当前 Wi-Fi 地址…";
            var current=await System.Threading.Tasks.Task.Run(()=>NetworkCheck.Read());
            checkingLan=false;
            if(ending||busy||!Wireless||!ready||!ui.IsVisible)return;
            DisplayNetwork(current);
            if(String.IsNullOrEmpty(lanAddress)){
                Label("Error").Text="没有可用的内网 IPv4 地址。请连接 Wi-Fi 后重新检测。";return;
            }
        }
        string relayURL=Wireless?null:RelayOrigin;
        string relayKey=null;
        bool useSaved=!Wireless&&UsingSavedRelay;
        if(useSaved){
            string bound;
            if(!ReadRelay(relayURL,out bound,out relayKey)){
                Label("Error").Text="无法读取已保存的密钥，请点「更改配置」重新输入。";return;
            }
        }else if(!Wireless){
            relayKey=Get<PasswordBox>("RelayKey").Password;
            if(!ValidOrigin(relayURL)||!ValidKey(relayKey)){
                Label("Error").Text="请填写 HTTPS 域名和 32 至 128 位的中转密钥。";return;
            }
        }
        bool pages=!Wireless&&Get<CheckBox>("Pages").Visibility==Visibility.Visible&&Get<CheckBox>("Pages").IsChecked==true;
        string text=(pages?"电脑优先使用 Pages。新版手机会检测 Pages 和原 Worker，选择可用入口。\n":"")+
            (Wireless?"将在当前内网地址开启一个临时端口，供安卓 App 配对。只在可信局域网中开启，不会修改防火墙。\n\n":
            "中转服务为 "+relayURL+"。请确认你信任此域名。"+(useSaved?"将使用已保存的密钥。":"验证成功后自动加密保存本次配置，替换此前的设置。")+"\n\n")+
            "确认两端数字一致后，手机可查看所有项目和未归档会话（含旁聊、未分组和新增内容）的历史、进度与附件。"+
            "手机将显示真实项目名和会话标题。"+
            "\n\n手机可续聊、上传附件到本机 DeskLink 目录、提交桌面选择题、停止当前任务、切换模型和压缩上下文，可能触发工具执行并消耗额度。消息可能出现在本机进程参数中。"+
            "\n\n连接不设时限。"+(tray==null?"":"点 × 只隐藏到托盘，手机仍可访问。")+"任一端断开或电脑退出程序后停止分享。已提交的任务不会撤回。"+
            "\n\n继续生成配对码？";
        if(MessageBox.Show(ui,text,"核对分享范围",MessageBoxButton.OKCancel,MessageBoxImage.Question,MessageBoxResult.Cancel)!=MessageBoxResult.OK||ending||quitting||!ui.IsVisible)return;
        if(!Wireless&&!useSaved){
            try{pendingRelay=ProtectRelay(relayURL,relayKey);}
            catch{Label("Error").Text="无法使用当前 Windows 账户保护密钥，未连接中转。";return;}
        }
        SetBusy(true);phase="opening";
        Get<PasswordBox>("RelayKey").Clear();
        Pipe(new{action="start",mode="write",allowInterrupt=true,persistent=true,relayURL=relayURL,relayKey=relayKey,pages=pages,all=true,names=true,provider=Provider,address=Wireless?lanAddress:null});
    }
    void DisplayNetwork(NetworkCheck.Report report){
        lanAddress=report.LanAddress;
        Label("V4").Text="IPv4  "+report.V4;
        Label("V6").Text="IPv6  "+report.V6;
        Label("Info").Text=report.Hint;
        Label("InfoTitle").Text="直连条件 · "+DateTime.Now.ToString("HH:mm");
        Btn("Recheck").IsEnabled=true;
    }
    async void CheckNetwork(){
        if(sample||ending||!Btn("Recheck").IsEnabled||busy)return;
        lanAddress=null;
        Btn("Recheck").IsEnabled=false;
        Label("InfoTitle").Text="正在检测…";
        Label("V4").Text="IPv4  检测中";Label("V6").Text="IPv6  检测中";
        Label("Info").Text="仅读取本机网络配置，不会开启分享。";
        var report=await System.Threading.Tasks.Task.Run(()=>NetworkCheck.Read());
        if(!ending)DisplayNetwork(report);
    }
    void TestRelaySettings(){
        // Never access the user's relay file from a test or documentation screenshot.
        relayFile=Path.Combine(Path.GetTempPath(),"desklink-"+Guid.NewGuid().ToString("N")+".json");
        try{
            var url=Get<TextBox>("RelayURL");
            var password=Get<PasswordBox>("RelayKey");
            var pages=Get<CheckBox>("Pages");
            string key=Guid.NewGuid().ToString("N")+"-_Az";
            const string other="https://relay.example.org";
            string loaded,secret;
            if(UsingSavedRelay||password.Visibility!=Visibility.Visible||ReadRelay(null,out loaded,out secret))
                throw new InvalidOperationException("Initial settings");
            pendingRelay=ProtectRelay(WorkerOrigin,key);
            SaveVerifiedRelay();
            if(!ReadRelay(null,out loaded,out secret)||secret!=key||loaded!=WorkerOrigin||!UsingSavedRelay||
                File.ReadAllText(relayFile).Contains(key)||!url.IsReadOnly||password.Visibility!=Visibility.Collapsed)
                throw new InvalidOperationException("Protected relay settings");
            if(File.Exists(Path.Combine(root,"pages.enabled"))&&(pages.Visibility!=Visibility.Visible||pages.IsChecked!=true))
                throw new InvalidOperationException("Pages not selected");
            Btn("EditRelay").RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            if(url.IsReadOnly||UsingSavedRelay||password.Visibility!=Visibility.Visible||password.Password.Length!=0)
                throw new InvalidOperationException("Key edit");
            password.Password=key;
            url.Text=other;
            if(password.Password.Length!=0||pages.Visibility!=Visibility.Collapsed||pages.IsChecked==true||
                ReadRelay(other,out loaded,out secret))throw new InvalidOperationException("Origin isolation");
            SetBusy(true);
            pendingRelay=ProtectRelay(other,Guid.NewGuid().ToString("N"));
            Receive(new Message{phase="closed",reason="relay-key"});
            if(pendingRelay!=null||!ReadRelay(WorkerOrigin,out loaded,out secret)||secret!=key)
                throw new InvalidOperationException("Failed authentication changed settings");
            Btn("EditRelay").RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            if(!UsingSavedRelay||RelayOrigin!=WorkerOrigin)throw new InvalidOperationException("Restore settings");
            SetBusy(true);
            pendingRelay=ProtectRelay(other,key);
            string preview;
            using(var stream=typeof(DeskLink).Assembly.GetManifestResourceStream("desk.png"))
            using(var buffer=new MemoryStream()){stream.CopyTo(buffer);preview=Convert.ToBase64String(buffer.ToArray());}
            Receive(new Message{phase="invited",qr=preview,deadline=1893456000000L});
            if(pendingRelay!=null||!ReadRelay(other,out loaded,out secret)||secret!=key||!UsingSavedRelay||
               ReadRelay(WorkerOrigin,out loaded,out secret))throw new InvalidOperationException("Replace settings");
            SetBusy(false);
        }finally{
            if(File.Exists(relayFile))File.Delete(relayFile);
            relayFile=null;
        }
    }
    void RenderSample(){
        var probe=codec.Deserialize<Message>("{\"phase\":\"list\",\"rows\":[{\"title\":\"test\",\"event\":\"completed\"}]}");
        if(probe.phase!="list"||probe.rows[0].title!="test"||probe.rows[0].@event!="completed"||
           codec.Serialize(new{action="start",relayURL="test",allowInterrupt=true}).IndexOf("\"action\":\"start\"")<0||
           codec.Deserialize<StoredRelay>("{\"origin\":\"test\"}").origin!="test")throw new InvalidOperationException("Wire property names");
        var link=new NetworkCheck.Link(2,2,35,NetworkCheck.Kind.Private);
        link.PrivateAddresses.Add("192.168.1.5");
        DisplayNetwork(NetworkCheck.Summarize(new List<NetworkCheck.Link>{link}));
        var provider=Get<ComboBox>("Provider");
        if(provider.Items.Count!=2||Provider!="relay"||Get<StackPanel>("RelayPanel").Visibility!=Visibility.Visible)
            throw new InvalidOperationException("Remote default");
        provider.SelectedIndex=0;
        if(!Wireless||String.IsNullOrEmpty(lanAddress)||Get<StackPanel>("RelayPanel").Visibility!=Visibility.Collapsed)
            throw new InvalidOperationException("LAN mode");
        provider.SelectedIndex=1;
        TestRelaySettings();
        if(Label("V4").Text!="IPv4  内网地址"||Label("V6").Text!="IPv6  无默认路由")throw new InvalidOperationException("Network");
        Receive(new Message{phase="list",available=true});
        if(Provider!="relay"||!UsingSavedRelay)throw new InvalidOperationException("Remote refresh");
        Receive(new Message{phase="overview",available=true,rows=new[]{
            new Row{number=1,project="移动界面",group="a",title="跨项目状态同步",@event="completed"},
            new Row{number=2,project="移动界面",group="a",title="安装与更新",@event="recent"},
            new Row{number=3,project="网站改版",group="b",title="移动端导航",@event="started"},
            new Row{project="产品文档",group="c",empty=true},
            new Row{number=4,ungrouped=true,project="未分组",group="d",title="临时讨论",@event="completed"}
        }});
        if(!Btn("Start").IsEnabled||rows.Length!=5)throw new InvalidOperationException("Auto overview");
        if(ui.Icon==null||ui.Icon.Width<=0||Get<Image>("Logo").Source!=ui.Icon)throw new InvalidOperationException("Icon");
        foreach(string mode in new[]{"Light","Dark"}){
            Get<RadioButton>("Theme"+mode).IsChecked=true;
            if(night!=(mode=="Dark")||preference!=mode)throw new InvalidOperationException("Theme selection");
            var surface=(FrameworkElement)ui.Content;
            var size=new Size(980,720);
            surface.Measure(size);surface.Arrange(new Rect(size));surface.UpdateLayout();
            if(ui.Background!=Ink("Page")||Get<TextBox>("Search").Foreground!=Ink("Text"))
                throw new InvalidOperationException("Theme colors");
            var img=new RenderTargetBitmap(980,720,96,96,PixelFormats.Pbgra32);
            img.Render(surface);
            var png=new PngBitmapEncoder();png.Frames.Add(BitmapFrame.Create(img));
            using(var f=File.Create(Path.Combine(root,mode=="Light"?"desktop-example.png":"desktop-dark.png")))png.Save(f);
        }
        Get<RadioButton>("ThemeSystem").IsChecked=true;
        if(night!=SystemDark())throw new InvalidOperationException("System theme");
        provider.SelectedIndex=0;
        provider.SelectedIndex=1;
        if(!UsingSavedRelay||Wireless)throw new InvalidOperationException("Relay selection");
        SetBusy(true);
        Receive(new Message{phase="pending",match="123456",deadline=1893456000000L});
        if(!Btn("Allow").IsEnabled||Label("Match").Text!="123 456")throw new InvalidOperationException("Pairing");
        Receive(new Message{phase="active",deadline=0});
        Get<RadioButton>("ThemeDark").IsChecked=true;
        Get<RadioButton>("ThemeLight").IsChecked=true;
        if(!busy||phase!="active"||Provider!="relay"||Btn("Start").IsEnabled)throw new InvalidOperationException("Active theme switch");
        if(!Label("PairTime").Text.Contains("任一端断开"))throw new InvalidOperationException("Duration");
        if(match!=null||rows.Length!=5)throw new InvalidOperationException("Activation");
        Receive(new Message{phase="closed",reason="stopped"});
        if(busy||!Btn("Start").IsEnabled)throw new InvalidOperationException("Stop");
        foreach(string removed in new[]{"Names","Offline","ProviderNote","Privacy"})
            if(ui.FindName(removed)!=null)throw new InvalidOperationException("Unexpected setting");
    }
    void Run(bool preview,EventWaitHandle restore){
        sample=preview;
        using(var x=typeof(DeskLink).Assembly.GetManifestResourceStream("Window.xaml"))ui=(Window)XamlReader.Load(x);
        ui.Title="ChatGPT多端互联 "+typeof(DeskLink).Assembly.GetName().Version.ToString(3)+" · 项目与会话";
        InitializeAppearance();
        Get<ComboBox>("Provider").SelectionChanged+=(s,e)=>ShowProvider();
        Get<TextBox>("RelayURL").TextChanged+=(s,e)=>RelayFields();
        Btn("EditRelay").Click+=(s,e)=>{
            if(!UsingSavedRelay){RestoreRelay();return;}
            editingRelay=true;
            RelayFields();
            Get<PasswordBox>("RelayKey").Focus();
        };
        if(!sample){
            relayFile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeskLink","relay-v1.json");
            string ignored;
            ReadRelay(null,out savedOrigin,out ignored);
        }
        RestoreRelay();
        ShowProvider();
        #if !INSTALLED
        Btn("SetupPages").Click+=(s,e)=>SetupPages();
        #endif
        Btn("Refresh").Click+=(s,e)=>Overview();
        Btn("Start").Click+=(s,e)=>Start();
        Btn("Allow").Click+=(s,e)=>{Btn("Allow").IsEnabled=false;Pipe(new{action="approve",match=match});};
        Btn("Stop").Click+=(s,e)=>StopConnection();
        Btn("Exit").Click+=(s,e)=>RequestExit();
        Get<TextBox>("Search").TextChanged+=(s,e)=>Draw();
        if(sample){RenderSample();return;}
        Btn("Recheck").Click+=(s,e)=>CheckNetwork();
        ui.Loaded+=(s,e)=>CheckNetwork();
        var timer=new DispatcherTimer{Interval=TimeSpan.FromSeconds(1)};
        timer.Tick+=(s,e)=>{Tick();UpdateTray();};
        var app=new Application();
        app.SessionEnding+=(s,e)=>quitting=true;
        ui.Closed+=(s,e)=>{
            ending=true;
            timer.Stop();
            DisposeTray();
            Pipe(new{action="quit"});
            try{host.StandardInput.Close();host.WaitForExit(3000);}catch{}
        };
        var listener=ThreadPool.RegisterWaitForSingleObject(restore,(state,expired)=>{
            if(!ui.Dispatcher.HasShutdownStarted)ui.Dispatcher.BeginInvoke(new Action(RestorePanel));
        },null,Timeout.Infinite,false);
        try{
            Boot();
            StartTray();
            timer.Start();
            app.Run(ui);
        }finally{
            listener.Unregister(null);
            DisposeTray();
        }
    }
    [STAThread]
    public static int Main(string[] args){
        bool sample=args.Length==1&&args[0]=="--sample";
        if(args.Length>0&&!sample)return 2;
        try{
            if(sample){new DeskLink().Run(true,null);return 0;}
            bool first;
            using(var restore=PanelSignal(out first)){
                if(!first){restore.Set();return 0;}
                new DeskLink().Run(false,restore);
            }
            return 0;
        }
        catch(Exception e){
            if(sample)Console.Error.WriteLine(e.GetType().Name+" "+e.Message);
            else MessageBox.Show("ChatGPT多端互联无法启动。请检查程序所在目录和本机运行组件。","ChatGPT多端互联");
            return 1;
        }
    }
}
