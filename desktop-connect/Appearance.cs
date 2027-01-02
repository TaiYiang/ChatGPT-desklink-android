using System;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Interop;
using System.Runtime.InteropServices;
using Microsoft.Win32;

partial class DeskLink {
    const string ThemeKey=@"Software\DeskLink";
    static readonly string[,] Palette={
        {"Page","#F3F6FA","#101923"},
        {"Card","White","#1B2938"},
        {"Text","#192A40","#ECF3FA"},
        {"Body","#596A7F","#B4C5D5"},
        {"Border","#DFE6EF","#34495D"},
        {"Outline","#D7E0EC","#455B70"},
        {"Primary","#163750","#83E4C7"},
        {"OnPrimary","#FFFFFF","#0D302B"},
        {"Secondary","#E8EEF8","#2B4054"},
        {"Action","#28466D","#C9E2FD"},
        {"Success","#006C58","#83E4C7"},
        {"Positive","#006C58","#83E4C7"},
        {"Warning","#A04415","#FFBA8D"},
        {"Blue","#254E85","#A7C9FF"},
        {"Info","#EDF4FE","#21364D"},
        {"Recent","#3153B2","#AECFFF"},
        {"Selected","#DEF4EC","#173E38"},
        {"Hover","#DAE6F4","#344C65"}
    };
    static bool SystemDark(){
        try {
            return (int)Registry.GetValue(
                @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                "AppsUseLightTheme",1)==0;
        }catch{return false;}
    }
    static string ReadTheme(){
        try{
            var mode=Registry.GetValue(@"HKEY_CURRENT_USER\"+ThemeKey,"Theme","System") as string;
            if(mode=="Light"||mode=="Dark")return mode;
        }catch{}
        return "System";
    }
    string preference;
    bool? night;
    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref int value,int size);
    void TitleBar(){
        if(sample)return;
        var hwnd=new WindowInteropHelper(ui).Handle;
        if(hwnd==IntPtr.Zero)return;
        int dark=night==true?1:0;
        try{
            if(DwmSetWindowAttribute(hwnd,20,ref dark,4)!=0)
                DwmSetWindowAttribute(hwnd,19,ref dark,4);
        }catch(DllNotFoundException){}catch(EntryPointNotFoundException){}
    }
    Brush Ink(string name){return (Brush)ui.FindResource(name);}
    void RefreshTheme(){
        bool dark=preference=="Dark"||(preference=="System"&&SystemDark());
        if(night==dark)return;
        night=dark;
        var converter=new BrushConverter();
        for(int i=0;i<Palette.GetLength(0);i++){
            Brush color=(Brush)converter.ConvertFromInvariantString(Palette[i,dark?2:1]);
            color.Freeze();
            ui.Resources[Palette[i,0]]=color;
        }
        TitleBar();
        // Repaint generated project rows without refreshing the host or touching pairing.
        if(rows.Length!=0)Draw();
    }
    void InitializeAppearance(){
        using(var stream=typeof(DeskLink).Assembly.GetManifestResourceStream("desk.png")){
            var icon=BitmapFrame.Create(stream,BitmapCreateOptions.PreservePixelFormat,BitmapCacheOption.OnLoad);
            icon.Freeze();
            ui.Icon=icon;
            Get<Image>("Logo").Source=icon;
        }
        ui.SourceInitialized+=(s,e)=>TitleBar();
        ui.Activated+=(s,e)=>RefreshTheme();
        preference=sample?"System":ReadTheme();
        foreach(string name in new[]{"System","Light","Dark"}){
            var option=Get<RadioButton>("Theme"+name);
            option.IsChecked=name==preference;
            option.Checked+=(s,e)=>{
                preference=name;
                RefreshTheme();
                if(!sample){
                    try{Registry.SetValue(@"HKEY_CURRENT_USER\"+ThemeKey,"Theme",name);}
                    catch{Label("Error").Text="本次主题已切换，但无法保存偏好。";}
                }
            };
        }
        RefreshTheme();
    }
}
