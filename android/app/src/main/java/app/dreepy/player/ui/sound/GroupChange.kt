package app.dreepy.player.ui.sound

import app.dreepy.core.Settings
import app.dreepy.player.sound.SoundStore

/** One change to the active profile's volume groups that can be taken back: the Magic finder and "Use this sound". */
data class GroupChange(val before: Settings, val after: Settings)

fun newProfileId() = "p" + System.currentTimeMillis().toString(36)

/** Runs `change` and remembers what it did. */
fun SoundStore.changeGroups(change: (Settings) -> Settings): GroupChange {
    val before = now
    update(change)
    return GroupChange(before, now)
}

/** True while the profile is as the change left it. */
fun canUndo(c: GroupChange?, s: Settings): Boolean =
    c != null && s.profileId == c.after.profileId && s.groups == c.after.groups && s.fixedFilters == c.after.fixedFilters

/** Puts the groups back. A profile made from the built-in one is removed again. */
fun SoundStore.undoChange(c: GroupChange?): Boolean {
    if (c == null || !canUndo(c, now)) return false
    val forked = c.after.profileId != c.before.profileId
    update { s ->
        s.copy(
            groups = c.before.groups,
            fixedFilters = c.before.fixedFilters,
            boostAmount = c.before.boostAmount,
            profiles = if (forked) s.profiles.filter { it.id != c.after.profileId } else s.profiles,
            profileId = c.before.profileId,
        )
    }
    return true
}
