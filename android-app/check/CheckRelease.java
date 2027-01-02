package app.desklink.mobile;
import java.io.File;
import java.net.URL;
import java.io.IOException;
public class CheckRelease {
    public static void main(String[] args)throws Exception{
        if(Release.compare("0.6.0","0.5.2")<=0||Release.compare("0.10.0","0.9.0")<=0)throw new AssertionError();
        for(String url:new String[]{"http://github.com/x","https://github.com.evil.test/x","https://user@github.com/x"}){
            try{Release.open(new URL(url));throw new AssertionError();}catch(IOException expected){}
        }
        if(args.length>2&&"mirror".equals(args[2])){
            Release.downloadFrom(args[0],new File(args[1]),null,true);
            System.out.println("PASS Pages direct APK and checksum "+args[0]);return;
        }
        Release.Source source=Release.discover();
        String version=source.version;
        if(!args[0].equals(version))throw new AssertionError(version);
        Release.download(source,new File(args[1]),null);
        System.out.println("PASS Android release downloader "+version);
    }
}
