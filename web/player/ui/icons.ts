// Hummingbird's icon files (Tabler Icons, MIT), bundled as text. Licence next to them in web/assets/icons. guitar, bass-clef and wave-low are Dreepy's own, in the same strokes.
import i_adjustments from "../../assets/icons/adjustments.svg" with { type: "text" };
import i_alert_triangle from "../../assets/icons/alert-triangle.svg" with { type: "text" };
import i_arrow_back_up from "../../assets/icons/arrow-back-up.svg" with { type: "text" };
import i_arrow_forward_up from "../../assets/icons/arrow-forward-up.svg" with { type: "text" };
import i_eye from "../../assets/icons/eye.svg" with { type: "text" };
import i_eye_off from "../../assets/icons/eye-off.svg" with { type: "text" };
import i_arrow_left from "../../assets/icons/arrow-left.svg" with { type: "text" };
import i_arrow_right from "../../assets/icons/arrow-right.svg" with { type: "text" };
import i_arrows_shuffle from "../../assets/icons/arrows-shuffle.svg" with { type: "text" };
import i_books from "../../assets/icons/books.svg" with { type: "text" };
import i_check from "../../assets/icons/check.svg" with { type: "text" };
import i_chevron_down from "../../assets/icons/chevron-down.svg" with { type: "text" };
import i_chevron_right from "../../assets/icons/chevron-right.svg" with { type: "text" };
import i_chevron_up from "../../assets/icons/chevron-up.svg" with { type: "text" };
import i_circle_plus from "../../assets/icons/circle-plus.svg" with { type: "text" };
import i_disc from "../../assets/icons/disc.svg" with { type: "text" };
import i_dots_vertical from "../../assets/icons/dots-vertical.svg" with { type: "text" };
import i_download from "../../assets/icons/download.svg" with { type: "text" };
import i_folder_search from "../../assets/icons/folder-search.svg" with { type: "text" };
import i_layout_grid_inactive from "../../assets/icons/layout-grid-inactive.svg" with { type: "text" };
import i_layout_grid from "../../assets/icons/layout-grid.svg" with { type: "text" };
import i_layout_list_inactive from "../../assets/icons/layout-list-inactive.svg" with { type: "text" };
import i_layout_list from "../../assets/icons/layout-list.svg" with { type: "text" };
import i_layout_sidebar_inactive from "../../assets/icons/layout-sidebar-inactive.svg" with { type: "text" };
import i_layout_sidebar from "../../assets/icons/layout-sidebar.svg" with { type: "text" };
import i_microphone_2 from "../../assets/icons/microphone-2.svg" with { type: "text" };
import i_maximize from "../../assets/icons/maximize.svg" with { type: "text" };
import i_minimize from "../../assets/icons/minimize.svg" with { type: "text" };
import i_menu_2 from "../../assets/icons/menu-2.svg" with { type: "text" };
import i_music from "../../assets/icons/music.svg" with { type: "text" };
import i_pencil from "../../assets/icons/pencil.svg" with { type: "text" };
import i_player_pause from "../../assets/icons/player-pause.svg" with { type: "text" };
import i_player_play from "../../assets/icons/player-play.svg" with { type: "text" };
import i_player_track_next from "../../assets/icons/player-track-next.svg" with { type: "text" };
import i_player_track_prev from "../../assets/icons/player-track-prev.svg" with { type: "text" };
import i_playlist_add from "../../assets/icons/playlist-add.svg" with { type: "text" };
import i_playlist_x from "../../assets/icons/playlist-x.svg" with { type: "text" };
import i_playlist from "../../assets/icons/playlist.svg" with { type: "text" };
import i_plus from "../../assets/icons/plus.svg" with { type: "text" };
import i_refresh from "../../assets/icons/refresh.svg" with { type: "text" };
import i_repeat_once from "../../assets/icons/repeat-once.svg" with { type: "text" };
import i_repeat from "../../assets/icons/repeat.svg" with { type: "text" };
import i_search from "../../assets/icons/search.svg" with { type: "text" };
import i_selector from "../../assets/icons/selector.svg" with { type: "text" };
import i_settings from "../../assets/icons/settings.svg" with { type: "text" };
import i_star_filled from "../../assets/icons/star-filled.svg" with { type: "text" };
import i_star from "../../assets/icons/star.svg" with { type: "text" };
import i_trash from "../../assets/icons/trash.svg" with { type: "text" };
import i_users from "../../assets/icons/users.svg" with { type: "text" };
import i_volume_off from "../../assets/icons/volume-off.svg" with { type: "text" };
import i_volume from "../../assets/icons/volume.svg" with { type: "text" };
import i_headphones from "../../assets/icons/headphones.svg" with { type: "text" };
import i_ear from "../../assets/icons/ear.svg" with { type: "text" };
import i_info_circle from "../../assets/icons/info-circle.svg" with { type: "text" };
import i_adjustments_horizontal from "../../assets/icons/adjustments-horizontal.svg" with { type: "text" };
import i_chart_line from "../../assets/icons/chart-line.svg" with { type: "text" };
import i_tool from "../../assets/icons/tool.svg" with { type: "text" };
import i_puzzle from "../../assets/icons/puzzle.svg" with { type: "text" };
import i_world from "../../assets/icons/world.svg" with { type: "text" };
import i_device_desktop from "../../assets/icons/device-desktop.svg" with { type: "text" };
import i_home from "../../assets/icons/home.svg" with { type: "text" };
import i_cube from "../../assets/icons/cube.svg" with { type: "text" };
import i_wave_sine from "../../assets/icons/wave-sine.svg" with { type: "text" };
import i_plug from "../../assets/icons/plug.svg" with { type: "text" };
import i_external_link from "../../assets/icons/external-link.svg" with { type: "text" };
import i_book from "../../assets/icons/book.svg" with { type: "text" };
import i_microphone from "../../assets/icons/microphone.svg" with { type: "text" };
import i_guitar from "../../assets/icons/guitar.svg" with { type: "text" };
import i_bass_clef from "../../assets/icons/bass-clef.svg" with { type: "text" };
import i_wave_low from "../../assets/icons/wave-low.svg" with { type: "text" };
import i_sparkle from "../../assets/icons/sparkle.svg" with { type: "text" };
import i_x from "../../assets/icons/x.svg" with { type: "text" };

const clean = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").trim();
export const icons = {
  "adjustments": clean(i_adjustments),
  "alert-triangle": clean(i_alert_triangle),
  "arrow-left": clean(i_arrow_left),
  "arrow-back-up": clean(i_arrow_back_up),
  "arrow-forward-up": clean(i_arrow_forward_up),
  "eye": clean(i_eye),
  "eye-off": clean(i_eye_off),
  "arrow-right": clean(i_arrow_right),
  "arrows-shuffle": clean(i_arrows_shuffle),
  "books": clean(i_books),
  "check": clean(i_check),
  "chevron-down": clean(i_chevron_down),
  "chevron-right": clean(i_chevron_right),
  "chevron-up": clean(i_chevron_up),
  "circle-plus": clean(i_circle_plus),
  "disc": clean(i_disc),
  "dots-vertical": clean(i_dots_vertical),
  "download": clean(i_download),
  "folder-search": clean(i_folder_search),
  "layout-grid-inactive": clean(i_layout_grid_inactive),
  "layout-grid": clean(i_layout_grid),
  "layout-list-inactive": clean(i_layout_list_inactive),
  "layout-list": clean(i_layout_list),
  "layout-sidebar-inactive": clean(i_layout_sidebar_inactive),
  "layout-sidebar": clean(i_layout_sidebar),
  "menu-2": clean(i_menu_2),
  "microphone-2": clean(i_microphone_2),
  "music": clean(i_music),
  "pencil": clean(i_pencil),
  "player-pause": clean(i_player_pause),
  "player-play": clean(i_player_play),
  "player-track-next": clean(i_player_track_next),
  "player-track-prev": clean(i_player_track_prev),
  "playlist-add": clean(i_playlist_add),
  "playlist-x": clean(i_playlist_x),
  "playlist": clean(i_playlist),
  "plus": clean(i_plus),
  "refresh": clean(i_refresh),
  "repeat-once": clean(i_repeat_once),
  "repeat": clean(i_repeat),
  "search": clean(i_search),
  "selector": clean(i_selector),
  "settings": clean(i_settings),
  "star-filled": clean(i_star_filled),
  "star": clean(i_star),
  "trash": clean(i_trash),
  "users": clean(i_users),
  "volume-off": clean(i_volume_off),
  "volume": clean(i_volume),
  "headphones": clean(i_headphones),
  "ear": clean(i_ear),
  "info-circle": clean(i_info_circle),
  "adjustments-horizontal": clean(i_adjustments_horizontal),
  "chart-line": clean(i_chart_line),
  "tool": clean(i_tool),
  "puzzle": clean(i_puzzle),
  "world": clean(i_world),
  "device-desktop": clean(i_device_desktop),
  "home": clean(i_home),
  "cube": clean(i_cube),
  "wave-sine": clean(i_wave_sine),
  "plug": clean(i_plug),
  "external-link": clean(i_external_link),
  "book": clean(i_book),
  "maximize": clean(i_maximize),
  "minimize": clean(i_minimize),
  "microphone": clean(i_microphone),
  "guitar": clean(i_guitar),
  "bass-clef": clean(i_bass_clef),
  "wave-low": clean(i_wave_low),
  "sparkle": clean(i_sparkle),
  "x": clean(i_x),
};
export type IconName = keyof typeof icons;
