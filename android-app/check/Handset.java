package app.desklink.mobile;

import java.io.*;
import java.util.UUID;
import org.json.*;

// USB-only test runner. Built separately from the app. The invitation and
// challenge travel over stdin/stdout, not process arguments or device storage.
public final class Handset {
    static void check(boolean b){if(!b)throw new AssertionError();}
    static void ranking()throws Exception{
        JSONArray rows=new JSONArray();
        String[] events={"completed","recent","failed","completed","completed","aborted","completed","completed","completed","started"};
        long[] times={300,900,950,200,600,850,600,995,0,975};
        int[] groups={1,2,3,2,2,1,4,5,3,6};
        for(int i=0;i<events.length;i++){
            rows.put(new JSONObject().put("number",i+1).put("project","p"+groups[i]).put("title","row"+(i+1))
                .put("event",events[i]).put("group",groups[i]).put("at",times[i]).put("unavailable",i==7));
        }
        rows.put(new JSONObject().put("number",0).put("project","empty").put("group",7).put("empty",true));
        String original=rows.toString();
        Directory.Ranked v=Directory.rank(rows,"",0);
        check(v.groups.size()==7&&v.totals[0]==10&&v.totals[1]==2&&v.totals[2]==2);
        check(v.latest.getInt("number")==5&&v.groups.get(0).get(0)==v.latest);
        check(v.groups.get(0).get(1).getInt("number")==2&&v.groups.get(0).get(2).getInt("number")==4);
        check(v.groups.get(1).get(0).getInt("number")==7&&v.groups.get(2).get(0).getInt("number")==1);
        check(Directory.rank(rows," P1 ",0).latest.getInt("number")==1);
        check(Directory.rank(rows,"row9",0).latest==null&&Directory.rank(rows,"empty",0).latest==null);
        check(Directory.rank(rows,"",1).latest==null&&Directory.rank(rows,"",2).latest==null);
        check(original.equals(rows.toString()));
        rows.getJSONObject(9).put("event","completed").put("at",1000);
        check(Directory.rank(rows,"",0).latest.getInt("number")==10);
        rows.getJSONObject(9).put("event","started");
        check(Directory.rank(rows,"",0).latest.getInt("number")==5);
    }
    static JSONObject action(String origin,Wire.Session phone,String op,String ticket,String model)throws Exception{
        JSONObject req=new JSONObject().put("op",op).put("ticket",ticket).put("model",model)
            .put("number",2).put("id",UUID.randomUUID().toString());
        return new JSONObject(Wire.message(origin,phone,"send",req.toString()));
    }
    public static void main(String[] args){
        String step="start";
        try{
            step="ranking";ranking();
            BufferedReader input=new BufferedReader(new InputStreamReader(System.in,"UTF-8"));
            Wire.Invitation i=Wire.parse(input.readLine());
            check(i.origin.startsWith("http://192.168.")||i.origin.startsWith("https://")&&i.origin.contains(".workers.dev/d/"));
            if(i.origin.startsWith("https://")){
                step="health";
                java.net.URL health=new java.net.URL(new java.net.URL(i.origin),"/healthz");
                java.net.HttpURLConnection conn=Wire.system.open(health);
                conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(9000);conn.setReadTimeout(10000);
                try(BufferedReader reader=new BufferedReader(new InputStreamReader(conn.getInputStream(),"UTF-8"))){
                    check("desklink-ok".equals(reader.readLine()));
                }finally{conn.disconnect();}
            }
            Wire.Session phone=new Wire.Session(Wire.newSecret(),1);
            step="pair";
            JSONObject joined=new JSONObject(Wire.exchange(i.origin,phone,i.key));
            check("pending".equals(joined.getString("phase"))&&!joined.has("rows"));
            step="pending";
            check(joined.getString("match").equals(new JSONObject(Wire.exchange(i.origin,phone,null)).getString("match")));
            System.out.println(joined.getString("match"));
            check("approved".equals(input.readLine()));
            step="state";
            JSONObject state=Directory.read(i.origin,phone,null,261,"");
            check(state.getLong("deadline")==0&&state.getBoolean("demo")&&"active".equals(state.getString("phase")));
            JSONArray rows=state.getJSONArray("rows");
            check(rows.length()==262&&state.getInt("next")==1&&state.getBoolean("all"));
            check(rows.getJSONObject(261).getBoolean("empty")&&Directory.find(rows,0)==null);
            check(Directory.find(rows,261).getBoolean("ungrouped")&&state.getJSONObject("detail").getInt("number")==261);
            check(Directory.read(i.origin,phone,null,500,"").getJSONObject("detail").getBoolean("removed"));
            step="chat";
            JSONObject chat=new JSONObject(Wire.message(i.origin,phone,"chat","{\"number\":2}"));
            check(chat.getBoolean("enabled"));
            step="send";
            String body=new JSONObject().put("number",2).put("ticket",chat.getString("ticket"))
                .put("id",UUID.randomUUID().toString()).put("text","mobile fixture").toString();
            check("queued".equals(new JSONObject(Wire.message(i.origin,phone,"send",body)).getString("receipt")));
            Thread.sleep(1500);
            step="reply";
            check(Wire.message(i.origin,phone,"chat","{\"number\":2}").contains("observed"));
            step="controls";
            JSONObject synced=Directory.read(i.origin,phone,null,2,"");
            JSONObject detail=synced.getJSONObject("detail");
            check(detail.getBoolean("controls")&&detail.getBoolean("enabled"));
            // The chat updates before the directory's asynchronous status
            // reader. Observe it on the next normal foreground poll.
            step="newest";
            JSONObject latest=Directory.rank(synced.getJSONArray("rows"),"",0).latest;
            if(latest==null||latest.getInt("number")!=2){
                Thread.sleep(2000);
                synced=Directory.read(i.origin,phone,null,2,"");
                latest=Directory.rank(synced.getJSONArray("rows"),"",0).latest;
                detail=synced.getJSONObject("detail");
            }
            check(latest!=null&&latest.getInt("number")==2);
            step="options";
            String ticket=detail.getString("ticket");
            JSONObject options=action(i.origin,phone,"options",ticket,null);
            check("ready".equals(options.getString("result")));
            String other=options.getJSONArray("models").getJSONObject(1).getString("id");
            step="switch";
            check("changed".equals(action(i.origin,phone,"model",ticket,other).getString("result")));
            detail=new JSONObject(Wire.message(i.origin,phone,"chat","{\"number\":2}"));
            step="verify";
            check(other.equals(detail.getString("model")));
            step="compact";
            check("started".equals(action(i.origin,phone,"compact",detail.getString("ticket"),null).getString("result")));
            step="summary";
            check(Wire.message(i.origin,phone,"chat","{\"number\":2}").contains("上下文已压缩"));
            step="rejoin";
            phone=new Wire.Session(phone.key.clone(),2);
            check(Directory.read(i.origin,phone,null,0,"").getLong("deadline")==0);
            step="disconnect";
            check(Wire.disconnect(i.origin,phone));
            System.out.println("read");
            check("closed".equals(input.readLine()));
            step="close";
            try{Wire.exchange(i.origin,phone,null);throw new AssertionError();}
            catch(IOException expected){}
            System.out.println("PASS");System.out.flush();System.exit(0);
        }catch(Throwable e){
            String kind=e.getClass().getSimpleName();
            if(e.getCause()!=null)kind+="/"+e.getCause().getClass().getSimpleName();
            if(e instanceof Wire.Refused)kind+="/"+((Wire.Refused)e).status;
            System.out.println("FAILED "+step+" "+kind);
            System.exit(1);
        }
    }
}
