package app.desklink.mobile;

import java.util.*;
import java.util.regex.*;
import java.io.*;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;

public final class Interop {
    static void require(boolean b){if(!b)throw new AssertionError();}
    static String decode(String data)throws Exception {
        BufferedImage img=ImageIO.read(new ByteArrayInputStream(Base64.getDecoder().decode(data)));
        int w=img.getWidth(),h=img.getHeight();
        int[] pixels=img.getRGB(0,0,w,h,null,0,w);
        byte[] luma=new byte[w*h];
        for(int i=0;i<luma.length;i++)luma[i]=(byte)(pixels[i]&255);
        // This is the unmodified desktop PNG. Test camera detection separately
        // in CheckScan, where the code is embedded in a real-sized frame.
        BinaryBitmap image=new BinaryBitmap(new HybridBinarizer(
            new PlanarYUVLuminanceSource(luma,w,h,0,0,w,h,false)));
        return new QRCodeReader().decode(image,
            Collections.singletonMap(DecodeHintType.PURE_BARCODE,Boolean.TRUE)).getText();
    }
    public static void main(String[] args)throws Exception{
        BufferedReader input=new BufferedReader(new InputStreamReader(System.in,"UTF-8"));
        String value=decode(input.readLine());
        Wire.Invitation item=Wire.parse(value);
        require(item.origin.equals("http://192.168.1.5:55001"));
        String suffix=value.substring(value.indexOf("/#"));
        require(Wire.parse("desklink+https://relay.example.org/d/01234567890123456789012345678901"+suffix).origin.startsWith("https://relay.example.org/d/"));
        for(String wrong:new String[]{"https://example.app.lhr.life","desklink+https://example.app.lhr.life","https://a.trycloudflare.com","desklink+https://a.localhost.run","http://192.168.1.5:55001","desklink://127.0.0.1:55001","desklink://192.168.1.5:80","desklink://8.8.8.8:55001","https://example.com","desklink+https://relay.example.org/d/123","desklink+http://relay.example.org/d/01234567890123456789012345678901","desklink://192.168.1.5:99999","desklink://192.168.1.500:3333"}){
            boolean rejected=false;
            try{Wire.parse(wrong+suffix);}catch(IllegalArgumentException err){rejected=true;}
            require(rejected);
        }
        String origin=input.readLine();
        boolean direct=origin.equals("direct");
        if(direct){
            origin=item.origin;
            int port=Integer.parseInt(input.readLine());
            // The fake LAN route connects only to this test's loopback listener.
            Wire.dialer=(ip,link,p)->DirectLan.connect(new java.net.Socket(java.net.Proxy.NO_PROXY),
                java.net.InetAddress.getByName("127.0.0.1"),port);
            Wire.connector=url->{
                require(url.getPath().equals("/state"));
                return (java.net.HttpURLConnection)new java.net.URL("http://127.0.0.1:"+port+url.getPath()).openConnection(java.net.Proxy.NO_PROXY);
            };
        }
        require(direct||origin.matches("http://127\\.0\\.0\\.1:[0-9]+|https://localhost:[0-9]+/d/[A-Za-z0-9_-]{32}"));
        Wire.Session key=new Wire.Session(Wire.newSecret(),1);
        String pending=Wire.exchange(origin,key,item.key);
        Matcher code=Pattern.compile("\"match\":\"([0-9]{6})\"").matcher(pending);
        require(pending.contains("\"pending\"")&&code.find()&&!pending.contains("rows"));
        if(direct)Wire.connector=url->{throw new java.net.ConnectException();};
        if(direct){
            // Simulate a process restart on the freshly negotiated identity.
            key=new Wire.Session(key.key.clone(),2);
        }
        require(Wire.exchange(origin,key,null).contains("\"pending\""));
        System.out.println(code.group(1));
        require("approved".equals(input.readLine()));
        String state=Wire.exchange(origin,key,null);
        require(state.contains("\"active\"")&&state.contains("\"group\":2")&&state.contains("\"number\":3"));
        require(state.contains("示例")&&state.contains("\"failed\""));
        require(state.contains("\"deadline\":0"));
        Wire.Session restored=new Wire.Session(key.key.clone(),3);
        key=restored;
        require(Wire.exchange(origin,restored,null).contains("\"active\""));
        require(state.contains("\"mode\":\"write\"")&&state.contains("\"all\":true"));
        String batch=state.split("\"batch\":\"")[1].split("\"")[0];
        require(state.contains("\"next\":1")&&batch.length()==24);
        String merged=state;
        int page=1;
        while(!merged.contains("\"next\":0")){
            String part=Wire.message(origin,key,"page","{\"batch\":\""+batch+"\",\"page\":"+page+"}");
            require(part.contains("\"page\":"+page)&&part.contains(batch));
            merged+=part;
            require(++page<10);
        }
        require(merged.contains("尾页会话")&&merged.contains("\"empty\":true")&&merged.contains("未分组"));
        String chat=Wire.message(origin,key,"chat","{\"number\":2}");
        Matcher token=Pattern.compile("\"ticket\":\"([A-Za-z0-9_-]+)\"").matcher(chat);
        require(token.find()&&chat.contains("\"enabled\":true"));
        String currentTicket=token.group(1);
        String testChat=Wire.message(origin,key,"chat","{\"number\":240}");
        token.reset(testChat);require(token.find());
        String queuedId=UUID.randomUUID().toString();
        String testSend="{\"number\":240,\"ticket\":\""+token.group(1)+"\",\"id\":\""+queuedId+"\",\"text\":\"撤回测试\"}";
        String queued=Wire.message(origin,key,"send",testSend);
        Matcher recall=Pattern.compile("\"recallKey\":\"([A-Za-z0-9_-]+)\"").matcher(queued);
        require(queued.contains("\"queued\"")&&queued.contains(queuedId)&&recall.find());
        String reopened=Wire.message(origin,key,"chat","{\"number\":240}");
        require(reopened.contains(recall.group(1))&&reopened.contains(queuedId)&&reopened.contains("\"enabled\":false"));
        String withdraw="{\"number\":240,\"op\":\"recall\",\"id\":\""+queuedId+"\",\"recallKey\":\""+recall.group(1)+"\"}";
        require(Wire.message(origin,key,"send",withdraw).contains("\"recalled\""));
        require(Wire.message(origin,key,"send",withdraw).contains("\"blocked\""));
        String afterRecall=Wire.message(origin,key,"chat","{\"number\":240}");
        require(afterRecall.contains("\"recalled\"")&&afterRecall.contains("\"enabled\":true")&&!afterRecall.contains("recallKey"));
        String message="{\"number\":2,\"text\":\"测试跨端续聊\",\"ticket\":\""+currentTicket+"\",\"id\":\""+UUID.randomUUID()+"\"}";
        require(Wire.message(origin,key,"send",message).contains("\"queued\""));
        require(Wire.message(origin,key,"send",message).contains("\"queued\""));
        Thread.sleep(1400);
        String reply=Wire.message(origin,key,"chat","{\"number\":2}");
        require(reply.contains("示例已收到")&&reply.contains("测试跨端续聊")&&reply.contains("\"observed\""));
        require(!Wire.message(origin,key,"chat","{\"number\":3}").contains("测试跨端续聊"));
        String target=Wire.message(origin,key,"chat","{\"number\":3}");
        token.reset(target);require(token.find()&&target.contains("\"uploads\":true"));
        String uid=UUID.randomUUID().toString(),file="{\"number\":3,\"id\":\""+uid+"\",\"ticket\":\""+token.group(1)+"\",";
        byte[] textBytes="模拟附件正文".getBytes("UTF-8");
        String encoded=Base64.getUrlEncoder().withoutPadding().encodeToString(textBytes);
        StringBuilder sum=new StringBuilder();
        for(byte b:java.security.MessageDigest.getInstance("SHA-256").digest(textBytes))sum.append(Integer.toHexString(256+(b&255)).substring(1));
        require(Wire.message(origin,key,"send",file+"\"op\":\"upload\",\"offset\":0,\"name\":\"hello.txt\",\"part\":\""+encoded+"\",\"size\":"+textBytes.length+"}").contains("\"uploaded\""));
        require(Wire.message(origin,key,"send",file+"\"attachment\":\""+sum+"\",\"text\":\"\"}").contains("\"queued\""));
        require(Wire.message(origin,key,"chat","{\"number\":3}").contains("模拟附件正文"));
        // A real PNG and more than one full-size chunk exercise the encrypted send path.
        String imageChat=Wire.message(origin,key,"chat","{\"number\":4}");
        token.reset(imageChat);require(token.find()&&imageChat.contains("\"uploads\":true"));
        String pictureId=UUID.randomUUID().toString();
        String imagePrefix="{\"number\":4,\"id\":\""+pictureId+"\",\"ticket\":\""+token.group(1)+"\",";
        BufferedImage picture=new BufferedImage(340,340,BufferedImage.TYPE_INT_RGB);
        Random noise=new Random(4);
        for(int y=0;y<340;y++)for(int x=0;x<340;x++)picture.setRGB(x,y,noise.nextInt());
        ByteArrayOutputStream png=new ByteArrayOutputStream();
        ImageIO.write(picture,"png",png);
        byte[] bytes=png.toByteArray();
        int chunk=144*1024;require(bytes.length>2*chunk);
        for(int start=0;start<bytes.length;start+=chunk){
            int end=Math.min(start+chunk,bytes.length);
            String payload=Base64.getUrlEncoder().withoutPadding().encodeToString(Arrays.copyOfRange(bytes,start,end));
            String result=Wire.message(origin,key,"send",imagePrefix+"\"op\":\"upload\",\"offset\":"+start+",\"name\":\"photo.png\",\"part\":\""+payload+"\",\"size\":"+bytes.length+"}");
            require(result.contains("\"uploaded\"")&&result.contains("\"offset\":"+end));
        }
        StringBuilder imageHash=new StringBuilder();
        for(byte b:java.security.MessageDigest.getInstance("SHA-256").digest(bytes))imageHash.append(Integer.toHexString(256+(b&255)).substring(1));
        require(Wire.message(origin,key,"send",imagePrefix+"\"attachment\":\""+imageHash+"\",\"text\":\"\"}").contains("\"queued\""));
        String photo=Wire.message(origin,key,"chat","{\"number\":4}");
        require(photo.contains("photo.png")&&photo.contains(pictureId));
        // Exercise the same control requests over both direct and relayed links.
        String idle=Wire.message(origin,key,"chat","{\"number\":1}");
        Matcher grant=Pattern.compile("\"ticket\":\"([A-Za-z0-9_-]+)\"").matcher(idle);
        require(grant.find()&&idle.contains("\"controls\":true"));
        String prefix="{\"number\":1,\"ticket\":\""+grant.group(1)+"\",\"id\":\""+UUID.randomUUID()+"\",";
        String models=Wire.message(origin,key,"send",prefix+"\"op\":\"options\"}");
        require(models.contains("\"result\":\"ready\"")&&models.contains("demo-b"));
        String change=prefix+"\"op\":\"model\",\"model\":\"demo-b\"}";
        require(Wire.message(origin,key,"send",change).contains("\"result\":\"changed\""));
        require(Wire.message(origin,key,"send",change).contains("\"result\":\"blocked\""));
        String changed=Wire.message(origin,key,"chat","{\"number\":1}");
        require(changed.contains("\"model\":\"demo-b\""));
        grant.reset(changed);
        require(grant.find());
        String compact="{\"number\":1,\"ticket\":\""+grant.group(1)+"\",\"id\":\""+UUID.randomUUID()+"\",\"op\":\"compact\"}";
        require(Wire.message(origin,key,"send",compact).contains("\"result\":\"started\""));
        require(Wire.message(origin,key,"send",compact).contains("\"result\":\"blocked\""));
        require(!Wire.message(origin,key,"chat","{\"number\":3}").contains("demo-b"));
        System.out.println("read");
        if("phone".equals(input.readLine())){
            require(Wire.disconnect(origin,key));
        }else{
            boolean revoked=false;
            try{Wire.exchange(origin,key,null);}catch(Wire.Closed closed){revoked=true;}
            require(revoked);
        }
        System.out.println("revoked");
        require("stopped".equals(input.readLine()));
        boolean closed=false;
        try{Wire.exchange(origin,restored,null);}catch(IOException e){closed=true;}
        require(closed);
        System.out.println("PASS");
    }
}
