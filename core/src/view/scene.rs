//! The Studio and the Living room (`web/player/spatial/scene.ts`): what stands still is drawn once into a picture that
//! remembers where each pixel is in the room; every frame the speakers' light is laid on it and what moves is drawn over it.

use super::eye::*;
use super::font;
use super::living::{self, Kind};
use super::raster::*;
use super::song::{Frame, SLOTS, Timeline};

const RANGE_DB: f32 = 50.0;
const TRAIL: usize = 32;
const FAINT: f32 = 0.25;
const STUDIO_BANDS: [&str; 5] = ["#c46a4b", "#dba468", "#e4ddd0", "#8fb5da", "#5a86d0"];
const LIVING_BANDS: [&str; 5] = ["#cf6042", "#eba84f", "#f6ebd6", "#86bbe6", "#4f7fd6"];
const INK: &str = "#2c1c24";

#[derive(Clone, Copy, PartialEq)]
enum Light {
    None,
    /// The studio's floor and walls: the speakers' light, this strong, is added.
    Add(f32),
    /// The furnished room: the colour is lit up by the speakers and the lamp.
    Room,
}

#[derive(Clone, Copy)]
struct Pixel {
    color: V3,
    p: V3,
    n: V3,
    /// One over the depth; 0 where there is nothing.
    w: f32,
    light: Light,
    /// Which thing it is, for the outline; 0 has none.
    id: u16,
}

struct Lamp {
    at: V3,
    hue: V3,
    strength: f32,
}

fn glow(lamps: &[Lamp], p: V3, n: V3) -> V3 {
    let mut s = [0.0; 3];
    for lamp in lamps {
        if lamp.strength <= 0.0 {
            continue;
        }
        let d = sub(lamp.at, p);
        let r = dot(d, d);
        let k = lamp.strength * (0.12 + 0.88 * dot(n, d) / (r + 1e-4).sqrt()).max(0.0)
            / (0.28 + r + 0.32 * r * r);
        s = add(s, mul(lamp.hue, k));
    }
    s
}

/// What is drawn, eased from what is measured.
struct Display {
    bars: [f32; NCH * NB],
    level: [f32; NCH],
    alive: [f32; NCH],
    tone: [f32; NCH * NB],
    quiet: [f32; NCH],
    top: f32,
    place: [V3; SLOTS],
    shown: [f32; SLOTS],
    merged: [f32; SLOTS],
    moving: [f32; SLOTS],
    trail: Vec<std::collections::VecDeque<V3>>,
    trail_time: f32,
}

impl Display {
    fn new() -> Display {
        Display {
            bars: [0.0; NCH * NB],
            level: [0.0; NCH],
            alive: [FAINT; NCH],
            tone: [0.0; NCH * NB],
            quiet: [3.0; NCH],
            top: f32::NAN,
            place: [[0.0; 3]; SLOTS],
            shown: [0.0; SLOTS],
            merged: [0.0; SLOTS],
            moving: [0.0; SLOTS],
            trail: vec![Default::default(); SLOTS],
            trail_time: 0.0,
        }
    }

    fn step(&mut self, eye: &Eye, song: &Timeline, frame: &Frame, seconds: f64, dt: f32) {
        let loudest = if song.loudest > 0.0 {
            10.0 * song.loudest.log10()
        } else {
            -40.0
        };
        let want = loudest.max(-40.0) + 4.0;
        let ease = |tau: f32| 1.0 - (-dt / tau).exp();
        self.top = if self.top.is_nan() {
            want
        } else {
            self.top + (want - self.top) * ease(0.4)
        };
        let top = self.top;
        let length = |p: f32| {
            if p <= 0.0 {
                0.0
            } else {
                (1.0 + (10.0 * p.log10() - top) / RANGE_DB).clamp(0.0, 1.0)
            }
        };
        let (up, down) = (ease(0.03), ease(0.22));
        for c in 0..NCH {
            let at = c * NB..(c + 1) * NB;
            let loud = at
                .clone()
                .map(|i| (i, frame[i]))
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .unwrap_or((at.start, 0.0));
            for i in at.clone() {
                let d = length(frame[i]) - self.bars[i];
                self.bars[i] += d * if d > 0.0 { up } else { down };
                if loud.1 > 0.0 {
                    self.tone[i] += (f32::from(u8::from(i == loud.0)) - self.tone[i]) * ease(0.18);
                }
            }
            let v = length(at.map(|i| frame[i]).sum());
            let d = v - self.level[c];
            self.level[c] += d * if d > 0.0 { up } else { down };
            self.quiet[c] = if v > 0.0 { 0.0 } else { self.quiet[c] + dt };
            let a = if self.quiet[c] >= 3.0 { FAINT } else { 1.0 };
            let e = a - self.alive[c];
            self.alive[c] += e * ease(if e > 0.0 { 0.05 } else { 0.5 });
        }
        self.trail_time += dt;
        let step = self.trail_time >= 1.5 / TRAIL as f32;
        if step {
            self.trail_time = 0.0;
        }
        let t = (seconds.max(0.0) * f64::from(song.sample_rate)) as u64;
        for s in 0..SLOTS {
            let Some((p, moving)) = song.place(s, t) else {
                self.shown[s] *= 1.0 - ease(0.15);
                self.moving[s] = 0.0;
                self.trail[s].clear();
                continue;
            };
            let fresh = self.shown[s] < 0.05;
            self.shown[s] += (1.0 - self.shown[s]) * ease(0.04);
            // one that stands still on a speaker is that speaker's own sound
            let home = !moving && speaker_at(p[0], p[1], p[2]).is_some();
            let want = f32::from(u8::from(home));
            self.merged[s] += (want - self.merged[s]) * if fresh { 1.0 } else { ease(0.15) };
            self.moving[s] += (f32::from(u8::from(moving)) - self.moving[s])
                * ease(if moving { 0.1 } else { 0.9 });
            self.place[s] = eye.object(p[0], p[1], p[2]);
            if step {
                self.trail[s].push_front(self.place[s]);
                self.trail[s].truncate(TRAIL);
            }
        }
    }
}

/// A frame being drawn: colours, depths and which thing each pixel is.
struct Picture<'a> {
    eye: &'a Eye,
    color: Vec<V3>,
    w: Vec<f32>,
    id: Vec<u16>,
}

impl Picture<'_> {
    fn tri(
        &mut self,
        p: [V3; 3],
        n: [V3; 3],
        id: u16,
        alpha: f32,
        depth: bool,
        mut shade: impl FnMut(V3, V3) -> V3,
    ) {
        let corners = [0, 1, 2].map(|i| self.eye.corner(p[i], n[i]));
        fill(self.eye.width, self.eye.height, corners, |i, w, p, n| {
            if depth && w <= self.w[i] {
                return;
            }
            self.color[i] = mix(self.color[i], shade(p, n), alpha);
            if alpha > 0.99 {
                self.w[i] = w;
                self.id[i] = id;
            }
        });
    }

    fn geo(&mut self, geo: &Geo, id: u16, mut shade: impl FnMut(V3, V3) -> V3) {
        let to = self.eye.place();
        for (p, n) in geo.p.chunks_exact(3).zip(geo.n.chunks_exact(3)) {
            let face = cross(sub(p[1], p[0]), sub(p[2], p[0]));
            let out = dot(face, add(add(n[0], n[1]), n[2])) >= 0.0;
            if (dot(face, sub(to, p[0])) > 0.0) != out {
                continue; // turned away
            }
            self.tri(
                [p[0], p[1], p[2]],
                [n[0], n[1], n[2]],
                id,
                1.0,
                true,
                &mut shade,
            );
        }
    }

    /// A line of a width in pixels.
    fn line(&mut self, a: V3, b: V3, color: V3, width: f32, alpha: f32) {
        let (ax, ay) = self.eye.pixel(a);
        let (bx, by) = self.eye.pixel(b);
        let (dx, dy) = (bx - ax, by - ay);
        let l = (dx * dx + dy * dy).sqrt();
        if l < 0.5 {
            return;
        }
        let (nx, ny) = (-dy / l * width / 2.0, dx / l * width / 2.0);
        let (wa, wb) = (1.0 / self.eye.depth(a), 1.0 / self.eye.depth(b));
        let c = |x, y, w| Corner {
            x,
            y,
            w,
            p: [0.0; 3],
            n: [0.0; 3],
        };
        let q = [
            c(ax + nx, ay + ny, wa),
            c(bx + nx, by + ny, wb),
            c(bx - nx, by - ny, wb),
            c(ax - nx, ay - ny, wa),
        ];
        for t in [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] {
            fill(self.eye.width, self.eye.height, t, |i, w, _, _| {
                if w > self.w[i] {
                    self.color[i] = mix(self.color[i], color, alpha);
                }
            });
        }
    }

    fn dot(&mut self, x: i32, y: i32, color: V3, alpha: f32) {
        if x >= 0 && y >= 0 && (x as usize) < self.eye.width && (y as usize) < self.eye.height {
            let i = y as usize * self.eye.width + x as usize;
            self.color[i] = mix(self.color[i], color, alpha);
        }
    }

    /// One pixel of a darker shade around the things that stand in front, as the furnished room draws them.
    fn outline(&mut self) {
        let (w, h) = (self.eye.width, self.eye.height);
        let dark = [0.231, 0.149, 0.188];
        let was = self.color.clone();
        for y in 0..h {
            for x in 0..w {
                let i = y * w + x;
                let mut best = None;
                for j in [
                    (x > 0).then(|| i - 1),
                    (x + 1 < w).then(|| i + 1),
                    (y > 0).then(|| i - w),
                    (y + 1 < h).then(|| i + w),
                ]
                .into_iter()
                .flatten()
                {
                    if self.id[j] != 0
                        && self.id[j] != self.id[i]
                        && self.w[j] > self.w[i] * 1.002
                        && best.is_none_or(|b: usize| self.w[j] > self.w[b])
                    {
                        best = Some(j);
                    }
                }
                if let Some(j) = best {
                    self.color[i] = mix(mul(was[j], 0.42), dark, 0.35);
                }
            }
        }
    }
}

/// Which of the two looks.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Look {
    Studio,
    Living,
}

pub struct Renderer {
    display: Display,
    /// What stands still, and what it was drawn for.
    still: Vec<Pixel>,
    drawn_for: Option<(Eye, Look)>,
    last: f64,
}

impl Default for Renderer {
    fn default() -> Self {
        Renderer {
            display: Display::new(),
            still: Vec::new(),
            drawn_for: None,
            last: 0.0,
        }
    }
}

impl Renderer {
    /// The picture at `seconds` of the song, as RGBA.
    pub fn draw(&mut self, song: &Timeline, seconds: f64, look: Look, eye: &Eye) -> Vec<u8> {
        let dt = (seconds - self.last) as f32;
        if !(0.0..1.0).contains(&dt) {
            self.display = Display::new(); // a new song or a jump
        }
        let dt = if (0.0..1.0).contains(&dt) { dt } else { 1.0 };
        self.last = seconds;
        let frame = song.frame(seconds);
        self.display.step(eye, song, &frame, seconds, dt);
        if self.drawn_for != Some((*eye, look)) {
            self.still = match look {
                Look::Studio => studio(eye),
                Look::Living => room(eye),
            };
            self.drawn_for = Some((*eye, look));
        }
        let picture = self.moving(look, eye);
        let mut out = Vec::with_capacity(picture.color.len() * 4);
        for c in picture.color {
            out.extend(c.map(|v| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8));
            out.push(255);
        }
        out
    }

    fn moving<'a>(&self, look: Look, eye: &'a Eye) -> Picture<'a> {
        let d = &self.display;
        let living = look == Look::Living;
        let bands = if living { LIVING_BANDS } else { STUDIO_BANDS }.map(hex);
        let dim = hex(if living { "#b9a99c" } else { "#8f8f9b" });
        let object = hex(if living { "#fff6e6" } else { "#f1f2f4" });
        let name_color = hex(if living { "#fff6e6" } else { "#b1b3b9" });
        let ink = living.then(|| hex(INK));

        let lamps: Vec<Lamp> = (0..NCH)
            .map(|c| {
                let level = d.level[c];
                let size = eye.size[c];
                let mut hue = [0.0; 3];
                let mut sum = 1e-6;
                for b in 0..bars_of(c) {
                    hue = add(hue, mul(bands[b], d.tone[c * NB + b]));
                    sum += d.tone[c * NB + b];
                }
                Lamp {
                    at: add(eye.at[c], [0.0, 0.14 + 0.3 * level * size, 0.1]),
                    hue: mul(hue, 1.0 / sum),
                    strength: level * level * if c < 2 { 1.0 } else { size },
                }
            })
            .collect();

        let warm = [1.0, 0.72, 0.42];
        let color = self
            .still
            .iter()
            .map(|px| match px.light {
                Light::None => px.color,
                Light::Add(a) => add(px.color, mul(glow(&lamps, px.p, px.n), a)),
                Light::Room => {
                    let mut l = glow(&lamps, px.p, px.n);
                    let b = sub([1.14, 0.62, 0.55], px.p);
                    let r = dot(b, b);
                    l = add(
                        l,
                        mul(
                            warm,
                            (0.2 + 0.8 * (dot(px.n, b) / (r + 1e-4).sqrt()).max(0.0)) * 0.5
                                / (0.1 + r),
                        ),
                    );
                    let base = hex("#a29cb0");
                    [0, 1, 2].map(|i| px.color[i] * (base[i] + (1.0 - (-l[i] * 0.55).exp()) * 0.85))
                }
            })
            .collect();
        let mut pic = Picture {
            eye,
            color,
            w: self.still.iter().map(|p| p.w).collect(),
            id: self.still.iter().map(|p| p.id).collect(),
        };
        let mut id = 20_000u16;

        // the shade where the listener sits, and the listener: a dull thing that takes the light
        if !living {
            let body = listener();
            pic.geo(&body, 1, |p, n| {
                let n = norm(n);
                let l = mul(glow(&lamps, p, norm(add(n, [0.0, 0.0, 0.15]))), 1.25);
                add(
                    mul([1.0; 3], 0.28 * (0.62 + 0.5 * n[1] + 0.16 * n[2])),
                    mul(l, 0.26 * (0.28 / 0.24)),
                )
            });
        }

        for c in 0..NCH {
            let size = eye.size[c];
            if size < 0.01 {
                continue;
            }
            let (rx, rz) = row(c);
            let turn = Affine {
                m: [[rx, 0.0, rz], [0.0, 1.0, 0.0], [-rz, 0.0, rx]],
                t: eye.at[c],
            };
            let plate = cuboid(plate_of(c), METER_PLATE, METER_DEEP).moved(
                turn.then(Affine::scale(size, size, size)).then(Affine::at(
                    0.0,
                    METER_PLATE / 2.0,
                    0.0,
                )),
            );
            id += 1;
            pic.geo(&plate, id, |p, n| match ink {
                Some(ink) => mix(ink, [0.66, 0.5, 0.36], if n[1] > 0.5 { 1.0 } else { 0.65 }),
                None => add(
                    mul([1.0; 3], 0.2 * (0.62 + 0.5 * n[1] + 0.16 * n[2])),
                    mul(glow(&lamps, p, n), 0.26 * (0.2 / 0.24)),
                ),
            });
            let count = bars_of(c);
            for b in 0..count {
                let value = d.bars[c * NB + b];
                let len = (value * METER_H).max(0.012) * size;
                let on = smoothstep(0.0, 0.03, value) * d.alive[c];
                let base = hex(if living { "#6d5d5a" } else { "#34343a" });
                let col = mix(
                    base,
                    bands[b],
                    smoothstep(0.0, 0.03, value) * (0.12 + 0.88 * d.alive[c]),
                );
                let along = (b as f32 - (count as f32 - 1.0) / 2.0) * METER_STEP * size;
                let place = turn.then(Affine::at(along, METER_PLATE * size + len / 2.0, 0.0));
                let bar = cuboid(METER_BAR * size, len, METER_BAR * size).moved(place);
                let foot = eye.at[c][1] + METER_PLATE * size;
                id += 1;
                pic.geo(&bar, id, |p, n| {
                    if n[1] > 0.5 {
                        return mix(col, [1.0; 3], on * if living { 0.38 } else { 0.42 });
                    }
                    let front = dot(n, [-rz, 0.0, rx]).abs() > 0.5;
                    if living {
                        return if front { col } else { mul(col, 0.72) };
                    }
                    let h = p[1] - foot;
                    if front {
                        mul(
                            col,
                            (0.66 + 0.34 * smoothstep(0.0, 0.5, h))
                                * (1.0 - 0.4 * (-h * 26.0).exp()),
                        )
                    } else {
                        mul(col, 0.5)
                    }
                });
            }
        }

        // objects: a ring on the floor, a line up, a trail and a diamond
        for s in 0..SLOTS {
            let a = d.shown[s] * (1.0 - d.merged[s]);
            if a < 0.02 {
                continue;
            }
            let p = d.place[s];
            let shade = ink.unwrap_or(dim);
            let floor = [p[0], 0.008, p[2]];
            let r = 0.07;
            let around = |i: usize| {
                let t = i as f32 / 20.0 * std::f32::consts::TAU;
                add(floor, [r * t.cos(), 0.0, r * t.sin()])
            };
            for i in 0..20 {
                pic.line(around(i), around(i + 1), shade, 1.2, a * 0.7);
            }
            pic.line(floor, p, shade, 1.0, a * 0.45);
            let trail = &d.trail[s];
            let moving = d.moving[s] * a;
            if moving > 0.02 {
                let mut from = p;
                for (i, &to) in trail.iter().enumerate() {
                    let k = moving * (1.0 - i as f32 / TRAIL as f32);
                    pic.line(from, to, object, 1.0 + 2.5 * k, k * 0.6);
                    from = to;
                }
            }
            let big = 0.075;
            let gem = lathe(&[(0.0, -big * 1.15), (big, 0.0), (0.0, big * 1.15)], 4)
                .moved(Affine::at(p[0], p[1], p[2]));
            id += 1;
            let lit = mix(mul(dim, 0.7), object, a);
            pic.geo(&gem, id, |_, n| {
                mul(
                    lit,
                    0.5 + 0.55 * (0.5 + 0.5 * dot(norm(n), [-0.36, 0.8, 0.48])),
                )
            });
        }

        if living {
            pic.outline();
        }

        // names under the speakers
        let scale = if living {
            1
        } else {
            ((eye.width + 300) / 600).clamp(1, 4) as i32
        };
        for c in 0..NCH {
            if eye.size[c] < 0.5 {
                continue;
            }
            let (x, y) = eye.pixel([eye.at[c][0], eye.foot(c), eye.at[c][2]]);
            let (x, y) = (
                x.round() as i32,
                (y + (0.13 / eye.k).max(5.0)).round() as i32 - 3 * scale,
            );
            let a = 0.35 + 0.65 * d.alive[c];
            let outline = ink.unwrap_or([0.0; 3]);
            for (ox, oy, col, alpha) in [
                (-1, 0, outline, a),
                (1, 0, outline, a),
                (0, -1, outline, a),
                (0, 1, outline, a),
                (0, 0, name_color, a),
            ] {
                font::text(NAMES[c], |dx, dy| {
                    for sx in 0..scale {
                        for sy in 0..scale {
                            pic.dot(
                                x + dx * scale + sx + ox,
                                y + dy * scale + sy + oy,
                                col,
                                alpha,
                            );
                        }
                    }
                });
            }
        }
        pic
    }
}

/// Someone who listens: a head on shoulders, no more.
fn listener() -> Geo {
    let mut g = Geo::default();
    let body = lathe(
        &[
            (0.145, 0.0),
            (0.155, 0.05),
            (0.17, 0.2),
            (0.168, 0.29),
            (0.15, 0.36),
            (0.11, 0.405),
            (0.07, 0.43),
            (0.046, 0.45),
            (0.042, 0.52),
        ],
        28,
    );
    g.push(&body, Affine::scale(1.0, 1.0, 0.8));
    g.push(
        &ball(0.105, 24),
        Affine::at(0.0, EAR, 0.0).then(Affine::scale(0.86, 1.12, 0.98)),
    );
    g.push(
        &can(0.0, 0.02, 0.05),
        Affine::at(0.0, EAR - 0.01, -0.115).then(Affine::rx(-std::f32::consts::FRAC_PI_2)),
    );
    for s in [-1.0, 1.0] {
        g.push(
            &ball(0.026, 10),
            Affine::at(s * 0.093, EAR, 0.005).then(Affine::scale(0.5, 1.2, 0.9)),
        );
    }
    g
}

fn blank(eye: &Eye, bg: V3) -> Vec<Pixel> {
    vec![
        Pixel {
            color: bg,
            p: [0.0; 3],
            n: [0.0, 1.0, 0.0],
            w: 0.0,
            light: Light::None,
            id: 0
        };
        eye.width * eye.height
    ]
}

/// The studio's floor and walls: a soft light from above and the dark along the edges; past the room they fade out.
fn studio(eye: &Eye) -> Vec<Pixel> {
    let bg = hex("#121213");
    let mut px = blank(eye, bg);
    let Shape { w, d, h } = eye.shape;
    let (roomy, front, rise) = (0.42, 3.4, 1.9);
    let (x, back) = (w / 2.0 + roomy, -d / 2.0 - 0.3);
    let deep = d / 2.0 + front - back;
    let high = h + rise;
    let seam_width = eye.k * 1.3;
    let seam = move |v: f32, step: f32| {
        1.0 - (((v / step + 0.5).rem_euclid(1.0) - 0.5).abs() * step / seam_width).clamp(0.0, 1.0)
    };
    let planes: [(V3, V3, V3, V3); 4] = [
        (
            [-x, 0.0, back + deep],
            [2.0 * x, 0.0, 0.0],
            [0.0, 0.0, -deep],
            [0.0, 1.0, 0.0],
        ),
        (
            [-x, 0.0, back],
            [2.0 * x, 0.0, 0.0],
            [0.0, high, 0.0],
            [0.0, 0.0, 1.0],
        ),
        (
            [-x, 0.0, back + deep],
            [0.0, 0.0, -deep],
            [0.0, high, 0.0],
            [1.0, 0.0, 0.0],
        ),
        (
            [x, 0.0, back],
            [0.0, 0.0, deep],
            [0.0, high, 0.0],
            [-1.0, 0.0, 0.0],
        ),
    ];
    let from = eye.place();
    for (at, u, v, n) in planes {
        // a wall goes when the eye is behind it
        if dot(n, sub(from, at)) <= 0.0 {
            continue;
        }
        // in pieces, so that the part behind the eye's reach never stretches a triangle
        let cut = 8;
        for j in 0..cut {
            for i in 0..cut {
                let p = |a: usize, b: usize| {
                    add(
                        at,
                        add(mul(u, a as f32 / cut as f32), mul(v, b as f32 / cut as f32)),
                    )
                };
                let q = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)];
                for t in [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] {
                    fill(
                        eye.width,
                        eye.height,
                        t.map(|p| eye.corner(p, n)),
                        |i, depth, o, _| {
                            if depth <= px[i].w {
                                return;
                            }
                            let wall = x - o[0].abs();
                            let from_back = o[2] - back;
                            let mut z =
                                1.0 - smoothstep(d / 2.0 + 0.1, d / 2.0 + front - 0.2, o[2]);
                            let (k, ao, line);
                            if n[1] > 0.5 {
                                k = 0.62 + 0.5 * (-(o[0] * o[0] + o[2] * o[2]) * 0.13).exp();
                                ao = (1.0 - 0.42 * (-wall * 3.6).exp())
                                    * (1.0 - 0.42 * (-from_back * 3.6).exp());
                                line = seam(o[0], 0.9).max(seam(o[2] - back, 0.9));
                            } else {
                                let side = n[0].abs() > 0.5;
                                k = if side { 0.46 } else { 0.6 };
                                ao = (1.0 - 0.45 * (-o[1] * 3.0).exp())
                                    * (1.0
                                        - 0.3
                                            * (-(if side { from_back } else { wall }) * 3.6).exp());
                                z *= 1.0 - smoothstep(h * 0.35, h + rise - 0.25, o[1]);
                                line = seam(if side { o[2] - back } else { o[0] + 0.9 }, 1.8) * 0.8;
                            }
                            let paint = mul([0.158, 0.16, 0.17], k * ao * (1.0 - 0.2 * line));
                            let strength =
                                ao * if n[1] > 0.5 { 0.38 } else { 0.24 } * (1.0 - 0.2 * line) * z;
                            px[i] = Pixel {
                                color: mix(bg, paint, z),
                                p: o,
                                n,
                                w: depth,
                                light: Light::Add(strength),
                                id: 0,
                            };
                        },
                    );
                }
            }
        }
    }
    px
}

/// The furnished room, in flat tones with the low sun's shadows.
fn room(eye: &Eye) -> Vec<Pixel> {
    let mut parts = living::furnish(eye);
    // a side wall and what stands along it goes when the eye is behind it
    let from = eye.place()[0];
    let edge = (eye.shape.w + 0.5) / 2.0 + 0.2;
    parts.retain(|p| p.side == 0 || f32::from(p.side) * from < edge);

    // the sun's shadows: how near the sun the nearest thing is, seen from the sun
    let sun = norm([-3.0, 7.0, 4.5]);
    let u = norm(cross(sun, [0.0, 1.0, 0.0]));
    let v = cross(u, sun);
    const MAP: usize = 768;
    let span = 5.0;
    let to_map = |p: V3| Corner {
        x: (dot(p, u) / span + 1.0) / 2.0 * MAP as f32,
        y: (dot(p, v) / span + 1.0) / 2.0 * MAP as f32,
        w: 1.0,
        p,
        n: [0.0; 3],
    };
    let mut nearest = vec![f32::MIN; MAP * MAP];
    for part in parts.iter().filter(|p| p.casts) {
        for t in part.geo.p.chunks_exact(3) {
            fill(
                MAP,
                MAP,
                [to_map(t[0]), to_map(t[1]), to_map(t[2])],
                |i, _, p, _| nearest[i] = nearest[i].max(dot(p, sun)),
            );
        }
    }
    let lit = |p: V3, n: V3| {
        let c = to_map(add(p, mul(n, 0.03)));
        let (x, y) = (c.x as usize, c.y as usize);
        x >= MAP || y >= MAP || dot(c.p, sun) + 0.002 >= nearest[y * MAP + x]
    };

    let mut px = blank(eye, hex("#1d1e26"));
    let ambient = mul(hex("#fff1ea"), 2.15 / std::f32::consts::PI);
    let sunlight = mul(hex("#fff3df"), 1.05 / std::f32::consts::PI);
    let to = eye.place();
    for (index, part) in parts.iter().enumerate() {
        let id = if part.line { index as u16 + 2 } else { 0 };
        for (p, n) in part.geo.p.chunks_exact(3).zip(part.geo.n.chunks_exact(3)) {
            let face = cross(sub(p[1], p[0]), sub(p[2], p[0]));
            let out = dot(face, add(add(n[0], n[1]), n[2])) >= 0.0;
            if (dot(face, sub(to, p[0])) > 0.0) != out {
                continue;
            }
            let corners = [
                eye.corner(p[0], n[0]),
                eye.corner(p[1], n[1]),
                eye.corner(p[2], n[2]),
            ];
            fill(eye.width, eye.height, corners, |i, w, p, n| {
                if w <= px[i].w {
                    return;
                }
                let n = norm(n);
                let color = match part.kind {
                    Kind::Own | Kind::Flat => part.color,
                    Kind::Toon => {
                        let facing = dot(n, sun) * 0.5 + 0.5;
                        let mut tone = if facing < 0.5 {
                            0.0
                        } else if facing < 0.75 {
                            150.0 / 255.0
                        } else {
                            1.0
                        };
                        if tone > 0.0 && !lit(p, n) {
                            tone = 0.0;
                        }
                        [0, 1, 2].map(|k| part.color[k] * (ambient[k] + sunlight[k] * tone))
                    }
                };
                let light = if part.kind == Kind::Own {
                    Light::None
                } else {
                    Light::Room
                };
                px[i] = Pixel {
                    color,
                    p,
                    n,
                    w,
                    light,
                    id,
                };
            });
        }
    }
    px
}
