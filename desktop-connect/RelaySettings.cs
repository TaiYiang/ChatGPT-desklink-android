using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

// The only durable credential is a Windows CurrentUser DPAPI blob bound to one origin.
partial class DeskLink {
    const string WorkerOrigin="https://desklink-relay.tai-yang.workers.dev";
    string relayFile;
    StoredRelay pendingRelay;
    bool editingRelay;
    class StoredRelay {
        public string origin {get;set;}
        public string protectedKey {get;set;}
    }
    static bool ValidOrigin(string value){
        return value!=null&&value.Length<=160&&Regex.IsMatch(value,@"\Ahttps://(?:[a-z0-9][a-z0-9-]{0,61}[a-z0-9]?\.)+[a-z]{2,24}\z");
    }
    static bool ValidKey(string value){
        return value!=null&&Regex.IsMatch(value,@"\A[A-Za-z0-9_-]{32,128}\z");
    }
    static byte[] Entropy(string origin){return Encoding.UTF8.GetBytes("DeskLink/v1|"+origin);}
    static StoredRelay ProtectRelay(string origin,string key){
        if(!ValidOrigin(origin)||!ValidKey(key))throw new ArgumentException("Invalid relay settings");
        var bytes=Encoding.ASCII.GetBytes(key);
        try{
            return new StoredRelay{origin=origin,protectedKey=Convert.ToBase64String(
                ProtectedData.Protect(bytes,Entropy(origin),DataProtectionScope.CurrentUser))};
        }finally{Array.Clear(bytes,0,bytes.Length);}
    }
    bool ReadRelay(string requested,out string origin,out string secret){
        origin=null;secret=null;
        try{
            if(!File.Exists(relayFile)||new FileInfo(relayFile).Length>8192)return false;
            var entry=codec.Deserialize<StoredRelay>(File.ReadAllText(relayFile));
            if(entry==null||!ValidOrigin(entry.origin)||(requested!=null&&requested!=entry.origin))return false;
            var clear=ProtectedData.Unprotect(Convert.FromBase64String(entry.protectedKey),
                Entropy(entry.origin),DataProtectionScope.CurrentUser);
            try{
                string value=Encoding.ASCII.GetString(clear);
                if(!ValidKey(value))return false;
                origin=entry.origin;secret=value;
                return true;
            }finally{Array.Clear(clear,0,clear.Length);}
        }catch{return false;}
    }
    // Called only after the host has opened the authenticated room and produced a QR.
    void SaveVerifiedRelay(){
        var entry=pendingRelay;
        pendingRelay=null;
        if(entry==null)return;
        string tmp=relayFile+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{
            Directory.CreateDirectory(Path.GetDirectoryName(relayFile));
            using(var stream=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                var bytes=Encoding.UTF8.GetBytes(codec.Serialize(entry));
                stream.Write(bytes,0,bytes.Length);
                stream.Flush(true);
            }
            if(File.Exists(relayFile))File.Replace(tmp,relayFile,null);
            else File.Move(tmp,relayFile);
        }catch{
            Label("Error").Text="中转已连接，但配置未能保存。请检查当前用户的本地目录权限。";
            return;
        }finally{
            try{if(File.Exists(tmp))File.Delete(tmp);}catch{}
        }
        savedOrigin=entry.origin;
        RestoreRelay();
    }
}
