package app.desklink.mobile;

import java.io.*;
import java.util.Base64;

public final class CheckScan {
    public static void main(String[] args)throws Exception{
        BufferedReader input=new BufferedReader(new InputStreamReader(System.in,"US-ASCII"));
        String wanted;
        int count=0,failed=0;
        while((wanted=input.readLine())!=null){
            byte[] frame=Base64.getDecoder().decode(input.readLine());
            String result=ScanDecoder.decode(frame,1280,720);
            if(!wanted.equals(result)){System.err.println("Missed frame "+count+" result="+(result!=null));failed++;count++;continue;}
            Wire.parse(result);
            count++;
        }
        if(failed!=0||count<8||ScanDecoder.decode(new byte[1280*720],1280,720)!=null)throw new AssertionError();
        System.out.println("PASS "+count+" camera frames, including screen QR and rotation, blank ignored");
    }
}
