package app.desklink.mobile;

import android.app.Activity;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.widget.*;
import java.io.*;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicBoolean;

// The installer always receives the verified private original. The copy in
// Downloads is for the user and is never reopened for automatic installation.
final class Updates {
    private static final AtomicBoolean checking=new AtomicBoolean();
    private static boolean asking,launch;
    private static String status="";
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("updates",0);}
    static File apk(Context c){return new File(c.getFilesDir(),"desklink-update.apk");}
    static String name(String version){return "DeskLink-Android-"+version+".apk";}
    static void message(Activity a,String msg){Toast.makeText(a,msg,Toast.LENGTH_LONG).show();}
    static String pending(Context c){return prefs(c).getString("ready","");}
    private static void clear(Context c){
        prefs(c).edit().remove("ready").remove("location").apply();
        apk(c).delete();launch=false;
    }
    static void render(Main a){
        String version=pending(a);
        if(!version.isEmpty()&&(!version.matches(Release.SEMVER)||!apk(a).isFile()||
            Release.compare(version,Main.VERSION)<=0)){clear(a);version="";}
        boolean ready=!version.isEmpty();
        String location=prefs(a).getString("location","");
        String info=ready?"已下载 "+version+"，签名已验证。\n"+(location.isEmpty()?
            "安装包保存在应用内，可另存到手机。":"文件管理 → 下载 → "+location):
            "自动检查 Pages 和 GitHub，安装前验证文件和应用签名。";
        if(!status.isEmpty())info=ready?info+"\n"+status:status;
        a.showUpdate(info,ready,checking.get());
    }
    @SuppressWarnings("deprecation")
    static void verify(Activity a,String version,File file)throws Exception{
        PackageManager pm=a.getPackageManager();
        int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
        PackageInfo current=pm.getPackageInfo(a.getPackageName(),flags),next=pm.getPackageArchiveInfo(file.getAbsolutePath(),flags);
        if(next==null||!current.packageName.equals(next.packageName)||!version.equals(next.versionName)||
            Release.compare(version,current.versionName)<=0||
            (Build.VERSION.SDK_INT>=28?next.getLongVersionCode()<=current.getLongVersionCode():next.versionCode<=current.versionCode))
            throw new SecurityException();
        Signature[] installed=Build.VERSION.SDK_INT>=28?current.signingInfo.getApkContentsSigners():current.signatures;
        Signature[] downloaded=Build.VERSION.SDK_INT>=28?next.signingInfo.getApkContentsSigners():next.signatures;
        if(installed==null||installed.length!=1||!Arrays.equals(installed,downloaded))throw new SecurityException();
    }
    private static void copy(Context c,Uri out)throws IOException{
        try(InputStream input=new FileInputStream(apk(c));OutputStream stream=c.getContentResolver().openOutputStream(out,"w")){
            if(stream==null)throw new IOException();
            byte[] buf=new byte[32768];int n;
            while((n=input.read(buf))!=-1)stream.write(buf,0,n);
        }
    }
    private static String publish(Context c,String version){
        if(Build.VERSION.SDK_INT<29)return "";
        ContentResolver resolver=c.getContentResolver();
        Uri out=null;
        try{
            ContentValues meta=new ContentValues();
            meta.put(MediaStore.MediaColumns.DISPLAY_NAME,name(version));
            meta.put(MediaStore.MediaColumns.MIME_TYPE,UpdateProvider.TYPE);
            meta.put(MediaStore.MediaColumns.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/DeskLink/");
            meta.put(MediaStore.MediaColumns.IS_PENDING,1);
            out=resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,meta);
            if(out==null)return "";
            copy(c,out);
            meta.clear();meta.put(MediaStore.MediaColumns.IS_PENDING,0);
            if(resolver.update(out,meta,null,null)!=1)throw new IOException();
            String filename=name(version);
            try(android.database.Cursor rows=resolver.query(out,new String[]{MediaStore.MediaColumns.DISPLAY_NAME},null,null,null)){
                if(rows!=null&&rows.moveToFirst())filename=rows.getString(0);
            }catch(Exception ignored){}
            return "DeskLink → "+filename;
        }catch(Exception e){
            if(out!=null)try{resolver.delete(out,null,null);}catch(Exception ignored){}
            return "";
        }
    }
    static void saveAs(Main a){
        String version=pending(a);
        if(version.isEmpty()||checking.get())return;
        try{
            a.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(UpdateProvider.TYPE).putExtra(Intent.EXTRA_TITLE,name(version)),8);
        }catch(Exception e){message(a,"无法打开文件选择器，可点「继续安装」。");}
    }
    static void saveSelected(Main a,Uri uri){
        if(uri==null||!"content".equals(uri.getScheme())||pending(a).isEmpty()||!checking.compareAndSet(false,true))return;
        new Thread(()->{
            boolean ok=false;
            try{verify(a,pending(a),apk(a));copy(a,uri);ok=true;}catch(Exception ignored){}
            final boolean saved=ok;
            a.runOnUiThread(()->{
                checking.set(false);status=saved?"安装包已另存到所选位置。":"另存失败，仍可继续安装。";
                render(a);message(a,status);
            });
        },"desklink-save").start();
    }
    static void afterPermission(Main a){
        asking=false;
        launch=a.getPackageManager().canRequestPackageInstalls();
        status=launch?"":"尚未允许安装，可稍后点「继续安装」。";
        render(a);
    }
    static void resume(Main a){
        render(a);
        if(!launch||asking||checking.get()||!a.canInstallNow())return;
        launch=false;
        String version=pending(a);
        if(version.isEmpty())return;
        try{
            verify(a,version,apk(a));
        }catch(Exception e){
            clear(a);status="安装包已失效，请重新检查更新。";render(a);return;
        }
        try{
            if(!a.getPackageManager().canRequestPackageInstalls()){
                asking=true;
                message(a,"请允许「ChatGPT多端互联」安装更新，返回后会继续安装。");
                a.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:"+a.getPackageName())),7);
                return;
            }
            status="如未完成安装，可点「继续安装」。";render(a);
            Intent install=new Intent(Intent.ACTION_VIEW).setDataAndType(UpdateProvider.URI,UpdateProvider.TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            a.startActivity(install);
        }catch(Exception e){
            asking=false;status="无法启动安装，请打开下载目录或另存安装包。";render(a);message(a,status);
        }
    }
    static void automatic(Main a){
        if(!a.canInstallNow()||!pending(a).isEmpty()||checking.get())return;
        long last=prefs(a).getLong("last",0);
        if(System.currentTimeMillis()-last>6*3600000L)check(a,null);
    }
    static void check(Main a,Button b){
        if(b!=null&&a.hasDrafts()){message(a,"请先发送或清空会话草稿，再安装更新。");return;}
        if(!pending(a).isEmpty()){launch=true;resume(a);return;}
        if(!checking.compareAndSet(false,true))return;
        status="正在检查 Pages 和 GitHub…";render(a);
        new Thread(()->{
            String ready=null,msg="在线更新源暂时不可用，请稍后重试。";
            File temp=new File(a.getFilesDir(),"desklink-download.apk");
            boolean found=false;
            try{
                Release.Source source=Release.discover();
                String version=source.version;
                String installed=a.getPackageManager().getPackageInfo(a.getPackageName(),0).versionName;
                if(Release.compare(version,installed)>0){
                    found=true;
                    Release.download(source,temp,pct->a.runOnUiThread(()->{
                        status="正在下载 "+version+"  "+pct+"%";render(a);
                    }));
                    verify(a,version,temp);
                    if(!temp.renameTo(apk(a)))throw new IOException();
                    String location=publish(a,version);
                    prefs(a).edit().putString("ready",version).putString("location",location).commit();
                    ready=version;msg="";
                }else msg="已是最新版本 "+installed;
                prefs(a).edit().putLong("last",System.currentTimeMillis()).apply();
            }catch(SecurityException e){msg="版本、校验值或签名不匹配，已停止安装。";}
            catch(Exception e){if(found)msg="下载失败，请检查网络后重试。";}
            finally{temp.delete();}
            final String version=ready,result=msg;
            a.runOnUiThread(()->{
                checking.set(false);status=result;launch=version!=null;
                if(a.isDestroyed()||a.isFinishing())return;
                render(a);
                if(version!=null){
                    if(a.canInstallNow())resume(a);
                    else message(a,"已下载 "+version+"，可回到「连接」页继续安装。");
                }
            });
        },"desklink-update").start();
    }
}
