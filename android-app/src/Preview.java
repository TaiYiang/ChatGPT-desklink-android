package app.desklink.mobile;
import android.app.*;
import android.graphics.*;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;

final class Preview {
    static Dialog show(Activity a,Appearance appearance,String kind,String name,byte[] data)throws Exception{
        Dialog dialog=new Dialog(a,appearance.fullscreenTheme());
        appearance.bars(dialog.getWindow());
        android.content.Context context=dialog.getContext();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout root=new LinearLayout(context);root.setOrientation(LinearLayout.VERTICAL);
        int padding=Math.round(14*a.getResources().getDisplayMetrics().density);
        root.setPadding(padding,padding*3,padding,padding*3);
        Button back=new Button(context);back.setAllCaps(false);back.setText("关闭  ·  "+name);
        back.setOnClickListener(v->dialog.dismiss());root.addView(back,new LinearLayout.LayoutParams(-1,-2));
        ScrollView scroll=new ScrollView(a);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        int[] index={0};
        if("text".equals(kind)){
            TextView text=new TextView(context);text.setTextIsSelectable(true);text.setTextSize(15);
            text.setTypeface(Typeface.MONOSPACE);
            String content=new String(data,StandardCharsets.UTF_8);
            Runnable render=()->{text.setText(content.substring(index[0]*30000,Math.min(content.length(),(index[0]+1)*30000)));scroll.scrollTo(0,0);};
            scroll.addView(text);pages(root,index,(content.length()+29999)/30000,render);render.run();
        }else{
            HorizontalScrollView pan=new HorizontalScrollView(a);
            ImageView image=new ImageView(a);
            pan.addView(image);scroll.addView(pan);
            int width=Math.max(300,a.getResources().getDisplayMetrics().widthPixels-padding*2);
            image.setOnClickListener(v->{
                int w=image.getWidth()>width?width:width*2;
                if(image.getDrawable()==null)return;
                image.setLayoutParams(new FrameLayout.LayoutParams(w,Math.max(1,(int)((double)w*image.getDrawable().getIntrinsicHeight()/image.getDrawable().getIntrinsicWidth()))));
            });
            if("image".equals(kind)){
                BitmapFactory.Options opt=new BitmapFactory.Options();opt.inJustDecodeBounds=true;
                BitmapFactory.decodeByteArray(data,0,data.length,opt);
                if(opt.outWidth<=0||opt.outHeight<=0||opt.outWidth>64000||opt.outHeight>64000)throw new IOException();
                opt.inSampleSize=1;
                while(Math.max(opt.outWidth,opt.outHeight)/opt.inSampleSize>3000)opt.inSampleSize*=2;
                opt.inJustDecodeBounds=false;
                Bitmap bitmap=BitmapFactory.decodeByteArray(data,0,data.length,opt);
                if(bitmap==null)throw new IOException();
                paint(image,bitmap,width);
            }else if("pdf".equals(kind)){
                File temp=File.createTempFile("preview-",".pdf",a.getCacheDir());
                PdfRenderer pdf;
                try{
                    try(FileOutputStream out=new FileOutputStream(temp)){out.write(data);}
                    ParcelFileDescriptor fd=ParcelFileDescriptor.open(temp,ParcelFileDescriptor.MODE_READ_ONLY);
                    try{pdf=new PdfRenderer(fd);}catch(Exception e){fd.close();throw e;}
                }finally{temp.delete();}
                dialog.setOnDismissListener(d->pdf.close());
                Runnable render=()->{
                    try(PdfRenderer.Page page=pdf.openPage(index[0])){
                        double k=2100.0/Math.max(1,Math.max(page.getWidth(),page.getHeight()));
                        Bitmap b=Bitmap.createBitmap(Math.max(1,(int)(k*page.getWidth())),Math.max(1,(int)(k*page.getHeight())),Bitmap.Config.ARGB_8888);
                        b.eraseColor(Color.WHITE);page.render(b,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                        paint(image,b,width);scroll.scrollTo(0,0);pan.scrollTo(0,0);
                    }catch(Exception e){Toast.makeText(a,"此页无法显示",Toast.LENGTH_SHORT).show();}
                };
                pages(root,index,pdf.getPageCount(),render);render.run();
            }else throw new IOException();
        }
        dialog.setContentView(root);dialog.show();return dialog;
    }
    static void paint(ImageView v,Bitmap b,int width){
        v.setImageBitmap(b);
        v.setLayoutParams(new FrameLayout.LayoutParams(width,Math.max(1,(int)((double)width*b.getHeight()/b.getWidth()))));
    }
    static void pages(LinearLayout root,int[] index,int count,Runnable render){
        if(count<=1)return;
        LinearLayout bar=new LinearLayout(root.getContext());root.addView(bar);
        Button left=new Button(root.getContext()),right=new Button(root.getContext());
        TextView label=new TextView(root.getContext());label.setGravity(Gravity.CENTER);
        left.setText("上一页");right.setText("下一页");bar.addView(left);
        bar.addView(label,new LinearLayout.LayoutParams(0,-2,1f));bar.addView(right);
        Runnable update=()->{label.setText((index[0]+1)+" / "+count);left.setEnabled(index[0]>0);right.setEnabled(index[0]+1<count);};
        left.setOnClickListener(v->{index[0]--;update.run();render.run();});
        right.setOnClickListener(v->{index[0]++;update.run();render.run();});update.run();
    }
}
