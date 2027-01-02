using System;
using System.Collections.Generic;
using System.Linq;
using System.Management;
using System.Net;
using System.Net.Sockets;

// Read local Windows configuration only. No packets, changes to routing,
// remote host checks or address values in the UI or diagnostic output.
internal static class NetworkCheck {
    internal enum Kind { Private, Shared, Local, UniqueLocal, Special, Candidate, Unknown }
    internal class Link {
        internal int Id, Family;
        internal long Cost;
        internal HashSet<Kind> Kinds = new HashSet<Kind>();
        internal HashSet<string> PrivateAddresses = new HashSet<string>();
        internal Link(int id,int family,long cost,params Kind[] kinds) {
            Id=id; Family=family; Cost=cost;
            foreach(var k in kinds)Kinds.Add(k);
        }
    }
    internal class Report {
        internal string V4, V6, Hint;
        internal string LanAddress;
        internal Report(string v4,string v6,string hint) {V4=v4; V6=v6; Hint=hint;}
    }
    internal static Kind Classify(IPAddress ip) {
        byte[] b=ip.GetAddressBytes();
        if(IPAddress.IsLoopback(ip))return Kind.Local;
        if(ip.AddressFamily==AddressFamily.InterNetwork){
            int a=b[0],n=b[1],p=b[2];
            if(a==10||(a==172&&n>=16&&n<=31)||(a==192&&n==168))return Kind.Private;
            if(a==100&&n>=64&&n<=127)return Kind.Shared;
            if(a==169&&n==254)return Kind.Local;
            if(a==0||a>=224||(a==192&&n==0&&(p==0||p==2))||(a==192&&n==88&&p==99)||
                (a==198&&(n==18||n==19||(n==51&&p==100)))||(a==203&&n==0&&p==113))return Kind.Special;
            return Kind.Candidate;
        }
        if(ip.AddressFamily!=AddressFamily.InterNetworkV6)return Kind.Unknown;
        if(ip.IsIPv6LinkLocal)return Kind.Local;
        if((b[0]&254)==252)return Kind.UniqueLocal;
        if((b[0]&224)!=32||(b[0]==32&&b[1]==2)||
            (b[0]==32&&b[1]==1&&((b[2]==13&&b[3]==184)||(b[2]==0&&b[3]<2)))||
            (b[0]==63&&b[1]==255&&b[2]<16))return Kind.Special;
        return Kind.Candidate;
    }

    static string Describe(IEnumerable<Link> links,int family,out Kind result) {
        var ranked=links.Where(x=>x.Family==family).OrderBy(x=>x.Cost).ToArray();
        result=Kind.Unknown;
        if(ranked.Length==0)return "无默认路由";
        var winners=ranked.Where(x=>x.Cost==ranked[0].Cost).ToArray();
        if(winners.Select(x=>x.Id).Distinct().Count()>1)return "多条等价路由";
        var kinds=ranked[0].Kinds;
        foreach(var k in new[]{Kind.Candidate,Kind.Private,Kind.Shared,Kind.UniqueLocal,Kind.Local,Kind.Special})
            if(kinds.Contains(k)){result=k;break;}
        switch(result){
            case Kind.Candidate:return "公网候选";
            case Kind.Private:return "内网地址";
            case Kind.Shared:return "共享地址";
            case Kind.UniqueLocal:return "本地地址";
            case Kind.Local:return "仅本地链路";
            case Kind.Special:return "特殊地址";
            default:return "无可用地址";
        }
    }
    internal static Report Summarize(List<Link> links){
        Kind a,b;
        string v4=Describe(links,2,out a),v6=Describe(links,23,out b);
        string hint=a==Kind.Candidate||b==Kind.Candidate?"有公网候选地址，尚未验证手机能否从外网访问。":
            a==Kind.Private?"请在路由器查看 WAN 地址类型，确认宽带是否有公网 IPv4。":
            a==Kind.Shared?"当前 IPv4 属于共享地址段。请向网络提供方确认公网地址。":
            "暂未找到明确的公网直连条件。换网后可重新检测。";
        var report=new Report(v4,v6,hint);
        var chosen=links.Where(l=>l.Family==2).OrderBy(l=>l.Cost).FirstOrDefault();
        if(a==Kind.Private && chosen!=null && chosen.PrivateAddresses.Count==1){
            report.LanAddress=chosen.PrivateAddresses.First();
            report.Hint="安卓手机和电脑连接同一 Wi-Fi 后，可在 App 里扫码。使用手机流量时请选择「远程连接」。";
        }
        return report;
    }

    static void Query(string sql,Action<ManagementBaseObject> visit){
        using(var search=new ManagementObjectSearcher(@"root\StandardCimv2",sql)){
            search.Options.Timeout=TimeSpan.FromSeconds(4);
            using(var all=search.Get()){
                foreach(ManagementBaseObject row in all)using(row){visit(row);}
            }
        }
    }
    internal static Report Read(){
        try{
            var links=new List<Link>();
            var costs=new Dictionary<Tuple<int,int>,long>();
            Query("SELECT InterfaceIndex,AddressFamily,InterfaceMetric FROM MSFT_NetIPInterface WHERE ConnectionState=1", r=>{
                costs[Tuple.Create(Convert.ToInt32(r["InterfaceIndex"]),Convert.ToInt32(r["AddressFamily"]))]=Convert.ToInt64(r["InterfaceMetric"]);
            });
            Query("SELECT InterfaceIndex,AddressFamily,RouteMetric,State FROM MSFT_NetRoute WHERE DestinationPrefix='0.0.0.0/0' OR DestinationPrefix='::/0'",r=>{
                int id=Convert.ToInt32(r["InterfaceIndex"]),family=Convert.ToInt32(r["AddressFamily"]);
                long cost;
                if(Convert.ToInt32(r["State"])==0&&costs.TryGetValue(Tuple.Create(id,family),out cost))
                    links.Add(new Link(id,family,cost+Convert.ToInt64(r["RouteMetric"])));
            });
            Query("SELECT InterfaceIndex,AddressFamily,IPAddress FROM MSFT_NetIPAddress WHERE AddressState=4 AND SkipAsSource=FALSE",r=>{
                int id=Convert.ToInt32(r["InterfaceIndex"]),family=Convert.ToInt32(r["AddressFamily"]);
                IPAddress ip;
                if(!IPAddress.TryParse(Convert.ToString(r["IPAddress"]),out ip))return;
                foreach(var link in links.Where(l=>l.Id==id&&l.Family==family)){
                    var kind=Classify(ip);
                    link.Kinds.Add(kind);
                    if(kind==Kind.Private)link.PrivateAddresses.Add(ip.ToString());
                }
            });
            return Summarize(links);
        }catch{
            return new Report("未能读取","未能读取","无法读取 Windows 网络配置，请稍后重试。");
        }
    }
}
