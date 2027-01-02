# Framework creates these by their manifest names.
-keep public class app.desklink.mobile.Main { public <init>(); }
-keep public class app.desklink.mobile.Scan { public <init>(); }
-keep public class app.desklink.mobile.UpdateProvider { public <init>(); }
# Mode names are persisted across releases.
-keep enum app.desklink.mobile.Tone$Mode { *; }
-keepattributes *Annotation*,InnerClasses,EnclosingMethod,Signature
-renamesourcefileattribute SourceFile
# EnumMap reads ResultMetadataType.values() reflectively on every successful scan.
-keep enum com.google.zxing.ResultMetadataType { *; }
-keep enum com.google.zxing.common.CharacterSetECI { *; }
