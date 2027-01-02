package app.desklink.mobile;
import static app.desklink.mobile.SendState.*;
import static app.desklink.mobile.SendState.Action.*;

public final class CheckSend {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        check(!enabled(SEND,true,false)&&enabled(SEND,true,true)&&!enabled(SEND,false,true));
        check(action(false,false,false,false,"",true,true,false)==STOP);
        check(action(false,false,false,false,"",true,false,false)==RUNNING);
        check(action(false,false,false,false,"",true,true,true)==QUEUE);
        check(action(false,false,false,false,"queued",true,true,true)==QUEUED);
        check(action(false,false,false,false,"unconfirmed",true,true,true)==WAITING);
        check(action(true,true,false,false,"",false,false,true)==UPLOADING);
        check(action(true,false,false,false,"",false,false,true)==SUBMITTING);
        check(action(false,false,false,true,"",true,true,false)==STOPPING);
        check(!enabled(RUNNING,true,false)&&!enabled(QUEUED,true,true)&&enabled(STOP,true,false));
        check(delay(false,true,false)<1000&&delay(true,false,true)<delay(false,false,true));
        Echo e=new Echo("m1","你好","",12);
        check(!e.matches(11,"user","你好")&&!e.matches(12,"assistant","你好")&&e.matches(12,"user","你好"));
        check(!e.sync("other","observed")&&!e.sync("m1","queued")&&e.sync("m1","observed"));
        Echo file=new Echo("m2","看图","a.jpg",3);
        check(!file.matches(3,"user","看图")&&file.matches(3,"user","手机附件 · a.jpg\n\n看图"));
        check(!file.sync("m2","unconfirmed")&&file.sync("m2","not-submitted"));
        check(canRecall("queued","m1","key","m1")&&canRecall("queued","m1","key",null));
        check(!canRecall("queued","m1","key","m2")&&!canRecall("queued","m1","","m1"));
        check(!canRecall("observed","m1","key","m1")&&!canRecall("unconfirmed","m1","key","m1"));
        check(!e.sync("other","recalled")&&e.sync("m1","recalled"));
        System.out.println("PASS recall ownership, visibility, receipt and legacy client");
        System.out.println("PASS send/stop/queue state, file-only, delayed receipt, user echo, sync cadence");
    }
}
