package app.dreepy.player.ui.common

import android.content.ActivityNotFoundException
import android.content.Context
import android.widget.Toast
import androidx.activity.result.ActivityResultLauncher

/** Opens a system picker; some systems have none, and that says so instead of crashing. */
fun <I> ActivityResultLauncher<I>.open(context: Context, input: I) {
    try {
        launch(input)
    } catch (e: ActivityNotFoundException) {
        Toast.makeText(context, "This phone has no file picker (the system Files app is missing or off).", Toast.LENGTH_LONG).show()
    }
}
