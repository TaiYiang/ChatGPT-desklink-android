package app.desklink.mobile;

import java.io.*;
import java.util.concurrent.Callable;

public class CheckSources {
    static void require(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        Callable<String> down=()->{throw new IOException();};
        require(Release.discover(()->"0.12.0",down).mirror);
        require(!Release.discover(down,()->"0.12.0").mirror);
        require(Release.discover(()->"0.12.0",()->"0.11.0").mirror);
        require(!Release.discover(()->"0.11.0",()->"0.12.0").mirror);
        require(Release.discover(()->"0.12.0",()->{Thread.sleep(4000);return "0.12.0";}).mirror);
        try{Release.discover(down,down);throw new AssertionError();}catch(IOException expected){}
        System.out.println("PASS parallel check, stale and unavailable sources");
    }
}
