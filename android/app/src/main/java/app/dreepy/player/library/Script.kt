package app.dreepy.player.library

import java.text.Normalizer

// Which writing lyrics are in, and whether two names mean the same song. Pure.

private val STAMP = Regex("""\[[^\]]*]|<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>""")

private fun isKana(c: Char) = c in '\u3041'..'\u30ff' && c != '\u30fb' || c in '\uff66'..'\uff9f'
private fun isHan(c: Char) = c in '\u3400'..'\u9fff' || c == '\u3005'

fun hasJapanese(text: String) = text.any { isKana(it) || isHan(it) }

/** Lyrics written in Japanese: there is kana (Chinese has none), and the Japanese is a fair part of the text. */
fun isJapaneseText(text: String): Boolean {
    val words = text.replace(STAMP, "")
    val kana = words.count(::isKana)
    val japanese = kana + words.count(::isHan)
    return kana >= 4 && japanese * 4 >= words.count { it in 'a'..'z' || it in 'A'..'Z' }
}

// one romaji word: syllables, a doubled consonant before one, or a lone n
private val ROMAJI = Regex("""(?:([kstpgzdbfjmc])(?=\1)|t(?=ch)|(?:ky|gy|sh|sy|ch|ts|jy|ny|hy|by|py|my|ry|dz|[kgsztdnhbpmyrwfjv])?[aiueo]|n)+""")
private val WORD = Regex("""[a-z]+""")
private val MARKS = Regex("""\p{Mn}+""")

/** Japanese in Latin letters: nearly every word is made of Japanese syllables, which English is far from. */
fun isRomaji(text: String): Boolean {
    if (hasJapanese(text)) return false
    val plain = Normalizer.normalize(text.replace(STAMP, ""), Normalizer.Form.NFD).replace(MARKS, "").lowercase().replace("'", "")
    val words = WORD.findAll(plain).map { it.value }.toList()
    return words.size >= 8 && words.count { ROMAJI.matches(it) } >= words.size * 0.8
}

private val PARTS = Regex("""\s+[-–—~/|]\s+|[()\[\]（）【】『』「」〈〉《》]|\s*[–—]\s*""")
private val NOT_LETTERS = Regex("""[^\p{L}\p{N}]+""")

/** The names a title or artist gives: the whole, and each part of it ("暗く黒く - Darken"). */
fun nameParts(name: String): Set<String> = (listOf(name) + name.split(PARTS))
    .map { Normalizer.normalize(it, Normalizer.Form.NFKC).lowercase().replace(NOT_LETTERS, "") }
    .filterTo(HashSet()) { it.isNotEmpty() }

private val OTHER_VERSION = listOf("remix", "cover", "instrumental", "karaoke", "acoustic", "translat", "live ver", "english")

/** A hit of a loose search is this song: a part of its title and of its artist says so, and it is not another version. */
fun sameSong(title: String, artist: String, hitTitle: String, hitArtist: String): Boolean =
    OTHER_VERSION.none { it in hitTitle.lowercase() && it !in title.lowercase() } &&
        nameParts(title).any { it in nameParts(hitTitle) } && nameParts(artist).any { it in nameParts(hitArtist) }
