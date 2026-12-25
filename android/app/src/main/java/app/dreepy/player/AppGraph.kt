package app.dreepy.player

import android.content.Context
import app.dreepy.player.art.ArtistArt
import app.dreepy.player.art.ArtistArtImpl
import app.dreepy.player.library.Library
import app.dreepy.player.library.LibraryImpl
import app.dreepy.player.link.LinkHost
import app.dreepy.player.playback.LibraryMode
import app.dreepy.player.playback.Player
import app.dreepy.player.playback.PlayerImpl
import app.dreepy.player.sound.HeadModels
import app.dreepy.player.sound.PhoneVolume
import app.dreepy.player.sound.RoomStore
import app.dreepy.player.sound.SoundStore
import app.dreepy.player.usb.UsbOutputImpl
import app.dreepy.player.wishlist.Wishlist
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/** The app's parts, one of each, made once in the Application. */
class AppGraph(context: Context) {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val phoneVolume = PhoneVolume(context)
    val usb = UsbOutputImpl(context, scope)
    val sound = SoundStore(context, scope, phoneVolume, usb.level)
    val heads = HeadModels(context)
    val room = RoomStore(context)
    val art: ArtistArt = ArtistArtImpl(context)
    val library: Library = LibraryImpl(context, scope)
    val wishlist = Wishlist(context, library.songs, scope)
    val libraryMode = LibraryMode(context)
    val player: Player = PlayerImpl(context, scope, library, sound, heads, room, usb, libraryMode)

    val link = LinkHost(context.applicationContext, scope, library, player, sound, libraryMode)

    init {
        usb.attach(player)
        scope.launch { room.load() }
        scope.launch(Dispatchers.IO) { heads.refresh() }
    }
}
