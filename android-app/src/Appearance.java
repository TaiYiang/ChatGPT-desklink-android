package app.desklink.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.widget.EditText;
import android.widget.TextView;
import java.util.WeakHashMap;
import static app.desklink.mobile.Tone.*;

final class Appearance {
    private final SharedPreferences prefs;
    // The live layout owns the widgets. Removed conversations must be collectable.
    private final WeakHashMap<TextView,Tone> labels=new WeakHashMap<>();
    private final WeakHashMap<GradientDrawable,Tone> backgrounds=new WeakHashMap<>();
    private final Activity activity;
    private boolean dark;
    private Mode mode;

    Appearance(Activity a){
        activity=a;
        prefs=a.getSharedPreferences("appearance",Context.MODE_PRIVATE);
        mode=Mode.read(prefs.getString("theme","SYSTEM"));
        dark=night();
        a.setTheme(fullscreenTheme());
        bars(a.getWindow());
    }
    private boolean night(){
        int ui=activity.getResources().getConfiguration().uiMode;
        return mode.night((ui&Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES);
    }
    Mode mode(){return mode;}
    void select(Mode next){
        if(mode==next)return;
        mode=next;
        prefs.edit().putString("theme",mode.name()).apply();
        refresh();
    }
    void refresh(){
        boolean next=night();
        if(dark==next)return;
        dark=next;
        activity.setTheme(fullscreenTheme());
        bars(activity.getWindow());
        backgrounds.forEach((d,t)->d.setColor(t.color(dark)));
        labels.forEach(this::paint);
    }
    void ink(TextView v,Tone t){labels.put(v,t);paint(v,t);}
    private void paint(TextView v,Tone t){
        v.setTextColor(t.color(dark));
        v.setLinkTextColor(BLUE.color(dark));
        if(v instanceof EditText)v.setHintTextColor(BODY.color(dark));
        if(v instanceof SendButton)v.setHintTextColor(ON_PRIMARY.color(dark));
    }
    GradientDrawable surface(Tone t,int radius){
        GradientDrawable d=new GradientDrawable();
        d.setColor(t.color(dark));d.setCornerRadius(radius);
        backgrounds.put(d,t);return d;
    }
    AlertDialog.Builder alert(){
        return new AlertDialog.Builder(activity,dark?android.R.style.Theme_Material_Dialog_Alert:
            android.R.style.Theme_Material_Light_Dialog_Alert);
    }
    int fullscreenTheme(){
        return dark?android.R.style.Theme_Material_NoActionBar:android.R.style.Theme_Material_Light_NoActionBar;
    }
    @SuppressWarnings("deprecation")
    void bars(Window window){
        int base=BASE.color(dark);
        window.setBackgroundDrawable(new ColorDrawable(base));
        window.setStatusBarColor(base);window.setNavigationBarColor(base);
        View decor=window.getDecorView();
        if(Build.VERSION.SDK_INT>=29)decor.setForceDarkAllowed(false);
        if(Build.VERSION.SDK_INT>=30){
            int mask=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController controller=window.getInsetsController();
            if(controller!=null)controller.setSystemBarsAppearance(dark?0:mask,mask);
            else decor.post(()->{
                WindowInsetsController attached=decor.getWindowInsetsController();
                if(attached!=null)attached.setSystemBarsAppearance(dark?0:mask,mask);
            });
        }else{
            int mask=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            decor.setSystemUiVisibility((decor.getSystemUiVisibility()&~mask)|(dark?0:mask));
        }
    }
}
