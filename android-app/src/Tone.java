package app.desklink.mobile;

// Keep semantic roles distinct even when two roles share a color in one theme.
enum Tone {
    BASE(0xfff1f5f8,0xff101923), CARD(0xffffffff,0xff1b2938),
    INK(0xff152f47,0xffecf3fa), BODY(0xff51687a,0xffb4c5d5),
    PRIMARY(0xff163750,0xff83e4c7), ON_PRIMARY(0xffffffff,0xff0d302b),
    SECONDARY(0xffe1eaf0,0xff2b4054), LINE(0xffe1e8ee,0xff36495e),
    ACCENT(0xff006c59,0xff83e4c7), PALE(0xffdef4ec,0xff173e38),
    BLUE(0xff325aa2,0xffa7c9ff), INFO(0xffeef2fa,0xff243752),
    RUST(0xff994616,0xffffba8d), WARNING(0xffffeee2,0xff4c3224),
    HERO(0xff152f47,0xff193449), HERO_TEXT(0xffffffff,0xfff1f8ff),
    HERO_BODY(0xffd5e6ee,0xffc5dbe9), HERO_SYNC(0xffc0ecdf,0xffa5eddb);

    private final int light,dark;
    Tone(int light,int dark){this.light=light;this.dark=dark;}
    int color(boolean night){return night?dark:light;}

    enum Mode {
        SYSTEM("跟随系统"),LIGHT("浅色"),DARK("深色");
        final String label;
        Mode(String label){this.label=label;}
        boolean night(boolean systemNight){return this==SYSTEM?systemNight:this==DARK;}
        static Mode read(String value){
            for(Mode m:values())if(m.name().equals(value))return m;
            return SYSTEM;
        }
    }
}
