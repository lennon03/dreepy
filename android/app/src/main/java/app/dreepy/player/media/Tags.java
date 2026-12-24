package app.dreepy.player.media;

import java.io.IOException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The tags of FLAC, MP3, M4A, Ogg/Opus and WAV, read with as few bytes as they need. Plain Java (tested on a computer, against the
 * web reader). What it gives is what the page's tagsOf() takes (web/android/shims/nativetags.ts). Anything it is not sure of throws
 * or returns null: the web reader takes that file.
 */
public final class Tags {
    public String title, artist, albumArtist, album, track, disc, date, genre, composer;
    public double duration;
    public int channels;
    public String codec = "";
    public boolean picture;
    /** The embedded picture itself, only when it was asked for. */
    public byte[] pictureData;
    /** ReplayGain and R128 tags, {name, value}. */
    public final List<String[]> extra = new ArrayList<>();

    private final boolean wantPicture;
    private final int[] rank = new int[9]; // which source set each field
    private int pictureType = -1;

    private Tags(boolean wantPicture) {
        this.wantPicture = wantPicture;
    }

    /** Null: a kind of file left to the web reader. */
    public static Tags read(Source s, String ext, boolean wantPicture) throws IOException {
        Tags t = new Tags(wantPicture);
        byte[] head = s.upTo(0, 12);
        long start = 0;
        if (head.length >= 10 && ascii(head, 0, 3).equals("ID3")) start = 10 + syncsafe(head, 6) + ((head[5] & 0x10) != 0 ? 10 : 0);
        String magic = start == 0 ? ascii(head, 0, 4) : ascii(s.upTo(start, 4), 0, 4);
        if (magic.equals("fLaC")) t.flac(s, start);
        else if (magic.equals("OggS") && start == 0) t.ogg(s);
        else if (magic.equals("RIFF") && head.length == 12 && ascii(head, 8, 4).equals("WAVE")) t.wav(s);
        else if (head.length == 12 && ascii(head, 4, 4).equals("ftyp")) t.mp4(s);
        else if (ext.equals("mp3")) t.mp3(s);
        else return null;
        return t.duration > 0 ? t : null;
    }

    // ---------- the fields ----------
    private static final int TITLE = 0, ARTIST = 1, ALBUMARTIST = 2, ALBUM = 3, TRACK = 4, DISC = 5, DATE = 6, GENRE = 7, COMPOSER = 8;

    /** A higher rank wins; within one, the first artist and genre (further ones are names of their own), the last of the others. */
    private void set(int field, String v, int r) {
        if (v == null || v.isEmpty()) return;
        boolean first = field == ARTIST || field == ALBUMARTIST || field == GENRE || field == COMPOSER;
        if (r < rank[field] || (first && r == rank[field])) return;
        rank[field] = r;
        switch (field) {
            case TITLE -> title = v;
            case ARTIST -> artist = v;
            case ALBUMARTIST -> albumArtist = v;
            case ALBUM -> album = v;
            case TRACK -> track = v;
            case DISC -> disc = v;
            case DATE -> date = v;
            case COMPOSER -> composer = v;
            default -> genre = v;
        }
    }

    private static boolean isGain(String name) {
        String n = name.toUpperCase(Locale.ROOT);
        // DREEPY_*: what the computer writes into a compressed copy (docs/next/SYNC_AND_HEAD.md)
        return n.startsWith("REPLAYGAIN_") || n.startsWith("R128_") || n.startsWith("DREEPY_");
    }

    private void gain(String name, String v) {
        if (isGain(name)) extra.add(new String[] { name.toUpperCase(Locale.ROOT), v });
    }

    /** A Vorbis comment or APE item. */
    private void comment(String key, String v, int r) {
        switch (key.toUpperCase(Locale.ROOT)) {
            case "TITLE" -> set(TITLE, v, r);
            case "ARTIST" -> set(ARTIST, v, r);
            case "ALBUMARTIST", "ALBUM ARTIST" -> set(ALBUMARTIST, v, r);
            case "ALBUM" -> set(ALBUM, v, r);
            case "TRACKNUMBER", "TRACK" -> set(TRACK, v, r);
            case "DISCNUMBER", "DISC" -> set(DISC, v, r);
            case "DATE", "YEAR" -> set(DATE, v, r);
            case "GENRE" -> set(GENRE, v, r);
            case "COMPOSER" -> set(COMPOSER, v, r);
            case "METADATA_BLOCK_PICTURE" -> {
                try {
                    picture(java.util.Base64.getMimeDecoder().decode(v), 0);
                } catch (IllegalArgumentException ignored) {
                    // a broken picture is no picture
                }
            }
            default -> gain(key, v);
        }
    }

    private void vorbisComments(byte[] b, int at) {
        at += 4 + le32(b, at);
        int count = le32(b, at);
        at += 4;
        for (int i = 0; i < count; i++) {
            int len = le32(b, at);
            String c = new String(b, at + 4, len, StandardCharsets.UTF_8);
            at += 4 + len;
            int eq = c.indexOf('=');
            if (eq > 0) comment(c.substring(0, eq), c.substring(eq + 1), 2);
        }
    }

    /** A FLAC PICTURE block (also base64 in Ogg). The front cover (type 3) is kept, else the first. */
    private void picture(byte[] b, int at) {
        int type = be32(b, at);
        int mime = be32(b, at + 4);
        int desc = be32(b, at + 8 + mime);
        int data = at + 12 + mime + desc + 16;
        int len = be32(b, data);
        if (len <= 0 || len > b.length - data - 4) return;
        keepPicture(type, b, data + 4, len);
    }

    private void keepPicture(int type, byte[] b, int at, int len) {
        picture = true;
        if (!wantPicture || (pictureData != null && (pictureType == 3 || type != 3))) return;
        pictureType = type;
        pictureData = java.util.Arrays.copyOfRange(b, at, at + len);
    }

    // ---------- FLAC ----------
    private void flac(Source s, long start) throws IOException {
        codec = "FLAC";
        long at = start + 4;
        for (boolean last = false; !last; ) {
            byte[] h = s.read(at, 4);
            last = (h[0] & 0x80) != 0;
            int type = h[0] & 0x7f, len = ((h[1] & 255) << 16) | ((h[2] & 255) << 8) | (h[3] & 255);
            if (type == 0) {
                byte[] b = s.read(at + 4, len);
                int rate = ((b[10] & 255) << 12) | ((b[11] & 255) << 4) | ((b[12] & 255) >> 4);
                channels = ((b[12] >> 1) & 7) + 1;
                long samples = ((long) (b[13] & 15) << 32) | (be32(b, 14) & 0xffffffffL);
                if (rate > 0) duration = (double) samples / rate;
            } else if (type == 4) vorbisComments(s.read(at + 4, len), 0);
            else if (type == 6) {
                picture = true; // its bytes are only read for a cover
                if (wantPicture) picture(s.read(at + 4, len), 0);
            }
            at += 4 + len;
        }
    }

    // ---------- Ogg (Vorbis, Opus) ----------
    private void ogg(Source s) throws IOException {
        // the first two packets of the first stream: identification and comments
        java.io.ByteArrayOutputStream packet = new java.io.ByteArrayOutputStream();
        List<byte[]> packets = new ArrayList<>();
        long at = 0;
        int serial = 0;
        while (packets.size() < 2) {
            byte[] h = s.read(at, 27);
            if (!ascii(h, 0, 4).equals("OggS")) throw new IOException("not an Ogg page");
            byte[] lace = s.read(at + 27, h[26] & 255);
            int body = 0;
            for (byte l : lace) body += l & 255;
            int id = le32(h, 14);
            if (at == 0) serial = id;
            if (id == serial) {
                byte[] b = s.read(at + 27 + lace.length, body);
                int from = 0;
                for (byte l : lace) {
                    packet.write(b, from, l & 255);
                    from += l & 255;
                    if ((l & 255) < 255) {
                        packets.add(packet.toByteArray());
                        packet.reset();
                        if (packets.size() == 2) break;
                    }
                }
                if (packet.size() > 24 << 20) throw new IOException("comments too big");
            }
            at += 27 + lace.length + body;
        }
        byte[] first = packets.get(0), second = packets.get(1);
        double rate;
        long skip = 0;
        if (ascii(first, 0, 8).equals("OpusHead")) {
            codec = "Opus";
            channels = first[9] & 255;
            skip = (first[10] & 255) | ((first[11] & 255) << 8);
            rate = 48000;
            vorbisComments(second, 8);
        } else if (ascii(first, 1, 6).equals("vorbis")) {
            codec = "Vorbis I";
            channels = first[11] & 255;
            rate = le32(first, 12);
            vorbisComments(second, 7);
        } else throw new IOException("another codec");
        // the length: where the last page of the stream ends
        long from = Math.max(0, s.size - 65536);
        byte[] tail = s.upTo(from, 65536);
        for (int i = tail.length - 27; i >= 0; i--) {
            if (tail[i] == 'O' && tail[i + 1] == 'g' && tail[i + 2] == 'g' && tail[i + 3] == 'S' && le32(tail, i + 14) == serial) {
                long granule = (le32(tail, i + 6) & 0xffffffffL) | ((long) le32(tail, i + 10) << 32);
                if (granule > 0 && rate > 0) duration = (granule - skip) / rate;
                break;
            }
        }
    }

    // ---------- WAV ----------
    private void wav(Source s) throws IOException {
        codec = "PCM";
        long at = 12;
        int bytesPerSecond = 0;
        while (at + 8 <= s.size) {
            byte[] h = s.read(at, 8);
            String id = ascii(h, 0, 4);
            long len = le32(h, 4) & 0xffffffffL;
            if (id.equals("fmt ")) {
                byte[] f = s.read(at + 8, 16);
                channels = le16(f, 2);
                bytesPerSecond = le32(f, 8);
            } else if (id.equals("data")) {
                if (bytesPerSecond > 0) duration = (double) Math.min(len, s.size - at - 8) / bytesPerSecond;
            } else if (id.equals("LIST") && len < 1 << 20) {
                byte[] b = s.upTo(at + 8, (int) len);
                if (ascii(b, 0, 4).equals("INFO")) {
                    for (int i = 4; i + 8 <= b.length; ) {
                        int n = le32(b, i + 4);
                        if (n < 0 || n > b.length - i - 8) break;
                        int end = i + 8 + n;
                        while (end > i + 8 && b[end - 1] == 0) end--;
                        String v = new String(b, i + 8, end - i - 8, StandardCharsets.ISO_8859_1); // as the web reader takes them
                        switch (ascii(b, i, 4)) {
                            case "INAM" -> set(TITLE, v, 1);
                            case "IART" -> set(ARTIST, v, 1);
                            case "IPRD" -> set(ALBUM, v, 1);
                            case "ICRD" -> set(DATE, v, 1);
                            case "IGNR" -> set(GENRE, v, 1);
                            case "ITRK", "IPRT" -> set(TRACK, v, 1);
                            default -> { }
                        }
                        i += 8 + n + (n & 1);
                    }
                }
            } else if (id.equalsIgnoreCase("id3 ")) id3v2(s, at + 8);
            at += 8 + len + (len & 1);
        }
    }

    // ---------- ID3v2 ----------
    private void id3v2(Source s, long at) throws IOException {
        byte[] h = s.read(at, 10);
        if (!ascii(h, 0, 3).equals("ID3")) return;
        int version = h[3], flags = h[5];
        if (version < 2 || version > 4 || (flags & 0x80) != 0) throw new IOException("unsynchronised tag");
        long end = Math.min(s.size, at + 10 + syncsafe(h, 6));
        long p = at + 10;
        if (version > 2 && (flags & 0x40) != 0) { // extended header
            byte[] x = s.read(p, 4);
            p += version == 4 ? syncsafe(x, 0) : 4 + be32(x, 0);
        }
        int idLen = version == 2 ? 3 : 4, headLen = version == 2 ? 6 : 10;
        while (p + headLen <= end) {
            byte[] f = s.read(p, headLen);
            if (f[0] == 0) break;
            String id = ascii(f, 0, idLen);
            int size = version == 2 ? ((f[3] & 255) << 16) | ((f[4] & 255) << 8) | (f[5] & 255) : version == 4 ? syncsafe(f, 4) : be32(f, 4);
            if (size < 0 || p + headLen + size > end) throw new IOException("broken frame");
            int frameFlags = version == 2 ? 0 : f[9] & 255;
            boolean wanted = id.startsWith("T") || id.equals("APIC") || id.equals("PIC");
            if (wanted && frameFlags != 0) throw new IOException("compressed or unsynchronised frame");
            if (id.equals("APIC") || id.equals("PIC")) {
                picture = true;
                if (wantPicture) apic(s.read(p + headLen, size), version);
            } else if (wanted && size > 1 && size < 1 << 20) frame(id, s.read(p + headLen, size), version);
            p += headLen + size;
        }
    }

    private void frame(String id, byte[] b, int version) {
        List<String> v = strings(b, 1, b[0]);
        if (v.isEmpty()) return;
        String one = v.get(0);
        // before 2.4 a slash separates names
        if (version < 4 && (id.equals("TPE1") || id.equals("TP1") || id.equals("TCOM") || id.equals("TCM")) && one.indexOf('/') >= 0) one = one.substring(0, one.indexOf('/'));
        switch (id) {
            case "TIT2", "TT2" -> set(TITLE, one, 3);
            case "TPE1", "TP1" -> set(ARTIST, one, 3);
            case "TPE2", "TP2" -> set(ALBUMARTIST, one, 3);
            case "TALB", "TAL" -> set(ALBUM, one, 3);
            case "TRCK", "TRK" -> set(TRACK, one, 3);
            case "TPOS", "TPA" -> set(DISC, one, 3);
            case "TDRC", "TYER", "TYE" -> set(DATE, one, 3);
            case "TCOM", "TCM" -> set(COMPOSER, one, 3);
            case "TCON", "TCO" -> set(GENRE, genre(one), 3);
            case "TXXX", "TXX" -> {
                if (v.size() > 1) gain(one, v.get(1));
            }
            default -> { }
        }
    }

    private static List<String> strings(byte[] b, int from, int encoding) {
        Charset c = encoding == 1 ? StandardCharsets.UTF_16 : encoding == 2 ? StandardCharsets.UTF_16BE : encoding == 3 ? StandardCharsets.UTF_8 : StandardCharsets.ISO_8859_1;
        String all = new String(b, from, b.length - from, c);
        List<String> out = new ArrayList<>();
        for (String part : all.split("\0")) {
            if (part.startsWith("\uFEFF")) part = part.substring(1); // each value may bring its own mark
            if (!part.isEmpty()) out.add(part);
        }
        return out;
    }

    private void apic(byte[] b, int version) {
        int enc = b[0], i = 1;
        if (version == 2) i += 3;
        else {
            while (i < b.length && b[i] != 0) i++;
            i++;
        }
        int type = b[i++] & 255;
        int step = enc == 1 || enc == 2 ? 2 : 1;
        while (i + step <= b.length && !(b[i] == 0 && (step == 1 || b[i + 1] == 0))) i += step;
        i += step;
        if (i < b.length) keepPicture(type, b, i, b.length - i);
    }

    private static final String[] GENRES = "Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alt. Rock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta Rap|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock|Folk|Folk/Rock|National Folk|Swing|Fast-Fusion|Bebob|Latin|Revival|Celtic|Bluegrass|Avantgarde|Gothic Rock|Progressive Rock|Psychedelic Rock|Symphonic Rock|Slow Rock|Big Band|Chorus|Easy Listening|Acoustic|Humour|Speech|Chanson|Opera|Chamber Music|Sonata|Symphony|Booty Bass|Primus|Porn Groove|Satire|Slow Jam|Club|Tango|Samba|Folklore|Ballad|Power Ballad|Rhythmic Soul|Freestyle|Duet|Punk Rock|Drum Solo|A Cappella|Euro-House|Dance Hall|Goa|Drum & Bass|Club-House|Hardcore|Terror|Indie|BritPop|Negerpunk|Polsk Punk|Beat|Christian Gangsta Rap|Heavy Metal|Black Metal|Crossover|Contemporary Christian|Christian Rock|Merengue|Salsa|Thrash Metal|Anime|JPop|Synthpop|Abstract|Art Rock|Baroque|Bhangra|Big Beat|Breakbeat|Chillout|Downtempo|Dub|EBM|Eclectic|Electro|Electroclash|Emo|Experimental|Garage|Global|IDM|Illbient|Industro-Goth|Jam Band|Krautrock|Leftfield|Lounge|Math Rock|New Romantic|Nu-Breakz|Post-Punk|Post-Rock|Psytrance|Shoegaze|Space Rock|Trop Rock|World Music|Neoclassical|Audiobook|Audio Theatre|Neue Deutsche Welle|Podcast|Indie Rock|G-Funk|Dubstep|Garage Rock|Psybient".split("\\|");

    private static String genre(String v) {
        if (v.startsWith("((")) return v.substring(1);
        String code = v;
        if (v.startsWith("(") && v.indexOf(')') > 0) code = v.substring(1, v.indexOf(')'));
        if (code.equals("RX")) return "Remix";
        if (code.equals("CR")) return "Cover";
        if (!code.isEmpty() && code.length() < 4 && code.chars().allMatch(Character::isDigit)) {
            int n = Integer.parseInt(code);
            return n < GENRES.length ? GENRES[n] : null;
        }
        return v;
    }

    // ---------- MP3 ----------
    private static final int[] KBPS1 = { 0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0 };
    private static final int[] KBPS2 = { 0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0 };

    /** A Layer III frame header at `i`: {bytes, what a constant file repeats, samples, rate, channels, side info size}; else null. */
    private static int[] header(byte[] b, int i) {
        if (i + 4 > b.length || b[i] != (byte) 0xff) return null;
        int b1 = b[i + 1] & 255, b2 = b[i + 2] & 255, version = (b1 >> 3) & 3, r = (b2 >> 2) & 3;
        if ((b1 & 0xe0) != 0xe0 || version == 1 || ((b1 >> 1) & 3) != 1 || r == 3) return null;
        int kbps = (version == 3 ? KBPS1 : KBPS2)[b2 >> 4];
        if (kbps == 0) return null;
        int hz = new int[] { 44100, 48000, 32000 }[r] / (version == 3 ? 1 : version == 2 ? 2 : 4);
        boolean mono = (b[i + 3] & 0xc0) == 0xc0;
        int size = (version == 3 ? 144 : 72) * kbps * 1000 / hz + ((b2 >> 1) & 1);
        return new int[] { size, (version << 8) | (b2 & 0xfc), version == 3 ? 1152 : 576, hz, mono ? 1 : 2, version == 3 ? (mono ? 17 : 32) : (mono ? 9 : 17) };
    }

    /** The first of three frames in a row in `b`, or -1. */
    private static int firstFrame(byte[] b) {
        for (int i = 0; i + 4 <= b.length; i++) {
            int[] h = header(b, i);
            if (h == null) continue;
            int at = i, n = 0;
            while (h != null && n < 3) {
                n++;
                at += h[0];
                h = header(b, at);
            }
            if (n == 3 || at >= b.length) return i;
        }
        return -1;
    }

    private void mp3(Source s) throws IOException {
        codec = "MPEG 1 Layer 3";
        long start = 0;
        byte[] h = s.upTo(0, 10);
        if (h.length == 10 && ascii(h, 0, 3).equals("ID3")) {
            id3v2(s, 0);
            start = 10 + syncsafe(h, 6) + ((h[5] & 0x10) != 0 ? 10 : 0);
        }
        long end = s.size;
        if (end >= 128) {
            byte[] v1 = s.read(end - 128, 128);
            if (ascii(v1, 0, 3).equals("TAG")) {
                end -= 128;
                set(TITLE, latin(v1, 3, 30), 1);
                set(ARTIST, latin(v1, 33, 30), 1);
                set(ALBUM, latin(v1, 63, 30), 1);
                set(DATE, latin(v1, 93, 4), 1);
                if (v1[125] == 0 && v1[126] != 0) set(TRACK, String.valueOf(v1[126] & 255), 1);
                if ((v1[127] & 255) < GENRES.length) set(GENRE, GENRES[v1[127] & 255], 1);
            }
        }
        end = ape(s, end);
        byte[] b = s.upTo(start, 128 * 1024);
        int first = firstFrame(b);
        if (first < 0) throw new IOException("no MPEG frames");
        int[] f = header(b, first);
        channels = f[4];
        long audio = start + first;
        int x = first + 4 + f[5];
        if (x + 16 <= b.length && (ascii(b, x, 4).equals("Xing") || ascii(b, x, 4).equals("Info")) && (b[x + 7] & 1) != 0) {
            duration = (double) (be32(b, x + 8) & 0xffffffffL) * f[2] / f[3];
        } else if (first + 36 + 18 <= b.length && ascii(b, first + 36, 4).equals("VBRI")) {
            duration = (double) (be32(b, first + 36 + 14) & 0xffffffffL) * f[2] / f[3];
        } else if (steady(s, audio, end, f[1])) {
            duration = (end - audio) / (kbps(b, first) * 125.0);
        } else duration = (double) countSamples(s, audio, end) / f[3];
    }

    private static int kbps(byte[] b, int i) {
        return (((b[i + 1] >> 3) & 3) == 3 ? KBPS1 : KBPS2)[(b[i + 2] & 255) >> 4];
    }

    /** The same bitrate in the middle and near the end too: then size / bitrate is the length. */
    private static boolean steady(Source s, long from, long end, int kind) throws IOException {
        for (double part : new double[] { 0.5, 0.9 }) {
            byte[] b = s.upTo(from + (long) ((end - from) * part), 8192);
            int i = firstFrame(b);
            if (i < 0 || header(b, i)[1] != kind) return false;
        }
        return true;
    }

    private static long countSamples(Source s, long at, long end) throws IOException {
        long samples = 0;
        byte[] b = new byte[0];
        long base = at;
        while (at + 4 <= end) {
            if (at - base + 4 > b.length) {
                base = at;
                b = s.upTo(base, 256 * 1024);
            }
            int[] h = header(b, (int) (at - base));
            if (h == null) at++;
            else {
                samples += h[2];
                at += h[0];
            }
        }
        return samples;
    }

    /** An APEv2 tag before `end` (ReplayGain of some taggers is only there). Returns where the audio ends. */
    private long ape(Source s, long end) throws IOException {
        if (end < 32) return end;
        byte[] f = s.read(end - 32, 32);
        if (!ascii(f, 0, 8).equals("APETAGEX")) return end;
        int size = le32(f, 12), count = le32(f, 16);
        if (size < 32 || size > end || size > 16 << 20) return end;
        byte[] b = s.read(end - size, size - 32);
        int at = 0;
        for (int i = 0; i < count && at + 8 < b.length; i++) {
            int len = le32(b, at), flags = le32(b, at + 4);
            int k = at + 8;
            while (k < b.length && b[k] != 0) k++;
            String key = new String(b, at + 8, k - at - 8, StandardCharsets.UTF_8);
            if (len < 0 || len > b.length - k - 1) break;
            if ((flags & 6) == 0) comment(key, new String(b, k + 1, len, StandardCharsets.UTF_8), 2);
            else if (key.toLowerCase(Locale.ROOT).startsWith("cover art")) {
                int from = k + 1;
                while (from < k + 1 + len && b[from] != 0) from++;
                if (from + 1 < k + 1 + len) keepPicture(key.toLowerCase(Locale.ROOT).contains("front") ? 3 : 0, b, from + 1, k + 1 + len - from - 1);
            }
            at = k + 1 + len;
        }
        return end - size - ((le32(f, 20) & 0x80000000) != 0 ? 32 : 0);
    }

    // ---------- MP4 ----------
    private void mp4(Source s) throws IOException {
        for (long at = 0; at + 8 <= s.size; ) {
            byte[] h = s.upTo(at, 16);
            long len = be32(h, 0) & 0xffffffffL;
            int head = 8;
            if (len == 1) {
                len = ((long) be32(h, 8) << 32) | (be32(h, 12) & 0xffffffffL);
                head = 16;
            } else if (len == 0) len = s.size - at;
            if (len < head) throw new IOException("broken box");
            if (ascii(h, 4, 4).equals("moov")) {
                if (len > 48 << 20) throw new IOException("index too big");
                byte[] b = s.read(at + head, (int) (len - head));
                boxes(b, 0, b.length, 0);
                return;
            }
            at += len;
        }
        throw new IOException("no moov box");
    }

    private boolean sound;

    private void boxes(byte[] b, int from, int to, int depth) throws IOException {
        for (int at = from; at + 8 <= to; ) {
            int len = be32(b, at);
            if (len < 8 || len > to - at) break;
            String type = new String(b, at + 4, 4, StandardCharsets.ISO_8859_1);
            int p = at + 8, end = at + len;
            switch (type) {
                case "trak" -> {
                    sound = false;
                    boxes(b, p, end, depth + 1);
                }
                case "mdia", "minf", "stbl", "udta" -> boxes(b, p, end, depth + 1);
                case "meta" -> boxes(b, p + 4, end, depth + 1);
                case "mvhd", "mdhd" -> {
                    boolean wide = b[p] == 1;
                    long scale = be32(b, p + (wide ? 20 : 12)) & 0xffffffffL;
                    long d = wide ? ((long) be32(b, p + 24) << 32) | (be32(b, p + 28) & 0xffffffffL) : be32(b, p + 16) & 0xffffffffL;
                    // the sound track's own length wins over the film's
                    if (scale > 0 && (type.equals("mvhd") || mdhd == 0)) {
                        if (type.equals("mdhd")) mdhd = (double) d / scale;
                        else duration = (double) d / scale;
                    }
                }
                case "hdlr" -> {
                    if (ascii(b, p + 8, 4).equals("soun")) sound = true;
                }
                case "stsd" -> {
                    if (sound && codec.isEmpty() && end - p >= 36) {
                        String format = new String(b, p + 12, 4, StandardCharsets.ISO_8859_1);
                        codec = format.equals("ec-3") ? "E-AC-3" : format;
                        channels = be16(b, p + 16 + 16);
                        if (mdhd > 0) duration = mdhd;
                    }
                }
                case "ilst" -> ilst(b, p, end);
                case "keys" -> throw new IOException("tags by key, not by name"); // the web reader knows those
                default -> { }
            }
            at = end;
        }
    }

    private double mdhd;

    private void ilst(byte[] b, int from, int to) {
        for (int at = from; at + 8 <= to; ) {
            int len = be32(b, at);
            if (len < 8 || len > to - at) break;
            String type = new String(b, at + 4, 4, StandardCharsets.ISO_8859_1);
            String name = null;
            for (int c = at + 8; c + 8 <= at + len; ) {
                int n = be32(b, c);
                if (n < 8 || n > at + len - c) break;
                String kind = ascii(b, c + 4, 4);
                if (kind.equals("name") && n > 12) name = new String(b, c + 12, n - 12, StandardCharsets.UTF_8);
                else if (kind.equals("data") && n >= 16) value(type, name, b, c + 16, n - 16);
                c += n;
            }
            at += len;
        }
    }

    private void value(String type, String name, byte[] b, int at, int len) {
        String text = new String(b, at, len, StandardCharsets.UTF_8);
        switch (type) {
            case "\u00a9nam" -> set(TITLE, text, 3);
            case "\u00a9ART" -> set(ARTIST, text, 3);
            case "aART" -> set(ALBUMARTIST, text, 3);
            case "\u00a9alb" -> set(ALBUM, text, 3);
            case "\u00a9day" -> set(DATE, text, 3);
            case "\u00a9gen" -> set(GENRE, text, 3);
            case "\u00a9wrt" -> set(COMPOSER, text, 3);
            case "gnre" -> {
                if (len >= 2 && be16(b, at) > 0 && be16(b, at) <= GENRES.length) set(GENRE, GENRES[be16(b, at) - 1], 3);
            }
            case "trkn" -> {
                if (len >= 4) set(TRACK, String.valueOf(be16(b, at + 2)), 3);
            }
            case "disk" -> {
                if (len >= 4) set(DISC, String.valueOf(be16(b, at + 2)), 3);
            }
            case "covr" -> keepPicture(3, b, at, len);
            case "----" -> {
                if (name != null) gain(name, text);
            }
            default -> { }
        }
    }

    // ---------- JSON ----------
    public String json() {
        StringBuilder out = new StringBuilder("{\"duration\":").append(duration).append(",\"channels\":").append(channels).append(",\"picture\":").append(picture);
        String[] names = { "codec", "title", "artist", "albumartist", "album", "track", "disc", "date", "genre", "composer" };
        String[] values = { codec, title, artist, albumArtist, album, track, disc, date, genre, composer };
        for (int i = 0; i < names.length; i++) if (values[i] != null) string(out.append(",\"").append(names[i]).append("\":"), values[i]);
        out.append(",\"tags\":[");
        for (int i = 0; i < extra.size(); i++) {
            string(out.append(i > 0 ? ",[" : "["), extra.get(i)[0]);
            string(out.append(','), extra.get(i)[1]);
            out.append(']');
        }
        return out.append("]}").toString();
    }

    private static void string(StringBuilder out, String s) {
        out.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 32) out.append(String.format("\\u%04x", (int) c));
            else out.append(c);
        }
        out.append('"');
    }

    // ---------- bytes ----------
    private static String latin(byte[] b, int at, int n) {
        int end = at;
        while (end < at + n && b[end] != 0) end++;
        return new String(b, at, end - at, StandardCharsets.ISO_8859_1).trim();
    }

    static String ascii(byte[] b, int at, int n) {
        return at + n <= b.length ? new String(b, at, n, StandardCharsets.ISO_8859_1) : "";
    }

    private static int be16(byte[] b, int i) {
        return ((b[i] & 255) << 8) | (b[i + 1] & 255);
    }

    private static int be32(byte[] b, int i) {
        return (be16(b, i) << 16) | be16(b, i + 2);
    }

    private static int le16(byte[] b, int i) {
        return (b[i] & 255) | ((b[i + 1] & 255) << 8);
    }

    private static int le32(byte[] b, int i) {
        return le16(b, i) | (le16(b, i + 2) << 16);
    }

    private static int syncsafe(byte[] b, int i) {
        return ((b[i] & 127) << 21) | ((b[i + 1] & 127) << 14) | ((b[i + 2] & 127) << 7) | (b[i + 3] & 127);
    }
}
