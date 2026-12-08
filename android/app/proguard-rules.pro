# Keep WebView @JavascriptInterface bridges intact under R8 minification
-keepclassmembers class com.cligames.gogu.MainActivity$* {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.cligames.gogu.MainActivity { *; }
-keep class com.cligames.gogu.MainActivity$* { *; }

# Preserve readable stack traces for Firebase Crashlytics & Google Play Console
-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*
