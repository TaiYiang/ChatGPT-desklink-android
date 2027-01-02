using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

// Installer equivalent of desktop-menu.ps1. All state-changing operations require
// a new grant from the live host and a second target/idle check.
internal static class Menu {
    static AutomationElement root;
    static string title, op, id, model;
    static int pid;
    static object[] questions;
    static ExpandCollapsePattern expanded;
    static bool sent, loading, running;
    static readonly JavaScriptSerializer json=new JavaScriptSerializer();
    static void Check(bool ok){if(!ok) throw new InvalidOperationException();}
    static string Name(AutomationElement e){return e.Current.Name;}
    static bool Named(AutomationElement e,params string[] names){return names.Contains(Name(e));}
    static bool Enabled(AutomationElement e){return e.Current.IsEnabled;}
    static IEnumerable<AutomationElement> Find(AutomationElement scope,ControlType type=null){
        Condition c=Condition.TrueCondition;
        if(type!=null)c=new PropertyCondition(AutomationElement.ControlTypeProperty,type);
        return scope.FindAll(TreeScope.Descendants,c).Cast<AutomationElement>();
    }
    static void Bind(){
        var p=Process.GetProcessById(pid);
        Check(p.SessionId==Process.GetCurrentProcess().SessionId&&p.MainWindowHandle!=IntPtr.Zero);
        Check(Regex.IsMatch(p.MainModule.FileName,@"\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT|Codex)\.exe$",RegexOptions.IgnoreCase));
        root=AutomationElement.FromHandle(p.MainWindowHandle);
    }
    static AutomationElement Document(){
        var doc=Find(root,ControlType.Document).Single();
        Check(Name(doc)==title);
        var bar=Find(doc,ControlType.ToolBar).Single(e=>Named(e,"聊天工具栏","Chat toolbar"));
        Find(bar,ControlType.Button).Single(e=>Name(e)==title);
        return doc;
    }
    static AutomationElement Idle(){
        var doc=Document();
        if(Find(doc,ControlType.Button).Any(e=>Enabled(e)&&Named(e,"停止","停止生成","停止回复","Stop","Stop generating","Stop response","Stop turn"))){
            running=true;Check(false);
        }
        return doc;
    }
    static void Grant(string phase,string ok){
        Console.WriteLine(phase);Console.Out.Flush();Check(Console.ReadLine()==ok);
    }
    static void Confirm(){Idle();Grant("READY","go");Idle();}
    static void Click(AutomationElement e){((InvokePattern)e.GetCurrentPattern(InvokePattern.Pattern)).Invoke();}
    static SelectionItemPattern Choice(AutomationElement e){return (SelectionItemPattern)e.GetCurrentPattern(SelectionItemPattern.Pattern);}
    static void Expand(AutomationElement e){
        var p=(ExpandCollapsePattern)e.GetCurrentPattern(ExpandCollapsePattern.Pattern);
        Check(p.Current.ExpandCollapseState==ExpandCollapseState.Collapsed);
        expanded=p;p.Expand();Thread.Sleep(350);
    }
    static AutomationElement Picker(){
        bool edit=false,permissions=false;
        foreach(var e in Find(root)){
            if(e.Current.ControlType==ControlType.Edit){edit=true;permissions=false;continue;}
            if(!edit||e.Current.ControlType!=ControlType.Button)continue;
            if(Named(e,"更改权限","Change permissions")){permissions=true;continue;}
            if(permissions){e.GetCurrentPattern(ExpandCollapsePattern.Pattern);return e;}
        }
        throw new InvalidOperationException();
    }
    static void Open(){
        Bind();
        try{Document();return;}catch{}
        Check(op!="compact"&&!Find(root,ControlType.Menu).Any());
        Grant("OPEN","open");
        loading=true;
        Process.Start(new ProcessStartInfo("codex://threads/"+id){UseShellExecute=true,WindowStyle=ProcessWindowStyle.Hidden});
        var clock=Stopwatch.StartNew();
        int matched=0;
        while(clock.ElapsedMilliseconds<4900){
            Thread.Sleep(160);
            try{Bind();Document();if(op!="answer")Picker();if(++matched==2){loading=false;return;}}
            catch{matched=0;}
        }
        throw new InvalidOperationException();
    }
    static SelectionItemPattern[] Panel(out AutomationElement submit){
        var doc=Document();
        Check(questions!=null&&questions.Length>0);
        var first=(string)((Dictionary<string,object>)questions[0])["title"];
        var n=Find(doc).Single(e=>Name(e)==first&&!e.Current.IsOffscreen);
        for(int level=0;level<9;level++){
            n=TreeWalker.ControlViewWalker.GetParent(n);
            if(n==null||n.Current.ControlType==ControlType.Document)break;
            var buttons=Find(n,ControlType.Button).Where(e=>!e.Current.IsOffscreen&&Named(e,"提交","提交答案","提交回答","Submit","Submit answers","Send answers")).ToArray();
            if(buttons.Length==0)continue;
            submit=buttons.Single();
            var all=Find(n).ToArray();
            var radios=all.Where(e=>e.Current.ControlType==ControlType.RadioButton).ToArray();
            var targets=new List<SelectionItemPattern>();
            foreach(Dictionary<string,object> q in questions){
                all.Single(e=>Name(e)==(string)q["title"]);
                var options=(object[])q["options"];
                int selected=(int)q["selected"];
                Check(selected>=0&&selected<options.Length);
                var controls=options.Select(label=>radios.Single(e=>Name(e)==(string)label)).ToArray();
                Check(Enabled(controls[selected]));
                targets.Add(Choice(controls[selected]));
            }
            return targets.ToArray();
        }
        throw new InvalidOperationException();
    }
    static object Answer(){
        AutomationElement submit;
        Panel(out submit);Grant("SELECT","select");
        foreach(var p in Panel(out submit)){Document();p.Select();}
        Check(Panel(out submit).All(p=>p.Current.IsSelected));
        Grant("READY","go");
        Check(Panel(out submit).All(p=>p.Current.IsSelected)&&Enabled(submit));
        Document();sent=true;Click(submit);
        return new{result="submitted"};
    }
    static object Run(){
        Open();
        if(op=="answer")return Answer();
        var doc=Idle();
        Check(!Find(root,ControlType.Menu).Any());
        if(op=="compact"){
            var labels=new[]{"压缩上下文","立即压缩","手动压缩上下文","Compact context","Compact now","Compact conversation"};
            var targets=Find(doc,ControlType.Button).Where(e=>Named(e,labels)).ToArray();
            if(targets.Length==0){
                Expand(Find(doc,ControlType.Button).Single(e=>Regex.IsMatch(Name(e),@"^(上下文窗口|上下文用量|Context window|Context usage)(\s|$|[：:])")));
                targets=Find(Find(root,ControlType.Menu).Single(),ControlType.MenuItem).Where(e=>Named(e,labels)).ToArray();
            }
            var button=targets.Single();Confirm();Check(Enabled(button)&&Named(button,labels));
            sent=true;Click(button);return new{result="unconfirmed"};
        }
        Document();
        var picker=Picker();Expand(picker);
        Click(Find(root,ControlType.MenuItem).Single(e=>Named(e,"选择模型","Select model","Choose model")));
        Thread.Sleep(410);Document();
        var menu=Find(root,ControlType.Menu).Single(e=>Find(e,ControlType.RadioButton).Any());
        var models=Find(menu,ControlType.RadioButton).Where(e=>Enabled(e)&&Name(e).Length>0&&Name(e).Length<110).ToArray();
        Check(models.Length!=0);
        if(op=="options"){
            var selected=models.Where(e=>Choice(e).Current.IsSelected).ToArray();
            return new{result="ready",model=selected.Length==1?Name(selected[0]):Name(picker),
                models=models.Select(e=>new{id=Name(e),name=Name(e)}).ToArray()};
        }
        var target=models.Single(e=>Name(e)==model);
        Confirm();Check(Enabled(target)&&Name(target)==model);
        sent=true;Click(target);Thread.Sleep(420);Document();
        var actual=Name(Picker());
        Check(actual==model||Regex.IsMatch(actual,"^"+Regex.Escape(model)+@"(?:\s+[·|,，]|,|，)"));
        return new{result="changed",model=model};
    }
    static void Main(){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        object reply;
        try{
            var request=(Dictionary<string,object>)json.DeserializeObject(Console.ReadLine());
            pid=(int)request["pid"];title=(string)request["title"];op=(string)request["op"];id=(string)request["threadId"];
            Guid uuid;
            Check(pid>0&&!String.IsNullOrWhiteSpace(title)&&id.Length==36&&Guid.TryParseExact(id,"D",out uuid));
            Check(new[]{"options","model","compact","answer"}.Contains(op));
            if(op=="model"){model=(string)request["model"];Check(!String.IsNullOrWhiteSpace(model)&&model.Length<=110);}
            if(op=="answer")questions=(object[])request["model"];
            reply=Run();
        }catch{reply=new{result=sent?"unconfirmed":loading?"loading":running?"not-idle":"unavailable"};}
        finally{try{if(expanded!=null&&expanded.Current.ExpandCollapseState==ExpandCollapseState.Expanded)expanded.Collapse();}catch{}}
        Console.WriteLine(json.Serialize(reply));
    }
}
