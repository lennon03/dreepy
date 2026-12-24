package app.dreepy.player.ui.common

import androidx.compose.runtime.staticCompositionLocalOf
import kotlin.coroutines.CoroutineContext
import kotlinx.coroutines.Dispatchers

/** Where the screens do what takes longer than a frame has. The picture tests do it in place. */
val LocalCompute = staticCompositionLocalOf<CoroutineContext> { Dispatchers.Default }
