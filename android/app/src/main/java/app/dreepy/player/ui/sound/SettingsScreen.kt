package app.dreepy.player.ui.sound

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import app.dreepy.player.AppGraph

/** Where the settings are entered. */
enum class SettingsPage { SOUND, LOUDNESS, LIBRARY }

/**
 * All the settings: the Sound page and its pages. Not written yet. It handles Back inside itself and calls `onBack` when
 * Back leaves the page it was entered at.
 */
@Composable
fun SettingsScreen(graph: AppGraph, start: SettingsPage, onBack: () -> Unit) {
    Text("Settings")
}
