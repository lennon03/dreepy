package app.dreepy.player.usb;

import java.util.function.Function;
import java.util.function.Supplier;

/** Which way to the DAC is tried. Each way answers null when it opened, else why not. Plain Java (android/usb-harness). */
public final class Route {

    private Route() {}

    /**
     * choice: "mixer" or "usb" forces that way and never tries the other; anything else is automatic: Android's mixer, else our driver.
     * needed: this DAC needed the driver before. driver gets why the mixer failed, or null.
     */
    public static String open(String choice, boolean needed, Supplier<String> mixer, Function<String, String> driver) {
        if ("mixer".equals(choice)) return mixer.get();
        if ("usb".equals(choice) || needed) return driver.apply(null);
        String why = mixer.get();
        return why == null ? null : driver.apply(why);
    }
}
