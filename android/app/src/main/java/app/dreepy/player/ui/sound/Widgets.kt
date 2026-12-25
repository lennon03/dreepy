package app.dreepy.player.ui.sound

import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import app.dreepy.player.ui.common.Slider
import app.dreepy.player.ui.common.Switch
import androidx.compose.material3.Text
import app.dreepy.player.ui.common.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.ui.theme.Dreepy
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.onClick
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.foundation.focusable
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectTapGestures
import app.dreepy.player.ui.common.focusRing
import app.dreepy.player.ui.common.Dialog
import app.dreepy.player.ui.common.SoftButton
import app.dreepy.player.ui.common.Button
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.IconBtn
import app.dreepy.player.ui.common.Field
import app.dreepy.player.ui.common.KIT_CORNER
import app.dreepy.player.ui.common.LocalMotion
import app.dreepy.player.ui.common.Anim
import app.dreepy.player.ui.common.ms
import app.dreepy.player.ui.common.EaseOut
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size

/** The volume groups' colours, in order (web util.SERIES); the fixed filters are blue. */
val SERIES = listOf(0xFFD9A066, 0xFF7FB8C4, 0xFFB795C9, 0xFFCF8080, 0xFF93B58A, 0xFFC9BD78, 0xFF8F97CF, 0xFFA8A29A).map { Color(it) }
fun groupColor(i: Int): Color = if (i < 0) Color(0xFF8A8A94) else SERIES[i % SERIES.size]

private val CAP_COLOR = Color(0xFFB9777A)
private val MARK_COLORS = listOf(0xFF6F93A8, 0xFF7FA58C, 0xFFBFA26F, 0xFF8A8FB5, 0xFFB08FA8).map { Color(it) }
fun markColor(m: Mark): Color = if (m.color < 0) CAP_COLOR else MARK_COLORS[m.color]

/** A confirm dialog, asked before anything is removed or replaced. */
data class Confirm(val title: String, val message: String, val label: String, val run: () -> Unit)

val LocalConfirm = compositionLocalOf<(Confirm) -> Unit> { { } }

@Composable
fun ConfirmDialog(confirm: Confirm, onDone: () -> Unit) = Dialog(
    confirm.title, onDone,
    buttons = {
        SoftButton(onClick = onDone) { Text("Cancel") }
        Button(onClick = { onDone(); confirm.run() }) { Text(confirm.label) }
    },
) { Text(confirm.message, style = MaterialTheme.typography.bodyMedium, color = Dreepy.text2) }

val Hint: androidx.compose.ui.text.TextStyle
    @Composable get() = MaterialTheme.typography.bodySmall.copy(color = Dreepy.text2)

@Composable
fun SectionTitle(text: String, sub: String? = null, modifier: Modifier = Modifier, end: @Composable RowScope.() -> Unit = {}) {
    Column(modifier.padding(start = 16.dp, end = 4.dp, top = 24.dp, bottom = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(text, style = MaterialTheme.typography.titleSmall, color = Dreepy.text2, modifier = Modifier.weight(1f).semantics { heading() })
            end()
        }
        if (sub != null) Text(sub, style = Hint)
    }
}

/** The web's "set-card": a rounded box of rows. */
@Composable
fun Card(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Dreepy.bg1)
            .border(1.dp, Dreepy.border, RoundedCornerShape(16.dp)),
        content = content,
    )
}

@Composable
fun Divider(start: Dp = 16.dp) = HorizontalDivider(Modifier.padding(start = start), color = Dreepy.border)

/** A card's padded block. */
@Composable
fun Block(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) =
    Column(modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)

/** A row: title, a smaller line under it, and something at the end. */
@Composable
fun SetRow(
    title: String,
    modifier: Modifier = Modifier,
    sub: String? = null,
    onClick: (() -> Unit)? = null,
    lead: (@Composable () -> Unit)? = null,
    subColor: Color = Dreepy.text2,
    end: @Composable RowScope.() -> Unit = {},
) {
    Row(
        modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        lead?.invoke()
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            if (sub != null) Text(sub, style = Hint.copy(color = subColor))
        }
        end()
    }
}

/** A row that opens a page. `on`: what it is about can also be switched from here. */
@Composable
fun NavRow(title: String, value: String = "", icon: Ic? = null, on: Boolean? = null, onSwitch: (Boolean) -> Unit = {}, onClick: () -> Unit) {
    SetRow(title, onClick = onClick, lead = icon?.let { { Icon(it, size = 22.dp, color = Dreepy.text2) } }) {
        if (value.isNotEmpty()) Text(value, Modifier.widthIn(max = 170.dp), style = Hint, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (on != null) Switch(on, onSwitch, Modifier.semantics { contentDescription = title })
        Icon(Ic.ChevronRight, size = 18.dp, color = Dreepy.textOff)
    }
}

/** A row that shows or hides what is under it. */
@Composable
fun FoldRow(title: String, open: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    SetRow(title, modifier.semantics { stateDescription = if (open) "Shown" else "Hidden" }, onClick = onClick) { Chevron(open) }
}

/** Down while what it opens is shut, up while it shows. */
@Composable
fun Chevron(open: Boolean) {
    val turn = androidx.compose.animation.core.animateFloatAsState(if (open) 180f else 0f, androidx.compose.animation.core.tween(if (LocalMotion.current[Anim.SWITCHES]) ms(180) else 0, easing = EaseOut), label = "chevron")
    Icon(Ic.ChevronDown, Modifier.graphicsLayer { rotationZ = turn.value }, 18.dp, Dreepy.textOff)
}

@Composable
fun SwitchRow(title: String, checked: Boolean, onChange: (Boolean) -> Unit, sub: String? = null, enabled: Boolean = true) {
    // the row and its switch are one thing to press
    SetRow(title, Modifier.toggleable(checked, enabled, Role.Switch, onValueChange = onChange), sub = sub) {
        Switch(checked, null, enabled = enabled)
    }
}

/** A typed number with - and +. Only a finished number (Done or focus lost) reaches the sound. */
@Composable
fun NumberField(
    value: Double,
    range: ClosedFloatingPointRange<Double>,
    step: Double,
    onChange: (Double) -> Unit,
    label: String,
    decimals: Int = 2,
    enabled: Boolean = true,
    stepper: Boolean = true,
    width: Dp = 64.dp,
    unit: String = "",
) {
    val shown = trimNumber(value, decimals)
    var text by remember(shown) { mutableStateOf(shown) }
    var focused by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    fun commit(next: Double) {
        val v = next.coerceIn(range.start, range.endInclusive)
        text = trimNumber(v, decimals)
        if (abs(v - value) > 1e-9) onChange(v)
    }
    fun take() {
        val n = parseNumber(text)
        if (n == null || !n.isFinite()) text = shown else if (text != shown) commit(n)
    }
    // one box: less, the number, more
    val well = Dreepy.bg3
    val box = if (stepper) Modifier.drawBehind {
        val edge = 4.dp.toPx() // pressed, it is as tall as anything else; shown, as a button
        drawRoundRect(well, Offset(0f, edge), Size(size.width, size.height - 2 * edge), CornerRadius(KIT_CORNER.toPx()))
    } else Modifier
    Row(box, verticalAlignment = Alignment.CenterVertically) {
        if (stepper) StepButton(false, "Lower $label", enabled && value > range.start) { commit(round(value - step)) }
        Field(
            text, { text = it }, label, Modifier.width(width), enabled, unit = if (stepper) "" else unit,
            align = TextAlign.Center,
            // the decimal pad has no minus on many keyboards
            keyboard = KeyboardOptions(keyboardType = if (range.start < 0) KeyboardType.Phone else KeyboardType.Decimal, imeAction = ImeAction.Done),
            actions = KeyboardActions(onDone = { take(); focus.clearFocus() }),
            field = Modifier.onFocusChanged { if (focused && !it.isFocused) take(); focused = it.isFocused }, plain = stepper,
        )
        if (stepper && unit.isNotEmpty()) Text(unit, Modifier.clearAndSetSemantics {}, style = Hint)
        if (stepper) StepButton(true, "Raise $label", enabled && value < range.endInclusive) { commit(round(value + step)) }
    }
}

private fun abs(x: Double) = kotlin.math.abs(x)

/** A typed number in any locale's digits, with a point or a comma. */
internal fun parseNumber(text: String): Double? = text.trim().map { c ->
    val d = Character.digit(c, 10)
    if (d >= 0) '0' + d else if (c == ',' || c == '\u066B') '.' else if (c == '\u2212') '-' else c
}.joinToString("").toDoubleOrNull()

/**
 * Held by a finger or a key: on until let go. A screen reader, which cannot hold, switches it on and off.
 */
@Composable
fun Modifier.holdable(held: Boolean, set: (Boolean) -> Unit): Modifier {
    val change by rememberUpdatedState(set)
    return semantics {
        role = Role.Button
        stateDescription = if (held) "On" else "Off"
        onClick { change(!held); true }
    }.focusRing().onKeyEvent {
        val press = it.key == Key.Enter || it.key == Key.DirectionCenter || it.key == Key.Spacebar
        if (press) change(it.type == KeyEventType.KeyDown)
        press
    }.focusable().pointerInput(Unit) { detectTapGestures(onPress = { change(true); tryAwaitRelease(); change(false) }) }
}
private fun round(x: Double) = Math.round(x * 10000) / 10000.0

@Composable
private fun StepButton(more: Boolean, label: String, enabled: Boolean, onClick: () -> Unit) =
    IconBtn(if (more) Ic.Plus else Ic.Minus, label, onClick, iconSize = 16.dp, color = Dreepy.text2, enabled = enabled, shape = RoundedCornerShape(KIT_CORNER))

/** A number with its name. */
@Composable
fun NumberRow(
    title: String,
    value: Double,
    range: ClosedFloatingPointRange<Double>,
    step: Double,
    onChange: (Double) -> Unit,
    sub: String? = null,
    decimals: Int = 2,
    unit: String = "",
    enabled: Boolean = true,
) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            NumberField(value, range, step, onChange, title, decimals, enabled, unit = unit)
        }
        if (sub != null) Text(sub, style = Hint)
    }
}

/** A slider with its value written at the end. */
@Composable
fun ValueSlider(
    label: String,
    value: Double,
    range: ClosedFloatingPointRange<Double>,
    onChange: (Double) -> Unit,
    modifier: Modifier = Modifier,
    text: String = trimNumber(value),
    enabled: Boolean = true,
    color: Color? = null,
    onFinished: (() -> Unit)? = null,
    showText: Boolean = true,
) {
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        if (color != null) Dot(color)
        val end = if (range.endInclusive > range.start) range.endInclusive else range.start + 1
        Slider(
            value = value.coerceIn(range.start, end).toFloat(),
            onValueChange = { onChange(it.toDouble()) },
            valueRange = range.start.toFloat()..end.toFloat(),
            enabled = enabled,
            onValueChangeFinished = onFinished,
            modifier = Modifier.weight(1f).semantics { contentDescription = "$label $text" },
        )
        if (showText) Text(text, Modifier.widthIn(min = 58.dp), textAlign = TextAlign.End, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
fun Dot(color: Color, size: Dp = 10.dp) = Box(Modifier.size(size).clip(CircleShape).background(color))

/** A line of warning or problem. */
@Composable
fun Note(text: String, color: Color = Dreepy.warn, modifier: Modifier = Modifier) =
    Text(text, modifier.padding(vertical = 4.dp).semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodySmall, color = color)

@Composable
fun Gap(width: Dp = 8.dp) = Spacer(Modifier.width(width))

/** A number field that may still be empty; only a finished number reaches the sound. */
@Composable
fun OptionalNumber(value: Double?, range: ClosedFloatingPointRange<Double>, label: String, hint: String, unit: String = "", onChange: (Double) -> Unit) {
    val shown = value?.let { trimNumber(it) }.orEmpty()
    var text by remember(shown) { mutableStateOf(shown) }
    var focused by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    fun take() {
        if (text == shown) return
        val n = parseNumber(text)
        if (n == null || !n.isFinite()) text = shown
        else {
            val v = n.coerceIn(range.start, range.endInclusive)
            text = trimNumber(v)
            onChange(v)
        }
    }
    Field(
        text, { text = it }, label, Modifier.width(150.dp), hint = hint, unit = unit, align = TextAlign.End,
        keyboard = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
        actions = KeyboardActions(onDone = { take(); focus.clearFocus() }),
        field = Modifier.onFocusChanged { if (focused && !it.isFocused) take(); focused = it.isFocused },
    )
}

/** The volume markers to jump to, in one line. */
@Composable
fun MarkChips(marks: List<Mark>, onPick: (Mark) -> Unit) =
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for (m in marks) MarkChip(m) { onPick(m) }
    }

/** A volume marker to jump to. */
@Composable
private fun MarkChip(m: Mark, onClick: () -> Unit) {
    Row(
        Modifier.minimumInteractiveComponentSize().clip(RoundedCornerShape(16.dp)).background(Dreepy.bg2).clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 32.dp).padding(horizontal = 9.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Dot(markColor(m), 8.dp)
        Text(m.name, style = MaterialTheme.typography.labelMedium, maxLines = 1)
    }
}
