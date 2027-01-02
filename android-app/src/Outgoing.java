package app.desklink.mobile;

import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import java.io.*;
import java.security.MessageDigest;
import java.util.*;
import org.json.*;

final class Outgoing {
    static final int LIMIT=12*1024*1024,CHUNK=144*1024;
    final Uri uri;
    final String name;
    final long size;
    Outgoing(ContentResolver resolver,Uri uri)throws IOException{
        if(uri==null||!"content".equals(uri.getScheme()))throw new IOException();
        this.uri=uri;
        try(Cursor c=resolver.query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
            if(c==null||!c.moveToFirst())throw new IOException();
            int title=c.getColumnIndex(OpenableColumns.DISPLAY_NAME),length=c.getColumnIndex(OpenableColumns.SIZE);
            name=title<0?null:c.getString(title);size=length<0||c.isNull(length)?-1:c.getLong(length);
        }
        if(name==null||name.length()>140||name.startsWith(".")||!name.matches("(?i)[^\\\\/:*?\"<>|\\x00-\\x1f]+\\.(png|jpe?g|gif|webp|pdf|docx|xlsx|pptx|txt|md|csv|tsv|json|log|xml|ya?ml)"))
            throw new IOException("format");
        if(size==0||size>LIMIT)throw new IOException("size");
    }
    interface Status {boolean active(int percent);}
    String upload(ContentResolver resolver,Device d,int number,String ticket,String id,Status status)throws Exception{
        byte[] bytes;
        try(InputStream input=resolver.openInputStream(uri);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            if(input==null)throw new IOException();
            byte[] buf=new byte[32768];int count;
            while((count=input.read(buf))!=-1){
                if(!status.active(-1)||out.size()+count>LIMIT)throw new IOException();
                out.write(buf,0,count);
            }
            if(out.size()==0||(size>=0&&out.size()!=size))throw new IOException();
            bytes=out.toByteArray();
        }
        StringBuilder sum=new StringBuilder();
        for(byte b:MessageDigest.getInstance("SHA-256").digest(bytes))
            sum.append(Integer.toHexString(256+(b&255)).substring(1));
        for(int offset=0;offset<bytes.length;offset+=CHUNK){
            if(!status.active(100*offset/bytes.length))throw new IOException();
            int end=Math.min(offset+CHUNK,bytes.length);
            String part=Base64.getUrlEncoder().withoutPadding().encodeToString(Arrays.copyOfRange(bytes,offset,end));
            JSONObject body=new JSONObject().put("number",number).put("op","upload").put("id",id).put("ticket",ticket)
                .put("size",bytes.length).put("name",name).put("offset",offset).put("part",part);
            JSONObject r=new JSONObject(Wire.message(d.origin,d.secret,"send",body.toString()));
            if(r.optInt("number")!=number||!"uploaded".equals(r.optString("result"))||r.optInt("offset")!=end)throw new IOException();
        }
        if(!status.active(100))throw new IOException();
        return sum.toString();
    }
}
