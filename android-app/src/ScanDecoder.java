package app.desklink.mobile;

import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.common.GlobalHistogramBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.Collections;

final class ScanDecoder {
    static String decode(byte[] pixels,int width,int height){
        if(width<48||height<48||pixels==null||pixels.length<width*height)return null;
        PlanarYUVLuminanceSource frame=new PlanarYUVLuminanceSource(pixels,width,height,0,0,width,height,false);
        int side=Math.min(width,height)*3/4;
        LuminanceSource center=frame.crop((width-side)/2,(height-side)/2,side,side);
        String code=read(new HybridBinarizer(center));
        if(code==null)code=read(new HybridBinarizer(frame));
        if(code==null)code=read(new GlobalHistogramBinarizer(center));
        if(code==null){
            // Re-sample small modules, smoothing the LCD pixel grid and screen moire.
            int w=width/2,h=height/2;
            byte[] smooth=new byte[w*h];
            for(int y=0;y<h;y++)for(int x=0;x<w;x++){
                int i=(y*width+x)*2;
                smooth[y*w+x]=(byte)(((pixels[i]&255)+(pixels[i+1]&255)+
                    (pixels[i+width]&255)+(pixels[i+width+1]&255))>>2);
            }
            code=read(new HybridBinarizer(new PlanarYUVLuminanceSource(smooth,w,h,0,0,w,h,false)));
        }
        return code;
    }
    private static String read(Binarizer image){
        try{
            return new QRCodeReader().decode(new BinaryBitmap(image),
                Collections.singletonMap(DecodeHintType.TRY_HARDER,Boolean.TRUE)).getText();
        }catch(ReaderException miss){return null;}
    }
}
