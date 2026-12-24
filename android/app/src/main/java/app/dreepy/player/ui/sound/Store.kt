package app.dreepy.player.ui.sound

import app.dreepy.core.Settings
import app.dreepy.core.VolumeGroup
import app.dreepy.player.sound.SoundStore

/** Edits one volume group of the active profile (the built-in profile forks). */
fun SoundStore.editGroup(id: String, change: (VolumeGroup) -> VolumeGroup) =
    update { s -> s.copy(groups = s.groups.map { if (it.id == id) change(it) else it }) }

val SoundStore.now: Settings get() = settings.value
