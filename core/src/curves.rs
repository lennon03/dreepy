//! Volume boost curve shapes and their fit to Set by ear points (`shared/boostcurves.ts`).
//!
//! Every shape maps u (0 at flat, 1 at "Full at") to a factor of the group's max gain, with f(1) = 1. Beyond Power / Steady /
//! Fast start, the shapes follow the acceleration styles described in RawAccel's guide
//! (https://github.com/RawAccelOfficial/rawaccel/blob/master/doc/Guide.md), written here from those descriptions.

use crate::types::*;
use crate::util::{clamp, jround, num};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Key {
    Exponent,
    Offset,
    OutOffset,
    Decay,
    Center,
    Gamma,
    Smooth,
    Threshold,
}

struct Spec {
    name: &'static str,
    label: &'static str,
    min: f64,
    max: f64,
    step: f64,
    def: f64,
    title: &'static str,
}

impl Key {
    fn spec(self) -> Spec {
        let s = |name, label, min, max, step, def, title| Spec { name, label, min, max, step, def, title };
        match self {
            Key::Exponent => s("exponent", "Power", 0.2, 4.0, 0.01, 1.0, "Exponent: above 1 starts slowly, below 1 starts fast"),
            Key::Offset => s("offset", "Offset", 0.0, 0.9, 0.01, 0.0, "Share of the way to the full boost (0..0.9) before any boost"),
            Key::OutOffset => s("out_offset", "Start", 0.0, 0.9, 0.01, 0.0, "Share of the max gain the curve starts from, at flat and above (0..0.9)"),
            Key::Decay => s("decay", "Decay", 0.1, 20.0, 0.1, 3.0, "How fast it nears the max gain"),
            Key::Center => s("center", "Center", 0.05, 0.95, 0.01, 0.5, "Share of the way to the full boost where the change is fastest"),
            Key::Gamma => s("gamma", "Gamma", 0.5, 30.0, 0.1, 6.0, "How fast the change happens around the center"),
            Key::Smooth => s("smooth", "Smooth", 0.0, 1.0, 0.01, 0.5, "0 = sharp corners, 0.5 = tanh-like, 1 = softer"),
            Key::Threshold => s("threshold", "At", 0.05, 0.95, 0.01, 0.5, "Share of the way to the full boost where it jumps"),
        }
    }
    fn get(self, p: &CurveParams) -> Option<f64> {
        match self {
            Key::Exponent => p.exponent,
            Key::Offset => p.offset,
            Key::OutOffset => p.out_offset,
            Key::Decay => p.decay,
            Key::Center => p.center,
            Key::Gamma => p.gamma,
            Key::Smooth => p.smooth,
            Key::Threshold => p.threshold,
        }
    }
    fn set(self, p: &mut CurveParams, v: f64) {
        let slot = match self {
            Key::Exponent => &mut p.exponent,
            Key::Offset => &mut p.offset,
            Key::OutOffset => &mut p.out_offset,
            Key::Decay => &mut p.decay,
            Key::Center => &mut p.center,
            Key::Gamma => &mut p.gamma,
            Key::Smooth => &mut p.smooth,
            Key::Threshold => &mut p.threshold,
        };
        *slot = Some(v);
    }
    /// The value in use: the stored one, or the default, inside the limits.
    pub fn value(self, p: &CurveParams) -> f64 {
        let s = self.spec();
        clamp(self.get(p).filter(|v| v.is_finite()).unwrap_or(s.def), s.min, s.max)
    }
}

struct Info {
    kind: CurveKind,
    label: &'static str,
    params: &'static [Key],
    fit: &'static [Key],
}

const CURVES: [Info; 9] = [
    Info { kind: CurveKind::Power, label: "Power", params: &[Key::Exponent, Key::OutOffset], fit: &[Key::Exponent, Key::OutOffset] },
    Info { kind: CurveKind::Steady, label: "Steady", params: &[], fit: &[] },
    Info { kind: CurveKind::Fast, label: "Fast start", params: &[], fit: &[] },
    Info { kind: CurveKind::Linear, label: "Linear", params: &[Key::Offset], fit: &[Key::Offset] },
    Info { kind: CurveKind::Classic, label: "Classic", params: &[Key::Offset, Key::Exponent], fit: &[Key::Offset, Key::Exponent] },
    Info { kind: CurveKind::Natural, label: "Natural", params: &[Key::Offset, Key::Decay], fit: &[Key::Offset, Key::Decay] },
    Info { kind: CurveKind::Synchronous, label: "Synchronous", params: &[Key::Center, Key::Gamma, Key::Smooth], fit: &[Key::Center, Key::Gamma] },
    Info { kind: CurveKind::Jump, label: "Jump", params: &[Key::Threshold, Key::Smooth], fit: &[Key::Threshold] },
    Info { kind: CurveKind::Lut, label: "Look up table", params: &[], fit: &[] },
];

fn info(kind: CurveKind) -> &'static Info {
    CURVES.iter().find(|c| c.kind == kind).unwrap_or(&CURVES[0])
}

/// The curve types for a menu.
pub fn all() -> Vec<BoostCurveInfo> {
    CURVES
        .iter()
        .map(|c| BoostCurveInfo {
            kind: c.kind,
            label: c.label.into(),
            params: c
                .params
                .iter()
                .map(|k| {
                    let s = k.spec();
                    ParamSpec {
                        key: s.name.into(),
                        label: s.label.into(),
                        min: s.min,
                        max: s.max,
                        step: s.step,
                        def: s.def,
                        title: s.title.into(),
                    }
                })
                .collect(),
            fit: c.fit.iter().map(|k| k.spec().name.into()).collect(),
        })
        .collect()
}

/// An s-curve from -1 to 1: a hard clamp at smooth 0, x / (1 + |x|^n)^(1/n) with n = 1 / smooth otherwise.
fn sigmoid(x: f64, smooth: f64) -> f64 {
    if smooth < 0.01 {
        return clamp(x, -1.0, 1.0);
    }
    let n = 1.0 / smooth;
    x / (1.0 + x.abs().powf(n)).powf(1.0 / n)
}

/// Scales a rising shape so that f(0) = 0 and f(1) = 1.
fn norm(f: impl Fn(f64) -> f64, u: f64) -> f64 {
    let (a, b) = (f(0.0), f(1.0));
    if b - a > 1e-12 {
        (f(u) - a) / (b - a)
    } else if u >= 1.0 {
        1.0
    } else {
        0.0
    }
}

/// Shape of the boost against u (clamped to 0..1): a factor of the max gain, 1 at u = 1.
pub fn shape(kind: CurveKind, params: &CurveParams, u: f64) -> f64 {
    let x = clamp(num(u, 0.0), 0.0, 1.0);
    let off = Key::Offset.value(params);
    let past = f64::max(0.0, x - off) / (1.0 - off);
    match kind {
        CurveKind::Steady => x,
        CurveKind::Fast => (1.0 - (-3.0 * x).exp()) / (1.0 - (-3.0f64).exp()),
        CurveKind::Linear => past,
        CurveKind::Classic => {
            if past == 0.0 {
                0.0
            } else {
                past.powf(Key::Exponent.value(params))
            }
        }
        CurveKind::Natural => {
            let k = Key::Decay.value(params);
            (1.0 - (-k * past).exp()) / (1.0 - (-k).exp())
        }
        CurveKind::Synchronous => {
            // RawAccel's synchronous curve is symmetric in log speed around the synchronous speed; dB already is a log scale.
            let (c, g, sm) = (Key::Center.value(params), Key::Gamma.value(params), Key::Smooth.value(params));
            norm(|v| sigmoid(g * (v - c), sm), x)
        }
        CurveKind::Jump => {
            let (t, sm) = (Key::Threshold.value(params), Key::Smooth.value(params));
            if sm < 0.01 {
                return if x >= t { 1.0 } else { 0.0 };
            }
            norm(|v| 1.0 / (1.0 + (-(v - t) / (0.08 * sm)).exp()), x)
        }
        CurveKind::Lut => lut_at(params.lut.as_deref().unwrap_or(&[]), x),
        CurveKind::Power => {
            // o + (1 - o) u^p
            let o = Key::OutOffset.value(params);
            if x == 0.0 { o } else { o + (1.0 - o) * x.powf(Key::Exponent.value(params)) }
        }
    }
}

/// Straight lines between the table's points, held flat after the last; from (0, 0) when no point is at 0. Empty = steady.
fn lut_at(lut: &[LutPoint], u: f64) -> f64 {
    let mut pts: Vec<(f64, f64)> = lut.iter().filter(|p| p.u.is_finite() && p.factor.is_finite()).map(|p| (p.u, p.factor)).collect();
    pts.sort_by(|a, b| a.0.total_cmp(&b.0));
    if pts.is_empty() {
        return u;
    }
    if pts[0].0 > 0.0 {
        pts.insert(0, (0.0, 0.0));
    }
    if u <= pts[0].0 {
        return pts[0].1;
    }
    let Some(i) = pts.iter().position(|p| p.0 >= u) else {
        return pts[pts.len() - 1].1;
    };
    let (a, b) = (pts[i - 1], pts[i]);
    if b.0 == a.0 { b.1 } else { a.1 + ((b.1 - a.1) * (u - a.0)) / (b.0 - a.0) }
}

// A few dots say little about how sharply a curve turns: with fewer than MANY levels below flat, `gentle` keeps these values
// inside limits, so two equal dots do not give a step at flat.
fn gentle_limits(k: Key) -> Option<(f64, f64)> {
    match k {
        Key::Exponent => Some((0.4, 3.0)),
        Key::Decay => Some((0.1, 6.0)),
        Key::Gamma => Some((0.5, 12.0)),
        _ => None,
    }
}
const MANY: usize = 4;
/// Exponents a boost usually has: free inside, and outside `gentle` asks for this many dB^2 per octave^2, shared by the dots.
const USUAL: (f64, f64) = (0.8, 2.0);
const USUAL_PULL: f64 = 1.0;

#[derive(Debug, Clone, Copy)]
pub struct Dot {
    pub u: f64,
    pub b: f64,
}

#[derive(Debug, Clone)]
pub struct ShapeFit {
    pub gain: f64,
    pub params: CurveParams,
    pub sse: f64,
}

struct Eval {
    gain: f64,
    sse: f64,
    cost: f64,
}

struct Fitter<'a> {
    kind: CurveKind,
    pts: &'a [Dot],
    keys: Vec<Key>,
    max_gain: f64,
    gentle: bool,
    below: usize,
    scale: f64,
}

impl Fitter<'_> {
    fn limits(&self, k: Key) -> (f64, f64) {
        let s = k.spec();
        match gentle_limits(k) {
            Some(l) if self.gentle && self.below < MANY => l,
            _ => (s.min, s.max),
        }
    }
    fn odd(&self, q: &CurveParams) -> f64 {
        if !self.gentle || !self.keys.contains(&Key::Exponent) {
            return 0.0;
        }
        let e = Key::Exponent.value(q);
        let off = f64::max(0.0, f64::max((USUAL.0 / e).log2(), (e / USUAL.1).log2()));
        (USUAL_PULL / self.below as f64) * off * off
    }
    fn eval(&self, q: &CurveParams) -> Eval {
        let f: Vec<f64> = self.pts.iter().map(|p| shape(self.kind, q, p.u)).collect();
        let den: f64 = f.iter().map(|x| x * x).sum();
        let gain = if den > 1e-12 {
            clamp(f.iter().zip(self.pts).map(|(x, p)| x * p.b).sum::<f64>() / den, -self.max_gain, self.max_gain)
        } else {
            0.0
        };
        let sse: f64 = f.iter().zip(self.pts).map(|(x, p)| (gain * x - p.b).powi(2)).sum();
        let pull: f64 = self
            .keys
            .iter()
            .filter(|k| **k != Key::Exponent)
            .map(|k| {
                let s = k.spec();
                ((k.value(q) - s.def) / (s.max - s.min)).powi(2)
            })
            .sum();
        Eval { gain, sse, cost: sse + 1e-4 * self.scale * pull + self.odd(q) }
    }
}

/// Least squares fit of gain * shape(kind, params, u) to boosts b, in dB (the domain you hear). For given params the best
/// gain is closed form, clamped to +-max_gain. The fit params are searched on a grid, then refined by a pattern search inside
/// their bounds. With fewer points than unknowns, a tiny pull towards the defaults picks one answer (not for the exponent).
/// `gentle` (dots set by ear): see above. Look up table: the points themselves, scaled by the largest boost. None without
/// points.
pub fn fit_shape(kind: CurveKind, pts: &[Dot], max_gain: f64, gentle: bool) -> Option<ShapeFit> {
    if pts.is_empty() {
        return None;
    }
    if kind == CurveKind::Lut {
        let big = pts.iter().fold(0.0f64, |m, p| if p.b.abs() > m.abs() { p.b } else { m });
        let gain = clamp(big, -max_gain, max_gain);
        let mut lut: Vec<LutPoint> = pts
            .iter()
            .map(|p| LutPoint {
                u: jround(clamp(p.u, 0.0, 1.0) * 1e4) / 1e4,
                factor: if gain == 0.0 { 0.0 } else { jround(clamp(p.b / gain, -1.0, 1.0) * 1e4) / 1e4 },
            })
            .collect();
        lut.sort_by(|a, b| a.u.total_cmp(&b.u));
        let params = CurveParams { lut: Some(lut), ..Default::default() };
        let sse = pts.iter().map(|p| (gain * shape(kind, &params, p.u) - p.b).powi(2)).sum();
        return Some(ShapeFit { gain, params, sse });
    }
    // the output offset only moves when a point at or above flat asks for a boost there; otherwise flat stays at 0
    let keys: Vec<Key> = info(kind)
        .fit
        .iter()
        .copied()
        .filter(|k| *k != Key::OutOffset || pts.iter().any(|p| p.u <= 0.0 && p.b.abs() >= 0.05))
        .collect();
    let fitter = Fitter {
        kind,
        pts,
        keys,
        max_gain,
        gentle,
        below: pts.iter().filter(|p| p.u > 0.0).count(),
        scale: pts.iter().map(|p| p.b * p.b).sum::<f64>() / pts.len() as f64 + 1e-6,
    };
    let mut start = CurveParams::default();
    for k in info(kind).fit {
        k.set(&mut start, k.spec().def);
    }
    let mut best_cost = fitter.eval(&start).cost;
    let mut best = start.clone();
    let keys = fitter.keys.clone();
    if !keys.is_empty() {
        // grid: 40 steps for one param, 20 for two (the exponent on a log scale, so slow and fast curves get the same care)
        let n = if keys.len() == 1 { 40 } else { 20 };
        let at = |k: Key, i: usize| {
            let (lo, hi) = fitter.limits(k);
            if k == Key::Exponent { lo * (hi / lo).powf(i as f64 / n as f64) } else { lo + ((hi - lo) * i as f64) / n as f64 }
        };
        let total = (n + 1usize).pow(keys.len() as u32);
        for index in 0..total {
            let mut q = start.clone();
            // the first key is the outer loop
            let mut rest = index;
            for k in keys.iter().rev() {
                k.set(&mut q, at(*k, rest % (n + 1)));
                rest /= n + 1;
            }
            let r = fitter.eval(&q);
            if r.cost < best_cost - 1e-12 {
                best_cost = r.cost;
                best = q;
            }
        }
        // pattern search: a step up and down on each param, halve the steps when nothing helps
        let mut step: Vec<f64> = keys.iter().map(|k| (fitter.limits(*k).1 - fitter.limits(*k).0) / n as f64).collect();
        let mut it = 0;
        while it < 300 && step.iter().any(|s| *s > 1e-6) {
            let mut moved = false;
            for (i, k) in keys.iter().enumerate() {
                for dir in [1.0, -1.0] {
                    let (lo, hi) = fitter.limits(*k);
                    let mut q = best.clone();
                    k.set(&mut q, clamp(k.value(&best) + dir * step[i], lo, hi));
                    let r = fitter.eval(&q);
                    if r.cost < best_cost - 1e-12 {
                        best_cost = r.cost;
                        best = q;
                        moved = true;
                    }
                }
            }
            if !moved {
                for s in step.iter_mut() {
                    *s /= 2.0;
                }
            }
            it += 1;
        }
    }
    let mut out = best.clone();
    for k in &keys {
        let step = k.spec().step;
        let v = jround(k.value(&out) / step) * step;
        k.set(&mut out, jround(v * 1e4) / 1e4);
    }
    let r = fitter.eval(&out);
    Some(ShapeFit { gain: r.gain, params: out, sse: r.sse })
}

/// The same curve with its end `k` times (k >= 1) as far below flat: the boost up to the old end stays as it was, and beyond
/// it the curve goes on instead of being held. None for shapes that do not go on by themselves (they level off, or are a
/// table). Gives (factor, params).
pub fn extend(kind: CurveKind, params: &CurveParams, k: f64) -> Option<(f64, CurveParams)> {
    let mut p = params.clone();
    match kind {
        CurveKind::Steady => Some((k, p)),
        CurveKind::Power => {
            let o = Key::OutOffset.value(params);
            let top = (1.0 - o) * k.powf(Key::Exponent.value(params));
            p.out_offset = Some(o / (o + top));
            Some((o + top, p))
        }
        CurveKind::Linear | CurveKind::Classic => {
            let o = Key::Offset.value(params);
            let exp = if kind == CurveKind::Linear { 1.0 } else { Key::Exponent.value(params) };
            p.offset = Some(o / k);
            Some((((k - o) / (1.0 - o)).powf(exp), p))
        }
        _ => None,
    }
}

/// The level a next dot tells most about: the middle of the widest gap between `lo`, the dots and `hi`. None when no gap is
/// wider than `min`.
pub fn widest_gap(dots: &[f64], lo: f64, hi: f64, min: f64) -> Option<f64> {
    let mut inside: Vec<f64> = dots.iter().copied().filter(|l| *l > lo && *l < hi).collect();
    inside.sort_by(|a, b| a.total_cmp(b));
    let at: Vec<f64> = std::iter::once(lo).chain(inside).chain(std::iter::once(hi)).collect();
    let mut best = 0;
    for i in 1..at.len() {
        if at[i] - at[i - 1] > at[best + 1] - at[best] {
            best = i - 1;
        }
    }
    (at[best + 1] - at[best] > min).then(|| (at[best] + at[best + 1]) / 2.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    const US: [f64; 6] = [0.0, 0.2, 0.4, 0.6, 0.8, 1.0];

    fn p(f: impl Fn(&mut CurveParams)) -> CurveParams {
        let mut c = CurveParams::default();
        f(&mut c);
        c
    }
    fn known() -> Vec<(CurveKind, CurveParams)> {
        use CurveKind::*;
        vec![
            (Power, p(|c| c.exponent = Some(1.6))),
            (Linear, p(|c| c.offset = Some(0.3))),
            (Classic, p(|c| (c.offset, c.exponent) = (Some(0.2), Some(2.2)))),
            (Natural, p(|c| (c.offset, c.decay) = (Some(0.1), Some(5.0)))),
            (Synchronous, p(|c| (c.center, c.gamma, c.smooth) = (Some(0.4), Some(8.0), Some(0.5)))),
            (Jump, p(|c| (c.threshold, c.smooth) = (Some(0.5), Some(0.5)))),
            (Steady, CurveParams::default()),
            (Fast, CurveParams::default()),
        ]
    }

    #[test]
    fn every_shape_is_one_at_full_at() {
        for c in CURVES.iter() {
            assert!((shape(c.kind, &CurveParams::default(), 1.0) - 1.0).abs() < 1e-9, "{:?}", c.kind);
        }
    }

    #[test]
    fn points_from_a_known_curve_come_back() {
        for (kind, params) in known() {
            let pts: Vec<Dot> = US.iter().map(|&u| Dot { u, b: 7.0 * shape(kind, &params, u) }).collect();
            let f = fit_shape(kind, &pts, 20.0, false).unwrap();
            assert!((f.gain - 7.0).abs() < 0.05, "{kind:?} gain {}", f.gain);
            for q in &pts {
                assert!((f.gain * shape(kind, &f.params, q.u) - q.b).abs() < 0.1, "{kind:?}");
            }
        }
    }

    #[test]
    fn look_up_table_goes_through_every_point() {
        let pts = [Dot { u: 0.0, b: 0.0 }, Dot { u: 0.5, b: 6.0 }, Dot { u: 1.0, b: 4.0 }];
        let f = fit_shape(CurveKind::Lut, &pts, 20.0, false).unwrap();
        assert_eq!(f.gain, 6.0);
        for q in &pts {
            assert!((f.gain * shape(CurveKind::Lut, &f.params, q.u) - q.b).abs() < 1e-3);
        }
    }

    #[test]
    fn goes_on_past_its_end_and_keeps_what_was_before_it() {
        let cases = [
            (CurveKind::Power, p(|c| c.exponent = Some(1.6))),
            (CurveKind::Power, p(|c| (c.exponent, c.out_offset) = (Some(1.2), Some(0.3)))),
            (CurveKind::Linear, p(|c| c.offset = Some(0.3))),
            (CurveKind::Classic, p(|c| (c.offset, c.exponent) = (Some(0.2), Some(2.0)))),
            (CurveKind::Steady, CurveParams::default()),
        ];
        for (kind, params) in cases {
            let (factor, q) = extend(kind, &params, 1.5).unwrap();
            for u in US {
                assert!((factor * shape(kind, &q, u / 1.5) - shape(kind, &params, u)).abs() < 1e-6, "{kind:?}");
            }
            assert!(factor > 1.0);
        }
    }

    #[test]
    fn the_next_dot_goes_in_the_widest_gap() {
        assert_eq!(widest_gap(&[54.0, 58.0], 50.0, 90.0, 6.0), Some(74.0));
        assert_eq!(widest_gap(&[54.0, 82.0], 50.0, 90.0, 6.0), Some(68.0));
        assert_eq!(widest_gap(&[54.0, 60.0, 66.0], 50.0, 70.0, 6.0), None);
    }
}
