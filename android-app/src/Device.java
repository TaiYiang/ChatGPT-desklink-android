package app.desklink.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Base64;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

final class Device {
    final String origin;
    final Wire.Session secret;
    volatile long deadline;
    // A non-secret screen reference, replaced on every new pairing.
    String viewId=java.util.UUID.randomUUID().toString();
    private static final String NAME="desklink.device.v1";
    Device(String host,Wire.Session secret,long end){origin=host;this.secret=secret;deadline=end;}
    boolean expired(){return deadline!=0&&deadline<=System.currentTimeMillis();}
    private static SecretKey wrappingKey()throws Exception{
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
        if(store.containsAlias(NAME))return (SecretKey)store.getKey(NAME,null);
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(NAME,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build());
        return gen.generateKey();
    }
    private static SharedPreferences prefs(Context ctx){return ctx.getSharedPreferences(NAME,Context.MODE_PRIVATE);}
    void save(Context ctx)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,wrappingKey());
        byte[] host=origin.getBytes(StandardCharsets.US_ASCII);
        if((deadline==0)!=secret.persistent()||expired())throw new java.io.IOException();
        ByteBuffer data=ByteBuffer.allocate((deadline==0?44:40)+host.length).putLong(deadline);
        if(deadline==0)data.putInt(secret.block+1);
        byte[] enc=c.doFinal(data.put(secret.key).put(host).array());
        byte[] blob=ByteBuffer.allocate(12+enc.length).put(c.getIV()).put(enc).array();
        if(!prefs(ctx).edit().putString("device",Base64.getEncoder().encodeToString(blob)).putString("viewId",viewId).commit())throw new java.io.IOException();
    }
    static void clear(Context ctx){prefs(ctx).edit().clear().apply();}
    static synchronized Device restore(Context ctx){
        String blob=prefs(ctx).getString("device",null);
        if(blob==null)return null;
        try{
            byte[] input=Base64.getDecoder().decode(blob);
            Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE,wrappingKey(),new GCMParameterSpec(128,input,0,12));
            ByteBuffer data=ByteBuffer.wrap(c.doFinal(input,12,input.length-12));
            long end=data.getLong();
            int block=end==0?data.getInt():0;
            if(end==0&&block<2)throw new java.io.IOException();
            byte[] secret=new byte[32];data.get(secret);
            byte[] host=new byte[data.remaining()];data.get(host);
            String address=new String(host,StandardCharsets.US_ASCII);
            if((end==0||end>System.currentTimeMillis())&&!address.startsWith("http://127.")){
                Device d=new Device(address,new Wire.Session(secret,block),end);
                d.viewId=prefs(ctx).getString("viewId",d.viewId);
                if(end==0)d.save(ctx);
                return d;
            }
        }catch(Exception ignored){}
        clear(ctx);return null;
    }
}
