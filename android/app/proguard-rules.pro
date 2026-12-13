# Keep AndroidBridge JavascriptInterface methods
-keepclassmembers class com.asciicam.app.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
