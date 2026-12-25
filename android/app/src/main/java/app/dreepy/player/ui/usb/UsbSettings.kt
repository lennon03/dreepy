package app.dreepy.player.ui.usb

import app.dreepy.player.playback.DecodeCheck
import app.dreepy.player.usb.LiveMeter
import app.dreepy.player.usb.DriverStats
import android.os.SystemClock
import java.util.Locale
import android.widget.Toast
import android.os.Build
import android.content.ClipboardManager
import android.content.ClipData
import app.dreepy.player.usb.STEP_CHOICES
import app.dreepy.player.ui.sound.NumberRow
import app.dreepy.player.usb.DacGain
import androidx.compose.ui.graphics.Color
import app.dreepy.player.ui.common.DangerButton
import app.dreepy.player.ui.common.Pick
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.MaterialTheme
import app.dreepy.player.ui.common.SoftButton
import app.dreepy.player.ui.sound.Chevron
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import app.dreepy.player.ui.common.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import app.dreepy.player.ui.common.Slider
import app.dreepy.player.ui.common.Switch
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.theme.Dreepy
import app.dreepy.player.usb.Formats
import app.dreepy.player.ui.common.askUnrestricted
import app.dreepy.player.usb.RouteChoice
import app.dreepy.player.usb.UsbUi
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode

/** Settings, Advanced: USB DAC output. */
@Composable
fun UsbSettings(graph: AppGraph) {
    val usb = graph.usb
    val ui by usb.ui.collectAsStateWithLifecycle()
    val player by graph.player.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(Unit) {
        while (true) {
            usb.refresh()
            delay(1000)
        }
    }
    UsbCard(
        ui = ui,
        playerPure = player.pure,
        // a DAC plays with the screen off for hours: Android is asked to leave the app running
        onOn = { usb.setOn(it); if (it) askUnrestricted(context) },
        onDevice = usb::setDac,
        onRoute = { usb.setRoute(it) },
        onPure = usb::setPure,
        onAllow = usb::allow,
        onVolume = usb::setDacVolume,
        onFollow = usb::setFollow,
        onFull = usb::setFull,
        onPreamp = usb::setDacPreamp,
        onLimit = usb::setDacLimit,
        onSteps = usb::setDacSteps,
        onLive = usb::live,
        onSound = {
            val of = graph.sound.live.value
            fun db(v: Double) = String.format(Locale.US, "%.1f", v)
            "level sent: ${usb.sentPeakDb()?.let { db(it) + " dBFS" } ?: "silence"}\n" +
                "processing: ${if (graph.player.state.value.pure) "none (Pure)" else "song ${db(of.replayGainDb)}, player volume ${db(of.playerVolumeDb)}, " +
                    "volume cap ${db(of.capCutDb)}, clipping ${db(of.clipCutDb)} dB, muted as too loud: ${if (of.silent) "yes" else "no"}"}"
        },
    )
}

private const val FULL =
    "Dreepy sets the DAC’s own volume to full and turns the sound down itself, to the level you hear now. It puts the DAC " +
        "back when it lets go. If Dreepy is force-closed or crashes, the DAC stays at full until you unplug it, and anything " +
        "played through it is at full level."

/** What waits for a warning to be confirmed. */
private sealed interface Asking {
    data object On : Asking
    data object Pure : Asking
    data class Route(val to: RouteChoice) : Asking
    data object Full : Asking
}

private const val LOUD = "The phone’s volume does nothing here, so songs can be far louder than you are used to. " +
    "With Android’s bit-perfect mixer, the volume keys do nothing either: set the volume on the DAC. Where Android cannot, " +
    "Dreepy drives the DAC itself: the keys then move the DAC’s own volume, which starts at -20\u00a0dB. " +
    "A DAC without a volume control plays at full level. A playing song will pause."

private const val LIMITS = "32-bit integer files play with 24-bit precision, Opus at 48\u00a0kHz, Atmos processed."

@Composable
fun UsbCard(
    ui: UsbUi,
    playerPure: Boolean,
    onOn: (Boolean) -> Unit,
    onDevice: (String?) -> Unit,
    onRoute: (RouteChoice) -> Unit,
    onPure: (Boolean) -> Unit,
    onAllow: () -> Unit,
    onVolume: (Double) -> Unit,
    onFollow: (Boolean) -> Unit,
    onFull: (Boolean) -> Unit = {},
    onPreamp: (Double) -> Unit = {},
    onLimit: (Int) -> Unit = {},
    onSteps: (Int) -> Unit = {},
    onLive: () -> DriverStats? = { null },
    onSound: () -> String = { "" },
) {
    var asking by remember { mutableStateOf<Asking?>(null) }
    var details by remember { mutableStateOf(false) }
    // why it cannot be switched on here at all
    val problem = ui.problem ?: if (ui.devices.isEmpty()) "Connect a USB DAC" else null

    val confirm = {
        val what = asking
        asking = null
        when (what) {
            Asking.On -> onOn(true)
            Asking.Pure -> onPure(true)
            Asking.Full -> onFull(true)
            is Asking.Route -> onRoute(what.to)
            null -> {}
        }
    }

    @Composable
    fun loudWarning(go: String) = Warning("Turn your DAC or amplifier down first.", LOUD, go, confirm) { asking = null }

    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Dreepy.bg1).border(1.dp, Dreepy.border, RoundedCornerShape(16.dp)),
    ) {
        val usable = ui.on || problem == null
        val wanted = ui.on || asking == Asking.On
        Line(
            "USB DAC output",
            if (!ui.on && problem != null) problem else "No Android resampling, mixing or volume",
            modifier = Modifier.toggleable(wanted, usable, Role.Switch) { on ->
                asking = if (on) Asking.On else null
                if (!on) onOn(false)
            },
        ) { Toggle(wanted, usable) }
        if (asking == Asking.On) loudWarning("Turn on")
        if (ui.on) {
            Divider()
            Line("DAC", "") {
                val names = ui.devices.map { it.name }
                val gone = ui.device?.takeIf { it !in names }
                Choice(
                    "DAC",
                    ui.device?.let { if (it == gone) "$it (not connected)" else it } ?: "Whichever is connected",
                    listOf(null to "Whichever is connected") + names.map { it to it } + listOfNotNull(gone?.let { it to "$it (not connected)" }),
                    ui.device,
                    onDevice,
                )
            }
            Divider()
            Line("Route", "An unusable route plays the normal way") {
                Choice("Route", ui.route.label, RouteChoice.entries.map { it to it.label }, ui.route) {
                    asking = if (it == ui.route) null else Asking.Route(it)
                }
            }
            if (asking is Asking.Route) loudWarning("Change route")
            Divider()
            NumberRow("DAC preamp", ui.preampDb, DacGain.PREAMP_MIN..0.0, 0.5, onPreamp, "Only for the DAC, and only downwards", 1, "dB")
            Divider()
            NumberRow(
                "DAC volume limit", ui.limit.toDouble(), DacGain.LIMIT_MIN.toDouble()..100.0, 1.0, { onLimit(it.roundToInt()) },
                "Only for the DAC. At 0 dB and 100% the samples are not touched", 0, "%",
            )
            Divider()
            Line("Volume steps", "Presses from silent to full") {
                Choice("Volume steps", "${ui.steps}", STEP_CHOICES.map { it to "$it" }, ui.steps, onSteps)
            }
            Divider()
            val pure = ui.pure || asking == Asking.Pure
            Line(
                "Pure", "File samples go to the DAC unprocessed",
                modifier = Modifier.toggleable(pure, role = Role.Switch) { on ->
                    asking = if (on) Asking.Pure else null
                    if (!on) onPure(false)
                },
            ) { Toggle(pure) }
            if (asking == Asking.Pure) {
                Warning(
                    "Turn your DAC or amplifier down first.",
                    "No loudness matching, equalizer, boost, ReplayGain, the phone's volume limit or player volume. Only the " +
                        "DAC preamp and DAC limit above still apply. $LIMITS A playing song will pause.",
                    "Turn on Pure",
                    confirm,
                ) { asking = null }
            } else if (ui.pure) {
                Divider()
                Line(if (playerPure) "Pure is on" else "Pure is waiting", "${pureNow(ui, playerPure)} $LIMITS", Dreepy.lit)
            }
            now(ui, playerPure)?.let { (short, long) ->
                Divider()
                Line(short, long)
            }
            if (ui.needsPermission) {
                Box(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 12.dp)) { Button(onAllow) { Text("Allow USB access") } }
            }
            if (ui.route != RouteChoice.MIXER) {
                Divider()
                val full = ui.full || asking == Asking.Full
                Line(
                    "DAC at full, volume in Dreepy", "DAC stays at full; volume keys work in Dreepy. Its USB driver only",
                    modifier = Modifier.toggleable(full, role = Role.Switch) { on ->
                        asking = if (on) Asking.Full else null
                        if (!on) onFull(false)
                    },
                ) { Toggle(full) }
                if (asking == Asking.Full) Warning("If Dreepy is forced to close, the DAC stays at full.", FULL, "Turn on", confirm) { asking = null }
            }
            val driven = ui.active && ui.status?.driver != null
            val volume = ui.status?.volume
            Divider()
            if (driven && volume != null) {
                Line("DAC volume", "${volume.db.roundToInt()}\u00a0dB. Volume keys move it too")
                // the thumb stays under the finger while the DAC catches up
                var dragged by remember { mutableStateOf<Float?>(null) }
                Slider(
                    value = dragged ?: volume.db.toFloat(),
                    onValueChange = { dragged = it; onVolume(it.toDouble()) },
                    onValueChangeFinished = { dragged = null },
                    valueRange = volume.min.toFloat()..volume.max.toFloat(),
                    modifier = Modifier.padding(horizontal = 16.dp).semantics { contentDescription = "DAC volume" },
                )
                Divider()
                Line(
                    "Follow DAC volume (experimental)", "Boost uses the DAC’s dB. Some DACs report it wrong",
                    modifier = Modifier.toggleable(ui.follow, role = Role.Switch, onValueChange = onFollow),
                ) { Toggle(ui.follow) }
            } else if (driven) {
                Line("This DAC has no volume control: it plays at full level.", "Turn down the amplifier or headphones.", Dreepy.warn)
            } else {
                Line("Volume", "Set it on the DAC or amplifier")
            }
        }
        Divider()
        Row(
            Modifier.fillMaxWidth().clickable(role = Role.Button) { details = !details }
                .semantics { stateDescription = if (details) "Shown" else "Hidden" }.heightIn(min = 52.dp).padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Diagnostics", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = Dreepy.text2)
            Chevron(details)
        }
        if (details) {
            val context = LocalContext.current
            // watched ten times a second while this is open
            var live by remember { mutableStateOf("") }
            LaunchedEffect(Unit) {
                val meter = LiveMeter()
                while (true) {
                    live = onLive()?.let { meter.add(SystemClock.elapsedRealtime(), it.feedbackHz, it.transfers) + "\n" + onSound() } ?: ""
                    delay(100)
                }
            }
            Text(
                "Copy diagnostics",
                Modifier.fillMaxWidth().clickable(role = Role.Button) {
                    context.getSystemService(ClipboardManager::class.java)
                        .setPrimaryClip(ClipData.newPlainText("Dreepy diagnostics", figures(ui, playerPure, live)))
                    // Android 13 and on says so itself
                    if (Build.VERSION.SDK_INT < 33) Toast.makeText(context, "Copied", Toast.LENGTH_SHORT).show()
                }.heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 14.dp),
                color = MaterialTheme.colorScheme.primary,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
            )
            SelectionContainer {
                Text(
                    figures(ui, playerPure, live),
                    Modifier.padding(start = 16.dp, end = 16.dp, bottom = 12.dp),
                    color = Dreepy.text2,
                    fontSize = 11.sp,
                    lineHeight = 16.sp,
                    fontFamily = FontFamily.Monospace,
                )
            }
        }
    }
}

/** The sound's way now, short and long. It says bit-perfect mixer only when Android has confirmed it. */
internal fun now(ui: UsbUi, playerPure: Boolean): Pair<String, String>? {
    if (!ui.on) return null
    val s = ui.status
    if (ui.active && s != null) {
        val khz = Formats.khz(s.rate)
        val what = "$khz, ${s.bits}-bit to ${s.device}"
        val chain = if (playerPure) "Pure: no Dreepy processing." else "Dreepy’s equalizer, loudness and volume still apply."
        val driver = s.driver
        if (driver != null) {
            val own = "$what, through Dreepy’s USB driver. $chain"
            if (s.confirmed) return "Direct to DAC" to own
            val why = if (driver.rateConfirmed) "Play a song." else "The DAC has not confirmed the rate."
            return "Sent to the DAC" to "$own $why"
        }
        return if (s.confirmed) {
            "Direct to DAC" to "$what. Bit-perfect mixer confirmed: no Android volume. $chain"
        } else {
            "Sent to the DAC" to "$what. Bit-perfect mixer not confirmed: play a song."
        }
    }
    return ui.note?.let { "Playing the normal way" to it } ?: ("Waiting" to "Applies to the next song.")
}

/** What Pure does to the song at hand, and only as far as that is true. */
internal fun pureNow(ui: UsbUi, playerPure: Boolean): String {
    if (!ui.active) return "Only while playing to the DAC."
    if (!playerPure) return "Not for this song: Atmos plays processed."
    val skipped = "Skipped: equalizer, boost, ReplayGain, preamp, loudness, volume limit, player volume, spatial. The DAC’s own preamp and limit still apply."
    val s = ui.status
    return when {
        s?.turnedDown == true -> "$skipped Not bit-perfect: turned down for the DAC at full."
        s?.sourceBits == 32 -> "$skipped 32-bit file at 24-bit precision: not bit-perfect."
        s == null || s.sourceBits == 0 -> "$skipped This file has no integer samples to keep bit for bit."
        !s.exact -> "$skipped Samples are not kept exactly."
        s.bitPerfect -> "$skipped ${s.sourceBits}-bit samples reach the DAC unchanged (bit-perfect)."
        else -> "$skipped ${s.sourceBits}-bit samples leave unchanged; DAC route not confirmed."
    }
}

/** The figures to read out when something is wrong. */
internal fun figures(ui: UsbUi, playerPure: Boolean, live: String = ""): String {
    val s = ui.status
    val d = s?.driver
    val m = s?.mixer
    return buildList {
        add("Android API ${ui.sdk}")
        add("route chosen: ${ui.route.id}, Pure: ${if (!ui.pure) "off" else if (playerPure) "on" else "waiting"}")
        add("route: " + if (s == null) "none" else if (d != null) "Dreepy's USB driver" else "Android's bit-perfect mixer")
        add("own driver: ${ui.driverProblem ?: "available"}")
        if (ui.devices.isEmpty()) add("no USB DAC")
        for (device in ui.devices) {
            val formats = device.formats.joinToString(" ") { "${it.rate}/${it.bits}" }
            add("${device.name}: ${formats.ifEmpty { "no bit-perfect format" }}")
        }
        add(if (s == null) "open: no" else "open: ${s.rate}\u00a0Hz, ${s.bits}-bit (file ${if (s.sourceBits == 0) "-" else s.sourceBits})")
        if (d != null) {
            val feedback = if (d.feedbackHz > 0) ", DAC asks ${d.feedbackHz}\u00a0Hz" else ""
            add("rate reported by the DAC: ${if (d.rateConfirmed) "yes" else "no"}, transfers: ${d.transfers}, errors: ${d.errors}$feedback")
            add("DAC volume: " + (s.volume?.let { "${it.db}\u00a0dB (${it.min} to ${it.max})" } ?: "no control"))
        }
        if (m != null) {
            add("track: ${m.trackRate}\u00a0Hz encoding ${m.trackEncoding}")
            add("accepted by Android: ${m.accepted}")
            add("routed to: ${m.routed.ifEmpty { "-" }}")
        }
        add("underruns: ${d?.underruns ?: m?.underruns ?: "-"}, ran empty: ${s?.starved ?: "-"}, dropped: ${s?.dropped ?: "-"}")
        add("sent: ${s?.written ?: "-"} frames, waiting: ${s?.queued ?: "-"}")
        val speed = s?.speed?.takeIf { it > 0 }?.let { String.format(Locale.US, "%.1f%% of real time", it * 100) } ?: "play a few seconds"
        add("speed: $speed, skipped: ${s?.skipped ?: "-"} frames")
        val given = DecodeCheck.ratio
        add("decoder: " + if (given > 0) String.format(Locale.US, "%.0f%% of the sound it is fed", given * 100) else "play a few seconds")
        if (DecodeCheck.decoder.isNotEmpty()) add(DecodeCheck.decoder)
        if (live.isNotEmpty()) add(live)
        add("note: ${ui.note ?: "-"}")
        d?.report?.takeIf { it.isNotEmpty() }?.let(::add)
    }.joinToString("\n")
}

@Composable
private fun Divider() = HorizontalDivider(Modifier.padding(start = 16.dp), color = Dreepy.border)

@Composable
private fun Line(
    title: String, small: String, color: androidx.compose.ui.graphics.Color = Dreepy.text, modifier: Modifier = Modifier,
    control: @Composable () -> Unit = {},
) {
    Row(modifier.fillMaxWidth().heightIn(min = 56.dp).padding(16.dp, 10.dp), verticalAlignment = Alignment.CenterVertically) {
        // a change of the sound's way is said aloud
        Column(Modifier.weight(1f).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }) {
            Text(title, color = color, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            if (small.isNotEmpty()) Text(small, color = Dreepy.text2, fontSize = 13.sp, lineHeight = 18.sp)
        }
        Spacer(Modifier.width(12.dp))
        control()
    }
}

@Composable
private fun Toggle(checked: Boolean, enabled: Boolean = true) {
    Switch(checked, null, enabled = enabled)
}

@Composable
private fun <T> Choice(label: String, current: String, options: List<Pair<T, String>>, chosen: T, onPick: (T) -> Unit) =
    Pick(label, options, chosen, onPick, shown = current)

@Composable
private fun Warning(bold: String, text: String, go: String, onGo: () -> Unit, onCancel: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(16.dp, 4.dp, 16.dp, 12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // red whatever the accent is: this one is about ears
        val red = Color(0xFFE5152F)
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(red).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text("YOU’LL FRY YOUR EARS", color = Color.White, fontSize = 24.sp, lineHeight = 28.sp, fontWeight = FontWeight.Black)
            Text("Unplug your headphones first.", color = Color.White, fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.Bold)
        }
        Text(bold, color = red, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Text(text, color = Dreepy.text2, fontSize = 13.sp, lineHeight = 18.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            DangerButton(onGo, red) { Text(go) }
            SoftButton(onCancel) { Text("Cancel") }
        }
    }
}
