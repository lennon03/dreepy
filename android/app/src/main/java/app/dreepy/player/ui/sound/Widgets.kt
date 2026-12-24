package app.dreepy.player.ui.sound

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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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

/** The volume groups' colours, in order (web util.SERIES); the fixed filters are blue. */
val SERIES = listOf(0xFFD9A066, 0xFF7FB8C4, 0xFFB795C9, 0xFFCF8080, 0xFF93B58A, 0xFFC9BD78, 0xFF8F97CF, 0xFFA8A29A).map { Color(it) }
fun groupColor(i: Int): Color = if (i < 0) Dreepy.textOff else SERIES[i % SERIES.size]

private val CAP_COLOR = Color(0xFFB9777A)
private val MARK_COLORS = listOf(0xFF6F93A8, 0xFF7FA58C, 0xFFBFA26F, 0xFF8A8FB5, 0xFFB08FA8).map { Color(it) }
fun markColor(m: Mark): Color = if (m.color < 0) CAP_COLOR else MARK_COLORS[m.color]

/** A confirm dialog, asked before anything is removed or replaced. */
data class Confirm(val title: String, val message: String, val label: String, val run: () -> Unit)

val LocalConfirm = compositionLocalOf<(Confirm) -> Unit> { { } }

@Composable
fun ConfirmDialog(confirm: Confirm, onDone: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDone,
        title = { Text(confirm.title) },
        text = { Text(confirm.message) },
        confirmButton = { TextButton(onClick = { onDone(); confirm.run() }) { Text(confirm.label) } },
        dismissButton = { TextButton(onClick = onDone) { Text("Cancel") } },
    )
}

val Hint: androidx.compose.ui.text.TextStyle
    @Composable get() = MaterialTheme.typography.bodySmall.copy(color = Dreepy.text2)

@Composable
fun SectionTitle(text: String, sub: String? = null, modifier: Modifier = Modifier, end: @Composable RowScope.() -> Unit = {}) {
    Column(modifier.padding(start = 4.dp, end = 4.dp, top = 20.dp, bottom = 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(text, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f).semantics { heading() })
            end()
        }
        if (sub != null) Text(sub, style = Hint)
    }
}

/** The web's "set-card": a rounded box of rows. */
@Composable
fun Card(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Dreepy.bg1)
            .border(1.dp, Dreepy.border, RoundedCornerShape(12.dp)),
        content = content,
    )
}

@Composable
fun Divider() = HorizontalDivider(color = Dreepy.border)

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
            .heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        lead?.invoke()
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            if (sub != null) Text(sub, style = Hint.copy(color = subColor))
        }
        end()
    }
}

/** A row that opens a page. */
@Composable
fun NavRow(title: String, value: String = "", expanded: Boolean? = null, onClick: () -> Unit) {
    val state = if (expanded == null) Modifier else Modifier.semantics { stateDescription = if (expanded) "Shown" else "Hidden" }
    SetRow(title, state, onClick = onClick) {
        if (value.isNotEmpty()) Text(value, Modifier.widthIn(max = 180.dp), style = Hint, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text("›", Modifier.clearAndSetSemantics {}, color = Dreepy.textOff, fontSize = 20.sp)
    }
}

@Composable
fun SwitchRow(title: String, checked: Boolean, onChange: (Boolean) -> Unit, sub: String? = null, enabled: Boolean = true) {
    // the row and its switch are one thing to press
    SetRow(title, Modifier.toggleable(checked, enabled, Role.Switch, onValueChange = onChange), sub = sub) {
        Switch(checked, null, enabled = enabled)
    }
}

@Composable
fun <T> Segments(options: List<Pair<T, String>>, selected: T, onPick: (T) -> Unit, modifier: Modifier = Modifier) {
    SingleChoiceSegmentedButtonRow(modifier.fillMaxWidth()) {
        options.forEachIndexed { i, (id, label) ->
            SegmentedButton(
                selected = id == selected,
                onClick = { onPick(id) },
                shape = SegmentedButtonDefaults.itemShape(i, options.size),
                icon = {},
            ) { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelMedium) }
        }
    }
}

@Composable
fun <T> Pick(
    label: String,
    options: List<Pair<T, String>>,
    selected: T,
    onPick: (T) -> Unit,
    modifier: Modifier = Modifier,
    extra: List<Pair<String, (() -> Unit)?>> = emptyList(),
) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        Text(
            (options.firstOrNull { it.first == selected }?.second ?: selected.toString()) + "  ▾",
            modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(Dreepy.bg2).clickable(role = Role.DropdownList) { open = true }
                .heightIn(min = 48.dp).wrapContentHeight().padding(horizontal = 12.dp).semantics {
                    contentDescription = label
                    stateDescription = options.firstOrNull { it.first == selected }?.second ?: selected.toString()
                }.widthIn(max = 200.dp),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.bodyMedium,
        )
        DropdownMenu(open, { open = false }) {
            options.forEach { (id, name) -> DropdownMenuItem({ Text(name) }, { open = false; onPick(id) }) }
            if (extra.isNotEmpty()) HorizontalDivider()
            extra.forEach { (name, run) -> DropdownMenuItem({ Text(name) }, { open = false; run?.invoke() }, enabled = run != null) }
        }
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
    width: Dp = 76.dp,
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
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (stepper) StepButton("−", "Lower $label", enabled) { commit(round(value - step)) }
        OutlinedTextField(
            text,
            { text = it },
            enabled = enabled,
            singleLine = true,
            textStyle = MaterialTheme.typography.bodyMedium.copy(textAlign = TextAlign.Center),
            // the decimal pad has no minus on many keyboards
            keyboardOptions = KeyboardOptions(keyboardType = if (range.start < 0) KeyboardType.Phone else KeyboardType.Decimal, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { take(); focus.clearFocus() }),
            modifier = Modifier.width(width).semantics { contentDescription = label }
                .onFocusChanged { if (focused && !it.isFocused) take(); focused = it.isFocused },
        )
        if (stepper) StepButton("+", "Raise $label", enabled) { commit(round(value + step)) }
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
private fun StepButton(sign: String, label: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.size(48.dp).clip(CircleShape).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) { Text(sign, color = if (enabled) Dreepy.text2 else Dreepy.textOff, fontSize = 20.sp) }
}

/** A number row with its title over it, for the narrow phone. */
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
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            NumberField(value, range, step, onChange, title, decimals, enabled)
            if (unit.isNotEmpty()) Text(unit, style = Hint)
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
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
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
        if (showText) Text(text, Modifier.widthIn(min = 56.dp), textAlign = TextAlign.End, style = MaterialTheme.typography.bodySmall)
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
fun OptionalNumber(value: Double?, range: ClosedFloatingPointRange<Double>, label: String, hint: String, onChange: (Double) -> Unit) {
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
    OutlinedTextField(
        text,
        { text = it },
        singleLine = true,
        placeholder = { Text(hint, style = Hint) },
        textStyle = MaterialTheme.typography.bodyMedium.copy(textAlign = TextAlign.End),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { take(); focus.clearFocus() }),
        modifier = Modifier.width(104.dp).semantics { contentDescription = label }
            .onFocusChanged { if (focused && !it.isFocused) take(); focused = it.isFocused },
    )
}
