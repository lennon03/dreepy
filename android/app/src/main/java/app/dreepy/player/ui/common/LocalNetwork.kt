package app.dreepy.player.ui.common

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect

const val LOCAL_NETWORK_REFUSED = "Dreepy may not use your Wi-Fi network. Allow Nearby devices in Android's settings for Dreepy."

/**
 * Whether the computer can reach this phone. From Android 17 that needs a permission, without which packets are dropped
 * and nothing says so: it is asked for here. Null while the question is open.
 */
@Composable
fun rememberLocalNetwork(): Boolean? {
    if (Build.VERSION.SDK_INT < 37) return true
    val context = LocalContext.current
    fun has() = context.checkSelfPermission(Manifest.permission.ACCESS_LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED
    var granted by remember { mutableStateOf(if (has()) true else null) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted = it }
    LaunchedEffect(Unit) { if (granted != true) ask.launch(Manifest.permission.ACCESS_LOCAL_NETWORK) }
    // it may have been allowed in Android's settings meanwhile
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { if (has()) granted = true }
    return granted
}
