package app.desklink.mobile;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.widget.Button;

// The circle, arrow, queue mark and stop square don't depend on the phone's symbol fonts.
final class SendButton extends Button {
    private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path=new Path();
    private final RectF arc=new RectF(6,6,38,38);
    private SendState.Action action=SendState.Action.SEND;
    SendButton(Context context){
        super(context);
        setAllCaps(false);setMinWidth(0);setMinimumWidth(0);setMinHeight(0);setMinimumHeight(0);
        setBackground(null);setPadding(0,0,0,0);setTextSize(13);
    }
    void show(SendState.Action next,boolean enabled){
        if(action==next&&enabled==isEnabled()&&getContentDescription()!=null)return;
        action=next;setEnabled(enabled);setAlpha(enabled?1f:0.56f);
        setContentDescription(next.label);setTooltipText(next.label);invalidate();
    }
    @Override protected void onDraw(Canvas canvas){
        canvas.save();
        canvas.scale(getWidth()/44f,getHeight()/44f);
        paint.setColor(getCurrentTextColor());paint.setStyle(Paint.Style.FILL);
        canvas.drawCircle(22,22,20,paint);
        paint.setColor(getHintTextColors().getDefaultColor());
        paint.setStrokeWidth(2.6f);paint.setStrokeCap(Paint.Cap.ROUND);paint.setStrokeJoin(Paint.Join.ROUND);
        if(action==SendState.Action.STOP||action==SendState.Action.RUNNING){
            canvas.drawRoundRect(15,15,29,29,3,3,paint);
        }else if(action==SendState.Action.SEND||action==SendState.Action.QUEUE){
            paint.setStyle(Paint.Style.STROKE);
            float y=action==SendState.Action.QUEUE?17:13;
            if(y==17)canvas.drawLine(14,11,30,11,paint);
            canvas.drawLine(22,y,22,31,paint);path.reset();
            path.moveTo(14,y+8);path.lineTo(22,y);path.lineTo(30,y+8);canvas.drawPath(path,paint);
        }else if(action==SendState.Action.QUEUED||action==SendState.Action.WAITING){
            paint.setStyle(Paint.Style.STROKE);
            canvas.drawCircle(22,22,10,paint);canvas.drawLine(22,16,22,22,paint);canvas.drawLine(22,22,27,25,paint);
        }else{
            paint.setStyle(Paint.Style.STROKE);
            canvas.drawArc(arc,(android.os.SystemClock.uptimeMillis()%900)*0.4f,240,false,paint);
            postInvalidateOnAnimation();
        }
        canvas.restore();
    }
}
