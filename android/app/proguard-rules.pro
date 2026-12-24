# the core's Kotlin bindings are reached by JNA, by name
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-keep class app.dreepy.core.** { *; }
-dontwarn java.awt.**
# called from C++
-keep class app.dreepy.player.usb.** { *; }
