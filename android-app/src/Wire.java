package app.desklink.mobile;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.concurrent.*;
import java.util.regex.*;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

// Shared by the Android app and the host-side Java integration test.
final class Wire {
    private static final Pattern QR=Pattern.compile("^(desklink://[0-9.]+:[0-9]{1,5}(?:/v6/[0-9a-f]{16})?)/#([a-zA-Z0-9_-]{43})$");
    private static final Pattern REMOTE=Pattern.compile("^desklink\\+(https://(?:[a-z0-9][a-z0-9-]{0,61}[a-z0-9]?\\.)+[a-z]{2,24}/d/[a-zA-Z0-9_-]{32})/#([a-zA-Z0-9_-]{43})$");
    private static final SecureRandom random=new SecureRandom();
    static final class Invitation {
        final String origin;
        final byte[] key;
        Invitation(String origin,byte[] key){this.origin=origin;this.key=key;}
    }
    static Invitation parse(String code) {
        if(code==null||code.length()>280)throw new IllegalArgumentException();
        Matcher m=REMOTE.matcher(code);
        if(m.matches()){
            if(m.group(1).length()>195)throw new IllegalArgumentException();
            return new Invitation(m.group(1),Base64.getUrlDecoder().decode(m.group(2)));
        }
        m=QR.matcher(code);
        if(!m.matches())throw new IllegalArgumentException();
        String origin="http://"+m.group(1).substring(11);
        privateOrigin(DirectLan.base(origin));
        DirectLan.address(origin);
        byte[] bytes=Base64.getUrlDecoder().decode(m.group(2));
        if(bytes.length!=32)throw new IllegalArgumentException();
        return new Invitation(origin,bytes);
    }
    static URI privateOrigin(String origin){
        if(!origin.matches("http://[0-9.]+:[0-9]{1,5}"))throw new IllegalArgumentException();
        URI u=URI.create(origin);
        if(u.getHost()==null||u.getPort()<1024||u.getPort()>65535)throw new IllegalArgumentException();
        String[] parts=u.getHost().split("\\.",-1);
        if(parts.length!=4)throw new IllegalArgumentException();
        int[] octet=new int[4];
        for(int i=0;i<4;i++){
            octet[i]=Integer.parseInt(parts[i]);
            if(octet[i]>255||!Integer.toString(octet[i]).equals(parts[i]))throw new IllegalArgumentException();
        }
        if(!(octet[0]==10||(octet[0]==172&&octet[1]>=16&&octet[1]<=31)||(octet[0]==192&&octet[1]==168)))
            throw new IllegalArgumentException();
        return u;
    }
    static byte[] newSecret(){
        byte[] result=new byte[32];random.nextBytes(result);return result;
    }
    // Only one request runs at a time. Each process reserves a fresh block
    // before using a restored device. Nonces remain independently random.
    static final class Session {
        final byte[] key;
        final int block;
        private long sequence;
        private boolean alternate, attempted, cancelled;
        private int route=DirectLan.WIFI;
        synchronized boolean cancelBeforePair(){
            if(attempted)return false;
            cancelled=true;
            return true;
        }
        synchronized boolean beginPair()throws InterruptedIOException{
            if(cancelled)throw new InterruptedIOException();
            if(attempted)return false;
            attempted=true;
            return true;
        }
        Session(byte[] key,int block){
            if(key.length!=32||block<0||block==Integer.MAX_VALUE)throw new IllegalArgumentException();
            this.key=key;this.block=block;
        }
        boolean persistent(){return block>0;}
        synchronized long next()throws IOException{
            if(sequence>=0xffffffffL)throw new IOException();
            return ((long)block<<32)|++sequence;
        }
    }
    static final class Closed extends IOException {}
    static boolean disconnect(String origin,Session phone)throws Exception{
        if(!phone.persistent())return false;
        return "{\"phase\":\"closed\"}".equals(post(origin,phone,"disconnect",null,null));
    }
    private static Cipher cipher(int mode,byte[] key,byte[] iv,byte[] aad)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(mode,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,iv));
        c.updateAAD(aad);
        return c;
    }
    static final class Refused extends IOException {
        final int status;
        Refused(int status){super("HTTP "+status);this.status=status;}
    }
    private static final class Unreachable extends IOException {
        final String report;
        Unreachable(String report){this.report=report;}
    }
    private static boolean certificate(Exception e){
        Throwable t=e;
        for(int i=0;i<10&&t!=null;i++,t=t.getCause())
            if(t instanceof java.security.cert.CertificateException||
               t instanceof java.security.cert.CertPathValidatorException||
               t instanceof javax.net.ssl.SSLPeerUnverifiedException)return true;
        return false;
    }
    private static String symptom(Exception e){
        if(certificate(e))return "证书验证失败";
        for(Throwable t=e;t!=null;t=t.getCause()){
            String message=String.valueOf(t.getMessage()).toLowerCase(java.util.Locale.ROOT);
            if(t instanceof SecurityException||message.contains("eperm")||message.contains("eacces")||
               message.contains("permission denied")||message.contains("operation not permitted"))return "联网权限受限";
            if(message.contains("no_matching_wifi"))return "未找到匹配的无线网络";
            if(message.contains("refused"))return "端口拒绝连接";
            if(message.contains("reset")||message.contains("econnaborted"))return "连接被重置";
            if(message.contains("unreach")||message.contains("enetdown"))return "无法到达电脑";
            if(message.contains("etimedout"))return "连接超时";
        }
        if(e instanceof EOFException)return "电脑响应不完整";
        if(e instanceof ProtocolException)return "响应格式不匹配";
        if(e instanceof UnknownHostException)return "域名解析失败";
        if(e instanceof SocketTimeoutException)return "连接超时";
        if(e instanceof javax.net.ssl.SSLException)return "HTTPS 握手中断";
        if(e instanceof SecurityException)return "系统拒绝联网";
        if(e instanceof ConnectException)return "连接失败";
        if(e instanceof NoRouteToHostException)return "无可用路由";
        if(e instanceof SocketException)return "网络连接中断";
        if(e instanceof Refused)return "HTTP "+((Refused)e).status;
        return "未收到有效响应";
    }
    static String explain(Exception e,boolean lan){
        if(e instanceof Unreachable)return ((Unreachable)e).report;
        if(e instanceof Refused){
            int code=((Refused)e).status;
            switch(code){
                case 403:return "配对请求被拒绝（403）。如果电脑已显示数字，请停止连接后生成新码。";
                case 404:case 410:return "分享已关闭或配对码过期（"+code+"），请生成新码。";
                case 409:return "项目列表已更新，正在重新获取。";
                case 426:return "版本不兼容（426）。请同时升级电脑和手机端，然后重新扫码。";
                case 429:return "请求过多（429），请稍后重试。";
                case 503:return "电脑暂时读不到项目列表，请保持 Codex 桌面端开启。";
                case 504:return "已连到中转，但电脑没有及时回复。请检查电脑联网和分享状态。";
                default:return "连接服务返回错误（"+code+"），请检查电脑上的连接状态。";
            }
        }
        if(certificate(e))return "中转证书验证失败。请检查手机时间和中转域名，勿忽略证书警告。";
        if(e instanceof javax.net.ssl.SSLException)return "HTTPS 握手中断。请换用手机流量或其他网络重试。";
        if(e instanceof java.security.GeneralSecurityException)return "配对数据校验失败，请停止分享后重新生成配对码。";
        if(e instanceof UnknownHostException)return "无法解析中转域名，请检查网络或中转地址。";
        if(e instanceof SecurityException)return "手机系统限制了联网，请检查「ChatGPT多端互联」的网络权限。";
        String check=lan?"请确认同一 Wi-Fi、电脑端仍在等待连接，且局域网允许设备互访。":"请确认中转服务可用、电脑在线。";
        if(e instanceof SocketTimeoutException)return "连接超时。"+check;
        if(e instanceof ConnectException || e instanceof NoRouteToHostException)return "无法连接到电脑。"+check;
        if(e instanceof SocketException){
            String detail=String.valueOf(e.getMessage()).toLowerCase(java.util.Locale.ROOT);
            if(detail.contains("eperm")||detail.contains("eacces")||detail.contains("permission denied"))
                return "系统拒绝了联网请求。请检查应用的 Wi-Fi 和局域网权限，或使用 HTTPS 中转。";
            if(detail.contains("reset"))return "网络重置了连接。"+check;
            if(detail.contains("unreachable"))return "当前网络无法到达电脑。"+check;
            return "连接已断开。"+check;
        }
        if(e instanceof IOException)return "未收到有效的加密响应。"+check;
        return "无法读取配对数据，请核对电脑和手机端版本。";
    }
    interface Connector { HttpURLConnection open(URL endpoint)throws IOException; }
    static final Connector system=url->(HttpURLConnection)("https".equals(url.getProtocol())?url.openConnection():url.openConnection(Proxy.NO_PROXY));
    static Connector connector=system;
    static DirectLan.Dialer dialer=(v4,link,port)->{
        if(link!=null)throw new NoRouteToHostException();
        return DirectLan.connect(new Socket(Proxy.NO_PROXY),v4,port);
    };
    private static final String PAGES="https://desklink-taiyiang.pages.dev";
    private static final String WORKER="https://desklink-relay.tai-yang.workers.dev";
    // Only a Pages invitation opts in to both hosts. A Worker-only or
    // self-hosted invitation never shares its room with another origin.
    static boolean dual(String origin){
        return origin.startsWith(PAGES+"/d/")&&origin.substring(PAGES.length()).matches("/d/[A-Za-z0-9_-]{32}");
    }
    private static boolean local(String origin){return origin.startsWith("http://")&&!origin.startsWith("http://127.");}
    private static HttpURLConnection open(String origin,boolean alternate,String path)throws IOException{
        if(alternate&&dual(origin))origin=WORKER+origin.substring(PAGES.length());
        URL endpoint=new URL(origin+"/"+path);
        return connector.open(endpoint);
    }
    // Probe only public health URLs: no room, QR, device key or chat.
    private static void probe(boolean alternate)throws IOException{
        HttpURLConnection c=open(alternate?WORKER:PAGES,false,"healthz");
        try{
            c.setUseCaches(false);c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(4000);c.setReadTimeout(4000);
            int status=c.getResponseCode();
            if(status!=200)throw new Refused(status);
            try(InputStream in=c.getInputStream()){
                for(byte b:"desklink-ok\n".getBytes(StandardCharsets.US_ASCII))
                    if(in.read()!=b)throw new IOException();
                if(in.read()!=-1)throw new IOException();
            }
        }finally{c.disconnect();}
    }
    private static final class Check {
        final int index;
        final Exception error;
        Check(int index,Exception error){this.index=index;this.error=error;}
    }
    private static void choose(String origin,Session phone)throws IOException{
        if(!dual(origin))return;
        ExecutorService pool=Executors.newFixedThreadPool(2);
        CompletionService<Check> checks=new ExecutorCompletionService<>(pool);
        Exception[] errors={new SocketTimeoutException(),new SocketTimeoutException()};
        try{
            for(int i=0;i<2;i++){
                final int index=i;
                checks.submit(()->{
                    try{probe(index==1);return new Check(index,null);}
                    catch(Exception e){return new Check(index,e);}
                });
            }
            long until=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(6500);
            for(int i=0;i<2;i++){
                Future<Check> ready=checks.poll(until-System.nanoTime(),TimeUnit.NANOSECONDS);
                if(ready==null)break;
                Check check=ready.get();
                if(check.error==null){phone.alternate=check.index==1;return;}
                errors[check.index]=check.error;
            }
        }catch(InterruptedException e){Thread.currentThread().interrupt();throw new InterruptedIOException();}
        catch(ExecutionException e){throw new IOException(e);}
        finally{pool.shutdownNow();}
        throw new Unreachable("Pages "+symptom(errors[0])+"，Worker "+symptom(errors[1])+"。\n"+
            (certificate(errors[0])||certificate(errors[1])?"请检查手机时间，勿忽略证书警告。":"请切换 Wi-Fi 或手机流量后重试。同一网络也可用电脑的「局域网连接」。"));
    }
    private static boolean transientError(IOException e){
        if(e instanceof Closed||e instanceof InterruptedIOException&&!(e instanceof SocketTimeoutException))return false;
        if(!(e instanceof Refused))return true;
        int code=((Refused)e).status;
        return code==502||code==504||code>=520&&code<=526;
    }
    static boolean retryablePair(Exception failure){
        return failure instanceof IOException&&(transientError((IOException)failure)||
            failure instanceof Refused&&((Refused)failure).status==429);
    }
    private static String recover(String origin,Session phone,byte[] invite)throws Exception{
        // /pair may have consumed the QR before its reply was lost. Keep the
        // original phone key. Only a definite "not paired" permits another /pair.
        try{return post(origin,phone,"state",null,null);}
        catch(Refused status){
            if(status.status!=403)throw status;
            return post(origin,phone,"pair",null,invite);
        }
    }
    private static final String[] LAN_NAMES={"Wi-Fi IPv4","Wi-Fi IPv6","系统 IPv4"};
    // Only the first route may submit /pair immediately. If its result was
    // lost, check the same phone identity before trying another invitation.
    private static String lanRequest(String origin,Session phone,String path,byte[] payload,byte[] invite)throws Exception{
        boolean pair=invite!=null;
        boolean first=pair&&phone.beginPair();
        boolean read=path.equals("state")||path.equals("chat")||path.equals("page");
        StringBuilder failures=new StringBuilder();
        int initial=phone.route;
        for(int i=0;i<3;i++){
            int route=(initial+i)%3;
            if(route==DirectLan.LINK&&DirectLan.address(origin)==null)continue;
            phone.route=route;
            try{
                if(pair&&!first){
                    try{return once(origin,phone,"state",null,null);}
                    catch(Refused rejection){if(rejection.status!=403)throw rejection;}
                }
                first=false;
                return once(origin,phone,path,payload,invite);
            }catch(IOException error){
                if(!transientError(error)||(!read&&!pair))throw error;
                if(failures.length()>0)failures.append("，");
                failures.append(LAN_NAMES[route]).append(" ").append(symptom(error));
            }
        }
        phone.route=initial;
        String reason=failures.toString();
        throw new Unreachable("局域网未连通。"+reason+"。\n"+(reason.contains("权限")?
            "请在应用设置中检查 Wi-Fi 或本地网络权限，允许后返回重试。":
            "请检查电脑是否仍在等待连接，手机与电脑所在的 Wi-Fi 是否允许设备互访。"));
    }
    static String exchange(String origin,Session phone,byte[] invite)throws Exception{
        if(invite==null)return post(origin,phone,"state",null,null);
        if(local(origin))return lanRequest(origin,phone,"pair",null,invite);
        choose(origin,phone);
        if(!phone.beginPair())return recover(origin,phone,invite);
        try{return post(origin,phone,"pair",null,invite);}
        catch(IOException lost){
            if(!transientError(lost))throw lost;
            if(dual(origin))phone.alternate=!phone.alternate;
            return recover(origin,phone,invite);
        }
    }
    static String message(String origin,Session phone,String path,String data)throws Exception{
        if(!"chat".equals(path)&&!"send".equals(path)&&!"page".equals(path))throw new IllegalArgumentException();
        return post(origin,phone,path,data.getBytes(StandardCharsets.UTF_8),null);
    }
    private static String post(String origin,Session phone,String path,byte[] payload,byte[] invite)throws Exception{
        if(local(origin))return lanRequest(origin,phone,path,payload,invite);
        try{return once(origin,phone,path,payload,invite);}
        catch(IOException failure){
            // Never replay a write or a disconnect when delivery is uncertain.
            if(!transientError(failure)||!dual(origin)||
               !("state".equals(path)||"page".equals(path)||"chat".equals(path)))throw failure;
            phone.alternate=!phone.alternate;
            return once(origin,phone,path,payload,invite);
        }
    }
    private static String once(String origin,Session phone,String path,byte[] payload,byte[] invite)throws Exception{
        boolean joining=invite!=null;
        byte[] nonce=new byte[12];random.nextBytes(nonce);
        byte[] plain=joining?phone.key:payload==null?new byte[0]:payload;
        String purpose=phone.persistent()?"v3:"+path:path;
        if(phone.persistent()&&!joining)
            plain=java.nio.ByteBuffer.allocate(8+plain.length).putLong(phone.next()).put(plain).array();
        byte[] data=cipher(Cipher.ENCRYPT_MODE,joining?invite:phone.key,nonce,purpose.getBytes(StandardCharsets.US_ASCII))
            .doFinal(plain);
        byte[] request=Arrays.copyOf(nonce,nonce.length+data.length);
        System.arraycopy(data,0,request,nonce.length,data.length);
        boolean lan=local(origin);
        byte[] reply;
        if(lan&&phone.route!=DirectLan.SYSTEM){
            reply=DirectLan.post(origin,phone.route==DirectLan.LINK,dialer,path,phone.persistent(),request);
        }else{
            try{reply=http(lan?DirectLan.base(origin):origin,phone,path,request,lan);}
            catch(SecurityException denied){if(lan)throw new IOException(denied);throw denied;}
        }
        if(reply.length<28)throw new IOException();
        byte[] json=cipher(Cipher.DECRYPT_MODE,phone.key,Arrays.copyOf(reply,12),request).doFinal(reply,12,reply.length-12);
        String result=new String(json,StandardCharsets.UTF_8);
        if(!"disconnect".equals(path)&&"{\"phase\":\"closed\"}".equals(result))throw new Closed();
        return result;
    }
    private static byte[] http(String origin,Session phone,String path,byte[] request,boolean lan)throws IOException{
        HttpURLConnection c=open(origin,phone.alternate,path);
        try{
            c.setConnectTimeout(lan?DirectLan.TIMEOUT:5500);c.setReadTimeout(lan&&"pair".equals(path)?3500:13000);
            if(lan)c.setRequestProperty("Connection","close");
            c.setInstanceFollowRedirects(false);c.setUseCaches(false);c.setDoOutput(true);
            c.setRequestMethod("POST");
            if(!origin.contains("/d/"))c.setRequestProperty("Origin",origin);
            c.setRequestProperty("X-DeskLink-Client",phone.persistent()?"android-v3":"android-v2");
            c.setRequestProperty("Content-Type","application/octet-stream");
            c.setRequestProperty("Accept-Encoding","identity");
            c.setFixedLengthStreamingMode(request.length);
            try(OutputStream out=c.getOutputStream()){out.write(request);}
            int status=c.getResponseCode();
            if(status!=200)throw new Refused(status);
            if(!"application/octet-stream".equalsIgnoreCase(c.getContentType()))throw new IOException();
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            try(InputStream in=c.getInputStream()){
                byte[] buf=new byte[2048];int n;
                while((n=in.read(buf))!=-1){
                    if(bytes.size()+n>85000)throw new IOException();
                    bytes.write(buf,0,n);
                }
            }
            return bytes.toByteArray();
        }finally{c.disconnect();}
    }
}
