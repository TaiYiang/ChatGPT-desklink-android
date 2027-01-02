package app.desklink.mobile;

import java.io.IOException;
import java.util.*;
import org.json.*;

// Keep pages private to this request. Only a complete, consistent snapshot
// may replace the list on screen. A row's position is never its identity.
final class Directory {
    static JSONObject find(JSONArray rows,int number){
        if(rows==null||number<=0)return null;
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.optJSONObject(i);
            if(row!=null&&row.optInt("number")==number&&!row.optBoolean("empty")&&!row.optBoolean("unavailable"))return row;
        }
        return null;
    }
    // Only a successful terminal event has a completion time. A running turn,
    // a failed turn and an empty project must never displace a completion.
    static long completedAt(JSONObject item){
        if(item==null||item.optBoolean("empty")||item.optBoolean("unavailable")||
            item.optInt("number")<=0||!"completed".equals(item.optString("event")))return 0;
        return Math.max(0L,item.optLong("at"));
    }
    static final class Ranked {
        final List<List<JSONObject>> groups=new ArrayList<>();
        final int[] totals={0,0,0};
        JSONObject latest;
    }
    static Ranked rank(JSONArray rows,String query,int filter){
        Ranked view=new Ranked();
        Map<Integer,List<JSONObject>> grouped=new LinkedHashMap<>();
        String q=query.trim().toLowerCase(Locale.ROOT);
        for(int i=0;i<rows.length();i++){
            JSONObject item=rows.optJSONObject(i);
            if(item==null)continue;
            if(!q.isEmpty()&&!(item.optString("project")+" "+item.optString("title")).toLowerCase(Locale.ROOT).contains(q))continue;
            String e=item.optString("event");
            int category=(e.equals("started")||e.equals("recent"))?1:e.equals("aborted")||e.equals("failed")?2:0;
            if(!item.optBoolean("empty"))view.totals[0]++;
            if(category!=0)view.totals[category]++;
            if(filter!=0&&category!=filter)continue;
            grouped.computeIfAbsent(item.optInt("group"),key->new ArrayList<>()).add(item);
        }
        // Work on lists of references, leaving the wire snapshot, row numbers
        // and the desktop order of unpinned rows intact. Ties stay stable.
        for(List<JSONObject> members:grouped.values()){
            int newest=0;
            for(int j=1;j<members.size();j++)
                if(completedAt(members.get(j))>completedAt(members.get(newest)))newest=j;
            if(newest!=0)members.add(0,members.remove(newest));
            view.groups.add(members);
        }
        view.groups.sort((a,b)->Long.compare(completedAt(b.get(0)),completedAt(a.get(0))));
        if(!view.groups.isEmpty()&&completedAt(view.groups.get(0).get(0))>0)view.latest=view.groups.get(0).get(0);
        return view;
    }

    static JSONObject detail(String origin,Wire.Session key,int number,String revision)throws Exception{
        String body=new JSONObject().put("number",number).put("revision",revision).toString();
        JSONObject result=new JSONObject(Wire.message(origin,key,"chat",body));
        if(!result.optBoolean("removed")&&result.optInt("number")!=number)throw new IOException();
        return result;
    }
    static JSONObject read(String origin,Wire.Session key,byte[] invite,int number,String revision)throws Exception{
        return read(origin,key,invite,number,revision,()->true);
    }
    static JSONObject read(String origin,Wire.Session key,byte[] invite,int number,String revision,java.util.function.BooleanSupplier current)throws Exception{
        JSONObject state=new JSONObject(Wire.exchange(origin,key,invite));
        if(!"active".equals(state.optString("phase")))return state;
        JSONArray rows=state.getJSONArray("rows");
        String batch=state.optString("batch");
        int next=state.optInt("next"),index=1;
        while(next!=0){
            if(!current.getAsBoolean()||next!=index++||batch.isEmpty())throw new IOException();
            String input=new JSONObject().put("batch",batch).put("page",next).toString();
            JSONObject part=new JSONObject(Wire.message(origin,key,"page",input));
            if(!batch.equals(part.getString("batch"))||part.getInt("page")!=next)throw new IOException();
            JSONArray more=part.getJSONArray("rows");
            for(int i=0;i<more.length();i++)rows.put(more.getJSONObject(i));
            next=part.getInt("next");
        }
        if(number>0){
            if(find(rows,number)==null)state.put("detail",new JSONObject().put("removed",true));
            else{
                if(!current.getAsBoolean())throw new IOException();
                state.put("detail",detail(origin,key,number,revision));
            }
        }
        return state;
    }
}
