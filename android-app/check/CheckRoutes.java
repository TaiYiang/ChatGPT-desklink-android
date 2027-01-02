package app.desklink.mobile;

import java.io.*;
import java.net.*;
import java.security.cert.CertificateException;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.*;

// Exercise real Wire requests against a synthetic desktop. No private rooms,
// QR values, match codes or URLs are written to the console.
public class CheckRoutes {
    static final String pages="https://desklink-taiyiang.pages.dev", worker="https://desklink-relay.tai-yang.workers.dev";
    static final String room="/d/0123456789abcdef0123456789abcdef";
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static Wire.Session phone(){return new Wire.Session(Wire.newSecret(),1);}
    static void lanChecks()throws Exception{
        String key="/#"+Base64.getUrlEncoder().withoutPadding().encodeToString(Wire.newSecret());
        String lan="desklink://192.168.11.6:53000";
        String uri=Wire.parse(lan+"/v6/1020304050607080"+key).origin;
        check(Inet6Address.getByAddress(null,DirectLan.address(uri),2).isLinkLocalAddress());
        check(DirectLan.base(uri).equals(Wire.parse(lan+key).origin));
        for(String bad:new String[]{"/v6/0000000000000000","/v6/1111","/v6/ffeeddccbb998877%3",
            "/v6/2001:db8::1","/v6/1234567890abcdef?x","/v6/ffffffffffffffff/path"}){
            try{Wire.parse(lan+bad+key);throw new AssertionError();}catch(IllegalArgumentException expected){}
        }
        String head="HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: ";
        for(String frame:new String[]{"28\r\nContent-Length: 28","28\r\nTransfer-Encoding: chunked","85001","-1","5","30"}){
            try{DirectLan.read(new ByteArrayInputStream((head+frame+"\r\n\r\n"+"x".repeat(28)).getBytes()));throw new AssertionError();}
            catch(IOException expected){}
        }
        check(DirectLan.read(new ByteArrayInputStream((head+"28\r\n\r\n"+"a".repeat(28)).getBytes())).length==28);
        DirectLan.Dialer before=Wire.dialer;
        AtomicInteger paths=new AtomicInteger();
        Wire.dialer=(ip,link,port)->{
            paths.incrementAndGet();
            if(link==null)throw new SocketException("EPERM 192.168.11.6");
            throw new SocketTimeoutException();
        };
        Wire.connector=url->{
            check(url.getPath().equals("/state")&&url.getProtocol().equals("http"));
            paths.incrementAndGet();throw new SocketException("ECONNRESET");
        };
        try{Wire.exchange(uri,phone(),Wire.newSecret());throw new AssertionError();}
        catch(IOException failure){
            String msg=Wire.explain(failure,true);
            check(paths.get()==3&&msg.contains("权限")&&msg.contains("重置")&&msg.contains("超时")&&!msg.contains("192."));
        }
        for(String op:new String[]{"send","disconnect"}){
            paths.set(0);
            try{
                if(op.equals("send"))Wire.message(uri,phone(),"send","{}");
                else Wire.disconnect(uri,phone());
                throw new AssertionError();
            }catch(SocketException expected){check(paths.get()==1);}
        }
        Wire.connector=Wire.system;Wire.dialer=before;
    }
    static void negative()throws Exception{
        check(Wire.dual(pages+room));
        for(String origin:new String[]{pages+".example.org"+room,worker+room,"https://custom.example.org"+room,
            pages+":443"+room,pages+room+"?x",pages+room+"/send",pages+"/d/a",pages+room+"#x"})
            check(!Wire.dual(origin));
        SSLHandshakeException tls=new SSLHandshakeException("reset");
        check(!Wire.explain(tls,false).contains("证书"));
        tls.initCause(new CertificateException("not trusted"));
        check(Wire.explain(tls,false).contains("证书"));
        check(Wire.explain(new Wire.Refused(504),false).contains("电脑"));
        check(!Wire.retryablePair(new Wire.Refused(403))&&!Wire.retryablePair(new Wire.Closed()));
        AtomicInteger gets=new AtomicInteger(),posts=new AtomicInteger();
        Wire.connector=url->{
            if(!url.getPath().equals("/healthz"))posts.incrementAndGet();
            gets.incrementAndGet();
            if(url.getHost().endsWith(".pages.dev"))throw new SSLHandshakeException("closed");
            throw new SocketTimeoutException();
        };
        try{Wire.exchange(pages+room,phone(),Wire.newSecret());throw new AssertionError();}
        catch(IOException e){
            String reason=Wire.explain(e,false);
            check(reason.contains("Pages")&&reason.contains("握手中断")&&reason.contains("Worker")&&reason.contains("超时")&&!reason.contains(room));
        }
        check(gets.get()==2&&posts.get()==0);
        for(String target:new String[]{"https://custom.example.org"+room,worker+room}){
            Wire.connector=url->{check(url.toString().startsWith(target+"/"));throw new Wire.Refused(403);};
            try{Wire.exchange(target,phone(),Wire.newSecret());throw new AssertionError();}
            catch(Wire.Refused expected){check(expected.status==403);}
        }
        for(String operation:new String[]{"send","disconnect"}){
            posts.set(0);
            Wire.connector=url->{posts.incrementAndGet();throw new SocketTimeoutException();};
            try{
                if(operation.equals("send"))Wire.message(pages+room,phone(),"send","{}");
                else Wire.disconnect(pages+room,phone());
                throw new AssertionError();
            }catch(SocketTimeoutException ok){check(posts.get()==1);}
        }
        Wire.Session cancelled=phone();check(cancelled.cancelBeforePair());
        try{cancelled.beginPair();throw new AssertionError();}catch(InterruptedIOException expected){}
        Wire.connector=Wire.system;
    }
    public static void main(String[] args)throws Exception{
        negative();
        lanChecks();
        if(args.length==0){System.out.println("PASS safe origins, TLS errors, dual outage, cancellation and no write retries");return;}
        BufferedReader input=new BufferedReader(new InputStreamReader(System.in,"UTF-8"));
        Wire.Invitation invitation=Wire.parse(input.readLine());
        String origin=invitation.origin;
        String mode=args[0];
        AtomicInteger pairs=new AtomicInteger(),reads=new AtomicInteger();
        AtomicInteger direct=new AtomicInteger(),v6=new AtomicInteger(),fallback=new AtomicInteger();
        if(mode.startsWith("lan")){
            Wire.dialer=(target,link,port)->{
                if(link==null){
                    direct.incrementAndGet();
                    if(!mode.equals("lan"))throw new SocketException("simulated IPv4 reset");
                    return DirectLan.connect(new Socket(Proxy.NO_PROXY),target,port);
                }
                check(mode.equals("lan6"));
                NetworkInterface nic=NetworkInterface.getByInetAddress(target);
                v6.incrementAndGet();
                return DirectLan.connect(new Socket(Proxy.NO_PROXY),Inet6Address.getByAddress(null,link,nic.getIndex()),port);
            };
            Wire.connector=url->{
                check(mode.equals("lan-system")&&url.getProtocol().equals("http")&&!url.getPath().equals("/healthz"));
                fallback.incrementAndGet();
                return Wire.system.open(url);
            };
        }
        if(mode.equals("mock")){
            String loop=input.readLine();
            check(loop.matches("http://127\\.0\\.0\\.1:[0-9]+")&&origin.equals(pages+room));
            Wire.connector=url->{
                boolean viaPages=url.getHost().equals(new URL(pages).getHost());
                check(viaPages||url.getHost().equals(new URL(worker).getHost()));
                String path=url.getPath();
                if(path.equals("/healthz")){
                    if(viaPages)throw new SSLHandshakeException("connection reset");
                }else{
                    check(path.startsWith(room+"/"));path=path.substring(room.length());
                    if(path.equals("/pair")){check(!viaPages);pairs.incrementAndGet();}
                    if(path.equals("/state")){
                        int number=reads.incrementAndGet();
                        if(number==2){check(viaPages);throw new SocketTimeoutException();}
                        check(number==1?viaPages:!viaPages);
                    }
                }
                return (HttpURLConnection)new URL(loop+path).openConnection(Proxy.NO_PROXY);
            };
        }
        if(mode.equals("live-worker")){
            check(Wire.dual(origin));
            Wire.connector=url->{
                if(url.getHost().endsWith(".pages.dev"))throw new SSLHandshakeException("test failure");
                return Wire.system.open(url);
            };
        }
        Wire.Session session=phone();
        String pending=Wire.exchange(origin,session,invitation.key);
        check(pending.contains("\"pending\"")&&!pending.contains("rows"));
        check(pending.equals(Wire.exchange(origin,session,null)));
        check(pending.equals(Wire.exchange(origin,session,null)));
        if(mode.equals("mock"))check(pairs.get()==1&&reads.get()==4);
        check(Wire.disconnect(origin,session));
        if(mode.equals("lan"))check(direct.get()==4&&fallback.get()==0);
        if(mode.equals("lan6"))check(direct.get()==1&&v6.get()==5&&fallback.get()==0);
        if(mode.equals("lan-system"))check(direct.get()==1&&v6.get()==0&&fallback.get()==5);
        System.out.println("PASS "+mode+" synthetic pairing, same challenge, disconnect without approval");
    }
}
