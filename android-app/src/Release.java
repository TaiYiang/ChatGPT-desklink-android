package app.desklink.mobile;

import javax.net.ssl.HttpsURLConnection;
import java.net.URL;
import java.net.HttpURLConnection;
import java.util.concurrent.*;
import java.security.MessageDigest;
import java.io.*;
import java.util.regex.*;

final class Release {
    static final String BASE="https://github.com/TaiYiang/ChatGPT-desklink-android/releases";
    static final String FILE="DeskLink-Android.apk";
    static final String SEMVER="[0-9]{1,7}\\.[0-9]{1,7}\\.[0-9]{1,7}";
    static final int MAX=32*1024*1024;
    static int compare(String version,String installed){
        if(!version.matches(SEMVER)||!installed.matches(SEMVER))throw new IllegalArgumentException();
        String[] a=version.split("\\."),b=installed.split("\\.");
        for(int i=0;i<3;i++){
            int result=Integer.compare(Integer.parseInt(a[i]),Integer.parseInt(b[i]));
            if(result!=0)return result;
        }
        return 0;
    }
    static HttpsURLConnection open(URL url)throws IOException{
        String host=url.getHost();
        if(!"https".equals(url.getProtocol())||url.getUserInfo()!=null||url.getPort()!=-1||
          !("desklink-taiyiang.pages.dev".equals(host)||"github.com".equals(host)||"release-assets.githubusercontent.com".equals(host)||
            "objects.githubusercontent.com".equals(host)))throw new IOException();
        HttpsURLConnection c=(HttpsURLConnection)url.openConnection();
        c.setRequestProperty("User-Agent","DeskLink-Android");
        c.setRequestProperty("Accept-Encoding","identity");
        c.setConnectTimeout(4500);c.setReadTimeout(9000);
        c.setInstanceFollowRedirects(false);c.setUseCaches(false);
        return c;
    }
    // Pin checksum and APK to one release, even if a newer one is published mid-download.
    static final String MIRROR="https://desklink-taiyiang.pages.dev/android/";
    static class Source {
        final String version;
        final boolean mirror;
        Source(String version,boolean mirror){this.version=version;this.mirror=mirror;}
    }
    static Source discover()throws IOException{
        return discover(Release::latestMirror,Release::latestGithub);
    }
    static Source discover(Callable<String> pages,Callable<String> github)throws IOException{
        ExecutorService pool=Executors.newFixedThreadPool(2);
        CompletionService<Source> queue=new ExecutorCompletionService<>(pool);
        try{
            queue.submit(()->new Source(pages.call(),true));
            queue.submit(()->new Source(github.call(),false));
            Source best=null;
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
            for(int i=0;i<2;i++){
                long left=deadline-System.nanoTime();
                Future<Source> result=queue.poll(best==null?left:Math.min(left,TimeUnit.MILLISECONDS.toNanos(650)),TimeUnit.NANOSECONDS);
                if(result==null)break;
                try{
                    Source s=result.get();
                    if(best==null||compare(s.version,best.version)>0||(s.version.equals(best.version)&&s.mirror))best=s;
                }catch(ExecutionException ignored){}
            }
            if(best==null)throw new IOException();
            return best;
        }catch(InterruptedException e){Thread.currentThread().interrupt();throw new IOException(e);}
        finally{pool.shutdownNow();}
    }
    static String latestMirror()throws IOException{
        HttpsURLConnection c=open(new URL(MIRROR+"latest.txt"));
        try{
            if(c.getResponseCode()!=200)throw new IOException();
            try(InputStream in=c.getInputStream()){
                ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                int b;
                while((b=in.read())!=-1){if(bytes.size()>=32)throw new IOException();bytes.write(b);}
                String v=bytes.toString("US-ASCII").trim();
                if(!v.matches(SEMVER))throw new IOException();
                return v;
            }
        }finally{c.disconnect();}
    }
    static String latestGithub()throws IOException{
        HttpsURLConnection c=open(new URL(BASE+"/latest"));
        try{
            int status=c.getResponseCode();
            String to=c.getHeaderField("Location");
            if(status<300||status>=400||to==null)throw new IOException();
            String link=new URL(c.getURL(),to).toString();
            if(!link.startsWith(BASE+"/tag/v"))throw new IOException();
            String version=link.substring((BASE+"/tag/v").length());
            if(!version.matches(SEMVER))throw new IOException();
            return version;
        }finally{c.disconnect();}
    }
    interface Progress {void show(int percent);}
    static String fetch(URL url,OutputStream output,int limit,Progress progress)throws Exception{
        for(int hop=0;hop<4;hop++){
            HttpsURLConnection c=open(url);
            try{
                int status=c.getResponseCode();
                if(status>=300&&status<400){
                    String next=c.getHeaderField("Location");
                    if(next==null)throw new IOException();
                    url=new URL(url,next);continue;
                }
                return copy(c,output,status,limit,progress);
            }finally{c.disconnect();}
        }
        throw new IOException();
    }
    static String copy(HttpURLConnection c,OutputStream out,int status,int limit,Progress progress)throws Exception{
        long size=c.getContentLengthLong();
        if(status!=200||size>limit)throw new IOException();
        MessageDigest hash=MessageDigest.getInstance("SHA-256");
        try(InputStream in=c.getInputStream()){
            int total=0,n,previous=-1;
            byte[] buf=new byte[32768];
            while((n=in.read(buf))!=-1){
                total+=n;if(total>limit)throw new IOException();
                hash.update(buf,0,n);out.write(buf,0,n);
                int percent=size>0?(int)(100L*total/size):0;
                if(progress!=null&&percent!=previous){progress.show(percent);previous=percent;}
            }
            if(total==0||(size>=0&&total!=size))throw new IOException();
        }
        StringBuilder sum=new StringBuilder();
        for(byte b:hash.digest())sum.append(Integer.toHexString(256+(b&255)).substring(1));
        return sum.toString();
    }
    static void download(Source s,File destination,Progress progress)throws Exception{
        try{downloadFrom(s.version,destination,progress,s.mirror);}
        catch(IOException e){downloadFrom(s.version,destination,progress,!s.mirror);}
    }
    static void downloadFrom(String version,File destination,Progress progress,boolean mirror)throws Exception{
        if(!version.matches(SEMVER))throw new IOException();
        String base=BASE+"/download/v"+version+"/";
        URL sumUrl=new URL(mirror?MIRROR+"SHA256SUMS-"+version+".txt":base+"SHA256SUMS.txt");
        URL fileUrl=new URL(mirror?MIRROR+"DeskLink-Android-"+version+".apk":base+FILE);
        ByteArrayOutputStream sums=new ByteArrayOutputStream();
        fetch(sumUrl,sums,4096,null);
        Matcher m=Pattern.compile("(?m)^([0-9a-fA-F]{64}) +\\*?DeskLink-Android\\.apk$").matcher(sums.toString("US-ASCII"));
        if(!m.find())throw new SecurityException();
        try(FileOutputStream out=new FileOutputStream(destination)){
            if(!m.group(1).equalsIgnoreCase(fetch(fileUrl,out,MAX,progress)))throw new SecurityException();
        }
    }
}
