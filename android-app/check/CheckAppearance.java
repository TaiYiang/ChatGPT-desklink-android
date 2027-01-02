package app.desklink.mobile;

import static app.desklink.mobile.Tone.*;

public final class CheckAppearance {
    private static double linear(int channel){
        double x=(channel&255)/255.0;
        return x<=0.04045?x/12.92:Math.pow((x+0.055)/1.055,2.4);
    }
    private static double luminance(int c){
        return linear(c>>16)*0.2126+linear(c>>8)*0.7152+linear(c)*0.0722;
    }
    public static void main(String[] args){
        if(Mode.read("unknown")!=Mode.SYSTEM||Mode.read(null)!=Mode.SYSTEM)throw new AssertionError();
        Tone[][] pairs={{INK,CARD},{BODY,CARD},{INK,BASE},{BODY,BASE},{ACCENT,PALE},{INK,PALE},{BLUE,PALE},
            {BLUE,CARD},{BLUE,BASE},{BLUE,INFO},{BODY,INFO},{RUST,WARNING},{RUST,BASE},{ON_PRIMARY,PRIMARY},
            {INK,SECONDARY},{BODY,SECONDARY},{HERO_TEXT,HERO},{HERO_BODY,HERO},{HERO_SYNC,HERO}};
        for(boolean dark:new boolean[]{false,true}){
            if(Mode.SYSTEM.night(dark)!=dark||Mode.LIGHT.night(dark)||!Mode.DARK.night(dark))throw new AssertionError();
            for(Mode m:Mode.values())if(Mode.read(m.name())!=m)throw new AssertionError();
            for(Tone[] pair:pairs){
                double a=luminance(pair[0].color(dark)),b=luminance(pair[1].color(dark));
                double contrast=(Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
                if(contrast<4.5)throw new AssertionError(pair[0]+"/"+pair[1]+" night="+dark+" contrast="+contrast);
            }
        }
        System.out.println("PASS theme selection, saved modes, invalid preference and "+(pairs.length*2)+" contrast checks");
    }
}
