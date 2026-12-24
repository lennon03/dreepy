package app.dreepy.player.ui.sound

import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.dreepy.player.ui.theme.Dreepy
import app.dreepy.player.ui.common.Ic
import app.dreepy.player.ui.common.Icon
import app.dreepy.player.ui.common.Field
import app.dreepy.player.ui.common.Button
import app.dreepy.player.ui.common.SoftButton
import app.dreepy.player.ui.common.Dialog
import app.dreepy.player.ui.common.Pick
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import app.dreepy.core.addProfile
import app.dreepy.core.builtinProfileId
import app.dreepy.core.canAddProfile
import app.dreepy.core.duplicateProfile
import app.dreepy.core.removeProfile
import app.dreepy.core.renameProfile
import app.dreepy.core.switchProfile
import app.dreepy.player.AppGraph

/** "Listening on": the one picker of the profiles. */
@Composable
fun ProfileRow(graph: AppGraph, now: Now) {
    val s = now.s
    val confirm = LocalConfirm.current
    var naming by remember { mutableStateOf(false) }
    val active = s.profiles.firstOrNull { it.id == s.profileId }
    val builtIn = s.profileId == builtinProfileId()
    val canAdd = canAddProfile(s)
    fun newId() = "p" + System.currentTimeMillis().toString(36)
    // with large text the words need the icon's room
    val icon = LocalDensity.current.fontScale <= 1.3f
    SetRow("Listening on", lead = if (icon) ({ Icon(Ic.Headphones, size = 22.dp, color = Dreepy.text2) }) else null) {
        Pick(
            "Listening on",
            s.profiles.map { it.id to it.name },
            s.profileId,
            { id -> graph.sound.changeProfile { switchProfile(it, id) } },
            extra = listOf(
                "Add…" to if (canAdd) ({ graph.sound.changeProfile { addProfile(it, newId()) }; naming = true }) else null,
                "Duplicate" to if (canAdd) ({ graph.sound.changeProfile { duplicateProfile(it, newId()) }; naming = true }) else null,
                "Rename…" to if (builtIn) null else ({ naming = true }),
                "Remove…" to if (builtIn) null else ({
                    confirm(Confirm("Remove profile", "Remove “${active?.name}”?", "Remove") { graph.sound.changeProfile { removeProfile(it) } })
                }),
            ),
        )
    }
    if (naming) {
        val current = graph.sound.now
        val profile = current.profiles.firstOrNull { it.id == current.profileId }
        if (profile == null || current.profileId == builtinProfileId()) naming = false
        else NameDialog("Name", profile.name, { naming = false }) { name ->
            graph.sound.update { renameProfile(it, profile.id, name) }
        }
    }
}

@Composable
fun NameDialog(title: String, initial: String, onDone: () -> Unit, onName: (String) -> Unit) {
    var text by remember { mutableStateOf(initial) }
    fun save() {
        if (text.isBlank()) return
        onName(text.trim())
        onDone()
    }
    Dialog(
        title, onDone,
        buttons = {
            SoftButton(onClick = onDone) { Text("Cancel") }
            Button(enabled = text.isNotBlank(), onClick = ::save) { Text("Save") }
        },
    ) {
        Field(
            text, { text = it.take(100) }, title, Modifier.fillMaxWidth(),
            keyboard = KeyboardOptions(imeAction = ImeAction.Done), actions = KeyboardActions(onDone = { save() }),
        )
    }
}
