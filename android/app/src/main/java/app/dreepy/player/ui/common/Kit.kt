package app.dreepy.player.ui.common

import app.dreepy.player.ui.theme.LocalPalette
import androidx.compose.ui.unit.em
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.text.BasicText
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.setProgress
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalDensity
import app.dreepy.player.ui.theme.Dreepy

// The controls of the settings and dialogs: the web version's look (web/theme.css) at a phone's size.

/** Corners of buttons, fields and pickers. */
val KIT_CORNER = 10.dp

/**
 * A height that holds these lines of type however large the phone's text is, and is never under `least`. Line by line: large
 * type grows less than small type does.
 */
@Composable
fun roomFor(least: Dp, line: TextUnit, under: TextUnit = 0.sp, around: Dp = 12.dp): Dp =
    with(LocalDensity.current) { maxOf(least, line.toDp() + under.toDp() + around) }

/** The bar over every page: back, the title and what the page offers. */
@Composable
fun TopBar(title: String, onBack: () -> Unit, modifier: Modifier = Modifier, icon: Ic = Ic.ArrowLeft, back: String = "Back", end: @Composable RowScope.() -> Unit = {}) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        CircBtn(icon, back, onBack)
        BarTitle(title, Modifier.weight(1f))
        end()
    }
}

@Composable
fun BarTitle(text: String, modifier: Modifier = Modifier) = Text(
    text, modifier.semantics { heading() }, fontSize = 20.sp, lineHeight = 26.sp, letterSpacing = (-.2).sp, fontWeight = FontWeight.Bold,
    maxLines = 1, overflow = TextOverflow.Ellipsis,
)

@Composable
private fun Pressed(
    onClick: () -> Unit, modifier: Modifier, enabled: Boolean, fill: Color, ink: Color, side: Dp, content: @Composable RowScope.() -> Unit,
) {
    val source = pressSource()
    Row(
        modifier.minimumInteractiveComponentSize().alpha(if (enabled) 1f else .45f).press(source, .96f).clip(RoundedCornerShape(KIT_CORNER)).background(fill)
            .clickable(source, LocalIndication.current, enabled = enabled, role = Role.Button, onClick = onClick)
            .heightIn(min = 40.dp).padding(horizontal = side, vertical = 6.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CompositionLocalProvider(
            LocalContentColor provides ink,
            LocalTextStyle provides MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center),
        ) { content() }
    }
}

/** The one thing to do. */
@Composable
fun Button(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) =
    Pressed(onClick, modifier, enabled, Dreepy.primary, Dreepy.primaryText, 16.dp, content)

/** The thing a warning is about, in the warning's own red. */
@Composable
fun DangerButton(onClick: () -> Unit, color: Color, modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) =
    Pressed(onClick, modifier, true, color, Color.White, 16.dp, content)

/** Something else to do. */
@Composable
fun SoftButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) =
    Pressed(onClick, modifier, enabled, Dreepy.bg3, Dreepy.text, 14.dp, content)

/** The least of them: only its words. */
@Composable
fun TextButton(onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, color: Color = Dreepy.lit, content: @Composable RowScope.() -> Unit) =
    Pressed(onClick, modifier, enabled, Color.Transparent, color, 10.dp, content)

/** On or off. Its knob slides; only the drawing follows it. */
@Composable
fun Switch(checked: Boolean, onChange: ((Boolean) -> Unit)?, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val at = remember { Animatable(if (checked) 1f else 0f) }
    val moves = LocalMotion.current[Anim.SWITCHES]
    val pace = LocalPace.current
    LaunchedEffect(checked, moves) {
        val to = if (checked) 1f else 0f
        if (moves) at.animateTo(to, snapSpring(pace, .002f)) else at.snapTo(to)
    }
    val pressing = if (onChange == null) Modifier
    else Modifier.minimumInteractiveComponentSize().toggleable(checked, remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, null, enabled, Role.Switch, onChange)
    val onTrack = Dreepy.toggled
    val offTrack = if (LocalPalette.current.light) Color(0xFFD1D1D8) else OffTrack
    val offKnob = if (LocalPalette.current.light) Color.White else OffKnob
    Box(
        modifier.then(pressing).size(46.dp, 28.dp).alpha(if (enabled) 1f else .45f).drawBehind {
            val v = at.value
            val r = size.height / 2
            drawRoundRect(lerp(offTrack, onTrack, v.coerceIn(0f, 1f)), cornerRadius = CornerRadius(r))
            drawCircle(lerp(offKnob, Color.White, v.coerceIn(0f, 1f)), r - 3.dp.toPx(), Offset(r + (size.width - 2 * r) * v, r))
        },
    )
}

private val OffTrack = Color(0xFF46464E)
private val OffKnob = Color(0xFFC9CAD0)

/** A slim track with a white knob: a tap or a sideways drag sets it, and the keys step it. */
@Composable
fun Slider(
    value: Float, onValueChange: (Float) -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true,
    valueRange: ClosedFloatingPointRange<Float> = 0f..1f, onValueChangeFinished: (() -> Unit)? = null, color: Color = Dreepy.toggled,
) {
    val span = (valueRange.endInclusive - valueRange.start).takeIf { it > 0f } ?: 1f
    val change by rememberUpdatedState(onValueChange)
    val finished by rememberUpdatedState(onValueChangeFinished)
    val range by rememberUpdatedState(valueRange)
    fun set(v: Float) = change(v.coerceIn(range.start, range.endInclusive))
    val fingers = if (!enabled) Modifier else Modifier.keySteps { way -> set(value + way * span / 50) }.pointerInput(Unit) {
        awaitEachGesture {
            val down = awaitFirstDown()
            fun to(x: Float) {
                val r = KNOB.toPx()
                set(range.start + ((x - r) / (size.width - 2 * r)).coerceIn(0f, 1f) * (range.endInclusive - range.start))
            }
            // a move up or down is the page's
            val first = awaitHorizontalTouchSlopOrCancellation(down.id) { c, _ -> c.consume() }
            if (first == null) {
                val up = currentEvent.changes.firstOrNull { it.id == down.id } ?: return@awaitEachGesture
                if (up.pressed || up.isConsumed || (up.position - down.position).getDistance() > viewConfiguration.touchSlop) return@awaitEachGesture
                to(down.position.x)
            } else {
                to(first.position.x)
                horizontalDrag(down.id) { it.consume(); to(it.position.x) }
            }
            finished?.invoke()
        }
    }
    val rest = if (LocalPalette.current.light) Color(0xFFD1D1D8) else OffTrack
    val knob = if (LocalPalette.current.light) Color(0xFF3A3B42) else Color.White
    Box(
        modifier.fillMaxWidth().heightIn(min = 44.dp).semantics {
            progressBarRangeInfo = ProgressBarRangeInfo(value, valueRange)
            if (enabled) setProgress { set(it); finished?.invoke(); true } else disabled()
        }.then(fingers).alpha(if (enabled) 1f else .45f).drawBehind {
            val r = KNOB.toPx()
            val h = 5.dp.toPx()
            val y = size.height / 2
            val x = r + ((value - valueRange.start) / span).coerceIn(0f, 1f) * (size.width - 2 * r)
            // the ends of the track reach as far as the knob does
            drawRoundRect(rest, Offset(0f, y - h / 2), Size(size.width, h), CornerRadius(h / 2))
            drawRoundRect(color, Offset(0f, y - h / 2), Size(x, h), CornerRadius(h / 2))
            drawCircle(knob, r, Offset(x, y))
        },
    )
}

private val KNOB = 10.dp

/** One of a few, side by side. The mark slides to the chosen one. */
@Composable
fun <T> Segments(options: List<Pair<T, String>>, selected: T, onPick: (T) -> Unit, modifier: Modifier = Modifier) {
    val index = options.indexOfFirst { it.first == selected }
    val at = remember { Animatable(index.toFloat()) }
    val moves = LocalMotion.current[Anim.SWITCHES]
    val pace = LocalPace.current
    LaunchedEffect(index, moves) { if (moves && index >= 0 && at.value >= 0) at.animateTo(index.toFloat(), snapSpring(pace, .002f)) else at.snapTo(index.toFloat()) }
    val well = Dreepy.bg2
    val mark = Dreepy.primary
    Row(
        modifier.fillMaxWidth().selectableGroup().drawBehind {
            val edge = 3.dp.toPx()
            val top = 3.dp.toPx() // what is pressed is taller than what shows
            val h = size.height - 2 * top
            drawRoundRect(well, Offset(0f, top), Size(size.width, h), CornerRadius(KIT_CORNER.toPx()))
            val one = (size.width - 2 * edge) / options.size
            if (at.value >= 0f) drawRoundRect(
                mark, Offset(edge + one * at.value, top + edge), Size(one, h - 2 * edge), CornerRadius(KIT_CORNER.toPx() - edge),
            )
        }.padding(horizontal = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for ((id, label) in options) {
            val on = id == selected
            Box(
                Modifier.weight(1f).heightIn(min = 48.dp).clip(RoundedCornerShape(KIT_CORNER)).selectable(on, role = Role.RadioButton) { onPick(id) }.padding(horizontal = 4.dp),
                contentAlignment = Alignment.Center,
            ) {
                BasicText(
                    label, maxLines = 1, overflow = TextOverflow.Ellipsis, autoSize = TextAutoSize.StepBased(9.sp, 14.sp, .5.sp),
                    style = MaterialTheme.typography.labelLarge.copy(
                        fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, color = if (on) Dreepy.primaryText else Dreepy.text2,
                        lineHeight = 1.4.em,
                    ),
                )
            }
        }
    }
}

/** A list that drops from what opened it. */
@Composable
fun DropList(open: Boolean, onClose: () -> Unit, content: @Composable () -> Unit) = DropdownMenu(
    open, onClose, shape = RoundedCornerShape(14.dp), containerColor = Dreepy.bg2, tonalElevation = 0.dp,
    border = androidx.compose.foundation.BorderStroke(1.dp, Dreepy.ink.copy(alpha = .08f)),
) { content() }

@Composable
fun DropItem(text: String, onClick: () -> Unit, checked: Boolean = false, enabled: Boolean = true, color: Color = Dreepy.text) = DropdownMenuItem(
    { Text(text, style = MaterialTheme.typography.bodyMedium, fontWeight = if (checked) FontWeight.SemiBold else FontWeight.Normal, color = if (enabled) color else Dreepy.textOff.copy(alpha = .6f)) },
    onClick, enabled = enabled, trailingIcon = if (checked) ({ Icon(Ic.Check, size = 18.dp, color = Dreepy.lit) }) else null,
)

/** One of many: shows the chosen one and drops the list. `extra`: things to do under it. */
@Composable
fun <T> Pick(
    label: String,
    options: List<Pair<T, String>>,
    selected: T,
    onPick: (T) -> Unit,
    modifier: Modifier = Modifier,
    extra: List<Pair<String, (() -> Unit)?>> = emptyList(),
    /** Said in place of the chosen option's name. */
    shown: String? = null,
) {
    var open by remember { mutableStateOf(false) }
    val now = shown ?: options.firstOrNull { it.first == selected }?.second ?: selected.toString()
    Box(modifier) {
        val source = pressSource()
        Row(
            Modifier.minimumInteractiveComponentSize().press(source, .97f).clip(RoundedCornerShape(KIT_CORNER)).background(Dreepy.bg3)
                .clickable(source, LocalIndication.current, role = Role.DropdownList) { open = true }
                .heightIn(min = 40.dp).padding(start = 12.dp, end = 8.dp).semantics {
                    contentDescription = label
                    stateDescription = now
                },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(now, Modifier.widthIn(max = if (LocalDensity.current.fontScale > 1.3f) 140.dp else 168.dp).weight(1f, fill = false), maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
            Icon(Ic.ChevronDown, size = 18.dp, color = Dreepy.text2)
        }
        DropList(open, { open = false }) {
            options.forEach { (id, name) -> DropItem(name, { open = false; onPick(id) }, checked = id == selected) }
            if (extra.isNotEmpty()) HorizontalDivider(Modifier.padding(vertical = 4.dp), color = Dreepy.ink.copy(alpha = .08f))
            extra.forEach { (name, run) -> DropItem(name, { open = false; run?.invoke() }, enabled = run != null) }
        }
    }
}

/** The dots at the end of a row: what else can be done with it. */
@Composable
fun MoreMenu(label: String, items: List<Pair<String, () -> Unit>>) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconBtn(Ic.Dots, label, { open = true }, color = Dreepy.text2)
        DropList(open, { open = false }) { for ((name, run) in items) DropItem(name, { open = false; run() }) }
    }
}

/** A line of typed text in its box, with a unit after it. */
@Composable
fun Field(
    text: String, onText: (String) -> Unit, label: String, modifier: Modifier = Modifier, enabled: Boolean = true, hint: String = "", unit: String = "",
    align: TextAlign = TextAlign.Start, keyboard: KeyboardOptions = KeyboardOptions.Default, actions: KeyboardActions = KeyboardActions.Default,
    field: Modifier = Modifier,
    /** Its box is drawn by what it is in. */
    plain: Boolean = false,
) {
    val style = MaterialTheme.typography.bodyMedium.copy(color = Dreepy.text, textAlign = align)
    var focused by remember { mutableStateOf(false) }
    BasicTextField(
        text, onText, field.semantics { contentDescription = label }, enabled = enabled, singleLine = true, textStyle = style,
        cursorBrush = SolidColor(Dreepy.lit), keyboardOptions = keyboard, keyboardActions = actions,
        interactionSource = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }.also { source ->
            LaunchedEffect(source) {
                source.interactions.collect {
                    if (it is androidx.compose.foundation.interaction.FocusInteraction.Focus) focused = true
                    if (it is androidx.compose.foundation.interaction.FocusInteraction.Unfocus) focused = false
                }
            }
        },
        decorationBox = { inner ->
            Row(
                modifier.clip(RoundedCornerShape(KIT_CORNER)).background(if (plain) Color.Transparent else Dreepy.bg3)
                    .border(1.dp, if (focused) Dreepy.lit else Color.Transparent, RoundedCornerShape(KIT_CORNER))
                    .heightIn(min = 40.dp).padding(horizontal = if (plain) 4.dp else 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (text.isEmpty() && hint.isNotEmpty()) Text(hint, Modifier.fillMaxWidth(), style = style.copy(color = Dreepy.textOff), maxLines = 1)
                    inner()
                }
                if (unit.isNotEmpty()) Text(unit, Modifier.padding(start = 6.dp), style = MaterialTheme.typography.bodySmall, color = Dreepy.text2)
            }
        },
    )
}

/** What one asks before it does something, and a box for a name: over everything, in the middle. */
@Composable
fun Dialog(title: String, onClose: () -> Unit, buttons: @Composable RowScope.() -> Unit, content: @Composable () -> Unit) {
    androidx.compose.ui.window.Dialog(onClose, androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false)) {
        androidx.compose.foundation.layout.Column(
            Modifier.padding(horizontal = 28.dp).widthIn(max = 420.dp).fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Dreepy.elev)
                .border(1.dp, Dreepy.ink.copy(alpha = .08f), RoundedCornerShape(18.dp)).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            CompositionLocalProvider(LocalContentColor provides Dreepy.text) {
                Text(title, Modifier.semantics { heading() }, fontSize = 18.sp, lineHeight = 24.sp, fontWeight = FontWeight.Bold)
                content()
                Spacer(Modifier.size(2.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End), content = buttons)
            }
        }
    }
}
