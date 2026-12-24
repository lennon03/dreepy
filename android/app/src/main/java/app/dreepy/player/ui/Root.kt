package app.dreepy.player.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import app.dreepy.player.AppGraph
import app.dreepy.player.ui.theme.Dreepy

/** Not written yet: the screens come in `ui/`. */
@Composable
fun Root(graph: AppGraph) {
    Box(Modifier.fillMaxSize().background(Dreepy.frame), contentAlignment = Alignment.Center) {
        Text("Dreepy", color = Dreepy.text)
    }
}
