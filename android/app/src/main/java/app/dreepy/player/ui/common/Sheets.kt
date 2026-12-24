package app.dreepy.player.ui.common

import androidx.compose.animation.core.LinearEasing
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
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
import androidx.compose.foundation.layout.offset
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
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.dreepy.player.library.LibraryViews
import app.dreepy.player.ui.theme.Dreepy
import kotlin.math.roundToInt
import kotlinx.coroutines.launch
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.Role

/** A sheet from the bottom over a shade: menus, the name box, the confirm dialog. It can be dragged away. */
@Composable
fun <T : Any> Sheet(value: T?, onClose: () -> Unit, label: String, content: @Composable ColumnScope.(T) -> Unit) {
    var kept by remember { mutableStateOf(value) }
    if (value != null) kept = value
    val length = ms(220)
    AnimatedVisibility(value != null, enter = fadeIn(tween(length)), exit = fadeOut(tween(length))) {
        Box(Modifier.fillMaxSize().background(Color(0xA0000000)).tapAway(onClose).semantics { contentDescription = "Close" })
    }
    AnimatedVisibility(
        value != null,
        enter = slideInVertically(tween(length)) { it },
        exit = slideOutVertically(tween(length)) { it },
    ) {
        val peek = peekBack(value != null) { onClose() }
        val drag = remember { Animatable(0f) }
        val scope = rememberCoroutineScope()
        val behind = LocalBehind.current.takeIf { canFrost && !LocalSolid.current }
        BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
            Column(
                Modifier.offset { IntOffset(0, drag.value.roundToInt()) }.graphicsLayer { translationY = peek.value * .15f * size.height }.fillMaxWidth().heightIn(max = maxHeight * .8f)
                    .clip(RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)).then(
                        if (behind != null) Modifier.frosted(behind, Dreepy.elev.copy(alpha = .84f)) else Modifier.background(Dreepy.elev),
                    )
                    .tapAway {}.pointerInput(Unit) {
                        detectVerticalDragGestures(
                            onDragEnd = { scope.launch { if (drag.value > 80.dp.toPx()) onClose() else drag.animateTo(0f) } },
                            onDragCancel = { scope.launch { drag.animateTo(0f) } },
                        ) { change, amount ->
                            change.consume()
                            scope.launch { drag.snapTo((drag.value + amount).coerceAtLeast(0f)) }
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
        Box(Modifier.size(20.dp)) { if (icon != null) Icon(icon, color = if (color == Dreepy.text) Dreepy.text2 else color) }
        Text(label, Modifier.weight(1f), color = color, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (end.isNotEmpty()) Text(end, color = Dreepy.text2, fontSize = 13.sp)
    }
}

@Composable
private fun Title(text: String) =
    Text(text, Modifier.padding(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 10.dp).semantics { heading() }, fontSize = 18.sp, fontWeight = FontWeight.Bold)

@Composable
private fun MenuSheet(nav: Nav) {
    Sheet(nav.menu, { nav.menu = null }, "Menu") { menu ->
        var armed by remember(menu) { mutableStateOf<MenuItem?>(null) }
        Column(Modifier.verticalScroll(rememberScrollState())) {
            for (item in menu) {
                if (item == null) HorizontalDivider(Modifier.padding(vertical = 4.dp), color = Dreepy.border)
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
                    end = plural(p.songIds.size, "track"),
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
            cursorBrush = SolidColor(Dreepy.accent),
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
