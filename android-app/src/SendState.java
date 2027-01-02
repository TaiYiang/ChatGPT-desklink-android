package app.desklink.mobile;

// UI state only. A local echo is never evidence that the desktop accepted a message.
final class SendState {
    enum Action {
        SEND("发送"), QUEUE("排队发送"), STOP("停止当前任务"), RUNNING("电脑正在运行"),
        SUBMITTING("发送中"), UPLOADING("正在上传"), QUEUED("已排队"),
        STOPPING("正在停止"), WAITING("等待电脑确认"), BUSY("正在同步");
        final String label;
        Action(String label){this.label=label;}
    }
    static Action action(boolean sending,boolean uploading,boolean fetching,boolean stopping,
                         String delivery,boolean running,boolean canStop,boolean hasInput){
        if(sending)return uploading?Action.UPLOADING:Action.SUBMITTING;
        if(stopping)return Action.STOPPING;
        if(fetching)return Action.BUSY;
        if("queued".equals(delivery))return Action.QUEUED;
        if("unconfirmed".equals(delivery))return Action.WAITING;
        if(running)return hasInput?Action.QUEUE:canStop?Action.STOP:Action.RUNNING;
        return Action.SEND;
    }
    static boolean enabled(Action a,boolean writable,boolean hasInput){
        return writable&&(a==Action.STOP||hasInput&&(a==Action.SEND||a==Action.QUEUE));
    }
    static long delay(boolean running,boolean pending,boolean lan){
        if(pending)return lan?300:650;
        if(running)return lan?550:1000;
        return 2000;
    }
    static boolean canRecall(String delivery,String deliveryId,String key,String localId){
        return "queued".equals(delivery)&&!deliveryId.isEmpty()&&!key.isEmpty()&&
            (localId==null||deliveryId.equals(localId));
    }
    static final class Echo {
        final String id,text,name;
        final int previousTotal;
        String state="sending";
        Echo(String id,String text,String name,int previousTotal){
            this.id=id;this.text=text;this.name=name;this.previousTotal=previousTotal;
        }
        boolean sync(String deliveryId,String receipt){
            if(!deliveryId.isEmpty()&&!id.equals(deliveryId))return false;
            if("recalled".equals(receipt))return id.equals(deliveryId);
            if("observed".equals(receipt)||"not-submitted".equals(receipt))
                return id.equals(deliveryId)||"queued".equals(state)&&"observed".equals(receipt);
            if("queued".equals(receipt)||"unconfirmed".equals(receipt))state=receipt;
            return false;
        }
        boolean matches(int index,String role,String value){
            if(index<previousTotal||!"user".equals(role))return false;
            if(name.isEmpty())return text.equals(value);
            String safe=name.replaceAll("[^\\p{L}\\p{N} _.-]","_");
            return value.startsWith("手机附件 · ")&&(value.contains("["+safe+"]")||value.startsWith("手机附件 · "+safe))&&(text.isEmpty()||value.endsWith("\n\n"+text));
        }
    }
}
