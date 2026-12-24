package app.dreepy.player

import android.app.Application

class DreepyApp : Application() {
    /** Made on first use, so tests and services that do not need it do not pay for it. */
    val graph by lazy { AppGraph(this) }
}
