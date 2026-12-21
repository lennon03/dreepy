/** A phone or a tablet: no extension and no helper there, so only the player. (An iPad says it is a Mac.) */
export const mobile = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
