package app.dreepy.player.ui.common

import kotlinx.coroutines.CoroutineStart
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.geometry.Offset
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.LibraryViews
import app.dreepy.player.ui.theme.Dreepy
import kotlinx.coroutines.launch
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.Role

/**
 * A sheet from the bottom over a shade: menus, the name box, the confirm dialog. A drag down anywhere on it takes it away,
 * once what it holds is scrolled to its top; the shade clears with it.
 */
@Composable
fun <T : Any> Sheet(value: T?, onClose: () -> Unit, label: String, content: @Composable ColumnScope.(T) -> Unit) {
    var kept by remember { mutableStateOf(value) }
    if (value != null) kept = value
    val into = ms(280, Anim.SHEETS)
    val out = ms(200, Anim.SHEETS)
    val drag = remember { Animatable(0f) }
    var tall by remember { mutableFloatStateOf(1f) }
    // a new one starts at rest, however far the last one was dragged
    LaunchedEffect(value != null) { if (value != null) drag.snapTo(0f) }
    AnimatedVisibility(value != null, enter = fadeIn(tween(into, easing = EaseOut)), exit = fadeOut(tween(out))) {
        Box(
            Modifier.fillMaxSize().graphicsLayer { alpha = (1f - drag.value / tall).coerceIn(0f, 1f) }.background(Color(0xA0000000))
                .tapAway(onClose).semantics { contentDescription = "Close" },
        )
    }
    AnimatedVisibility(
        value != null,
        enter = EnterTransition.None, exit = ExitTransition.None,
    ) {
        // it comes up by its own height, not the screen's: it shows from the first frame on
        val up = transition.animateFloat({ if (targetState == EnterExitState.Visible) tween(into, easing = EaseOut) else tween(out, easing = FastOutLinearInEasing) }, label = "sheet") {
            if (it == EnterExitState.Visible) 1f else 0f
        }
        val peek = peekBack(value != null) { onClose() }
        val scope = rememberCoroutineScope()
        val pace = LocalPace.current
        val behind = LocalBehind.current.takeIf { canFrost && !LocalSolid.current }
        val close by rememberUpdatedState(onClose)
        val density = LocalDensity.current
        val hold = remember(scope, density, pace) {
            object : NestedScrollConnection {
                fun by(dy: Float): Float {
                    val to = (drag.value + dy).coerceAtLeast(0f)
                    val used = to - drag.value
                    scope.launch(start = CoroutineStart.UNDISPATCHED) { drag.snapTo(to) }
                    return used
                }

                fun release(speed: Float) {
                    val far = with(density) { drag.value > 80.dp.toPx() || (drag.value > 0f && speed > 700.dp.toPx()) }
                    if (far) close() else scope.launch { drag.animateTo(0f, snapSpring(pace, .5f), speed) }
                }

                // on its way down, a move back up brings the sheet back before the list scrolls
                override fun onPreScroll(available: Offset, source: NestedScrollSource) =
                    if (available.y < 0 && drag.value > 0f) Offset(0f, by(available.y)) else Offset.Zero

                override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource) =
                    if (available.y > 0 && source == NestedScrollSource.UserInput) Offset(0f, by(available.y)) else Offset.Zero

                override suspend fun onPreFling(available: Velocity): Velocity {
                    if (drag.value <= 0f) return Velocity.Zero
                    release(available.y)
                    return available
                }
            }
        }
        BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
            Column(
                Modifier.graphicsLayer { translationY = drag.value + (1f - up.value + peek.value * .15f) * size.height }.onSizeChanged { tall = it.height.coerceAtLeast(1).toFloat() }
                    .widthIn(max = 560.dp).fillMaxWidth().heightIn(max = maxHeight * .85f)
                    .clip(RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)).then(
                        if (behind != null) Modifier.frosted(behind, Dreepy.elev.copy(alpha = .86f)) else Modifier.background(Dreepy.elev),
                    )
                    .tapAway {}.nestedScroll(hold).pointerInput(hold) {
                        val velocity = VelocityTracker()
                        detectVerticalDragGestures(
                            onDragStart = { velocity.resetTracking() },
                            onDragEnd = { hold.release(velocity.calculateVelocity().y) },
                            onDragCancel = { hold.release(0f) },
                        ) { change, amount ->
                            velocity.addPosition(change.uptimeMillis, change.position)
                            change.consume()
                            hold.by(amount)
                        }
                    }.navigationBarsPadding().imePadding().sideInsets().padding(horizontal = 8.dp).padding(bottom = 8.dp)
                    .semantics { paneTitle = label },
            ) {
                Box(Modifier.align(Alignment.CenterHorizontally).padding(top = 8.dp, bottom = 6.dp).size(36.dp, 4.dp).clip(RoundedCornerShape(2.dp)).background(Color(0xFF545459)))
                kept?.let { content(it) }
            }
        }
    }
}

@Composable
private fun PickRow(
    label: String, icon: Ic?, onClick: () -> Unit, color: Color = Dreepy.text, end: String = "", shake: Boolean = false, checked: Boolean = false,
) {
    // "press again": two shakes of the head
    val at = remember { Animatable(0f) }
    val shakes = LocalMotion.current[Anim.MESSAGES]
    val quarter = ms(25)
    LaunchedEffect(shake) {
        if (shake && shakes) {
            for (to in floatArrayOf(4f, -4f, 4f, -4f, 0f)) at.animateTo(to, tween(if (to == 0f) quarter else quarter * 2, easing = LinearEasing))
        }
    }
    Row(
        Modifier.graphicsLayer { translationX = at.value * density }.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button, onClick = onClick)
            // "tap again" is said aloud
            .semantics { if (checked) selected = true; if (shake) liveRegion = LiveRegionMode.Polite }.padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(20.dp)) { if (icon != null) Icon(icon, color = if (checked) Dreepy.lit else if (color == Dreepy.text) Dreepy.text2 else color) }
        Text(label, Modifier.weight(1f), color = if (checked) Dreepy.lit else color, fontSize = 15.sp, fontWeight = if (checked) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (end.isNotEmpty()) Text(end, color = Dreepy.text2, fontSize = 13.sp)
    }
}

@Composable
private fun Title(text: String) =
    Text(text, Modifier.padding(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 10.dp).semantics { heading() }, fontSize = 18.sp, fontWeight = FontWeight.Bold)

/** What the menu is about. */
@Composable
private fun Head(head: MenuHead) {
    if (head.art == null && head.icon == null) return Title(head.title)
    Row(
        Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 10.dp).semantics(mergeDescendants = true) { heading() },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Cover(head.art, 96, Modifier.size(48.dp), if (head.round) 24.dp else 8.dp, head.icon ?: Ic.Music)
        Column(Modifier.weight(1f)) {
            Text(head.title, fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (head.sub.isNotEmpty()) Text(head.sub, fontSize = 13.sp, lineHeight = 18.sp, color = Dreepy.text2, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun MenuSheet(nav: Nav) {
    Sheet(nav.menu, { nav.menu = null }, "Menu") { menu ->
        var armed by remember(menu) { mutableStateOf<MenuItem?>(null) }
        Column(Modifier.verticalScroll(rememberScrollState())) {
            for (item in menu) {
                if (item == null) HorizontalDivider(Modifier.padding(horizontal = 12.dp, vertical = 4.dp), color = Color.White.copy(alpha = .08f))
                else if (item.head != null) Head(item.head)
                else PickRow(
                    if (armed === item) item.confirm!! else item.label,
                    if (item.checked) Ic.Check else item.icon,
                    {
                        if (item.confirm != null && armed !== item) armed = item
                        else {
                            nav.menu = null
                            item.run()
                        }
                    },
                    color = if (armed === item) Dreepy.error else Dreepy.text,
                    shake = armed === item,
                    checked = item.checked,
                )
            }
        }
    }
}

@Composable
private fun AddToSheet(nav: Nav, act: Actions, data: LibraryViews) {
    Sheet(nav.addTo, { nav.addTo = null }, "Add to playlist") { ids ->
        Title("Add to playlist")
        LazyColumn {
            item {
                PickRow("New playlist", Ic.Plus, {
                    nav.addTo = null
                    nav.nameBox = NameBox(null, add = ids)
                })
            }
            items(data.playlists, key = { it.id }) { p ->
                PickRow(
                    p.name, if (p.id == data.likedPlaylist?.id) Ic.Star else Ic.Playlist,
                    {
                        nav.addTo = null
                        act.addToPlaylist(p.id, ids)
                    },
                    end = plural(p.songIds.size, "song"),
                )
            }
        }
    }
}

@Composable
private fun DialogButton(text: String, onClick: () -> Unit, primary: Boolean = false, danger: Boolean = false, enabled: Boolean = true) =
    WideBtn(onClick = onClick, text = text, primary = primary, enabled = enabled, tint = if (danger) Dreepy.error else null)

@Composable
private fun NameSheet(nav: Nav, act: Actions) {
    Sheet(nav.nameBox, { nav.nameBox = null }, "Name a playlist") { box ->
        var text by remember(box) { mutableStateOf(TextFieldValue(box.value, TextRange(0, box.value.length))) }
        val focus = remember { FocusRequester() }
        LaunchedEffect(box) { runCatching { focus.requestFocus() } }
        fun submit() {
            val name = text.text.trim()
            if (name.isEmpty()) return
            nav.nameBox = null
            if (box.id == null) act.createPlaylist(name, box.add) else act.renamePlaylist(box.id, name)
        }
        Title(if (box.id == null) "New playlist" else "Rename playlist")
        BasicTextField(
            text,
            { text = it.copy(text = it.text.take(200)) },
            Modifier.fillMaxWidth().padding(horizontal = 12.dp).clip(RoundedCornerShape(10.dp)).background(Dreepy.bg2)
                .padding(horizontal = 14.dp, vertical = 12.dp).focusRequester(focus).semantics { contentDescription = "Playlist name" },
            singleLine = true,
            textStyle = androidx.compose.ui.text.TextStyle(color = Dreepy.text, fontSize = 16.sp),
            cursorBrush = SolidColor(Dreepy.lit),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
        )
        Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
            DialogButton("Cancel", { nav.nameBox = null })
            DialogButton(if (box.id == null) "Create" else "Rename", ::submit, primary = true, enabled = text.text.isNotBlank())
        }
    }
}

@Composable
private fun ConfirmSheet(nav: Nav) {
    Sheet(nav.confirm, { nav.confirm = null }, "Confirm") { box ->
        Title(box.title)
        if (box.message.isNotEmpty()) Text(box.message, Modifier.padding(horizontal = 12.dp), color = Dreepy.text2, fontSize = 14.sp)
        Spacer(Modifier.height(16.dp))
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
            DialogButton("Cancel", { nav.confirm = null })
            DialogButton(box.label, { nav.confirm = null; box.run() }, danger = true)
        }
    }
}

/** What the web shows as a popover, a dialog or a palette, from the bottom here. */
@Composable
fun Sheets(nav: Nav, act: Actions, data: LibraryViews) {
    AddToSheet(nav, act, data)
    NameSheet(nav, act)
    ConfirmSheet(nav)
    MenuSheet(nav)
}
