//! Frequency response files and the Equalizer APO / AutoEQ text format (`shared/curves.ts`, `shared/peqtext.ts`).

use crate::types::*;
use crate::util::{clamp, jround};

// ---------- Frequency responses ----------

const BUILTIN: [(&str, &str, &str, &str); 3] = [
    ("kasier", "Tanchjim Kasier (B&K 5128)", "iem", include_str!("../data/kasier.csv")),
    (
        "iem-df-tilt-0.4-bass-8",
        "IEM diffuse field, tilt -0.4 dB/oct, +8 dB bass",
        "target",
        include_str!("../data/iem-df-tilt-0.4-bass-8.txt"),
    ),
    ("iem-df", "IEM diffuse field", "target", include_str!("../data/iem-df.txt")),
];

pub fn builtin_curves() -> Vec<CurveData> {
    BUILTIN
        .iter()
        .map(|&(id, name, kind, text)| CurveData {
            id: id.into(),
            name: name.into(),
            kind: kind.into(),
            built_in: true,
            points: parse_curve(text),
        })
        .collect()
}

/// A number with an optional sign and decimal comma at the start of `s`; gives its length.
fn comma_number(s: &str) -> Option<usize> {
    let b = s.as_bytes();
    let mut i = 0;
    if i < b.len() && (b[i] == b'+' || b[i] == b'-') {
        i += 1;
    }
    let digits = |i: &mut usize| {
        let from = *i;
        while *i < b.len() && b[*i].is_ascii_digit() {
            *i += 1;
        }
        *i > from
    };
    if !digits(&mut i) {
        return None;
    }
    if i < b.len() && b[i] == b',' {
        let mut j = i + 1;
        if digits(&mut j) {
            i = j;
        }
    }
    Some(i)
}

/// Two numbers with a decimal comma in either of them ("20,5 65,3", "20;65,3").
fn decimal_comma(line: &str) -> bool {
    let Some(a) = comma_number(line) else { return false };
    let rest = &line[a..];
    let Some(sep) = rest.chars().next().filter(|c| *c == ';' || c.is_whitespace()) else { return false };
    let rest = rest[sep.len_utf8()..].trim_start();
    let Some(b) = comma_number(rest) else { return false };
    rest[b..].chars().next().is_none_or(|c| c == ';' || c.is_whitespace())
}

/// Lines starting with a number; separators are commas, semicolons, tabs or spaces. Other lines are ignored.
pub fn parse_curve(text: &str) -> Vec<CurvePoint> {
    let mut pts = Vec::new();
    for line in text.lines() {
        let t = line.trim().trim_start_matches('\u{feff}');
        let number = t.strip_prefix(['+', '-']).unwrap_or(t);
        let starts = number.starts_with(|c: char| c.is_ascii_digit())
            || number.strip_prefix('.').is_some_and(|r| r.starts_with(|c: char| c.is_ascii_digit()));
        if !starts {
            continue;
        }
        let replaced;
        let t = if decimal_comma(t) {
            replaced = t.replace(',', ".");
            &replaced
        } else {
            t
        };
        let mut parts = t.split([',', ';', '\t', ' ']).filter(|p| !p.is_empty());
        let (Some(f), Some(d)) = (parts.next(), parts.next()) else { continue };
        let (Ok(f), Ok(d)) = (f.parse::<f64>(), d.parse::<f64>()) else { continue };
        if f.is_finite() && d.is_finite() && f > 0.0 {
            pts.push(CurvePoint { freq: f, db: d });
        }
    }
    pts.sort_by(|a, b| a.freq.total_cmp(&b.freq));
    pts
}

/// An id for an imported curve that is not taken yet.
pub fn curve_id(name: &str, taken: &[String]) -> String {
    let mut slug = String::new();
    for c in name.to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            slug.push(c);
        } else if !slug.ends_with('-') {
            slug.push('-');
        }
    }
    let slug: String = slug.strip_prefix('-').unwrap_or(&slug).to_string();
    let slug: String = slug.strip_suffix('-').unwrap_or(&slug).chars().take(40).collect();
    let base = format!("custom-{}", if slug.is_empty() { "curve" } else { &slug });
    let used = |id: &str| taken.iter().any(|t| t == id) || BUILTIN.iter().any(|b| b.0 == id);
    let mut id = base.clone();
    let mut i = 2;
    while used(&id) {
        id = format!("{base}-{i}");
        i += 1;
    }
    id
}

// ---------- Equalizer APO text ----------
// "Preamp: -2 dB" and "Filter 1: ON PK Fc 450 Hz Gain 2 dB Q 0.7". Shelves are written as LSC / HSC: Equalizer APO has no
// LSQ / HSQ and skips such lines (older Dreepy exports have them, so they are still read).

/// As JavaScript's `+x.toFixed(d)` printed.
fn fixed(x: f64, d: usize) -> String {
    let s = format!("{x:.d$}");
    let v: f64 = s.parse().unwrap_or(0.0);
    format!("{}", v + 0.0)
}

pub fn format_peq(filters: &[Filter], preamp_db: f64) -> String {
    let mut out = format!("Preamp: {} dB\r\n", fixed(preamp_db, 3));
    for (i, f) in filters.iter().enumerate() {
        let kind = match f.kind {
            Some(FilterType::Lsq) => "LSC",
            Some(FilterType::Hsq) => "HSC",
            None => "PK",
        };
        out += &format!(
            "Filter {}: {} {kind} Fc {} Hz Gain {} dB Q {}\r\n",
            i + 1,
            if f.enabled { "ON" } else { "OFF" },
            fixed(f.freq, 2),
            fixed(f.gain_db, 3),
            fixed(f.q, 4),
        );
    }
    out
}

/// "1.5" or "1,5"; None for anything else.
fn number(t: &str) -> Option<f64> {
    let s: String = t.chars().filter(|c| !c.is_whitespace()).collect();
    s.replacen(',', ".", 1).parse::<f64>().ok().filter(|v| v.is_finite())
}

/// REW writes thousands as "1,237" or "1 237": three digits after the mark are read as Equalizer APO does, as long as that can
/// be heard.
fn hz(t: &str) -> Option<f64> {
    let f = number(t)?;
    let parts: Vec<&str> = t.split(['.', ',']).collect();
    let thousands = parts.len() == 2
        && !parts[0].is_empty()
        && parts[0].bytes().all(|b| b.is_ascii_digit())
        && parts[1].len() == 3
        && parts[1].bytes().all(|b| b.is_ascii_digit());
    Some(if thousands && f <= 24.0 { jround(f * 1000.0) } else { f })
}

/// The number-like run at the start of `s`: digits, '.', ',' (and spaces when `spaces`), ending in a digit; the sign when
/// `sign`. Gives (run, rest).
fn run(s: &str, sign: bool, spaces: bool) -> Option<(&str, &str)> {
    let start = if sign && s.starts_with(['+', '-']) { 1 } else { 0 };
    let body = &s[start..];
    if spaces && !body.starts_with(|c: char| c.is_ascii_digit()) {
        return None;
    }
    let mut last_digit = 0;
    for (i, c) in body.char_indices() {
        if c.is_ascii_digit() {
            last_digit = i + 1;
        } else if !(c == '.' || c == ',' || (spaces && c.is_whitespace())) {
            break;
        }
    }
    (last_digit > 0).then(|| (&s[..start + last_digit], &s[start + last_digit..]))
}

/// The text after each whole word `word` (ASCII case ignored).
fn after_word<'a>(line: &'a str, word: &str) -> impl Iterator<Item = &'a str> + use<'a> {
    let lower = line.to_ascii_lowercase();
    let word = word.to_ascii_lowercase();
    let starts: Vec<usize> = lower
        .match_indices(&word)
        .map(|(i, _)| i)
        .filter(|&i| i == 0 || !(lower.as_bytes()[i - 1].is_ascii_alphanumeric() || lower.as_bytes()[i - 1] == b'_'))
        .collect();
    let n = word.len();
    starts.into_iter().map(move |i| &line[i + n..])
}

fn starts_ci<'a>(s: &'a str, word: &str) -> Option<&'a str> {
    let head = s.get(..word.len())?;
    head.eq_ignore_ascii_case(word).then(|| &s[word.len()..])
}

/// "Name:" at the start of a line, spaces allowed around the colon.
fn key<'a>(line: &'a str, name: &str) -> Option<&'a str> {
    starts_ci(line.trim_start(), name)?.trim_start().strip_prefix(':').map(str::trim)
}

/// The number after `word` that is followed by `unit`.
fn unit_value<'a>(rest: &'a str, word: &str, sign: bool, spaces: bool, unit: &str) -> Option<&'a str> {
    after_word(rest, word)
        .filter_map(|r| run(r.trim_start(), sign, spaces))
        .find(|(_, tail)| starts_ci(tail.trim_start(), unit).is_some())
        .map(|(n, _)| n)
}

struct Head<'a> {
    on: bool,
    kind: String,
    rest: &'a str,
}

/// "Filter 3: ON PK ..." -> (true, "PK", " ...").
fn head(line: &str) -> Option<Head<'_>> {
    let r = starts_ci(line.trim_start(), "Filter")?.trim_start();
    let r = r.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start().strip_prefix(':')?.trim_start();
    let (on, r) = if let Some(r) = starts_ci(r, "ON") {
        (true, r)
    } else {
        (false, starts_ci(r, "OFF")?)
    };
    if !r.starts_with(char::is_whitespace) {
        return None;
    }
    let r = r.trim_start();
    let end = r.find(|c: char| !c.is_ascii_alphabetic()).unwrap_or(r.len());
    (end > 0).then(|| Head { on, kind: r[..end].to_ascii_uppercase(), rest: &r[end..] })
}

/// Peaking and shelf filters only, for both channels; `skipped` counts the others. At most `max` filters are kept. Preamp lines
/// add up. A shelf without a Q has a slope (0.9 of the steepest when it says none): "LSC 9 dB" around its centre, "LS 9 dB"
/// from its corner.
pub fn parse_peq(text: &str, max: usize) -> PeqImport {
    let mut filters: Vec<Filter> = Vec::new();
    let mut preamp_db: Option<f64> = None;
    let mut skipped = 0u32;
    let mut one_side = false;
    for line in text.lines() {
        let line = line.trim_start_matches('\u{feff}');
        if let Some(channel) = key(line, "Channel") {
            let words: Vec<String> = channel.split_whitespace().map(str::to_ascii_lowercase).collect();
            let both = matches!(words.iter().map(String::as_str).collect::<Vec<_>>()[..], ["all"] | ["l", "r"] | ["1", "2"]);
            one_side = !both;
            continue;
        }
        if key(line, "GraphicEQ").is_some() {
            skipped += 1;
            continue;
        }
        let pre = key(line, "Preamp")
            .and_then(|v| run(v, true, false))
            .filter(|(_, rest)| starts_ci(rest.trim_start(), "dB").is_some())
            .and_then(|(n, _)| number(n));
        if let (Some(pre), false) = (pre, one_side) {
            preamp_db = Some(preamp_db.unwrap_or(0.0) + pre);
            continue;
        }
        let Some(Head { on, kind, rest }) = head(line) else { continue };
        if kind == "NONE" {
            continue; // an empty place in REW's list
        }
        let mut freq = unit_value(rest, "Fc", false, true, "Hz").and_then(hz);
        let gain_db = unit_value(rest, "Gain", true, false, "dB").and_then(number);
        let mut q = after_word(rest, "Q")
            .filter_map(|r| run(r.trim_start(), false, false))
            .find(|(_, tail)| !tail.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == ','))
            .and_then(|(n, _)| number(n));
        let shelf = match kind.as_str() {
            "LSQ" | "LSC" | "LS" => Some(FilterType::Lsq),
            "HSQ" | "HSC" | "HS" => Some(FilterType::Hsq),
            _ => None,
        };
        let slope = run(rest.trim_start(), false, false)
            .filter(|(_, tail)| starts_ci(tail.trim_start(), "dB").is_some())
            .and_then(|(n, _)| number(n))
            .filter(|s| *s > 0.0);
        if let Some(t) = shelf
            && (slope.is_some() || q.is_none())
            && let Some(g) = gain_db
        {
            // as Equalizer APO does it
            let s = slope.map_or(0.9, |s| s / 12.0);
            let a = 10f64.powf(g / 40.0);
            q = Some(jround((1.0 / ((a + 1.0 / a) * (1.0 / s - 1.0) + 2.0).sqrt()) * 1000.0) / 1000.0);
            if slope.is_some() && !kind.ends_with('C') {
                let dir = if t == FilterType::Lsq { 1.0 } else { -1.0 };
                freq = freq.map(|f| jround(f * 10f64.powf((dir * g.abs()) / 80.0 / s) * 10.0) / 10.0);
            }
        }
        let usable = !one_side && (shelf.is_some() || kind == "PK" || kind == "PEQ") && filters.len() < max;
        let (true, Some(freq), Some(gain_db), Some(q)) = (usable, freq, gain_db, q) else {
            skipped += 1;
            continue;
        };
        filters.push(Filter {
            freq: clamp(freq, 20.0, 20000.0),
            gain_db: clamp(gain_db, -20.0, 20.0),
            q: clamp(q, 0.1, 20.0),
            kind: shelf,
            enabled: on,
        });
    }
    PeqImport { filters, preamp_db, skipped }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::defaults::filter;

    #[test]
    fn frequency_response_files_also_with_decimal_commas() {
        for t in ["* Freq SPL\n20.5\t65.3", "20.5,65.3,0.1", "20.5, 65.3", "20,5 65,3", "20,5;65,3", "20,5\t65,3\t0,1", "20.5;65.3"] {
            assert_eq!(parse_curve(t), vec![CurvePoint { freq: 20.5, db: 65.3 }], "{t}");
        }
        assert_eq!(parse_curve("20 65,3\n30,65"), vec![CurvePoint { freq: 20.0, db: 65.3 }, CurvePoint { freq: 30.0, db: 65.0 }]);
    }

    #[test]
    fn builtin_curves_have_points() {
        assert!(builtin_curves().iter().all(|c| c.points.len() > 50));
        assert_eq!(curve_id("My IEM (v2)!", &[]), "custom-my-iem-v2");
        assert_eq!(curve_id("x", &["custom-x".into()]), "custom-x-2");
    }

    #[test]
    fn export_then_import_gives_the_same_bands() {
        let mut off = filter(7000.0, 1.5, -3.0);
        off.enabled = false;
        let bands = vec![filter(450.0, 0.7, 2.0), off, filter(1234.56, 0.7071, -3.456)];
        assert_eq!(parse_peq(&format_peq(&bands, -2.0), 32), PeqImport { filters: bands, preamp_db: Some(-2.0), skipped: 0 });
    }

    fn shelf(freq: f64, q: f64, gain_db: f64, kind: FilterType) -> Filter {
        Filter { kind: Some(kind), ..filter(freq, q, gain_db) }
    }

    #[test]
    fn shelves_are_read_other_types_are_skipped_and_counted() {
        let r = parse_peq("Filter 1: ON LSC Fc 105 Hz Gain 5 dB Q 0.7\nFilter 2: ON PK Fc 30000 Hz Gain 40 dB Q 1\nFilter 3: ON LP Fc 100 Hz Q 1\n# note", 32);
        assert_eq!(r.skipped, 1);
        assert_eq!(r.filters, vec![shelf(105.0, 0.7, 5.0, FilterType::Lsq), filter(20000.0, 1.0, 20.0)]);
        let shelves = vec![shelf(105.0, 0.7, 5.0, FilterType::Lsq), shelf(8000.0, 0.7, 2.0, FilterType::Hsq)];
        let text = format_peq(&shelves, 0.0);
        assert!(text.contains("ON LSC Fc 105 Hz") && text.contains("ON HSC Fc 8000 Hz"));
        assert_eq!(parse_peq(&text, 32).filters, shelves);
    }

    fn one(line: &str) -> Filter {
        parse_peq(line, 32).filters[0]
    }

    #[test]
    fn numbers_as_other_programs_write_them() {
        let f = filter(1234.5, 1.41, -3.5);
        assert_eq!(one("Filter 1: ON PK Fc 1234,5 Hz Gain -3,5 dB Q 1,41"), f);
        for fc in ["1,237", "1.237", "1\u{a0}237", "1237,0"] {
            let line = format!("Filter  1: ON  PK       Fc   {fc} Hz  Gain  -3.5 dB  Q  1.41");
            assert_eq!(one(&line), Filter { freq: 1237.0, ..f }, "{fc}");
        }
        assert_eq!(one("Filter 1: ON PK Fc 105.250 Hz Gain 1 dB Q 1").freq, 105.25);
        assert_eq!(parse_peq("Filter 1: ON PK Fc 1.234,5 Hz Gain 1 dB Q 1", 32), PeqImport { filters: vec![], preamp_db: None, skipped: 1 });
        assert_eq!(parse_peq("Preamp: -6,5 dB\nPreamp: -1 dB", 32).preamp_db, Some(-7.5));
    }

    #[test]
    fn a_shelf_with_a_slope_gets_the_q_and_centre_equalizer_apo_gives_it() {
        assert_eq!(one("Filter 1: ON LSC 12 dB Fc 100 Hz Gain 6 dB"), shelf(100.0, 0.707, 6.0, FilterType::Lsq));
        assert_eq!(one("Filter 1: ON LSC 6 dB Fc 100 Hz Gain 6 dB"), shelf(100.0, 0.493, 6.0, FilterType::Lsq));
        assert_eq!(one("Filter 1: ON HS 12dB Fc 1000 Hz Gain 8 dB"), shelf(794.3, 0.707, 8.0, FilterType::Hsq));
        assert_eq!(one("Filter 1: ON LS Fc 100 Hz Gain 6 dB"), shelf(100.0, 0.669, 6.0, FilterType::Lsq));
    }

    #[test]
    fn what_is_not_for_both_ears_is_skipped() {
        let f = "Filter 1: ON PK Fc 100 Hz Gain 3 dB Q 1\n";
        let r = parse_peq(&format!("Preamp: -3 dB\nChannel: L\nPreamp: -9 dB\n{f}Channel: R\n{f}Channel: all\n{f}Filter 2: ON None\nGraphicEQ: 20 1; 40 2"), 32);
        assert_eq!(r, PeqImport { filters: vec![filter(100.0, 1.0, 3.0)], preamp_db: Some(-3.0), skipped: 3 });
    }
}
