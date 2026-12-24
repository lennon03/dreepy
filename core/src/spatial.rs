//! How Atmos (E-AC-3 JOC) songs play: the setting, the head models and which measured gain counts
//! (`shared/spatial/config.ts`, `shared/openjoc-hrtf.ts`).
//!
//! A render is "stereo" or "binaural-<head>", the head being "dreepy", "ku100", "kemar" or "sofa-<16 hex>", with "+916" for
//! 9.1.6 virtual speakers instead of 7.1.4.

use sha2::{Digest, Sha256};

use crate::defaults::{DEFAULT_SPATIAL_MODE, FALLBACK_GAIN_DB};
use crate::types::{HrtfAsset, SpatialGain};

/// The choices that are always there; the user's own SOFA files come on top.
pub const SPATIAL_MODES: [&str; 4] = ["binaural-dreepy", "binaural-ku100", "binaural-kemar", "stereo"];
const WIDE: &str = "+916";

/// Its virtual speakers are 9.1.6, not 7.1.4.
pub fn is_wide(render: &str) -> bool {
    render.ends_with(WIDE)
}

/// The render without its speaker layout.
pub fn base(render: &str) -> &str {
    render.strip_suffix(WIDE).unwrap_or(render)
}

pub fn own_head(id: &str) -> bool {
    id.strip_prefix("sofa-").is_some_and(|h| h.len() == 16 && h.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)))
}

pub fn is_render(render: &str) -> bool {
    let b = base(render);
    if SPATIAL_MODES.contains(&b) {
        render == b || b != "stereo"
    } else {
        b.strip_prefix("binaural-").is_some_and(own_head)
    }
}

/// A saved spatial mode made safe: unknown means the default.
pub fn clean_mode(mode: &str) -> String {
    if is_render(mode) { mode.into() } else { DEFAULT_SPATIAL_MODE.into() }
}

/// The head model a render needs; None for stereo.
pub fn hrtf_of(render: &str) -> Option<&str> {
    if render == "stereo" { None } else { base(render).strip_prefix("binaural-") }
}

/// Short names for the UI.
pub fn mode_name(render: &str) -> String {
    let Some(id) = hrtf_of(render) else {
        return "Stereo".into();
    };
    let head = match id {
        "dreepy" => "Dreepy head",
        "ku100" => "KU100 head",
        "kemar" => "KEMAR head",
        _ => "your head",
    };
    format!("Headphones ({head}{})", if is_wide(render) { ", 9.1.6" } else { "" })
}

// The SADIE II heads come from the OpenJOC commit the decoder is built from and are downloaded by the app; Dreepy's own
// head is small enough to be inside the library (`bundled`).
const RAW: &str = "https://raw.githubusercontent.com/chyinan/OpenJOC/f83b8fac2d3953966fb987df13850bf15408d7b7/crates/openjoc-sofa/assets/";

pub fn assets() -> Vec<HrtfAsset> {
    let asset = |id: &str, file: &str, url: String, bytes: u64, sha256: &str| HrtfAsset {
        id: id.into(),
        file: file.into(),
        url,
        bytes,
        sha256: sha256.into(),
    };
    vec![
        asset(
            "dreepy",
            "dreepy-default.sofa",
            String::new(),
            2773919,
            "3b7eaf4edc10a019adbcfda7c9144e4ad20a907c1e362b7e735af22d5e309ae7",
        ),
        asset(
            "ku100",
            "sadie-ii-d1-ku100.ojhrtf",
            format!("{RAW}sadie-ii-d1-ku100.ojhrtf"),
            18374724,
            "78d048a68f84d34051578c262e401e35baa0e718901f85349afe0232f985d4df",
        ),
        asset(
            "kemar",
            "sadie-ii-d2-kemar.ojhrtf",
            format!("{RAW}sadie-ii-d2-kemar.ojhrtf"),
            18374724,
            "b2f42ca2ce9ef2dfa7e3eff263543c4f306d0ac95bd684cf5ca344c88d6bd461",
        ),
    ]
}

/// The head models that are inside the library: nothing to download for these.
pub fn bundled(id: &str) -> Option<Vec<u8>> {
    (id == "dreepy").then(|| include_bytes!("../data/dreepy-default.sofa").to_vec())
}

fn hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// The id of a user's SOFA file, named by the start of its SHA-256, so another file is another head.
pub fn sofa_id(bytes: &[u8]) -> String {
    format!("sofa-{}", &hex(bytes)[..16])
}

/// True when the bytes are exactly the asset (size and SHA-256).
pub fn hrtf_valid(id: &str, bytes: &[u8]) -> bool {
    if own_head(id) {
        return sofa_id(bytes) == id;
    }
    assets().iter().any(|a| a.id == id && a.bytes == bytes.len() as u64 && a.sha256 == hex(bytes))
}

/// A binaural render reads about 6 dB louder than the stereo one, so a song with only a stereo gain starts this much lower.
const BINAURAL_GUARD_DB: f64 = -6.0;
/// The Dreepy head renders about 3.5 dB louder than KU100 and KEMAR, so a gain measured with one of them starts this lower.
/// The user's own file is taken to be as loud.
const DREEPY_GUARD_DB: f64 = -3.0;

/// The gain a spatial song plays with at once, while the real one is measured in the background. The measured gain of this
/// render when there is one; else the stereo gain with a guard when only a stereo gain exists and a binaural render plays;
/// else a gain measured in another render as it is; else the fixed gain of songs that could not be measured.
pub fn spatial_gain(track_gain_db: Option<f64>, measured: Option<&str>, play: &str) -> SpatialGain {
    let provisional = |gain_db| SpatialGain { gain_db, provisional: true };
    let Some(gain) = track_gain_db else {
        return provisional(FALLBACK_GAIN_DB);
    };
    if measured == Some(play) {
        return SpatialGain { gain_db: gain, provisional: false };
    }
    let from = measured.and_then(hrtf_of);
    let to = hrtf_of(play);
    let from_stereo = measured.is_none_or(|m| m == "stereo");
    let guard = if from_stereo {
        if play != "stereo" { BINAURAL_GUARD_DB } else { 0.0 }
    } else if from != to && to.is_some_and(|to| to == "dreepy" || own_head(to)) {
        DREEPY_GUARD_DB
    } else {
        0.0
    };
    provisional(gain + guard)
}

/// True when a spatial song has to be measured (again) for this render.
pub fn needs_gain(track_gain_db: Option<f64>, measured: Option<&str>, play: &str) -> bool {
    track_gain_db.is_none() || measured != Some(play)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders() {
        for r in ["stereo", "binaural-dreepy", "binaural-kemar+916", "binaural-sofa-0123456789abcdef"] {
            assert!(is_render(r), "{r}");
        }
        for r in ["", "stereo+916", "binaural-x", "binaural-sofa-0123"] {
            assert!(!is_render(r), "{r}");
            assert_eq!(clean_mode(r), DEFAULT_SPATIAL_MODE);
        }
        assert_eq!(hrtf_of("binaural-ku100+916"), Some("ku100"));
        assert_eq!(mode_name("binaural-kemar+916"), "Headphones (KEMAR head, 9.1.6)");
    }

    #[test]
    fn the_bundled_head_is_the_listed_file() {
        assert!(hrtf_valid("dreepy", &bundled("dreepy").unwrap()));
    }

    #[test]
    fn gains() {
        let g = |t, m, p| spatial_gain(t, m, p);
        assert_eq!(g(None, None, "stereo"), SpatialGain { gain_db: -8.0, provisional: true });
        assert_eq!(g(Some(2.0), Some("binaural-ku100"), "binaural-ku100"), SpatialGain { gain_db: 2.0, provisional: false });
        assert_eq!(g(Some(2.0), Some("stereo"), "binaural-ku100").gain_db, -4.0);
        assert_eq!(g(Some(2.0), Some("binaural-ku100"), "binaural-dreepy").gain_db, -1.0);
        assert_eq!(g(Some(2.0), Some("binaural-dreepy"), "binaural-ku100").gain_db, 2.0);
        assert!(needs_gain(Some(1.0), Some("stereo"), "binaural-ku100"));
    }
}
