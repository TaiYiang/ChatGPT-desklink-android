package app.desklink.mobile;

import android.Manifest;
import android.content.res.Configuration;
import static app.desklink.mobile.Tone.*;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class Main extends Activity {
    private Appearance appearance;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final Set<Integer> folded=new HashSet<>();
    private Device device;
    private final Runnable update=()->request(null);
    private final Runnable expiry=()->{
        if(device!=null&&device.expired())forget(this.stored?"旧版连接已到期，请重新扫码。":"配对确认已超时，请重新扫码。");
    };
    private void scheduleExpiry(){
        handler.removeCallbacks(expiry);
        if(device!=null&&device.deadline>0)
            handler.postDelayed(expiry,Math.max(0,device.deadline-System.currentTimeMillis()));
    }
    private LinearLayout root,list,tabs,dock,frame,latestBar,navigation;
    private Button homeTab,chatTab,questionButton;
    private boolean homeSelected=true;
    private TextView syncInfo;
    private String questionKey="";
    private JSONObject prompt;
    private AlertDialog choiceDialog,reviewDialog;
    private void closeChoices(){
        if(choiceDialog!=null)choiceDialog.dismiss();
        if(reviewDialog!=null)reviewDialog.dismiss();
        choiceDialog=reviewDialog=null;questionKey="";prompt=null;
    }
    private void styleTabs(){
        boolean chat=screen.equals("chat");
        navigation.setVisibility(chat?View.GONE:View.VISIBLE);
        for(Button b:new Button[]{homeTab,chatTab}){
            boolean active=b==homeTab?homeSelected:!homeSelected;
            b.setBackground(surface(active?PRIMARY:CARD,14));
            appearance.ink(b,active?ON_PRIMARY:BODY);b.setSelected(active);
        }
    }
    private void switchTab(boolean home){
        if(screen.equals("disconnecting"))return;
        if(lastData==null||device==null||selected!=0){
            if(!home)Toast.makeText(this,"请先在首页连接电脑。",Toast.LENGTH_SHORT).show();
            return;
        }
        homeSelected=home;dashboard(lastData);
    }
    private void pairActions(LinearLayout parent){
        if(device==null){action(parent,"扫码连接",12,true,v->scan());return;}
        action(parent,"更换配对 · 扫描新二维码",12,true,v->appearance.alert()
            .setTitle("断开后重新扫码？")
            .setMessage("将移除原配对和未发送的草稿。电脑离线时，请在原电脑上另行停止分享。")
            .setNegativeButton("取消",null).setPositiveButton("断开并扫码",(d,i)->disconnect(true)).show());
    }
    boolean canInstallNow(){
        return foreground&&!isFinishing()&&!isDestroyed()&&selected==0&&!sending&&!fetching&&
            (screen.equals("home")||screen.equals("connection")||screen.equals("offline"))&&
            !hasDrafts();
    }
    static final String VERSION=BuildInfo.VERSION;
    private TextView updateInfo;
    private Button checkButton,saveButton;
    void showUpdate(String info,boolean ready,boolean busyNow){
        if(updateInfo==null||checkButton==null||saveButton==null||isDestroyed())return;
        updateInfo.setText(info);
        checkButton.setEnabled(!busyNow);
        checkButton.setText(ready?"继续安装":busyNow?"正在检查或下载…":"检查并安装更新");
        saveButton.setVisibility(ready?View.VISIBLE:View.GONE);
        saveButton.setEnabled(!busyNow);
    }
    private void themeCard(){
        LinearLayout box=card(root,16,CARD);
        text(box,"主题",17,INK,true,0);
        LinearLayout choices=row(box,10);
        Button[] buttons=new Button[Mode.values().length];
        Runnable highlight=()->{
            for(Mode mode:Mode.values()){
                Button b=buttons[mode.ordinal()];
                boolean selected=mode==appearance.mode();
                b.setSelected(selected);
                b.setBackground(surface(selected?PRIMARY:SECONDARY,12));
                appearance.ink(b,selected?ON_PRIMARY:INK);
            }
        };
        for(Mode mode:Mode.values()){
            Button b=action(choices,mode.label,0,false,v->{appearance.select(mode);highlight.run();});
            buttons[mode.ordinal()]=b;
            b.setTextSize(14);b.setMinHeight(dp(48));b.setPadding(dp(3),dp(6),dp(3),dp(6));
            flexible(b);
            LinearLayout.LayoutParams lp=(LinearLayout.LayoutParams)b.getLayoutParams();
            if(mode==Mode.SYSTEM)lp.weight=1.45f;
            else lp.leftMargin=dp(6);
        }
        highlight.run();
    }
    private void updateCard(){
        themeCard();
        handler.post(()->{Updates.resume(this);Updates.automatic(this);});
        LinearLayout box=card(root,16,CARD);
        LinearLayout h=row(box,0);
        flexible(text(h,"应用更新",17,INK,true,0));badge(h,VERSION,ACCENT,PALE);
        updateInfo=text(box,"",14,BODY,false,8);
        checkButton=action(box,"检查并安装更新",12,false,v->Updates.check(this,(Button)v));
        saveButton=action(box,"另存安装包",8,false,v->Updates.saveAs(this));
        Updates.render(this);
    }
    private void connectedHome(JSONObject state){
        if(!"connection".equals(screen)){
            page("connection","ChatGPT多端互联","已连接");
            pairActions(root);
            LinearLayout box=card(root,16,HERO);
            text(box,device.origin.startsWith("http:")?"局域网连接":"远程 HTTPS 连接",18,HERO_TEXT,true,0);
            syncInfo=text(box,"",14,HERO_SYNC,false,8);
            text(box,device.deadline==0?"保持连接，直到任一端断开":"旧版限时配对",13,HERO_BODY,false,5);
            action(box,"进入项目与会话  ›",14,false,v->switchTab(false));
            disconnectAction(root);updateCard();
        }
        int count=0,pending=0;
        for(int i=0;i<rows.length();i++){
            JSONObject item=rows.optJSONObject(i);
            if(item!=null&&!item.optBoolean("empty"))count++;
            if(item!=null&&item.optBoolean("needsAnswer"))pending++;
        }
        String capability=state.has("hostVersion")?"电脑端 "+state.optString("hostVersion")+
            (state.optBoolean("uploads")?"  ·  支持图片和文件":"  ·  只读"):"旧版电脑连接 · 请在会话中核对附件支持";
        syncInfo.setText(capability+"\n"+count+" 条会话  ·  "+pending+" 条待确认\n最近同步  "+clock(state.optLong("checked"),"HH:mm:ss"));
    }
    private TextView latestTime,latestTitle,latestOpen;
    private boolean controlsAvailable;
    private long noteUntil;
    private Button more,compactButton,modelButton;
    private String extraNote="";
    private int before,shownTotal;
    private Dialog viewer;
    private boolean fetching;
    private void resetDock(){
        closeChoices();
        if(viewer!=null){viewer.dismiss();viewer=null;}
        if(dock==null)return;
        if(dock.getVisibility()==View.VISIBLE){
            android.view.inputmethod.InputMethodManager ime=getSystemService(android.view.inputmethod.InputMethodManager.class);
            ime.hideSoftInputFromWindow(dock.getWindowToken(),0);
        }
        recallButton=null;recallKey=queuedId="";
        sendButton=null;addImage=addFile=attached=null;echoPanel=null;shownEcho=null;echoLabel=null;
        running=stopping=canSubmit=canUpload=false;turnKey=remoteDelivery=uploadStatus="";
        dock.removeAllViews();dock.setVisibility(View.GONE);
        latestBar.setVisibility(View.GONE);latestBar.setOnClickListener(null);
        controlsAvailable=false;modelButton=compactButton=null;noteUntil=0;
        extraNote="";fetching=false;shownTotal=before=0;
    }
    private ScrollView scroll;
    private TextView stamp;
    private JSONArray rows;
    private EditText search;
    private volatile int generation;
    private int filter;
    private boolean foreground,busy,stored,launched;
    private Runnable deferred;
    private TextView offlineHint;
    private Button recallButton;
    private String recallKey="",queuedId="";
    private String savedPair="";
    private int savedNumber;
    private boolean savedHome=true;
    // Only one send or control request can be in flight. Preserve its outcome
    // across the system picker, task switching and screen locking.
    private void deliverWhenVisible(int ver,Runnable delivery){
        handler.post(()->{
            if(generation!=ver||isDestroyed()||isFinishing())return;
            if(foreground)delivery.run();
            else deferred=delivery;
        });
    }
    private void renderRecall(){
        if(recallButton==null)return;
        SendState.Echo own=echoes.get(selected);
        boolean show=SendState.canRecall(remoteDelivery,queuedId,recallKey,own==null?null:own.id);
        recallButton.setVisibility(show?View.VISIBLE:View.GONE);
        recallButton.setEnabled(show&&foreground&&!sending&&!fetching);
    }
    private void recall(){
        if(!foreground||!stored||sending||fetching||device==null||selected<=0||!"chat".equals(screen)||
           recallButton==null||!recallButton.isEnabled())return;
        final String id=queuedId,key=recallKey;
        final int number=selected;
        if(id.isEmpty()||key.isEmpty()||!"queued".equals(remoteDelivery))return;
        recallKey="";renderRecall();
        extra("正在撤回排队消息…",(d,n,ver)->ask(d,n,"send",new JSONObject()
            .put("op","recall").put("id",id).put("recallKey",key)),obj->{
            JSONObject response=(JSONObject)obj;
            String result=response.optString("result");
            if("recalled".equals(result)&&id.equals(response.optString("deliveryId"))){
                SendState.Echo own=echoes.get(number);
                if(own!=null&&id.equals(own.id))echoes.remove(number);
                remoteDelivery="recalled";queuedId="";notice="";renderEcho();
                note("已撤回排队消息。");
            }else if("gone".equals(result)){
                remoteDelivery="unconfirmed";notice="";
                note("消息已离开队列，无法撤回。请查看原会话。");
            }else if("blocked".equals(result)||"unavailable".equals(result)){
                note("未能撤回，正在刷新排队状态。");
            }else note("撤回结果未确认，请核对电脑，避免重复发送。");
            fastUntil=SystemClock.elapsedRealtime()+5000;
        });
    }
    private Wire.Invitation incoming;
    private byte[] pairingKey;
    private void clearPairingKey(){
        if(pairingKey!=null)Arrays.fill(pairingKey,(byte)0);
        pairingKey=null;
    }
    private String screen="";
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private GradientDrawable surface(Tone color,int rounding){
        return appearance.surface(color,dp(rounding));
    }
    private <T extends View>T put(LinearLayout p,T v,int margin){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
        lp.topMargin=dp(margin);p.addView(v,lp);return v;
    }
    private LinearLayout row(LinearLayout p,int margin){
        LinearLayout r=new LinearLayout(this);r.setGravity(Gravity.CENTER_VERTICAL);return put(p,r,margin);
    }
    private LinearLayout card(LinearLayout p,int margin,Tone color){
        LinearLayout c=new LinearLayout(this);c.setOrientation(LinearLayout.VERTICAL);
        c.setBackground(surface(color,20));c.setPadding(dp(17),dp(15),dp(17),dp(15));return put(p,c,margin);
    }
    private TextView text(LinearLayout p,String title,int size,Tone color,boolean bold,int margin){
        TextView t=new TextView(this);t.setText(title);appearance.ink(t,color);t.setTextSize(size);
        t.setLineSpacing(dp(3),1);t.setTypeface(Typeface.create("sans-serif",bold?Typeface.BOLD:Typeface.NORMAL));
        return put(p,t,margin);
    }
    private void flexible(View v){
        LinearLayout.LayoutParams lp=(LinearLayout.LayoutParams)v.getLayoutParams();lp.width=0;lp.weight=1;v.setLayoutParams(lp);
    }
    private TextView badge(LinearLayout p,String label,Tone ink,Tone bg){
        TextView t=text(p,label,12,ink,true,0);t.setPadding(dp(10),dp(5),dp(10),dp(5));
        t.setBackground(surface(bg,11));t.setLayoutParams(new LinearLayout.LayoutParams(-2,-2));return t;
    }
    private Button action(LinearLayout p,String name,int top,boolean primary,View.OnClickListener fn){
        Button b=new Button(this);b.setAllCaps(false);b.setText(name);appearance.ink(b,primary?ON_PRIMARY:INK);
        b.setTextSize(16);b.setMinWidth(0);b.setMinimumWidth(0);b.setMinHeight(dp(50));b.setPadding(dp(6),dp(9),dp(6),dp(9));
        b.setBackground(surface(primary?PRIMARY:SECONDARY,14));b.setOnClickListener(fn);return put(p,b,top);
    }
    private void page(String id,String title,String label){
        resetDock();screen=id;styleTabs();root.removeAllViews();scroll.scrollTo(0,0);
        LinearLayout head=row(root,6);
        flexible(text(head,title,title.equals("ChatGPT多端互联")?21:26,INK,true,0));badge(head,label,ACCENT,PALE);
    }
    private int selected;
    private String revision="",mode="status",grant="",shownMessages="",notice="";
    private TextView chatTitle,chatMeta,receipt;
    private EditText composer;
    private SendButton sendButton;
    private boolean running,stopping,canSubmit;
    private String turnKey="",remoteDelivery="";
    private final Map<Integer,SendState.Echo> echoes=new HashMap<>();
    private LinearLayout echoPanel;
    private TextView echoLabel;
    private SendState.Echo shownEcho;
    private long fastUntil,refreshDirectoryAt;
    private String uploadStatus="";
    private void updateButton(){
        if(composer==null||sendButton==null||!"chat".equals(screen))return;
        boolean hasInput=composer.getText().toString().trim().length()>0||attachments.containsKey(selected);
        SendState.Action action=SendState.action(sending,uploading,fetching,stopping,remoteDelivery,running,!turnKey.isEmpty(),hasInput);
        boolean enabled=canSubmit&&!grant.isEmpty()&&(!attachments.containsKey(selected)||canUpload);
        sendButton.show(action,SendState.enabled(action,enabled,hasInput));
    }
    private void renderEcho(){
        if(!"chat".equals(screen)||echoPanel==null)return;
        SendState.Echo echo=echoes.get(selected);
        echoPanel.setVisibility(echo==null?View.GONE:View.VISIBLE);
        if(echo!=shownEcho){
            shownEcho=echo;echoPanel.removeAllViews();
            if(echo!=null){
                echoLabel=text(echoPanel,"",12,ACCENT,true,0);
                if(!echo.name.isEmpty())text(echoPanel,"附件 · "+echo.name,14,BODY,true,6);
                if(!echo.text.isEmpty())text(echoPanel,echo.text,16,INK,false,6);
            }
        }
        if(echo!=null){
            String label="queued".equals(echo.state)?"已排队":"unconfirmed".equals(echo.state)?"待核对":
                uploadStatus.isEmpty()?"发送中…":uploadStatus;
            echoLabel.setText("你  ·  "+label);
        }
    }
    private void syncEcho(JSONObject detail){
        SendState.Echo echo=echoes.get(selected);
        if(echo==null)return;
        String receiptId=detail.optString("deliveryId");
        boolean resolved=echo.sync(receiptId,detail.optString("delivery"));
        JSONArray changed=detail.optJSONArray("messages");
        for(int i=0;!resolved&&receiptId.isEmpty()&&changed!=null&&i<changed.length();i++){
            JSONObject row=changed.optJSONObject(i);
            if(row!=null)resolved=echo.matches(detail.optInt("before")+i,row.optString("role"),row.optString("text"));
        }
        if(resolved)echoes.remove(selected);
    }
    private void primaryAction(View source){
        if(source!=sendButton||!source.isEnabled()||!foreground||sending||fetching||composer==null||stopping)return;
        if(!running||composer.getText().toString().trim().length()>0||attachments.containsKey(selected)){
            sendMessage(source);return;
        }
        if(turnKey.isEmpty()||grant.isEmpty())return;
        final int n=selected;final String key=turnKey;
        appearance.alert().setTitle("停止电脑上的当前任务？").setMessage(chatTitle.getText())
            .setNegativeButton("取消",null).setPositiveButton("停止任务",(dialog,i)->{
                if(n!=selected||!key.equals(turnKey)||!foreground||!running||grant.isEmpty()||sending||fetching||stopping)return;
                final String auth=grant;
                turnKey="";grant="";stopping=true;updateButton();
                extra("正在请求停止…",(d,num,ver)->ask(d,num,"send",new JSONObject().put("op","interrupt")
                    .put("turnKey",key).put("ticket",auth).put("id",UUID.randomUUID().toString())),obj->{
                    String result=((JSONObject)obj).optString("result");
                    fastUntil=SystemClock.elapsedRealtime()+5000;
                    if("stopping".equals(result))receipt.setText("已请求停止，等待电脑确认。");
                    else if("unconfirmed".equals(result))note("停止结果待确认，请核对电脑。");
                    else note("任务已变化或暂时不能停止，请核对电脑。");
                });
            }).show();
    }
    private LinearLayout messages;
    private final Map<Integer,String> drafts=new HashMap<>();
    private boolean sending;
    private volatile boolean uploading;
    private void remember(){
        if(selected>0&&composer!=null)drafts.put(selected,composer.getText().toString());
        composer=null;
    }
    private void leaveChat(){
        if(!sending)remember();else composer=null;
        sending=false;generation++;busy=false;selected=0;grant="";notice="";
        handler.removeCallbacks(update);
        if(lastData!=null)dashboard(lastData);
        request(null);
    }
    private JSONObject lastData;
    private String delivery(String state){
        switch(state){
            case "queued":return "已排队 · 等待电脑处理";
            case "recalled":return "已撤回排队消息";
            case "observed":return "已发出 · 电脑会话已显示";
            case "not-submitted":return "未提交，请检查电脑上的 Codex 和授权。";
            case "unconfirmed":return "结果未确认，请先查看电脑，避免重复发送。";
            default:return "";
        }
    }
    private void openChat(JSONObject item){
        if(selected>0||"status".equals(mode)||Directory.find(rows,item.optInt("number"))==null)return;
        selected=item.optInt("number");revision="";generation++;busy=false;notice="";grant="";
        handler.removeCallbacks(update);
        waiting("正在读取会话","只读取电脑上授权的会话。",null);
        request(null);
    }
    private void conversation(JSONObject state,JSONObject detail){
        lastData=state;
        JSONObject item=Directory.find(state.optJSONArray("rows"),selected);
        if(item==null||detail.optBoolean("removed")||detail.optInt("number")!=selected){
            drafts.remove(selected);attachments.remove(selected);echoes.remove(selected);composer=null;grant="";revision="";notice="";selected=0;shownMessages="";
            dashboard(state);
            Toast.makeText(this,"这条会话已移出列表或暂时不可用。",Toast.LENGTH_LONG).show();
            return;
        }
        boolean writable="write".equals(mode);
        if(!screen.equals("chat")){
            page("chat","会话",writable?"可续聊":"只读");
            action(root,"‹  返回项目列表",10,false,v->{if(!sending)leaveChat();});
            chatTitle=text(root,"",18,INK,true,16);
            chatMeta=text(root,"",13,BODY,false,4);
            questionButton=action(dock,"查看待确认问题",0,true,v->showChoices());
            questionButton.setVisibility(View.GONE);
            LinearLayout tools=row(dock,4);
            addImage=action(tools,"图片",0,false,v->pickFile(v,true));
            addFile=action(tools,"文件",0,false,v->pickFile(v,false));
            addImage.setContentDescription("从相册选择图片");
            addFile.setContentDescription("选择文件、文档或文本");
            modelButton=action(tools,"切换模型",0,false,v->control("options",null));
            compactButton=action(tools,"压缩",0,false,v->confirmControl("compact",null,"压缩上下文"));
            compactButton.setContentDescription("压缩上下文");
            for(Button button:new Button[]{addImage,addFile,modelButton,compactButton}){
                flexible(button);
                LinearLayout.LayoutParams p=(LinearLayout.LayoutParams)button.getLayoutParams();
                if(button!=addImage)p.leftMargin=dp(5);
                if(button==modelButton)p.weight=1.55f;
                button.setTextSize(14);button.setSingleLine(true);
                button.setAutoSizeTextTypeUniformWithConfiguration(10,14,1,android.util.TypedValue.COMPLEX_UNIT_SP);
                button.setMinHeight(dp(44));button.setMinimumHeight(dp(44));
                button.setPadding(dp(4),dp(5),dp(4),dp(5));
            }
            more=action(root,"加载更早消息",10,false,v->history());
            more.setVisibility(View.GONE);
            messages=new LinearLayout(this);messages.setOrientation(LinearLayout.VERTICAL);put(root,messages,5);
            echoPanel=card(root,10,PALE);echoPanel.setVisibility(View.GONE);
            dock.setVisibility(View.VISIBLE);
            recallButton=action(dock,"撤回排队消息",4,false,v->recall());
            recallButton.setTextSize(14);recallButton.setMinHeight(dp(44));
            recallButton.setVisibility(View.GONE);
            receipt=text(dock,"",12,BLUE,false,4);receipt.setMaxLines(2);
            receipt.setEllipsize(TextUtils.TruncateAt.END);
            if(writable){
                composer=new EditText(this);appearance.ink(composer,INK);composer.setTextSize(16);
                composer.setHint("继续这条会话…");
                composer.setBackground(surface(CARD,14));composer.setPadding(dp(14),dp(10),dp(14),dp(10));
                composer.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
                composer.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
                composer.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
                composer.setFilters(new InputFilter[]{new InputFilter.LengthFilter(2000)});
                composer.setSaveEnabled(false);composer.setMinLines(1);composer.setMaxLines(4);
                composer.setGravity(Gravity.TOP|Gravity.START);composer.setMinHeight(dp(48));
                composer.setVerticalScrollBarEnabled(true);
                composer.setImeOptions(composer.getImeOptions()|android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI);
                attached=action(dock,"",2,false,v->{if(!sending){attachments.remove(selected);showFile();}});
                attached.setSingleLine(true);attached.setEllipsize(TextUtils.TruncateAt.MIDDLE);
                attached.setTextSize(13);attached.setMinHeight(dp(36));attached.setMinimumHeight(dp(36));attached.setPadding(dp(4),0,dp(4),0);
                attached.setLayoutParams(new LinearLayout.LayoutParams(-1,dp(36)));showFile();
                LinearLayout bar=row(dock,6);
                composer.setText(drafts.get(selected));composer.setSelection(composer.length());
                flexible(put(bar,composer,0));
                sendButton=new SendButton(this);appearance.ink(sendButton,PRIMARY);
                LinearLayout.LayoutParams sp=new LinearLayout.LayoutParams(dp(48),dp(48));sp.leftMargin=dp(8);
                bar.addView(sendButton,sp);sendButton.setOnClickListener(this::primaryAction);
                composer.addTextChangedListener(new TextWatcher(){
                    public void beforeTextChanged(CharSequence s,int i,int c,int a){}
                    public void onTextChanged(CharSequence s,int i,int a,int c){updateButton();}
                    public void afterTextChanged(Editable s){}
                });
            }
            shownMessages="";
        }
        chatTitle.setText(item.optString("project")+"  /  "+item.optString("title"));
        chatMeta.setText(showEvent(detail.optString("event"))+"  ·  "+detail.optString("model","桌面模型")+"  ·  "+clock(System.currentTimeMillis(),"HH:mm:ss"));
        grant=detail.optString("ticket","");
        syncQuestion(detail.optJSONObject("question"));
        boolean atBottom=shownMessages.isEmpty()||root.getHeight()-scroll.getHeight()-scroll.getScrollY()<dp(100);
        remoteDelivery=detail.optString("delivery","");
        queuedId=detail.optString("deliveryId");
        recallKey=writable?detail.optString("recallKey"):"";
        syncEcho(detail);renderEcho();renderRecall();
        String status=delivery(remoteDelivery);
        boolean enabled=detail.optBoolean("enabled")&&!grant.isEmpty();
        SendState.Echo local=echoes.get(selected);
        if(local!=null&&"unconfirmed".equals(local.state)&&!local.id.equals(detail.optString("deliveryId"))){
            status=delivery("unconfirmed");notice=status;
        }else if(!status.isEmpty()&&!notice.equals(delivery("not-submitted")))notice="";
        if("observed".equals(remoteDelivery)&&!echoes.containsKey(selected)&&!stopping)fastUntil=0;
        String event=detail.optString("event");
        running="recent".equals(event)||"started".equals(event);
        turnKey=detail.optString("turnKey","");
        stopping=detail.optBoolean("stopping");
        canSubmit=enabled;
        canUpload=writable&&detail.optBoolean("uploads")&&device.secret.persistent();
        for(Button b:new Button[]{addImage,addFile}){
            b.setEnabled(!sending&&!fetching);b.setAlpha(canUpload?1f:0.7f);
        }
        String restriction=!writable?"当前配对只允许查看，需在新版电脑面板重新配对。":
            !detail.optBoolean("controls")?"电脑端未提供模型和压缩操作。":
            running?"这条会话尚未结束，空闲后可切换模型和压缩。":
            !enabled?"桌面暂时无法操作，请检查会话和连接。":"";
        setControls(restriction.isEmpty()&&!sending&&!fetching);
        String model=detail.optString("model","");
        String normal=model.isEmpty()?"操作会在电脑上执行，可能消耗额度。":"当前模型 · "+model;
        boolean hasNote=SystemClock.elapsedRealtime()<noteUntil&&!extraNote.isEmpty();
        boolean awaiting="queued".equals(remoteDelivery)||"unconfirmed".equals(remoteDelivery)||"recalled".equals(remoteDelivery);
        receipt.setText(hasNote?extraNote:!notice.isEmpty()?notice:awaiting?status:
            stopping?"正在等待电脑停止任务…":!writable?restriction:!canUpload?"旧连接不支持附件，点「图片」或「文件」查看解决方法。":
            running?prompt!=null?"电脑正在等待确认。":!turnKey.isEmpty()?"运行中 · 方块可停止，输入后可排队发送":"会话未结束 · 输入后可排队发送":
            !restriction.isEmpty()?restriction:!status.isEmpty()?status:normal);
        if(writable)updateButton();
        revision=detail.optString("revision","");
        JSONArray data=detail.optJSONArray("messages");
        if(data==null||(!revision.isEmpty()&&shownMessages.equals(revision)))return;
        boolean bottom=atBottom;
        int offset=detail.optInt("before"),total=detail.optInt("total",data.length());
        boolean append=shownTotal>0&&!shownMessages.isEmpty()&&offset<=shownTotal&&total>shownTotal&&total-offset==data.length();
        if(!append){messages.removeAllViews();before=offset;}
        if(data.length()==0)text(messages,"暂无可显示的记录。",14,BODY,false,15);
        for(int i=append?shownTotal-offset:0;i<data.length();i++)bubble(messages,data.optJSONObject(i));
        shownMessages=revision;shownTotal=total;showMore();
        if(bottom)scroll.post(()->{if(screen.equals("chat"))scroll.scrollTo(0,root.getHeight());});
    }
    private void syncQuestion(JSONObject next){
        String key=next==null?"":next.optString("key");
        if(!questionKey.equals(key)||next!=null&&next.optBoolean("locked"))closeChoices();
        questionKey=key;prompt=next;
        JSONArray items=next==null?null:next.optJSONArray("items");
        boolean show=items!=null&&items.length()>0;
        questionButton.setVisibility(show?View.VISIBLE:View.GONE);
        if(show){
            questionButton.setText(next.optBoolean("locked")?"已提交，等待电脑同步":"待确认  ·  "+items.length()+" 个问题   ›");
            questionButton.setEnabled(!sending&&!fetching&&!next.optBoolean("locked"));
        }
    }
    private void showChoices(){
        if(prompt==null||selected==0||sending||fetching)return;
        final String key=questionKey;final int number=selected;
        JSONArray items=prompt.optJSONArray("items");
        boolean allowed=prompt.optBoolean("available")&&!grant.isEmpty();
        AlertDialog.Builder builder=appearance.alert();
        Context dialogContext=builder.getContext();
        ScrollView view=new ScrollView(dialogContext);
        LinearLayout panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(20),dp(4),dp(20),dp(12));view.addView(panel);
        List<RadioGroup> groups=new ArrayList<>();
        for(int i=0;i<items.length();i++){
            JSONObject q=items.optJSONObject(i);
            if(q==null||q.optJSONArray("options")==null)return;
            TextView question=put(panel,new TextView(dialogContext),12);
            question.setText((i+1)+"  "+q.optString("title"));question.setTextSize(16);question.setTypeface(Typeface.DEFAULT_BOLD);
            RadioGroup group=put(panel,new RadioGroup(this),8);groups.add(group);
            JSONArray options=q.optJSONArray("options");
            for(int j=0;j<options.length();j++){
                RadioButton option=new RadioButton(dialogContext);
                option.setId(View.generateViewId());option.setText(options.optString(j));
                option.setTextSize(15);option.setMinHeight(dp(48));option.setEnabled(allowed);group.addView(option);
            }
        }
        if(!allowed)put(panel,new TextView(dialogContext),14).setText("当前无法远程提交，请在电脑端选择。");
        builder.setTitle("电脑正在等待确认").setView(view).setNegativeButton("关闭",null);
        if(allowed)builder.setPositiveButton("核对选择",null);
        choiceDialog=builder.show();
        if(!allowed)return;
        choiceDialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            JSONArray choices=new JSONArray();StringBuilder review=new StringBuilder(chatTitle.getText());
            for(int i=0;i<groups.size();i++){
                RadioGroup group=groups.get(i);
                RadioButton checked=group.findViewById(group.getCheckedRadioButtonId());
                if(checked==null){Toast.makeText(this,"请回答第 "+(i+1)+" 个问题。",Toast.LENGTH_SHORT).show();return;}
                choices.put(group.indexOfChild(checked));
                review.append("\n\n").append(items.optJSONObject(i).optString("title")).append("\n→ ").append(checked.getText());
            }
            reviewDialog=appearance.alert().setTitle("向电脑提交这些选择？").setMessage(review)
                .setNegativeButton("返回",null).setPositiveButton("提交选择",(dialog,index)->{
                    if(selected!=number||!key.equals(questionKey)||grant.isEmpty()||prompt==null||prompt.optBoolean("locked")||!foreground||sending||fetching)return;
                    choiceDialog.dismiss();questionButton.setEnabled(false);
                    final String ticket=grant;
                    extra("正在核对桌面问题…",(d,n,version)->ask(d,n,"send",new JSONObject()
                        .put("op","answer").put("ticket",ticket).put("question",key).put("choices",choices).put("id",UUID.randomUUID().toString())),obj->{
                            switch(((JSONObject)obj).optString("result")){
                                case "submitted":note("已提交选择，等待电脑回执。");break;
                                case "unconfirmed":note("结果未确认，请先查看电脑，避免重复提交。");break;
                                case "blocked":note("原问题或授权已变化，请刷新后核对。");break;
                                default:note("未找到匹配的选择面板，请在电脑上完成确认。");
                            }
                        });
                }).show();
        });
    }
    private void showMore(){
        more.setVisibility(before>0?View.VISIBLE:View.GONE);
        more.setText("加载更早消息  ·  还有 "+before+" 段");
    }
    private void bubble(LinearLayout parent,JSONObject m){
        if(m==null)return;
        boolean user="user".equals(m.optString("role")),progress="progress".equals(m.optString("role"));
        LinearLayout box=card(parent,10,user?PALE:CARD);
        String time=m.optLong("at")>0?"   "+clock(m.optLong("at"),"MM-dd HH:mm"):"";
        text(box,(user?"你":progress?"Codex · 进度":"Codex")+time,12,user?ACCENT:BLUE,true,0);
        String value=m.optString("text");
        if(!value.isEmpty()){
            TextView body=text(box,"",progress?14:16,progress?BODY:INK,false,6);
            SpannableString span=new SpannableString(value);
            java.util.regex.Matcher match=java.util.regex.Pattern.compile("https?://[^\\s<>\\[\\]（）。，、！？”’\\)]+",java.util.regex.Pattern.CASE_INSENSITIVE).matcher(value);
            while(match.find()){
                final String url=match.group();
                span.setSpan(new android.text.style.ClickableSpan(){public void onClick(View v){openWeb(url);}},match.start(),match.end(),Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            body.setText(span);body.setTextIsSelectable(true);body.setLinksClickable(true);
            body.setMovementMethod(android.text.method.LinkMovementMethod.getInstance());
        }
        JSONArray refs=m.optJSONArray("links");
        if(refs==null)return;
        for(int i=0;i<refs.length();i++){
            final JSONObject ref=refs.optJSONObject(i);
            if(ref==null)continue;
            String kind=ref.optString("kind");
            boolean web="web".equals(kind);
            String title=web?"打开网页":kind.equals("image")?"查看图片":kind.equals("pdf")?"查看 PDF":"查看文件";
            Button b=action(box,title+"  ·  "+ref.optString("name"),8,false,v->{
                if(web)openWeb(ref.optString("url"));else asset(ref);
            });
            b.setTextSize(14);b.setMaxLines(2);b.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        }
    }
    private void openWeb(String value){
        try{
            java.net.URI u=new java.net.URI(value);
            if(u.getHost()==null||u.getUserInfo()!=null||!("https".equalsIgnoreCase(u.getScheme())||"http".equalsIgnoreCase(u.getScheme())))throw new Exception();
            appearance.alert().setTitle("在浏览器打开 "+u.getHost()+"？").setMessage(value)
                .setNegativeButton("取消",null).setPositiveButton("打开",(d,i)->{
                    try{startActivity(new Intent(Intent.ACTION_VIEW,android.net.Uri.parse(value)).addCategory(Intent.CATEGORY_BROWSABLE));}
                    catch(Exception ignored){Toast.makeText(this,"未找到可用浏览器",Toast.LENGTH_SHORT).show();}
                }).show();
        }catch(Exception e){Toast.makeText(this,"无效的网页地址",Toast.LENGTH_SHORT).show();}
    }
    private void setControls(boolean allowed){
        controlsAvailable=allowed;
        for(Button b:new Button[]{modelButton,compactButton}){
            b.setEnabled(allowed);b.setAlpha(allowed?1f:0.58f);
        }
    }
    private void note(String msg){
        extraNote=msg;noteUntil=SystemClock.elapsedRealtime()+10000;receipt.setText(msg);
        Toast.makeText(this,msg,Toast.LENGTH_SHORT).show();
    }
    private interface Job {Object run(Device d,int n,int ver)throws Exception;}
    private interface Done {void accept(Object obj)throws Exception;}
    private void extra(String label,Job job,Done done){
        if(fetching||sending||device==null||!foreground||selected<=0)return;
        final int ver=++generation,n=selected;final Device d=device;
        handler.removeCallbacks(update);busy=fetching=true;setControls(false);
        updateButton();
        renderRecall();more.setEnabled(false);receipt.setText(label);
        worker.execute(()->{
            Object answer=null;
            try{answer=job.run(d,n,ver);}catch(Wire.Closed closed){answer=closed;}catch(Exception ignored){}
            final Object result=answer;
            deliverWhenVisible(ver,()->{
                if(d!=device||n!=selected)return;
                if(result instanceof Wire.Closed){forget("电脑已停止分享。重新连接请扫码。");return;}
                busy=fetching=false;more.setEnabled(true);
                try{
                    if(result==null||d.expired())throw new Exception();
                    done.accept(result);
                }catch(Exception e){note("请求未确认，请查看电脑或检查连接。");}
                request(null);
            });
        });
    }
    private static JSONObject ask(Device d,int n,String path,JSONObject body)throws Exception{
        JSONObject reply=new JSONObject(Wire.message(d.origin,d.secret,path,body.put("number",n).toString()));
        if(reply.optInt("number")!=n||reply.optBoolean("removed"))throw new Exception();
        return reply;
    }
    private void history(){
        final int target=before;
        if(target<1)return;
        extra("正在加载历史…",(d,n,v)->ask(d,n,"chat",new JSONObject().put("op","history").put("before",target)),obj->{
            JSONObject result=(JSONObject)obj;
            JSONArray data=result.getJSONArray("messages");
            int from=result.getInt("before");
            if(from<0||from+data.length()!=target||data.length()==0)throw new Exception();
            LinearLayout older=new LinearLayout(this);older.setOrientation(LinearLayout.VERTICAL);
            for(int i=0;i<data.length();i++)bubble(older,data.optJSONObject(i));
            messages.addView(older,0,new LinearLayout.LayoutParams(-1,-2));
            before=from;showMore();
            scroll.post(()->{if(screen.equals("chat"))scroll.scrollTo(0,Math.max(0,messages.getTop()-dp(60)));});
        });
    }
    private void asset(JSONObject ref){
        final String key=ref.optString("key");
        extra("正在读取附件…",(d,n,ver)->{
            java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream();
            int size=-1;
            do{
                if(ver!=generation||d.expired())throw new Exception();
                JSONObject r=ask(d,n,"chat",new JSONObject().put("op","asset").put("key",key).put("offset",out.size()));
                if(r.optBoolean("unavailable"))return "附件不在允许范围、已变化或超过 12 MB。";
                if(size<0)size=r.getInt("size");
                if(size<=0||size>12582912||r.getInt("size")!=size||r.getInt("offset")!=out.size()||!key.equals(r.getString("key")))throw new Exception();
                byte[] piece=java.util.Base64.getDecoder().decode(r.getString("data"));
                if(piece.length==0||out.size()+piece.length>size)throw new Exception();
                out.write(piece);
                final int percent=100*out.size()/size;
                handler.post(()->{if(generation==ver&&fetching)receipt.setText("正在读取附件  "+percent+"%");});
            }while(out.size()<size);
            return out.toByteArray();
        },obj->{
            if(obj instanceof String){note((String)obj);return;}
            viewer=Preview.show(this,appearance,ref.getString("kind"),ref.getString("name"),(byte[])obj);
        });
    }
    private void confirmControl(String op,String model,String label){
        final int n=selected;
        appearance.alert().setTitle(label+"？").setMessage(chatTitle.getText()+"\n\n"+(op.equals("compact")?"会将历史压缩为摘要，可能消耗模型额度。":"将影响电脑上这条会话的后续回复和费用。"))
            .setNegativeButton("取消",null).setPositiveButton("确定",(d,i)->{if(selected==n)control(op,model);}).show();
    }
    private void control(String op,String model){
        if(!controlsAvailable||grant.isEmpty()||device==null||sending||fetching||!foreground||!screen.equals("chat")){
            if(screen.equals("chat"))note("当前会话暂时不能操作，请等桌面空闲后重试。");
            return;
        }
        final String auth=grant;
        extra(op.equals("options")?"正在电脑上打开并核对会话…":"正在核对电脑会话…",(d,n,v)->ask(d,n,"send",new JSONObject().put("op",op).put("model",model)
            .put("ticket",auth).put("id",UUID.randomUUID().toString())),obj->{
            JSONObject r=(JSONObject)obj;
            switch(r.optString("result")){
                case "ready":
                    JSONArray models=r.getJSONArray("models");
                    if(models.length()==0){note("桌面未提供可选模型。");break;}
                    String[] labels=new String[models.length()];
                    for(int j=0;j<labels.length;j++)labels[j]=models.getJSONObject(j).getString("name");
                    final int n=selected;
                    String active=r.optString("model","桌面默认");
                    note("当前模型 · "+active);
                    appearance.alert().setTitle("当前模型 · "+active).setItems(labels,(d,j)->{
                        if(selected==n)confirmControl("model",models.optJSONObject(j).optString("id"),"切换到 "+labels[j]);
                    }).setNegativeButton("取消",null).show();break;
                case "changed":note("已切换模型 · "+r.optString("model"));break;
                case "started":note("桌面已收到压缩请求，请等待完成。");break;
                case "unconfirmed":note("未确认结果，请先核对桌面，避免重复操作。");break;
                case "not-idle":note("这条会话正在执行任务或尚未空闲，请稍后重试。");break;
                case "loading":note("电脑仍在加载这条会话，尚未切换模型。稍后再试。");break;
                case "unavailable":note("无法核对桌面会话或操作菜单，请检查与电脑的连接。");break;
                case "blocked":note("会话或授权已变化，或标题重复。请刷新会话后再试。");break;
                default:note("尚未确认结果，请先查看会话状态。");
            }
        });
    }
    boolean hasDrafts(){return !attachments.isEmpty()||drafts.values().stream().anyMatch(s->!s.isEmpty());}
    private final Map<Integer,Outgoing> attachments=new HashMap<>();
    private int picking;
    private Device pickingDevice;
    private Button addImage,addFile,attached;
    private boolean canUpload;
    private void showFile(){
        if(attached==null||!screen.equals("chat"))return;
        Outgoing file=attachments.get(selected);
        attached.setVisibility(file==null?View.GONE:View.VISIBLE);
        updateButton();
        if(file!=null)attached.setText("移除  ×   "+file.name+(file.size>0?"  ·  "+((file.size+1023)/1024)+" KB":""));
    }
    private void pickFile(View source,boolean image){
        if(source!=(image?addImage:addFile)||!foreground||sending||fetching||device==null||selected<=0)return;
        if(!canUpload){
            appearance.alert().setTitle("当前配对不支持附件")
                .setMessage("请保存手机草稿，在电脑停止旧连接，打开「ChatGPT多端互联」0.8.0 或更新版生成配对码，再到手机「连接」页重新扫码。")
                .setPositiveButton("知道了",null).show();return;
        }
        Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(image?"image/*":"*/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if(image)intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png","image/gif","image/webp"});
        picking=selected;pickingDevice=device;
        try{startActivityForResult(intent,6);}
        catch(ActivityNotFoundException e){
            try{startActivityForResult(intent.setAction(Intent.ACTION_GET_CONTENT),6);}
            catch(Exception failure){picking=0;pickingDevice=null;note("手机没有可用的文件选择器。");}
        }catch(Exception e){picking=0;pickingDevice=null;note("无法打开选择器，请检查手机权限。");}
    }
    private void picked(int result,Intent data){
        final int n=picking;final Device d=pickingDevice;
        picking=0;pickingDevice=null;
        if(result!=RESULT_OK||data==null||n<=0||n!=selected||d==null||d!=device)return;
        try{attachments.put(n,new Outgoing(getContentResolver(),data.getData()));}
        catch(Exception e){
            String msg="size".equals(e.getMessage())?"请选择非空文件，最大 12 MiB。":
                "format".equals(e.getMessage())?"支持 JPG、PNG、GIF、WebP、PDF、Office 文档和常用文本。":"无法访问文件，请重新选择。";
            Toast.makeText(this,msg,Toast.LENGTH_LONG).show();
        }
        showFile();
    }
    private void sendMessage(View source){
        if(source!=sendButton||!source.isEnabled()||!foreground||!"chat".equals(screen)||selected<=0||
           !"write".equals(mode)||sending||fetching||composer==null||grant.isEmpty()||device==null)return;
        final String value=composer.getText().toString().trim();
        final Outgoing file=attachments.get(selected);
        if(file!=null&&!canUpload){note("接收附件需要电脑端 0.6.0 或更高版本。");return;}
        if(value.isEmpty()&&file==null){composer.setError("请输入消息或选择附件");return;}
        final String nonce=grant; grant="";
        final Device d=device;final int n=selected,ticket=++generation;
        handler.removeCallbacks(update);busy=sending=true;setControls(false);
        final String id=UUID.randomUUID().toString();
        final SendState.Echo echo=new SendState.Echo(id,value,file==null?"":file.name,shownTotal);
        echoes.put(n,echo);
        composer.setEnabled(false);attached.setEnabled(false);addFile.setEnabled(false);addImage.setEnabled(false);
        extraNote=notice="";noteUntil=0;remoteDelivery="";turnKey="";
        receipt.setText(file==null?"正在提交…":"正在读取附件…");
        drafts.remove(n);attachments.remove(n);
        recallKey=queuedId="";renderRecall();uploading=file!=null;
        uploadStatus=file==null?"":"正在读取附件…";
        composer.setText("");showFile();updateButton();renderEcho();
        scroll.post(()->{if(ticket==generation&&selected==n)scroll.scrollTo(0,root.getHeight());});
        worker.execute(()->{
            String outcome="not-submitted",withdraw="";
            try{
                JSONObject body=new JSONObject().put("number",n).put("text",value).put("ticket",nonce).put("id",id);
                if(file!=null)body.put("attachment",file.upload(getContentResolver(),d,n,nonce,id,pct->{
                    if(ticket!=generation||d.expired())return false;
                    if(pct>=0)handler.post(()->{if(ticket==generation&&sending){
                        uploadStatus=pct==100?"正在提交…":"上传附件  "+pct+"%";
                        receipt.setText(uploadStatus);renderEcho();updateButton();
                    }});
                    return true;
                }));
                if(ticket!=generation||d.expired())throw new java.io.IOException();
                uploading=false;
                if(ticket!=generation)throw new java.io.IOException();
                outcome="unconfirmed";
                JSONObject response=new JSONObject(Wire.message(d.origin,d.secret,"send",body.toString()));
                if(response.optInt("number")==n||response.optBoolean("removed")){
                    outcome=response.optString("receipt","unconfirmed");
                    if(response.optInt("number")==n&&id.equals(response.optString("deliveryId")))
                        withdraw=response.optString("recallKey");
                }
            }catch(Wire.Closed closed){outcome="closed";}catch(Exception ignored){}
            final String state=outcome,withdrawKey=withdraw;
            deliverWhenVisible(ticket,()->{
                if(device!=d||selected!=n)return;
                if("closed".equals(state)){forget("电脑已停止分享。重新连接请扫码。");return;}
                busy=sending=uploading=false;
                recallKey=withdrawKey;queuedId=id;
                echo.state=state;remoteDelivery=state;uploadStatus="";
                if("not-submitted".equals(state)){
                    echoes.remove(n);composer.setText(value);composer.setSelection(value.length());
                    if(file!=null)attachments.put(n,file);
                }
                attached.setEnabled(true);addFile.setEnabled(true);addImage.setEnabled(true);
                showFile();composer.setEnabled(true);notice=delivery(state);
                renderEcho();renderRecall();updateButton();
                if(file!=null&&"not-submitted".equals(state))note("附件未提交，已保留文件和说明。请检查格式、网络与电脑版本。");
                else receipt.setText(notice);
                fastUntil=SystemClock.elapsedRealtime()+8000;
                request(null);
            });
        });
    }
    private void home(String message){
        homeSelected=true;
        page("home","ChatGPT多端互联","未配对");
        pairActions(root);
        LinearLayout panel=card(root,24,HERO);
        ImageView icon=new ImageView(this);icon.setImageResource(R.drawable.desk);
        panel.addView(icon,new LinearLayout.LayoutParams(dp(72),dp(72)));
        text(panel,"把工作电脑连到手机",22,HERO_TEXT,true,12);
        text(panel,"配对后可查看全部项目与未归档会话、续聊及执行任务。返回应用时自动重连。",15,HERO_BODY,false,9);
        if(!message.isEmpty())text(root,message,15,RUST,true,16);
        updateCard();
        LinearLayout guide=card(root,21,CARD);
        text(guide,"首次配对",17,INK,true,0);
        text(guide,"1    电脑默认选「远程连接」。在同一 Wi-Fi 下也可选「局域网连接」。",14,BODY,false,13);
        text(guide,"2    打开电脑端「ChatGPT多端互联」，点「生成配对码 · 同步全部项目」。",14,BODY,false,11);
        text(guide,"3    在这里扫码。两端数字一致时，在电脑上允许连接。",14,BODY,false,11);
        text(root,"免账号  ·  逐台授权  ·  相机画面仅在本机处理",12,BODY,false,18);
    }
    private void scan(){
        if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.CAMERA},3);return;
        }
        startActivityForResult(new Intent(this,Scan.class),4);
    }
    @Override public void onRequestPermissionsResult(int code,String[] names,int[] results){
        super.onRequestPermissionsResult(code,names,results);
        if(code==3&&results.length>0&&results[0]==PackageManager.PERMISSION_GRANTED)scan();
        else home("扫码需要相机权限。可在系统设置中允许本应用使用相机。");
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==6){picked(result,data);return;}
        if(code==7){Updates.afterPermission(this);return;}
        if(code==8){
            if(result==RESULT_OK&&data!=null)Updates.saveSelected(this,data.getData());
            return;
        }
        if(code==4&&result==RESULT_OK&&data!=null){
            try{incoming=Wire.parse(data.getStringExtra("qr"));}
            catch(Exception error){home("配对码无效，请在电脑上重新生成。");}
        }
    }
    private void connect(Wire.Invitation invite){
        homeSelected=true;generation++;busy=false;stored=false;
        device=new Device(invite.origin,new Wire.Session(Wire.newSecret(),1),System.currentTimeMillis()+120000);
        clearPairingKey();pairingKey=invite.key;
        retryPair();
    }
    private void retryPair(){
        if(busy||device==null||pairingKey==null)return;
        boolean local=device.origin.startsWith("http:");
        waiting(local?"正在连接电脑":"正在连接远程中转",local?
            "已识别配对码，正在通过局域网与电脑加密配对。":
            Wire.dual(device.origin)?"已识别配对码，正在检查 Pages 和 Worker 两个入口。":"已识别配对码，正在通过 HTTPS 联系电脑。",null);
        scheduleExpiry();
        request(pairingKey.clone());
    }
    private void pairFailed(String reason){
        page("pairRetry","ChatGPT多端互联","未连通");
        LinearLayout box=card(root,18,CARD);
        text(box,"已识别配对码",20,INK,true,0);
        text(box,reason,15,BODY,false,10);
        text(box,"电脑仍在等待扫码或确认时，可以换网后重试。配对码过期请重新生成。",14,BODY,false,12);
        action(root,"重试连接",16,true,v->retryPair());
        if(device!=null&&device.origin.startsWith("http://")){
            final String check=DirectLan.base(device.origin)+"/healthz";
            text(root,"电脑仍在等待扫码时，检测页显示 desklink-ok 表示手机浏览器可以访问电脑。",14,BODY,false,14);
            action(root,"用浏览器检测",10,false,v->{
                try{startActivity(new Intent(Intent.ACTION_VIEW,android.net.Uri.parse(check)).addCategory(Intent.CATEGORY_BROWSABLE));}
                catch(ActivityNotFoundException e){Updates.message(this,"未找到可用浏览器。");}
            });
            action(root,"打开应用设置",10,false,v->{
                try{startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    android.net.Uri.parse("package:"+getPackageName())));}
                catch(ActivityNotFoundException e){Updates.message(this,"请从系统设置中查看本应用的网络权限。");}
            });
        }
        action(root,"取消配对",10,false,v->disconnect(false));
        scheduleExpiry();
    }
    private void waiting(String title,String note,String code){
        page("waiting","ChatGPT多端互联",stored?"已配对":"配对中");
        LinearLayout p=card(root,24,CARD);
        text(p,title,20,INK,true,0);
        if(code!=null){
            TextView t=text(p,code.substring(0,3)+" "+code.substring(3),36,ACCENT,true,20);
            t.setGravity(Gravity.CENTER);t.setLetterSpacing(0.08f);
        }
        text(p,note,15,BODY,false,16);
        if(stored)disconnectAction(root);
        else action(root,"取消配对",16,false,v->disconnect(false));
    }
    private void offline(String reason){
        if(stored&&lastData!=null&&(screen.equals("projects")||screen.equals("connection")||screen.equals("chat"))){
            suspendActions();
            offlineHint.setText("暂时离线 · 显示上次同步内容 · 点此重试");
            offlineHint.setVisibility(View.VISIBLE);
            return;
        }
        remember();revision="";rows=null;lastData=null;grant="";sending=false;
        if(screen.equals("offline"))return;
        homeSelected=true;selected=0;
        page("offline","ChatGPT多端互联","未连接");
        pairActions(root);
        LinearLayout p=card(root,24,CARD);
        text(p,"暂时联系不上电脑",20,INK,true,0);
        text(p,reason,15,BODY,false,10);
        text(p,"连接已中断，正在自动重试。若电脑已停止分享，可点「断开连接」后重新扫码。",14,BODY,false,12);
        action(root,"立即重试",16,true,v->request(null));disconnectAction(root);updateCard();
    }
    private void disconnectAction(LinearLayout panel){
        action(panel,"断开连接",12,false,v->appearance.alert()
            .setTitle("断开与电脑的连接？")
            .setMessage(device!=null&&device.secret.persistent()?
                "将通知电脑停止分享，并移除本机配对和未发送的草稿。已提交的任务会继续执行。":
                "这是旧版配对。请在电脑上停止分享。断开会移除本机配对和未发送的草稿。")
            .setNegativeButton("取消",null).setPositiveButton("断开",(d,i)->disconnect(false)).show());
    }
    private void disconnect(boolean rescan){
        final Device d=device;
        if(d==null)return;
        if(pairingKey!=null&&d.secret.cancelBeforePair()){
            forget("已取消配对。");return;
        }
        forget("");
        page("disconnecting","ChatGPT多端互联","正在断开");
        text(root,"已清除手机配对，正在通知电脑停止分享…",15,BODY,false,20);
        worker.execute(()->{
            boolean confirmed=false;
            try{confirmed=Wire.disconnect(d.origin,d.secret);}catch(Exception ignored){}
            final boolean acknowledged=confirmed;
            final String result=acknowledged?"已断开连接，电脑已停止分享。":"已清除手机配对。未收到电脑确认，请检查原窗口是否已停止分享。";
            runOnUiThread(()->{
                if(!screen.equals("disconnecting")||isFinishing()||isDestroyed())return;
                home(result);
                if(foreground&&rescan)scan();
            });
        });
    }
    private void forget(String note){
        if(pairingKey!=null&&device!=null)device.secret.cancelBeforePair();
        clearPairingKey();
        generation++;busy=false;device=null;rows=null;stored=false;
        deferred=null;uploading=false;offlineHint.setVisibility(View.GONE);
        folded.clear();filter=0;handler.removeCallbacksAndMessages(null);
        selected=0;grant="";notice="";drafts.clear();attachments.clear();echoes.clear();pickingDevice=null;picking=0;composer=null;sending=false;lastData=null;shownMessages="";
        Device.clear(this);home(note);
    }
    private void request(byte[] invite){
        if(!foreground||busy||device==null)return;
        if(device.expired()){expiry.run();return;}
        handler.removeCallbacks(update);busy=true;
        final String seen=revision;
        final int ticket=generation,n=selected;final Device d=device;
        final long now=SystemClock.elapsedRealtime();
        final boolean onlyChat=n>0&&invite==null&&lastData!=null&&Directory.find(lastData.optJSONArray("rows"),n)!=null
            &&(now<refreshDirectoryAt||now<fastUntil);
        worker.execute(()->{
            if(ticket!=generation){if(invite!=null)Arrays.fill(invite,(byte)0);return;}
            JSONObject obj=null;
            Exception failure=null;
            try{obj=onlyChat?Directory.detail(d.origin,d.secret,n,seen):
                    Directory.read(d.origin,d.secret,invite,n,seen,()->generation==ticket);}
            catch(Exception error){failure=error;}
            finally{if(invite!=null)Arrays.fill(invite,(byte)0);}
            final boolean closed=failure instanceof Wire.Closed;
            final boolean retryPair=invite!=null&&Wire.retryablePair(failure);
            final String reason=Wire.explain(failure,d.origin.startsWith("http:"));
            final JSONObject result=obj;
            handler.post(()->{
                if(ticket!=generation||device!=d||!foreground)return;
                busy=false;
                if(closed){forget("电脑已停止分享。重新连接请扫码。");return;}
                if(result==null && invite!=null){
                    if(retryPair){pairFailed(reason);return;}
                    forget(reason);return;
                }
                if(invite!=null)clearPairingKey();
                if(result!=null)offlineHint.setVisibility(View.GONE);
                if(onlyChat&&result!=null&&lastData!=null){
                    if(result.optBoolean("removed")){
                        refreshDirectoryAt=fastUntil=0;
                        lastData=null;request(null);return;
                    }
                    conversation(lastData,result);
                    scheduleExpiry();handler.postDelayed(update,chatDelay(d));return;
                }
                long delay=8000;
                if(result==null){offline(reason);if(lastData!=null)delay=2400;}
                else if("pending".equals(result.optString("phase"))&&result.optString("match").matches("[0-9]{6}")){
                    if(!screen.equals("match")){
                        waiting("核对两端数字","数字一致时，在电脑点击「数字一致，允许连接」。若不一致，请取消配对。",result.optString("match"));
                        screen="match";
                    }
                    delay=2000;
                }else if("active".equals(result.optString("phase"))&&result.optJSONArray("rows")!=null){
                    long end=result.optLong("deadline",-1);
                    if(end<0||(end==0)!=d.secret.persistent()||(!d.secret.persistent()&&end>d.deadline)){
                        forget("连接信息不匹配，请检查两端版本并重新扫码。");return;
                    }
                    d.deadline=end;
                    if(d.expired()){expiry.run();return;}
                    if(!stored){
                        try{d.save(this);stored=true;}
                        catch(Exception e){Toast.makeText(this,"无法安全保存配对，退出后需重新扫码。",Toast.LENGTH_LONG).show();}
                    }
                    mode=result.optString("mode","status");
                    refreshDirectoryAt=SystemClock.elapsedRealtime()+15000;
                    echoes.keySet().removeIf(id->Directory.find(result.optJSONArray("rows"),id)==null);
                    attachments.keySet().removeIf(id->Directory.find(result.optJSONArray("rows"),id)==null);
                    drafts.keySet().removeIf(id->Directory.find(result.optJSONArray("rows"),id)==null);
                    delay=2000;
                    if(n==0)dashboard(result);
                    else if(result.optJSONObject("detail")!=null){
                        conversation(result,result.optJSONObject("detail"));delay=chatDelay(d);
                    }
                    else offline(reason);
                }else offline(reason);
                scheduleExpiry();
                handler.postDelayed(update,delay);
            });
        });
    }
    private long chatDelay(Device d){
        return SendState.delay(running,stopping||SystemClock.elapsedRealtime()<fastUntil,d.origin.startsWith("http:"));
    }
    private static String showEvent(String kind){
        switch(kind){
            case "recent":return "刚有进展";
            case "completed":return "已完成";
            case "started":return "未见结束";
            case "failed":return "失败";
            case "aborted":return "已中止";
            default:return "未知";
        }
    }
    private static String clock(long date,String pattern){return new SimpleDateFormat(pattern,Locale.CHINA).format(new Date(date));}
    private void dashboard(JSONObject data){
        lastData=data;
        JSONArray next=data.optJSONArray("rows");
        boolean changed=rows==null||!rows.toString().equals(next.toString());
        rows=next;
        if(homeSelected){connectedHome(data);return;}
        if(!screen.equals("projects")){
            page("projects","项目与会话","write".equals(mode)?"可续聊":"只读");
            stamp=text(root,"",13,BODY,false,6);
            search=new EditText(this);search.setBackground(surface(CARD,13));search.setSingleLine();
            search.setTextSize(16);search.setHint("搜索项目或会话");appearance.ink(search,INK);
            search.setPadding(dp(15),dp(13),dp(15),dp(13));search.setSaveEnabled(false);
            search.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
            search.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            put(root,search,16);
            tabs=row(root,12);list=new LinearLayout(this);list.setOrientation(LinearLayout.VERTICAL);put(root,list,0);
            search.addTextChangedListener(new TextWatcher(){
                public void beforeTextChanged(CharSequence s,int i,int c,int a){}
                public void onTextChanged(CharSequence s,int i,int a,int c){folded.clear();render();}
                public void afterTextChanged(Editable s){}
            });
            text(root,(!"status".equals(mode)?"点会话查看消息。":"电脑开启对话权限后可查看消息。")+"「刚有进展」表示 45 秒内有新记录，「未见结束」表示尚未记录结束。",13,BODY,false,18);
            changed=true;
        }
        stamp.setText("上次核对 "+clock(data.optLong("checked"),"HH:mm:ss")+"   ·   约每 2 秒刷新");
        if(changed)render();
    }
    private void showLatest(JSONObject latest){
        latestBar.setVisibility(latest==null?View.GONE:View.VISIBLE);
        if(latest==null){latestBar.setOnClickListener(null);return;}
        latestTime.setText("最新完成   ·   "+clock(Directory.completedAt(latest),"MM-dd HH:mm:ss"));
        latestTitle.setText(latest.optString("project")+"  /  "+latest.optString("title"));
        boolean canOpen=!"status".equals(mode);
        latestOpen.setVisibility(canOpen?View.VISIBLE:View.GONE);
        latestBar.setOnClickListener(canOpen?v->openChat(latest):null);
        latestBar.setClickable(canOpen);
    }
    private void render(){
        if(rows==null||!screen.equals("projects"))return;
        Directory.Ranked ranked=Directory.rank(rows,search.getText().toString(),filter);
        showLatest(ranked.latest);
        int[] totals=ranked.totals;
        tabs.removeAllViews();list.removeAllViews();
        String[] labels={"全部","未结束","异常"};
        for(int i=0;i<3;i++){
            final int index=i;
            Button b=action(tabs,labels[i]+" "+totals[i],0,i==filter,v->{filter=index;folded.clear();render();});
            b.setTextSize(13);b.setMinHeight(dp(44));
            LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(0,-2,i==1?1.24f:1);
            params.leftMargin=i==0?0:dp(6);b.setLayoutParams(params);
        }
        if(ranked.groups.isEmpty())text(list,rows.length()==0?"电脑上暂无项目与会话。":"没有符合条件的会话。",15,BODY,false,22);
        for(List<JSONObject> members:ranked.groups){
            int id=members.get(0).optInt("group");
            LinearLayout header=row(list,9);header.setMinimumHeight(dp(48));
            String title=members.get(0).optString("project");
            flexible(text(header,(folded.contains(id)?"›  ":"⌄  ")+title,17,INK,true,0));
            boolean empty=members.get(0).optBoolean("empty");
            badge(header,empty?"0":String.valueOf(members.size()),BODY,SECONDARY);
            header.setOnClickListener(v->{if(!folded.add(id))folded.remove(id);render();});
            if(folded.contains(id))continue;
            LinearLayout panel=card(list,0,CARD);
            if(empty){text(panel,"暂无会话",14,BODY,false,0);continue;}
            for(int i=0;i<members.size();i++){
                if(i>0){
                    View divider=new View(this);divider.setBackground(surface(LINE,0));
                    put(panel,divider,14).getLayoutParams().height=dp(1);
                }
                JSONObject item=members.get(i);
                String kind=item.optString("event");
                Tone color=(kind.equals("started")||kind.equals("recent"))?BLUE:kind.equals("completed")?ACCENT:kind.equals("unknown")?BODY:RUST;
                LinearLayout line=row(panel,i==0?0:14);
                LinearLayout names=new LinearLayout(this);names.setOrientation(LinearLayout.VERTICAL);flexible(put(line,names,0));
                names.setPadding(0,0,dp(6),0);
                text(names,"会话 "+item.optInt("number")+(item.optLong("at")>0?"    ·    "+clock(item.optLong("at"),"MM-dd HH:mm:ss"):""),11,BODY,false,0);
                text(names,item.optString("title"),16,INK,true,3);
                if(!item.optBoolean("unavailable")&&!"status".equals(mode)){
                    line.setMinimumHeight(dp(56));line.setOnClickListener(v->openChat(item));
                    text(names,"queued".equals(item.optString("delivery"))?"已排队 · 查看对话  ›":"查看对话  ›",12,BLUE,false,4);
                }
                badge(line,item.optBoolean("needsAnswer")?"待确认":item==ranked.latest?"最新完成":item.optBoolean("unavailable")?"记录不可用":showEvent(kind),color,color==ACCENT?PALE:color==RUST?WARNING:INFO);
            }
        }
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        if(state!=null){
            savedPair=state.getString("desklink.view","");
            savedNumber=state.getInt("desklink.number",0);
            savedHome=state.getBoolean("desklink.home",true);
        }
        Context app=getApplicationContext();
        Wire.dialer=(ip,link,port)->Lan.connect(app,ip,link,port);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        appearance=new Appearance(this);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        if(Build.VERSION.SDK_INT>=30)getWindow().setDecorFitsSystemWindows(false);
        frame=new LinearLayout(this);frame.setOrientation(LinearLayout.VERTICAL);frame.setBackground(surface(BASE,0));
        navigation=row(frame,0);navigation.setPadding(dp(14),dp(9),dp(14),dp(5));
        homeTab=action(navigation,"连接",0,true,v->switchTab(true));flexible(homeTab);
        chatTab=action(navigation,"会话",0,false,v->switchTab(false));flexible(chatTab);
        ((LinearLayout.LayoutParams)chatTab.getLayoutParams()).leftMargin=dp(8);
        offlineHint=text(frame,"",13,RUST,true,0);
        offlineHint.setPadding(dp(16),dp(6),dp(16),dp(6));offlineHint.setBackground(surface(WARNING,12));
        offlineHint.setVisibility(View.GONE);offlineHint.setOnClickListener(v->request(null));
        latestBar=row(frame,0);
        latestBar.setBackground(surface(PALE,14));
        latestBar.setPadding(dp(16),dp(9),dp(14),dp(9));
        LinearLayout.LayoutParams pinParams=(LinearLayout.LayoutParams)latestBar.getLayoutParams();
        pinParams.setMargins(dp(14),dp(8),dp(14),dp(2));
        LinearLayout summary=new LinearLayout(this);summary.setOrientation(LinearLayout.VERTICAL);
        flexible(put(latestBar,summary,0));
        latestTime=text(summary,"",12,ACCENT,true,0);
        latestTitle=text(summary,"",15,INK,true,3);
        latestTitle.setMaxLines(2);latestTitle.setEllipsize(TextUtils.TruncateAt.END);
        latestOpen=text(latestBar,"查看  ›",14,ACCENT,true,0);
        latestOpen.setPadding(dp(10),0,0,0);
        latestOpen.setLayoutParams(new LinearLayout.LayoutParams(-2,-2));
        latestBar.setVisibility(View.GONE);
        scroll=new ScrollView(this);scroll.setFillViewport(true);
        frame.addView(scroll,new LinearLayout.LayoutParams(-1,0,1f));
        dock=new LinearLayout(this);dock.setOrientation(LinearLayout.VERTICAL);dock.setBackground(surface(BASE,0));
        dock.setPadding(dp(14),dp(6),dp(14),dp(8));dock.setVisibility(View.GONE);
        frame.addView(dock,new LinearLayout.LayoutParams(-1,-2));
        if(Build.VERSION.SDK_INT>=30)frame.setOnApplyWindowInsetsListener((v,insets)->{
            android.graphics.Insets sys=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            int ime=insets.getInsets(WindowInsets.Type.ime()).bottom;
            v.setPadding(sys.left,sys.top,sys.right,Math.max(sys.bottom,ime));
            if(composer!=null){
                int usable=v.getHeight()-sys.top-Math.max(sys.bottom,ime);
                composer.setMaxLines(ime>0&&usable<dp(240)?1:ime>0&&usable<dp(390)?2:4);
                receipt.setMaxLines(ime>0&&usable<dp(300)?1:2);
            }
            return WindowInsets.CONSUMED;
        });
        root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setPadding(dp(18),dp(16),dp(18),dp(20));
        root.setFocusableInTouchMode(true);scroll.addView(root);setContentView(frame);home("");
    }
    @Override public void onConfigurationChanged(Configuration config){
        super.onConfigurationChanged(config);
        appearance.refresh();
    }
    @Override protected void onSaveInstanceState(Bundle state){
        super.onSaveInstanceState(state);
        if(stored&&device!=null){
            state.putString("desklink.view",device.viewId);
            state.putBoolean("desklink.home",homeSelected);
            state.putInt("desklink.number",selected);
        }
    }
    private void suspendActions(){
        grant=turnKey=recallKey="";
        canSubmit=false;
        if("chat".equals(screen)){
            setControls(false);updateButton();renderRecall();
            if(questionButton!=null)questionButton.setEnabled(false);
        }
    }
    @Override protected void onResume(){
        super.onResume();appearance.refresh();foreground=true;
        handler.post(()->{Updates.resume(this);Updates.automatic(this);});
        if(incoming!=null){Wire.Invitation i=incoming;incoming=null;launched=true;connect(i);return;}
        if(!launched){
            launched=true;device=Device.restore(this);stored=device!=null;
            if(stored){
                if(device.viewId.equals(savedPair)){
                    selected=Math.max(0,savedNumber);homeSelected=selected==0&&savedHome;
                }
                waiting(selected>0?"正在读取会话":"正在同步项目","正在读取电脑上授权的内容。",null);
            }
        }
        if(device==null)return;
        if(device.expired()){expiry.run();return;}
        scheduleExpiry();
        if(pairingKey!=null){retryPair();return;}
        Runnable completion=deferred;deferred=null;
        if(completion!=null){completion.run();return;}
        request(null);
    }
    @Override protected void onPause(){
        foreground=false;handler.removeCallbacks(update);
        // Keep the current hierarchy, editor, search, history and scroll position.
        // Invalidate read requests only. A write must finish exactly once.
        if(!sending&&!fetching){generation++;busy=false;}
        if(selected>0)suspendActions();
        super.onPause();
    }
    @Override protected void onDestroy(){
        if(pairingKey!=null&&device!=null)device.secret.cancelBeforePair();
        clearPairingKey();
        generation++;deferred=null;handler.removeCallbacksAndMessages(null);
        worker.shutdownNow();super.onDestroy();
    }
    @Override public void onBackPressed(){
        if(screen.equals("chat")&&sending){note("正在发送，请稍候。");return;}
        if(screen.equals("chat"))leaveChat();
        else if(screen.equals("projects"))switchTab(true);
        else super.onBackPressed();
    }
}
