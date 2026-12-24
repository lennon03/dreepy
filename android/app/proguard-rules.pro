# the core's Kotlin bindings are reached by JNA, by name
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-keep class app.dreepy.core.** { *; }
-dontwarn java.awt.**
# reached by name from C++ (the USB driver's bridge and listeners, copied: tools/sync-usb-upstream.sh)
-keep class com.bitperfect.usbbridge.nativebridge.** { *; }
-keep class * implements com.bitperfect.usbbridge.nativebridge.** { *; }
