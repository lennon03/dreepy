package app.dreepy.player.ui.usb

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
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
    )
}

private const val FULL =
    "The DAC's own volume is set to full and Dreepy turns the sound down instead, at the level you hear now. The DAC is put " +
        "back when Dreepy lets go of it. If Dreepy is force-closed or crashes, the DAC stays at full until you unplug it, and " +
        "whatever plays through it then is at full level."

/** What waits for a warning to be confirmed. */
private sealed interface Asking {
    data object On : Asking
    data object Pure : Asking
    data class Route(val to: RouteChoice) : Asking
    data object Full : Asking
}

private const val LOUD = "The phone's volume does nothing to this output, so songs can be far louder than you are used to. " +
    "With Android's bit-perfect mixer, the volume keys do nothing either: set the volume on the DAC. Where Android cannot " +
    "do it, Dreepy drives the DAC itself: the volume keys then move the DAC's own volume, which starts at -20 dB. " +
    "A DAC without a volume control of its own plays at full level. A song that is playing will pause."

private const val LIMITS = "A 32-bit integer file is carried with 24-bit precision, Opus is always decoded at 48 kHz, " +
    "and Atmos plays as a processed render."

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
) {
    var asking by remember { mutableStateOf<Asking?>(null) }
    var details by remember { mutableStateOf(false) }
    // why it cannot be switched on here at all
    val problem = ui.problem ?: if (ui.devices.isEmpty()) "No USB DAC is connected" else null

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
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Dreepy.bg1).border(1.dp, Dreepy.border, RoundedCornerShape(12.dp)),
    ) {
        Line(
            "USB DAC output",
            if (!ui.on && problem != null) problem else "Send the sound to the DAC without Android resampling, mixing or turning it down",
        ) {
            val usable = ui.on || problem == null
            Toggle("USB DAC output", ui.on || asking == Asking.On, usable) { on ->
                asking = if (on) Asking.On else null
                if (!on) onOn(false)
            }
        }
        if (asking == Asking.On) loudWarning("Turn on")
        if (ui.on) {
            Divider()
            Line("DAC", "A chosen DAC is never replaced by another one") {
                val names = ui.devices.map { it.name }
                val gone = ui.device?.takeIf { it !in names }
                Choice(
                    "DAC",
                    ui.device?.let { if (it == gone) "$it (not connected)" else it } ?: "Whichever is connected",
                    listOf(null to "Whichever is connected") + names.map { it to it } + listOfNotNull(gone?.let { it to "$it (not connected)" }),
                    onDevice,
                )
            }
            Divider()
            Line("Route", "A chosen route that cannot be used plays the normal way") {
                Choice("Route", ui.route.label, RouteChoice.entries.map { it to it.label }) {
                    asking = if (it == ui.route) null else Asking.Route(it)
                }
            }
            if (asking is Asking.Route) loudWarning("Change route")
            Divider()
            Line("Pure", "Send the file's samples to the DAC with none of Dreepy's processing") {
                Toggle("Pure", ui.pure || asking == Asking.Pure) { on ->
                    asking = if (on) Asking.Pure else null
                    if (!on) onPure(false)
                }
            }
            if (asking == Asking.Pure) {
                Warning(
                    "Turn your DAC or amplifier down first.",
                    "Songs are no longer matched in loudness, and Dreepy cannot turn anything down: no equalizer, boost, " +
                        "ReplayGain, volume limit or player volume. $LIMITS A song that is playing will pause.",
                    "Turn on Pure",
                    confirm,
                ) { asking = null }
            } else if (ui.pure) {
                Divider()
                Line(if (playerPure) "Pure is on" else "Pure is waiting", "${pureNow(ui, playerPure)} $LIMITS", Dreepy.accent)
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
                Line("DAC at full, volume in Dreepy", "The DAC's own control stays at full; the volume keys turn the sound down in the app. Dreepy's USB driver only") {
                    Toggle("DAC at full, volume in Dreepy", ui.full || asking == Asking.Full) { on ->
                        asking = if (on) Asking.Full else null
                        if (!on) onFull(false)
                    }
                }
                if (asking == Asking.Full) Warning("If Dreepy is forced to close, the DAC stays at full.", FULL, "Turn on", confirm) { asking = null }
            }
            val driven = ui.active && ui.status?.driver != null
            val volume = ui.status?.volume
            Divider()
            if (driven && volume != null) {
                Line("DAC volume", "${volume.db.roundToInt()} dB. The volume keys move it too")
                Slider(
                    value = volume.db.toFloat(),
                    onValueChange = { onVolume(it.toDouble()) },
                    valueRange = volume.min.toFloat()..volume.max.toFloat(),
                    modifier = Modifier.padding(horizontal = 16.dp).semantics { contentDescription = "DAC volume" },
                )
                Divider()
                Line("Follow DAC volume (experimental)", "The loudness boost takes the DAC's dB as your volume. Some DACs don't change by the dB they report") {
                    Toggle("Follow DAC volume", ui.follow, onChange = onFollow)
                }
            } else if (driven) {
                Line("This DAC has no volume control: it plays at full level.", "Turn down the amplifier or headphones.", Dreepy.warn)
            } else {
                Line("Volume", "Set it on the DAC or amplifier")
            }
        }
        Divider()
        Text(
            "Diagnostics",
            Modifier.fillMaxWidth().clickable { details = !details }.padding(16.dp),
            color = Dreepy.text2,
            fontSize = 13.sp,
        )
        if (details) {
            SelectionContainer {
                Text(
                    figures(ui, playerPure),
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
        val chain = if (playerPure) "Pure: none of Dreepy's processing applies." else "Dreepy's equalizer, loudness and volume still apply."
        val driver = s.driver
        if (driver != null) {
            val own = "$what, through Dreepy's own USB driver: Android's mixer and volume are not in the way. $chain"
            if (s.confirmed) return "Direct to DAC" to "$own The DAC reported $khz and is taking the sound."
            val why = if (driver.rateConfirmed) "Nothing has gone out yet: play a song." else "The DAC has not reported its rate back."
            return "Sent to the DAC" to "$own $why"
        }
        return if (s.confirmed) {
            "Direct to DAC" to "$what. Android confirmed its bit-perfect mixer: no resampling, mixing or Android volume. $chain"
        } else {
            "Sent to the DAC" to "$what. Android has not confirmed the bit-perfect mixer yet: play a song."
        }
    }
    return ui.note?.let { "Playing the normal way" to it } ?: ("Waiting" to "Applies to the next song you play.")
}

/** What Pure does to the song at hand, and only as far as that is true. */
internal fun pureNow(ui: UsbUi, playerPure: Boolean): String {
    if (!ui.active) return "Applies only while the sound goes to the DAC. Right now songs are processed as usual."
    if (!playerPure) return "Not for this song: an Atmos render plays processed."
    val skipped = "On: equalizer, boost, ReplayGain, preamp, loudness, volume limit, player volume and spatial sound are skipped."
    val s = ui.status
    return when {
        s?.turnedDown == true -> "$skipped Dreepy's volume turns it down for the DAC at full, so the samples are not unchanged."
        s?.sourceBits == 32 -> "$skipped This 32-bit integer file is carried with 24-bit precision: not bit-perfect."
        s == null || s.sourceBits == 0 -> "$skipped This file has no integer samples of its own, so there is nothing to keep bit for bit."
        !s.exact -> "$skipped This file's samples are not kept exactly."
        s.bitPerfect -> "$skipped The file's ${s.sourceBits}-bit samples reach the DAC unchanged (bit-perfect)."
        else -> "$skipped The file's ${s.sourceBits}-bit samples leave unchanged; the route to the DAC is not confirmed yet."
    }
}

/** The figures to read out when something is wrong. */
internal fun figures(ui: UsbUi, playerPure: Boolean): String {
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
        add(if (s == null) "open: no" else "open: ${s.rate} Hz, ${s.bits}-bit (file ${if (s.sourceBits == 0) "-" else s.sourceBits})")
        if (d != null) {
            val feedback = if (d.feedbackHz > 0) ", DAC asks ${d.feedbackHz} Hz" else ""
            add("rate reported by the DAC: ${if (d.rateConfirmed) "yes" else "no"}, transfers: ${d.transfers}, errors: ${d.errors}$feedback")
            add("DAC volume: " + (s.volume?.let { "${it.db} dB (${it.min} to ${it.max})" } ?: "no control"))
        }
        if (m != null) {
            add("track: ${m.trackRate} Hz encoding ${m.trackEncoding}")
            add("accepted by Android: ${m.accepted}")
            add("routed to: ${m.routed.ifEmpty { "-" }}")
        }
        add("underruns: ${d?.underruns ?: m?.underruns ?: "-"}, ran empty: ${s?.starved ?: "-"}, dropped: ${s?.dropped ?: "-"}")
        add("sent: ${s?.written ?: "-"} frames, waiting: ${s?.queued ?: "-"}")
        add("note: ${ui.note ?: "-"}")
        d?.report?.takeIf { it.isNotEmpty() }?.let(::add)
    }.joinToString("\n")
}

@Composable
private fun Divider() = HorizontalDivider(color = Dreepy.border)

@Composable
private fun Line(title: String, small: String, color: androidx.compose.ui.graphics.Color = Dreepy.text, control: @Composable () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().padding(16.dp, 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, color = color, fontSize = 15.sp)
            Text(small, color = Dreepy.text2, fontSize = 13.sp, lineHeight = 18.sp)
        }
        Spacer(Modifier.width(12.dp))
        control()
    }
}

@Composable
private fun Toggle(label: String, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Switch(checked, onChange, Modifier.alpha(if (enabled) 1f else 0.4f).semantics { contentDescription = label }, enabled = enabled)
}

@Composable
private fun <T> Choice(label: String, current: String, options: List<Pair<T, String>>, onPick: (T) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        TextButton({ open = true }, Modifier.semantics { contentDescription = label }) {
            Text(current, Modifier.width(140.dp), maxLines = 2)
        }
        DropdownMenu(open, { open = false }) {
            for ((value, text) in options) {
                DropdownMenuItem({ Text(text) }, {
                    open = false
                    onPick(value)
                })
            }
        }
    }
}

@Composable
private fun Warning(bold: String, text: String, go: String, onGo: () -> Unit, onCancel: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(16.dp, 4.dp, 16.dp, 12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(bold, color = Dreepy.text, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Text(text, color = Dreepy.text2, fontSize = 13.sp, lineHeight = 18.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onGo) { Text(go) }
            TextButton(onCancel, colors = ButtonDefaults.textButtonColors(contentColor = Dreepy.text2)) { Text("Cancel") }
        }
    }
}
