package app.desklink.mobile;

import android.app.Activity;
import android.content.Intent;
import android.graphics.*;
import android.hardware.Camera;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.*;
import android.widget.*;
import java.util.concurrent.*;

@SuppressWarnings("deprecation")
public class Scan extends Activity implements SurfaceHolder.Callback {
    private Camera camera;
    private final ExecutorService decoder=Executors.newSingleThreadExecutor();
    private TextView message;
    private boolean active,found,decoding;
    private long started;
    private void focus(){
        Camera current=camera;
        if(current==null||found||!active)return;
        try{
            Camera.Parameters p=current.getParameters();
            if(p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_AUTO)){
                current.cancelAutoFocus();
                p.setFocusMode(Camera.Parameters.FOCUS_MODE_AUTO);
                current.setParameters(p);
                current.autoFocus((ok,c)->{
                    if(c!=camera||!active||found)return;
                    try{
                        Camera.Parameters next=c.getParameters();
                        if(next.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)){
                            c.cancelAutoFocus();
                            next.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
                            c.setParameters(next);
                        }
                    }catch(RuntimeException ignored){}
                });
            }
        }catch(RuntimeException ignored){}
    }
    private SurfaceView preview;
    private long last;
    private int epoch;
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        Appearance appearance=new Appearance(this);
        FrameLayout frame=new FrameLayout(this);
        frame.setBackgroundColor(0xff102535);
        preview=new SurfaceView(this);frame.addView(preview);
        preview.setOnClickListener(v->focus());
        message=new TextView(this);appearance.ink(message,Tone.INK);message.setTextSize(17);
        message.setGravity(Gravity.CENTER);message.setPadding(24,70,24,48);message.setBackground(appearance.surface(Tone.BASE,0));
        message.setText("请对准电脑配对码，轻点画面对焦");
        frame.addView(message,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        Button back=new Button(this);back.setText("取消扫码");
        appearance.ink(back,Tone.ON_PRIMARY);back.setBackground(appearance.surface(Tone.PRIMARY,24));
        back.setPadding(48,18,48,18);back.setOnClickListener(v->finish());
        FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(-2,-2,Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
        lp.bottomMargin=(int)(getResources().getDisplayMetrics().density*52);
        frame.addView(back,lp);
        setContentView(frame);preview.getHolder().addCallback(this);
    }
    private void start(){
        if(!active||found||camera!=null||!preview.getHolder().getSurface().isValid())return;
        try{
            int id=-1;
            Camera.CameraInfo info=new Camera.CameraInfo();
            for(int i=0;i<Camera.getNumberOfCameras();i++){
                Camera.getCameraInfo(i,info);
                if(info.facing==Camera.CameraInfo.CAMERA_FACING_BACK){id=i;break;}
            }
            if(id<0)throw new IllegalStateException();
            camera=Camera.open(id);
            int rotation=getWindowManager().getDefaultDisplay().getRotation()*90;
            int angle=(info.orientation-rotation+360)%360;
            camera.setDisplayOrientation(angle);
            Camera.Parameters p=camera.getParameters();
            Camera.Size best=p.getPreviewSize();
            for(Camera.Size s:p.getSupportedPreviewSizes()){
                if(Math.abs(s.width-1280)<Math.abs(best.width-1280))best=s;
            }
            p.setPreviewSize(best.width,best.height);p.setPreviewFormat(ImageFormat.NV21);
            if(p.getSupportedFocusModes()!=null&&p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
                p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            camera.setParameters(p);
            Camera.Size actual=camera.getParameters().getPreviewSize();
            int w=actual.width,h=actual.height;
            started=SystemClock.elapsedRealtime();
            FrameLayout parent=(FrameLayout)preview.getParent();
            float ratio=angle%180==0?(float)w/h:(float)h/w;
            int width=Math.min(parent.getWidth(),Math.round(parent.getHeight()*ratio));
            if(width>0)preview.setLayoutParams(new FrameLayout.LayoutParams(width,Math.round(width/ratio),Gravity.CENTER));
            camera.setPreviewDisplay(preview.getHolder());
            camera.setPreviewCallback((data,cam)->{
                long now=SystemClock.elapsedRealtime();
                if(!active||found||decoding||camera!=cam||data==null||data.length<w*h||now-last<180)return;
                last=now;
                decoding=true;
                int ticket=epoch;
                byte[] luminance=java.util.Arrays.copyOf(data,w*h);
                decoder.execute(()->{
                    String value=null;
                    boolean error=false;
                    try{value=ScanDecoder.decode(luminance,w,h);}
                    catch(RuntimeException failure){error=true;}
                    String result=value;
                    boolean failed=error;
                    runOnUiThread(()->{
                        if(!active||found||epoch!=ticket||camera!=cam)return;
                        decoding=false;
                        if(failed){message.setText("识别出错，请重新打开扫码或检查更新");return;}
                        if(result==null){
                            if(now-started>4200)message.setText("让二维码完整出现在画面中央，轻点画面对焦");
                            return;
                        }
                        try{
                            Wire.parse(result);
                            found=true;
                            setResult(RESULT_OK,new Intent().putExtra("qr",result));
                            finish();
                        }catch(IllegalArgumentException invalid){
                            started=now;
                            message.setText("请扫描「ChatGPT多端互联」生成的配对码");
                        }
                    });
                });
            });
            camera.startPreview();
            if(Camera.Parameters.FOCUS_MODE_AUTO.equals(p.getFocusMode()))focus();
        }catch(Exception e){stop();message.setText("相机无法打开，请检查相机权限或稍后重试");}
    }
    private void stop(){
        epoch++;decoding=false;
        if(camera!=null){
            try{camera.setPreviewCallback(null);camera.stopPreview();}catch(Exception ignored){}
            camera.release();camera=null;
        }
    }
    public void surfaceCreated(SurfaceHolder holder){start();}
    public void surfaceChanged(SurfaceHolder holder,int format,int w,int h){start();}
    public void surfaceDestroyed(SurfaceHolder holder){stop();}
    @Override protected void onResume(){super.onResume();active=true;start();}
    @Override protected void onPause(){active=false;stop();super.onPause();}
    @Override protected void onDestroy(){decoder.shutdownNow();super.onDestroy();}
}
