//! Where one looks from, and how the room fills a picture (`web/player/spatial/layout.ts`, the views from outside).

use super::raster::{Corner, V3};

pub const NCH: usize = 12;
pub const NB: usize = 5;
pub const LFE: usize = 3;
/// First ceiling channel.
pub const TOP: usize = 8;
/// From the eye to the point it looks at, without zoom.
const DISTANCE: f32 = 11.0;
pub const PITCH: f32 = 36.0 * std::f32::consts::PI / 180.0;
pub const ABOVE: f32 = 68.0 * std::f32::consts::PI / 180.0;
const LOW: f32 = 14.0 * std::f32::consts::PI / 180.0;
const TURN: f32 = 50.0 * std::f32::consts::PI / 180.0;
const LOOK_AT: f32 = 0.7;
pub const EAR: f32 = 0.62;

/// Share of the room: from the left, from the front.
const PLACE: [(f32, f32); NCH] = [
    (0.063, 0.0),
    (0.937, 0.0),
    (0.5, 0.0),
    (0.38, 0.0),
    (0.05, 1.0),
    (0.95, 1.0),
    (0.0, 0.5),
    (1.0, 0.5),
    (0.24, 0.15),
    (0.76, 0.15),
    (0.338, 0.9),
    (0.662, 0.9),
];
/// The living room's loudspeakers: what each stands on and how tall it is.
pub const BODY: [(f32, f32); NCH] = [
    (0.42, 0.4),
    (0.42, 0.4),
    (0.42, 0.2),
    (0.0, 0.42),
    (0.07, 0.3),
    (0.07, 0.3),
    (0.34, 0.4),
    (0.34, 0.4),
    (0.02, 0.24),
    (0.02, 0.24),
    (0.02, 0.24),
    (0.02, 0.24),
];
const YAW_DEG: [f32; NCH] = [
    12.0, -12.0, 0.0, 0.0, 95.0, -95.0, 90.0, -90.0, 12.0, -12.0, 168.0, -168.0,
];
pub fn yaw(c: usize) -> f32 {
    YAW_DEG[c].to_radians()
}
/// The line a speaker's bars stand in, low to high (x, z), always running from left to right.
pub fn row(c: usize) -> (f32, f32) {
    let a = yaw(c);
    let (x, z) = if a.sin().abs() > 0.7 {
        (a.sin(), a.cos())
    } else {
        (a.cos(), -a.sin())
    };
    let s = if x < 0.0 { -1.0 } else { 1.0 };
    (x * s, z * s)
}
pub const NAMES: [&str; NCH] = [
    "Left",
    "Right",
    "Center",
    "Sub",
    "Back left",
    "Back right",
    "Side left",
    "Side right",
    "Top left",
    "Top right",
    "Top back left",
    "Top back right",
];
pub fn bars_of(c: usize) -> usize {
    if c == LFE { 1 } else { NB }
}
/// Bars in the room.
pub const METER_H: f32 = 0.76;
pub const METER_BAR: f32 = 0.068;
pub const METER_STEP: f32 = 0.09;
pub const METER_PLATE: f32 = 0.04;
pub const METER_DEEP: f32 = 0.11;
pub fn plate_of(c: usize) -> f32 {
    bars_of(c) as f32 * METER_STEP + 0.03
}
const INSIDE_X: f32 = 0.84;
const INSIDE_Z: f32 = 0.76;
const PAIR_X: f32 = 1.2;
const PAIR_Z: f32 = -1.0;
const PAIR_SIZE: f32 = 1.2;

/// The speaker of 7.1.4 that stands at this place of the file's room (x right, y back, z up, 0..1).
pub fn speaker_at(x: f32, y: f32, z: f32) -> Option<usize> {
    let near = |a: f32, b: f32| (a - b).abs() < 0.03;
    let right = usize::from(near(x, 1.0));
    let side = right == 1 || near(x, 0.0);
    if near(z, 0.0) {
        if near(x, 0.5) {
            return near(y, 0.0).then_some(2);
        }
        return match () {
            _ if !side => None,
            _ if near(y, 0.0) => Some(right),
            _ if near(y, 0.5) => Some(6 + right),
            _ if near(y, 1.0) => Some(4 + right),
            _ => None,
        };
    }
    (near(z, 1.0) && !(0.28..=0.72).contains(&x) && !(0.28..=0.72).contains(&y))
        .then(|| TOP + if y > 0.5 { 2 } else { 0 } + usize::from(x > 0.5))
}

/// The room in its own units: x right, y up, z back.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Shape {
    pub w: f32,
    pub d: f32,
    pub h: f32,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Eye {
    pub shape: Shape,
    pub furnished: bool,
    /// 1 for a stereo song's two speakers.
    pub pair: f32,
    pub az: f32,
    pub pitch: f32,
    pub zoom: f32,
    pub width: usize,
    pub height: usize,
    /// Room units per pixel, and the picture's middle.
    pub k: f32,
    pub mx: f32,
    pub my: f32,
    pub at: [V3; NCH],
    pub size: [f32; NCH],
}

impl Eye {
    pub fn new(
        furnished: bool,
        width: usize,
        height: usize,
        pair: f32,
        az: f32,
        pitch: f32,
        zoom: f32,
    ) -> Eye {
        let aspect = width as f32 / height as f32;
        let t = (((1.75 - aspect) / 0.9).clamp(0.0, 1.0) * 8.0).round() / 8.0;
        let lerp = |a: f32, b: f32| a + (b - a) * t;
        let shape = if furnished {
            Shape {
                w: 6.0,
                d: lerp(4.5, 5.3),
                h: lerp(1.9, 2.25),
            }
        } else {
            Shape {
                w: lerp(6.2, 4.5),
                d: lerp(4.1, 4.9),
                h: lerp(1.9, 2.4),
            }
        };
        let mut e = Eye {
            shape,
            furnished,
            pair,
            az: az.clamp(-TURN, TURN),
            pitch: pitch.clamp(LOW, ABOVE),
            zoom: zoom.clamp(0.8, 3.0),
            width,
            height,
            k: 0.01,
            mx: 0.0,
            my: 0.0,
            at: [[0.0; 3]; NCH],
            size: [1.0; NCH],
        };
        e.update();
        e
    }

    pub fn place(&self) -> V3 {
        [
            self.az.sin() * self.pitch.cos() * DISTANCE,
            LOOK_AT + self.pitch.sin() * DISTANCE,
            self.az.cos() * self.pitch.cos() * DISTANCE,
        ]
    }

    pub fn depth(&self, p: V3) -> f32 {
        let c = self.place();
        -((p[0] - c[0]) * self.az.sin() + (p[2] - c[2]) * self.az.cos()) * self.pitch.cos()
            - (p[1] - c[1]) * self.pitch.sin()
    }

    /// Where a point falls, in room units at the distance looked at.
    fn project(&self, p: V3) -> (f32, f32) {
        let c = self.place();
        let (sa, ca) = self.az.sin_cos();
        let (sp, cp) = self.pitch.sin_cos();
        let (x, y, z) = (p[0] - c[0], p[1] - c[1], p[2] - c[2]);
        let k = DISTANCE / self.depth(p).max(0.05);
        ((x * ca - z * sa) * k, (y * cp - (x * sa + z * ca) * sp) * k)
    }

    /// The same in pixels of the picture.
    pub fn pixel(&self, p: V3) -> (f32, f32) {
        let (x, y) = self.project(p);
        (
            self.width as f32 / 2.0 + (x - self.mx) / self.k,
            self.height as f32 / 2.0 - (y - self.my) / self.k,
        )
    }

    pub fn corner(&self, p: V3, n: V3) -> Corner {
        let (x, y) = self.pixel(p);
        Corner {
            x,
            y,
            w: 1.0 / self.depth(p).max(0.05),
            p,
            n,
        }
    }

    fn update(&mut self) {
        let shape = self.shape;
        let pair = self.pair;
        for c in 0..NCH {
            let (px, pz) = PLACE[c];
            let two = if c < 2 { pair } else { 0.0 };
            self.size[c] = if c < 2 {
                1.0 + (PAIR_SIZE - 1.0) * two
            } else {
                1.0 - pair
            };
            let raise = if self.furnished {
                (BODY[c].0 + BODY[c].1) * self.size[c]
            } else {
                0.0
            };
            let x = (px - 0.5) * shape.w;
            let z = (pz - 0.5) * shape.d;
            let side = if c == 0 { -1.0 } else { 1.0 };
            self.at[c] = [
                x + (side * PAIR_X - x) * two,
                if c >= TOP { shape.h } else { 0.0 } + raise,
                z + (PAIR_Z - z) * two,
            ];
        }
        // the picture holds every speaker, or a stereo song's two and the listener
        let (mut l, mut r, mut b, mut t) = (f32::MAX, f32::MIN, f32::MAX, f32::MIN);
        let mut add = |p: (f32, f32)| {
            l = l.min(p.0);
            r = r.max(p.0);
            b = b.min(p.1);
            t = t.max(p.1);
        };
        for c in 0..NCH {
            if pair >= 0.5 && c >= 2 {
                continue;
            }
            let s = self.size[c];
            let half = plate_of(c) / 2.0 * s;
            let label = NAMES[c].len() as f32 * 0.058 / 2.0;
            let foot = self.foot(c);
            let q = self.project([self.at[c][0], foot, self.at[c][2]]);
            add((q.0 - label, q.1 - 0.13 - 0.25));
            add((q.0 + label, q.1));
            let (rx, rz) = row(c);
            for u in [-half, half] {
                for y in [0.0, (METER_PLATE + METER_H) * s] {
                    add(self.project([
                        self.at[c][0] + rx * u,
                        self.at[c][1] + y,
                        self.at[c][2] + rz * u,
                    ]));
                }
            }
        }
        if pair >= 0.5 {
            add(self.project([-0.32, 0.0, 0.0]));
            add(self.project([0.32, 0.8, 0.0]));
        }
        if pair >= 0.5 {
            l -= 0.3;
            r += 0.3;
            t += 0.35;
            b -= 0.3;
        }
        if self.furnished && pair < 0.5 {
            l -= 0.22;
            r += 0.22;
        }
        let (w, h) = (self.width as f32, self.height as f32);
        let side = (w * 0.028).min(30.0);
        self.k = ((r - l) / (w - side * 2.0).max(50.0)).max((t - b) / (h - side * 2.0).max(50.0))
            / self.zoom;
        self.mx = (l + r) / 2.0;
        self.my = (b + t) / 2.0;
    }

    /// The height a speaker's name hangs under.
    pub fn foot(&self, c: usize) -> f32 {
        if !self.furnished {
            return self.at[c][1];
        }
        let raise = (BODY[c].0 + BODY[c].1) * if c < TOP { self.size[c] } else { 1.0 };
        self.at[c][1] - raise
    }

    /// A place in the file's room box to the room's units.
    pub fn object(&self, x: f32, y: f32, z: f32) -> V3 {
        [
            (x - 0.5) * self.shape.w * INSIDE_X,
            if z >= 0.0 {
                EAR + (self.shape.h - EAR) * z
            } else {
                EAR * (1.0 + z)
            },
            (y - 0.5) * self.shape.d * INSIDE_Z,
        ]
    }
}
