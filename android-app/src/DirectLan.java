package app.desklink.mobile;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

// One private HTTP/1.1 request per socket. No DNS, redirects, cookies or
// connection pooling. Both transports use the same encrypted Wire frames.
final class DirectLan {
    interface Dialer {
        Socket connect(Inet4Address v4,byte[] link,int port)throws IOException;
    }
    static final int WIFI=0,LINK=1,SYSTEM=2;
    static final int TIMEOUT=2400;
    static String base(String origin){
        int mark=origin.indexOf("/v6/");
        return mark<0?origin:origin.substring(0,mark);
    }
    static byte[] address(String origin){
        int mark=origin.indexOf("/v6/");
        if(mark<0)return null;
        String id=origin.substring(mark+4);
        if(!id.matches("[a-f0-9]{16}")||id.equals("0000000000000000"))throw new IllegalArgumentException();
        byte[] ip=new byte[16];
        ip[0]=(byte)0xfe;ip[1]=(byte)0x80;
        for(int i=0;i<8;i++)ip[8+i]=(byte)Integer.parseInt(id.substring(i*2,i*2+2),16);
        return ip;
    }
    static Socket connect(Socket socket,InetAddress host,int port)throws IOException{
        try{
            socket.connect(new InetSocketAddress(host,port),TIMEOUT);
            return socket;
        }catch(IOException|RuntimeException e){
            try{socket.close();}catch(IOException ignored){}
            throw e;
        }
    }
    static byte[] post(String origin,boolean v6,Dialer dialer,String path,boolean persistent,byte[] request)throws IOException{
        String host=base(origin);
        URI uri=Wire.privateOrigin(host);
        Inet4Address target=(Inet4Address)InetAddress.getByName(uri.getHost());
        byte[] link=v6?address(origin):null;
        if(v6&&link==null)throw new NoRouteToHostException();
        try(Socket s=dialer.connect(target,link,uri.getPort())){
            s.setSoTimeout("pair".equals(path)?3500:13000);
            String header="POST /"+path+" HTTP/1.1\r\nHost: "+uri.getRawAuthority()+"\r\n"+
                "X-DeskLink-Client: "+(persistent?"android-v3":"android-v2")+"\r\n"+
                "Content-Type: application/octet-stream\r\nContent-Length: "+request.length+
                "\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n";
            BufferedOutputStream out=new BufferedOutputStream(s.getOutputStream());
            out.write(header.getBytes(StandardCharsets.US_ASCII));
            out.write(request);out.flush();
            return read(new BufferedInputStream(s.getInputStream()));
        }catch(SecurityException denied){throw new IOException(denied);}
    }
    // Only the fixed-size response format emitted by the current LAN listener
    // is supported here. An older host can still use the system HTTP client.
    static byte[] read(InputStream input)throws IOException{
        byte[] header=new byte[8192];
        int i=0;
        while(true){
            if(i==header.length)throw new ProtocolException();
            int b=input.read();
            if(b<0)throw new EOFException();
            header[i++]=(byte)b;
            if(i>=4&&b==10&&header[i-2]==13&&header[i-3]==10&&header[i-4]==13)break;
        }
        String[] fields=new String(header,0,i-4,StandardCharsets.US_ASCII).split("\r\n");
        if(!fields[0].matches("HTTP/1\\.[01] [1-5][0-9]{2}( .*)?"))throw new ProtocolException();
        int status=Integer.parseInt(fields[0].substring(9,12));
        if(status!=200)throw new Wire.Refused(status);
        boolean binary=false;
        int length=-1;
        for(int n=1;n<fields.length;n++){
            int split=fields[n].indexOf(':');
            if(split<1)throw new ProtocolException();
            String name=fields[n].substring(0,split).trim().toLowerCase(Locale.ROOT);
            String value=fields[n].substring(split+1).trim();
            if(name.equals("transfer-encoding"))throw new ProtocolException();
            if(name.equals("content-type")){
                if(binary||!value.equalsIgnoreCase("application/octet-stream"))throw new ProtocolException();
                binary=true;
            }
            if(name.equals("content-length")){
                if(length>=0||!value.matches("[0-9]{1,5}"))throw new ProtocolException();
                length=Integer.parseInt(value);
            }
        }
        if(!binary||length<28||length>85000)throw new ProtocolException();
        byte[] reply=new byte[length];
        new DataInputStream(input).readFully(reply);
        return reply;
    }
}
