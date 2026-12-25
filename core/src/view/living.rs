//! The Living room's furniture (`web/player/spatial/living.ts`): boxes, cylinders and balls in flat tones, with a sunset seen
//! through a glass door.

use std::f32::consts::{FRAC_PI_2, FRAC_PI_4, PI};

use super::eye::{BODY, Eye, LFE, METER_STEP, NCH, TOP, yaw};
use super::raster::{Affine, Geo, V3, ball, can, cuboid, hex};

/// How a part takes the light.
#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    /// In tones, with the speakers' light on it.
    Toon,
    /// One flat colour, with the speakers' light on it.
    Flat,
    /// Gives its own light: what is outside.
    Own,
}

pub struct Part {
    pub geo: Geo,
    pub color: V3,
    pub kind: Kind,
    /// Outlined.
    pub line: bool,
    pub casts: bool,
    /// Which side wall it goes with: 0 none, -1 left, 1 right.
    pub side: i8,
}

struct Room {
    parts: Vec<Part>,
    side: i8,
    casts: bool,
}

impl Room {
    fn put(&mut self, geo: Geo, color: &str, at: Affine, kind: Kind, line: bool) {
        self.parts.push(Part {
            geo: geo.moved(at),
            color: hex(color),
            kind,
            line,
            casts: self.casts && kind == Kind::Toon,
            side: self.side,
        });
    }
    fn add(&mut self, geo: Geo, color: &str, at: Affine) {
        self.put(geo, color, at, Kind::Toon, true);
    }
    fn plain(&mut self, geo: Geo, color: &str, at: Affine) {
        self.put(geo, color, at, Kind::Toon, false);
    }
    fn flat(&mut self, geo: Geo, color: &str, at: Affine) {
        self.put(geo, color, at, Kind::Flat, false);
    }
    fn own(&mut self, geo: Geo, color: &str, at: Affine) {
        self.put(geo, color, at, Kind::Own, false);
    }
}

fn at(x: f32, y: f32, z: f32) -> Affine {
    Affine::at(x, y, z)
}

const WALL: &str = "#e3dcd3";
const TRIM: &str = "#f5f0e8";
const SLAB: &str = "#8a5d49";
const SOFA: &str = "#c4776f";
const SEAT: &str = "#d68d83";
const CUSHION: &str = "#edc069";
const ORANGE: &str = "#de7d47";
const SKY: &str = "#7f86b8";
const SKY2: &str = "#e0a183";
const WOOD: &str = "#c8965c";
const DARK: &str = "#96613f";
const PALE: &str = "#dcc6a6";
const INSIDE: &str = "#80553a";
const SHADE: &str = "#ffe9b8";
const BRASS: &str = "#a9805a";
const POT: &str = "#b86e50";
const LEAF: &str = "#6f9a5b";
const LEAF2: &str = "#8db36a";
const BLACK: &str = "#3a3642";
const SCREEN: &str = "#55526a";
const CONE: &str = "#a39cab";
const CASE: &str = "#c08d5c";
const HILL: &str = "#6d86a0";
const RUG: &str = "#8f5a66";
const RUG2: &str = "#6e4555";
const CURTAIN: &str = "#e9cdae";
const CURTAIN2: &str = "#d9b598";
const FUR: &str = "#4d4654";
const PLANKS: [&str; 4] = ["#c39a74", "#bd936d", "#c9a17b", "#c0966f"];
const BOOKS: [&str; 5] = ["#4d6f9c", "#d8c9a8", "#b75f5b", "#6f9a5b", "#5d4a78"];

fn shelf(r: &mut Room, to: Affine, x: f32, y: f32, z: f32, span: f32, tall: f32, seed: usize) {
    let mut from = x;
    let mut i = seed;
    loop {
        let w = 0.032 + ((i * 7) % 4) as f32 * 0.008;
        let h = tall * (0.7 + ((i * 5) % 6) as f32 * 0.06);
        if from + w > x + span {
            break;
        }
        if i % 11 == 9 {
            from += 0.05; // a gap where one was taken
        } else {
            r.plain(
                cuboid(w - 0.004, h, 0.17),
                BOOKS[(i * 3 + (i >> 2)) % 5],
                to.then(at(from + w / 2.0, y + h / 2.0, z)),
            );
            from += w;
        }
        i += 1;
    }
}

fn potted(r: &mut Room, to: Affine, x: f32, y: f32, z: f32, size: f32) {
    let base = to.then(at(x, y, z)).then(Affine::scale(size, size, size));
    r.add(can(0.1, 0.07, 0.13), POT, base.then(at(0.0, 0.065, 0.0)));
    let leaf = ball(0.055, 8).moved(at(0.0, 0.14, 0.0).then(Affine::scale(1.0, 2.1, 0.35)));
    for i in 0..8 {
        let turn = base
            .then(at(0.0, 0.1, 0.0))
            .then(Affine::ry(i as f32 * 2.4))
            .then(Affine::rx(0.15 + (i % 3) as f32 * 0.3));
        r.add(leaf.clone(), if i % 2 == 1 { LEAF } else { LEAF2 }, turn);
    }
}

fn picture(r: &mut Room, to: Affine, w: f32, h: f32, sky: &str) {
    r.add(cuboid(w, h, 0.025), DARK, to);
    r.flat(
        cuboid(w - 0.07, h - 0.07, 0.004),
        PALE,
        to.then(at(0.0, 0.0, 0.014)),
    );
    r.flat(
        cuboid(w - 0.11, h - 0.11, 0.004),
        sky,
        to.then(at(0.0, 0.0, 0.017)),
    );
    r.flat(
        can(h * 0.11, h * 0.11, 0.004),
        SHADE,
        to.then(at(w * 0.12, h * 0.07, 0.02))
            .then(Affine::rx(FRAC_PI_2)),
    );
    r.flat(
        cuboid(w - 0.11, h * 0.18, 0.004),
        LEAF,
        to.then(at(0.0, -h * 0.5 + 0.055 + h * 0.09, 0.022)),
    );
    r.flat(
        ball(1.0, 10),
        HILL,
        to.then(at(-w * 0.17, -h * 0.17, 0.023))
            .then(Affine::scale(w * 0.22, h * 0.16, 0.004)),
    );
}

/// Everything that stands in the room, for the eye's shape and pair.
pub fn furnish(eye: &Eye) -> Vec<Part> {
    let shape = eye.shape;
    let r = &mut Room {
        parts: Vec::new(),
        side: 0,
        casts: false,
    };
    let h = shape.h + 0.1;
    let w = shape.w + 0.5;
    let back = -shape.d / 2.0 - 0.24;
    let near = shape.d / 2.0 + 0.36;
    let d = near - back;
    let deep = d / 14.0;
    let side = shape.d / 2.0 - back;

    // the floor, plank by plank
    r.add(
        cuboid(w + 0.16, 0.12, d + 0.08),
        SLAB,
        at(0.0, -0.085, (near + back) / 2.0 - 0.04),
    );
    for i in 0..14 {
        let mut x = -w / 2.0;
        let mut q = 0;
        while x < w / 2.0 - 1e-6 {
            let len = (w / 2.0 - x).min(if q > 0 {
                2.1
            } else {
                0.7 + ((i * 5) % 7) as f32 * 0.22
            });
            r.plain(
                cuboid(len, 0.02, deep),
                PLANKS[(i * 3 + q * 2 + (i >> 1)) % 4],
                at(x + len / 2.0, -0.012, back + deep * (i as f32 + 0.5)),
            );
            x += len;
            q += 1;
        }
    }

    // the back wall with the glass door into the garden
    let (left, right, top) = (0.45f32, 2.18f32, 1.74f32.min(h - 0.14));
    let wide = right - left;
    let mid = (left + right) / 2.0;
    r.casts = true;
    for (from, to, low, high) in [
        (-w / 2.0 - 0.08, left, -0.02, h - 0.02),
        (right, w / 2.0 + 0.08, -0.02, h - 0.02),
        (left, right, top, h - 0.02),
    ] {
        r.plain(
            cuboid(to - from, high - low, 0.08),
            WALL,
            at((from + to) / 2.0, (low + high) / 2.0, back - 0.04),
        );
    }
    for (from, to) in [(-w / 2.0, left), (right, w / 2.0)] {
        r.plain(
            cuboid(to - from, 0.09, 0.03),
            TRIM,
            at((from + to) / 2.0, 0.045, back + 0.015),
        );
    }
    r.flat(
        cuboid(w + 0.16, 0.02, 0.08),
        TRIM,
        at(0.0, h - 0.015, back - 0.04),
    );
    // the sunset behind the door: sky, lawn, fence, trees
    let far = back - 0.1;
    let pane = |r: &mut Room, color: &str, x: f32, y: f32, z: f32, pw: f32, ph: f32| {
        r.own(cuboid(pw, ph, 0.002), color, at(x, y, z))
    };
    pane(r, "#e9a37c", mid, top * 0.62, far - 0.02, wide, top * 0.76);
    pane(r, "#8d82ae", mid, top * 0.88, far - 0.019, wide, top * 0.24);
    pane(r, "#5f7a52", mid, top * 0.12, far - 0.015, wide, top * 0.24);
    pane(r, "#8a5f48", mid, top * 0.3, far - 0.01, wide, top * 0.13);
    for i in 0..14 {
        pane(
            r,
            "#6d4a3a",
            left + wide * (i as f32 + 0.5) / 14.0,
            top * 0.32,
            far - 0.008,
            0.015,
            top * 0.17,
        );
    }
    for (x, y, s) in [(0.25, 0.45, 0.2), (0.34, 0.5, 0.14), (0.8, 0.5, 0.24)] {
        r.own(
            ball(s, 10),
            "#4c6347",
            at(left + wide * x, top * y, far - 0.012).then(Affine::scale(1.0, 1.0, 0.02)),
        );
    }

    // the two side walls
    r.casts = true;
    for s in [-1.0f32, 1.0] {
        r.side = s as i8;
        r.flat(
            cuboid(0.08, h, side),
            if s < 0.0 { "#b08a7c" } else { "#d6c4b6" },
            at(s * (w / 2.0 + 0.04), h / 2.0 - 0.02, back + side / 2.0),
        );
        r.flat(
            cuboid(0.08, 0.02, side + 0.08),
            TRIM,
            at(s * (w / 2.0 + 0.04), h - 0.015, back + side / 2.0 - 0.04),
        );
        r.plain(
            cuboid(0.03, 0.09, side),
            TRIM,
            at(s * (w / 2.0 - 0.015), 0.045, back + side / 2.0),
        );
    }
    // the brick of the left wall
    r.side = -1;
    let rows = ((h - 0.04) / 0.13) as usize;
    for row in 0..rows {
        let y = row as f32 * 0.13 + 0.065;
        let mut z = back + if row % 2 == 1 { -0.16 } else { 0.0 };
        let mut i = row;
        while z < back + side - 0.01 {
            let from = z.max(back);
            let to = (z + 0.31).min(back + side);
            if to - from > 0.03 {
                r.flat(
                    cuboid(0.006, 0.115, to - from),
                    ["#a8705f", "#b47b67", "#9c6857"][i % 3],
                    at(-w / 2.0 + 0.004, y, (from + to) / 2.0),
                );
            }
            z += 0.32;
            i += 1;
        }
    }

    // the door's frame, the sliding leaves, a curtain and a clock
    r.side = 0;
    for x in [left, right] {
        r.plain(cuboid(0.07, top, 0.12), TRIM, at(x, top / 2.0, back - 0.02));
    }
    r.plain(
        cuboid(wide + 0.07, 0.07, 0.12),
        TRIM,
        at(mid, top, back - 0.02),
    );
    r.plain(
        cuboid(wide, 0.035, 0.12),
        TRIM,
        at(mid, 0.0175, back - 0.02),
    );
    r.plain(
        cuboid(0.04, top, 0.035),
        TRIM,
        at(mid, top / 2.0, back - 0.05),
    );
    r.plain(
        cuboid(wide + 0.3, 0.025, 0.025),
        BRASS,
        at(mid, top + 0.09, back + 0.05),
    );
    for i in 0..4 {
        let pos = at(
            left - 0.07 + i as f32 * 0.047,
            (top + 0.06) / 2.0 + 0.02,
            back + 0.05 + (i % 2) as f32 * 0.012,
        );
        r.put(
            can(0.028, 0.036, top + 0.06),
            if i % 2 == 1 { CURTAIN } else { CURTAIN2 },
            pos,
            Kind::Toon,
            i == 0,
        );
    }
    let clock = at(-0.92, h - 0.34, back + 0.02);
    r.add(
        can(0.14, 0.14, 0.03),
        DARK,
        clock.then(Affine::rx(FRAC_PI_2)),
    );
    r.flat(
        can(0.115, 0.115, 0.004),
        TRIM,
        clock.then(at(0.0, 0.0, 0.018)).then(Affine::rx(FRAC_PI_2)),
    );
    r.flat(
        cuboid(0.014, 0.08, 0.004),
        BLACK,
        clock.then(at(0.0, 0.033, 0.023)),
    );
    r.flat(
        cuboid(0.062, 0.014, 0.004),
        BLACK,
        clock.then(at(0.026, 0.0, 0.023)),
    );

    // framed pictures on the side walls
    for (s, y, z, pw, ph, sky) in [
        (-1.0f32, 1.33, 1.15, 0.52, 0.4, SKY2),
        (1.0, 1.12, -1.32, 0.46, 0.36, SKY),
        (1.0, 1.2, -0.68, 0.34, 0.44, SKY2),
        (1.0, 1.25, 1.2, 0.5, 0.38, HILL),
    ] {
        r.side = s as i8;
        picture(
            r,
            at(s * (w / 2.0 - 0.015), y, z).then(Affine::ry(-s * FRAC_PI_2)),
            pw,
            ph,
            sky,
        );
    }
    r.side = 0;

    speakers(r, eye);

    // a rug under the seat and the table
    let rug = at(0.0, 0.0, 0.08);
    r.plain(cuboid(2.7, 0.008, 1.9), RUG2, rug.then(at(0.0, 0.004, 0.0)));
    r.plain(
        cuboid(2.52, 0.008, 1.72),
        RUG,
        rug.then(at(0.0, 0.007, 0.0)),
    );
    for s in [-1.0f32, 1.0] {
        for (x, wd) in [(0.98, 0.07), (0.83, 0.025)] {
            r.plain(cuboid(wd, 0.008, 1.5), PALE, rug.then(at(s * x, 0.01, 0.0)));
        }
        for i in 0..17 {
            r.plain(
                cuboid(0.07, 0.006, 0.028),
                PALE,
                rug.then(at(s * 1.38, 0.003, -0.88 + i as f32 * 0.11)),
            );
        }
    }

    // the corner sofa, its back to us
    let sofa = at(0.0, 0.0, 0.55);
    r.add(cuboid(1.56, 0.2, 0.62), SOFA, sofa.then(at(0.0, 0.15, 0.0)));
    r.add(
        cuboid(0.52, 0.2, 0.5),
        SOFA,
        sofa.then(at(-0.6, 0.15, -0.52)),
    );
    r.add(
        cuboid(0.46, 0.11, 0.48),
        SEAT,
        sofa.then(at(-0.6, 0.27, -0.52)),
    );
    for s in [-1.0f32, 1.0] {
        r.add(
            cuboid(0.68, 0.13, 0.5),
            SEAT,
            sofa.then(at(s * 0.34, 0.27, -0.06)),
        );
        r.add(
            cuboid(0.19, 0.36, 0.66),
            SOFA,
            sofa.then(at(s * 0.78, 0.22, 0.0)),
        );
        r.add(
            cuboid(0.73, 0.46, 0.18),
            SOFA,
            sofa.then(at(s * 0.365, 0.33, 0.26)),
        );
        let pad = sofa
            .then(at(s * 0.5, 0.43, 0.05))
            .then(Affine::rx(-0.25))
            .then(Affine::ry(s * -0.2))
            .then(Affine::rz(s * 0.12));
        r.add(
            cuboid(0.27, 0.27, 0.11),
            if s < 0.0 { CUSHION } else { ORANGE },
            pad,
        );
        for q in [-1.0f32, 1.0] {
            r.plain(
                cuboid(0.21, 0.022, 0.006),
                PALE,
                pad.then(at(0.0, q * 0.055, 0.058)),
            );
        }
        r.plain(
            cuboid(0.07, 0.07, 0.006),
            if s < 0.0 { ORANGE } else { CUSHION },
            pad.then(at(0.0, 0.0, 0.059)).then(Affine::rz(FRAC_PI_4)),
        );
    }
    r.add(
        cuboid(0.36, 0.42, 0.215),
        ORANGE,
        sofa.then(at(-0.36, 0.37, 0.262)),
    );
    for y in [0.24, 0.34, 0.44] {
        r.plain(
            cuboid(0.36, 0.03, 0.01),
            CUSHION,
            sofa.then(at(-0.36, y, 0.372)),
        );
    }

    // a cat asleep on the rug
    let cat = at(0.74, 0.0, -0.46).then(Affine::ry(-0.6));
    r.add(
        ball(0.11, 12),
        FUR,
        cat.then(at(0.0, 0.075, 0.0))
            .then(Affine::scale(1.25, 0.62, 1.0)),
    );
    r.add(ball(0.06, 10), FUR, cat.then(at(0.11, 0.1, 0.055)));
    for q in [-1.0f32, 1.0] {
        r.add(
            can(0.0, 0.022, 0.045),
            FUR,
            cat.then(at(0.11 + q * 0.032, 0.163, 0.055)),
        );
    }
    for i in 0..5 {
        let f = i as f32;
        r.plain(
            ball(0.027, 8),
            if i == 4 { PALE } else { FUR },
            cat.then(at(0.04 - f * 0.043, 0.035, 0.115 - f * f * 0.004)),
        );
    }

    // the coffee table
    let table = at(0.0, 0.0, -0.4);
    r.add(
        cuboid(0.86, 0.05, 0.42),
        PALE,
        table.then(at(0.0, 0.25, 0.0)),
    );
    r.add(
        cuboid(0.74, 0.03, 0.32),
        PALE,
        table.then(at(0.0, 0.09, 0.0)),
    );
    for x in [-0.38, 0.38] {
        for z in [-0.17, 0.17] {
            r.add(cuboid(0.05, 0.23, 0.05), PALE, table.then(at(x, 0.115, z)));
        }
    }
    r.add(
        can(0.06, 0.035, 0.04),
        LEAF2,
        table.then(at(-0.16, 0.295, 0.04)),
    );
    r.add(
        can(0.055, 0.03, 0.04),
        ORANGE,
        table.then(at(0.12, 0.295, -0.04)),
    );
    r.add(
        cuboid(0.17, 0.028, 0.12),
        BOOKS[0],
        table.then(at(-0.31, 0.29, -0.06)).then(Affine::ry(0.2)),
    );
    r.add(
        cuboid(0.15, 0.024, 0.11),
        BOOKS[2],
        table.then(at(-0.31, 0.316, -0.06)).then(Affine::ry(-0.15)),
    );
    r.add(
        can(0.032, 0.028, 0.07),
        TRIM,
        table.then(at(0.3, 0.31, 0.06)),
    );
    for q in [-1.0f32, 1.0] {
        r.plain(
            cuboid(0.09, 0.008, 0.13),
            TRIM,
            table
                .then(at(0.01 + q * 0.047, 0.28, 0.09))
                .then(Affine::rz(q * 0.08)),
        );
    }
    r.plain(
        cuboid(0.22, 0.05, 0.16),
        BOOKS[3],
        table.then(at(0.18, 0.13, 0.0)),
    );

    // a pouf, slippers and a basket with rolled blankets
    r.add(can(0.16, 0.18, 0.17), CUSHION, at(-1.24, 0.085, -0.18));
    r.flat(can(0.04, 0.04, 0.006), ORANGE, at(-1.24, 0.172, -0.18));
    for q in [0.0f32, 1.0] {
        r.add(
            ball(0.045, 8),
            SEAT,
            at(0.55 + q * 0.1, 0.025, 1.04 - q * 0.04).then(Affine::scale(0.75, 0.5, 1.5)),
        );
    }
    let basket = at(1.3, 0.0, 0.02);
    r.add(
        can(0.15, 0.12, 0.17),
        WOOD,
        basket.then(at(0.0, 0.085, 0.0)),
    );
    for (x, color, turn) in [(-0.045, HILL, 0.7f32), (0.055, CURTAIN, -0.9)] {
        r.add(
            can(0.045, 0.045, 0.24),
            color,
            basket
                .then(at(x, 0.2, 0.0))
                .then(Affine::rx(0.25))
                .then(Affine::rz(turn)),
        );
    }

    // a small table with the lamp, and a plant on the other side
    let stand = at(1.14, 0.0, 0.55);
    r.add(
        cuboid(0.34, 0.04, 0.34),
        DARK,
        stand.then(at(0.0, 0.32, 0.0)),
    );
    r.add(
        cuboid(0.28, 0.03, 0.28),
        DARK,
        stand.then(at(0.0, 0.1, 0.0)),
    );
    for x in [-0.14, 0.14] {
        for z in [-0.14, 0.14] {
            r.add(cuboid(0.04, 0.3, 0.04), DARK, stand.then(at(x, 0.15, z)));
        }
    }
    r.plain(
        cuboid(0.17, 0.03, 0.13),
        BOOKS[4],
        stand.then(at(0.0, 0.13, 0.0)),
    );
    r.add(
        can(0.06, 0.075, 0.03),
        BRASS,
        stand.then(at(0.0, 0.355, 0.0)),
    );
    r.add(
        can(0.014, 0.014, 0.13),
        BRASS,
        stand.then(at(0.0, 0.43, 0.0)),
    );
    r.own(
        can(0.085, 0.14, 0.17),
        SHADE,
        stand.then(at(0.0, 0.57, 0.0)),
    );
    let plant = at(-1.2, 0.0, 0.62);
    let leaf = ball(0.075, 12).moved(at(0.0, 0.19, 0.0).then(Affine::scale(1.0, 2.4, 0.35)));
    r.add(can(0.13, 0.1, 0.2), POT, plant.then(at(0.0, 0.1, 0.0)));
    for i in 0..9 {
        let turn = plant
            .then(at(0.0, 0.16, 0.0))
            .then(Affine::ry(i as f32 * 2.4 + 0.4))
            .then(Affine::rx(0.18 + (i % 3) as f32 * 0.26));
        r.add(leaf.clone(), if i % 2 == 1 { LEAF } else { LEAF2 }, turn);
    }

    // left: a bookcase and a basket of umbrellas
    r.side = -1;
    let books = at(-w / 2.0 + 0.17, 0.0, (back + 0.95).max(-1.12)).then(Affine::ry(FRAC_PI_2));
    r.add(
        cuboid(1.16, 1.3, 0.03),
        INSIDE,
        books.then(at(0.0, 0.67, -0.12)),
    );
    for x in [-0.57, 0.57] {
        r.add(cuboid(0.05, 1.34, 0.28), WOOD, books.then(at(x, 0.67, 0.0)));
    }
    for y in [0.05, 0.37, 0.69, 1.01, 1.33] {
        r.add(cuboid(1.16, 0.04, 0.28), WOOD, books.then(at(0.0, y, 0.0)));
    }
    shelf(r, books, -0.53, 0.07, 0.02, 0.62, 0.27, 1);
    r.add(
        cuboid(0.34, 0.2, 0.2),
        HILL,
        books.then(at(0.3, 0.175, 0.02)),
    );
    shelf(r, books, -0.53, 0.39, 0.02, 1.06, 0.27, 4);
    shelf(r, books, -0.53, 0.71, 0.02, 0.4, 0.27, 9);
    potted(r, books, 0.02, 0.71, 0.02, 0.8);
    shelf(r, books, 0.14, 0.71, 0.02, 0.4, 0.27, 2);
    shelf(r, books, -0.53, 1.03, 0.02, 0.72, 0.27, 6);
    r.add(ball(0.07, 12), ORANGE, books.then(at(0.36, 1.1, 0.04)));
    r.add(
        cuboid(0.3, 0.09, 0.2),
        BOOKS[1],
        books.then(at(-0.3, 1.395, 0.0)),
    );
    potted(r, books, 0.28, 1.35, 0.0, 0.95);
    let brolly = at(-w / 2.0 + 0.22, 0.0, 1.18);
    r.add(can(0.11, 0.095, 0.3), WOOD, brolly.then(at(0.0, 0.15, 0.0)));
    for (x, z, tip, color) in [
        (-0.035, 0.02, 0.16f32, BOOKS[0]),
        (0.04, -0.02, -0.2, BOOKS[2]),
        (0.01, 0.045, -0.04, CUSHION),
    ] {
        let one = brolly.then(at(x, 0.3, z)).then(Affine::rz(tip));
        r.add(can(0.03, 0.012, 0.2), color, one.then(at(0.0, 0.04, 0.0)));
        r.plain(can(0.01, 0.01, 0.12), DARK, one.then(at(0.0, 0.19, 0.0)));
    }
    // right: a sideboard with plants and a radio, a tall plant further on
    r.side = 1;
    let board = at(w / 2.0 - 0.19, 0.0, (back + 0.93).max(-1.05)).then(Affine::ry(-FRAC_PI_2));
    r.add(
        cuboid(1.22, 0.04, 0.34),
        WOOD,
        board.then(at(0.0, 0.53, 0.0)),
    );
    r.add(
        cuboid(1.18, 0.4, 0.02),
        INSIDE,
        board.then(at(0.0, 0.31, -0.15)),
    );
    for x in [-0.58, -0.19, 0.19, 0.58] {
        r.add(
            cuboid(0.04, 0.45, 0.32),
            WOOD,
            board.then(at(x, 0.285, 0.0)),
        );
    }
    for y in [0.1, 0.31] {
        r.add(cuboid(1.16, 0.035, 0.32), WOOD, board.then(at(0.0, y, 0.0)));
    }
    for x in [-0.38f32, 0.38] {
        r.add(
            cuboid(0.34, 0.37, 0.015),
            PALE,
            board.then(at(x, 0.31, 0.155)),
        );
        r.plain(
            cuboid(0.02, 0.07, 0.02),
            BRASS,
            board.then(at(x - x.signum() * 0.12, 0.33, 0.17)),
        );
    }
    shelf(r, board, -0.16, 0.33, 0.02, 0.32, 0.17, 3);
    r.add(
        ball(0.065, 10),
        HILL,
        board
            .then(at(-0.06, 0.17, 0.03))
            .then(Affine::scale(1.0, 0.75, 1.0)),
    );
    r.add(
        cuboid(0.1, 0.1, 0.1),
        CUSHION,
        board.then(at(0.08, 0.17, 0.03)),
    );
    potted(r, board, -0.44, 0.55, 0.0, 1.25);
    potted(r, board, 0.47, 0.55, 0.02, 0.85);
    r.add(
        cuboid(0.3, 0.16, 0.12),
        ORANGE,
        board.then(at(0.06, 0.63, -0.02)),
    );
    r.plain(
        can(0.045, 0.045, 0.012),
        PALE,
        board
            .then(at(-0.01, 0.63, 0.045))
            .then(Affine::rx(FRAC_PI_2)),
    );
    r.add(can(0.04, 0.052, 0.1), HILL, board.then(at(-0.2, 0.6, 0.06)));
    let tall = at(w / 2.0 - 0.28, 0.0, 1.2);
    r.add(can(0.12, 0.09, 0.22), PALE, tall.then(at(0.0, 0.11, 0.0)));
    r.add(can(0.018, 0.026, 0.45), DARK, tall.then(at(0.0, 0.42, 0.0)));
    for i in 0..13 {
        let f = i as f32;
        let out = 0.06 + (i % 3) as f32 * 0.035;
        let turn = tall
            .then(at(
                (f * 2.4).cos() * out,
                0.5 + f * 0.026,
                (f * 2.4).sin() * out,
            ))
            .then(Affine::ry(-f * 2.4));
        r.add(
            ball(0.09, 8),
            if i % 2 == 1 { LEAF } else { LEAF2 },
            turn.then(Affine::scale(1.0, 0.45, 0.7)),
        );
    }
    r.side = 0;

    // the TV on its stand, which goes to the middle between a stereo song's speakers
    let tv = at(-1.6 * (1.0 - eye.pair), 0.0, back + 0.21);
    r.add(cuboid(1.14, 0.05, 0.32), DARK, tv.then(at(0.0, 0.345, 0.0)));
    r.add(cuboid(1.14, 0.05, 0.32), DARK, tv.then(at(0.0, 0.045, 0.0)));
    r.plain(
        cuboid(1.06, 0.26, 0.03),
        INSIDE,
        tv.then(at(0.0, 0.195, -0.13)),
    );
    for x in [-0.545, 0.0, 0.545] {
        r.add(cuboid(0.05, 0.35, 0.32), DARK, tv.then(at(x, 0.195, 0.0)));
    }
    r.plain(
        cuboid(0.3, 0.07, 0.2),
        BLACK,
        tv.then(at(-0.27, 0.105, 0.03)),
    );
    for i in 0..5 {
        r.plain(
            cuboid(0.05, 0.17, 0.16),
            BOOKS[(i * 3 + 1) % 5],
            tv.then(at(0.1 + i as f32 * 0.054, 0.155, 0.03)),
        );
    }
    r.add(
        cuboid(0.3, 0.025, 0.16),
        BLACK,
        tv.then(at(0.0, 0.383, 0.02)),
    );
    r.plain(cuboid(0.06, 0.08, 0.04), BLACK, tv.then(at(0.0, 0.42, 0.0)));
    r.add(cuboid(0.78, 0.46, 0.04), BLACK, tv.then(at(0.0, 0.67, 0.0)));
    r.plain(
        cuboid(0.71, 0.39, 0.01),
        SCREEN,
        tv.then(at(0.0, 0.67, 0.022)),
    );
    r.plain(
        cuboid(0.19, 0.035, 0.05),
        TRIM,
        tv.then(at(-0.4, 0.39, 0.1)),
    );

    std::mem::take(&mut r.parts)
}

/// A loudspeaker under each speaker's bars: the front ones on cabinets, the others on stands, the ceiling ones on an arm.
fn speakers(r: &mut Room, eye: &Eye) {
    let shape = eye.shape;
    for c in 0..NCH {
        let size = eye.size[c];
        if size < 0.5 {
            continue; // a stereo song has two
        }
        let top = c >= TOP;
        let front = c <= LFE;
        let sub = c == LFE;
        let centre = c == 2;
        let turn = yaw(c);
        let sideways = turn.sin().abs() > 0.7;
        let base = at(eye.at[c][0], 0.0, eye.at[c][2]).then(Affine::scale(size, size, size));
        let foot = if top { shape.h } else { 0.0 } + BODY[c].0;
        let bh = BODY[c].1;
        let row = METER_STEP * 5.0 + 0.05;
        let (bw, bd) = if sub {
            (0.42, 0.34)
        } else if centre {
            (0.54, 0.2)
        } else if sideways {
            (0.24, row)
        } else {
            (row, 0.22)
        };
        r.casts = !top;
        if top {
            let arm = base
                .then(at(0.0, foot + bh / 2.0, 0.0))
                .then(Affine::ry(turn));
            r.add(
                cuboid(0.04, 0.04, 0.16),
                BRASS,
                arm.then(at(0.0, 0.0, -bd / 2.0 - 0.07)),
            );
            r.add(
                can(0.06, 0.06, 0.025),
                BRASS,
                arm.then(at(0.0, 0.0, -bd / 2.0 - 0.155))
                    .then(Affine::rx(FRAC_PI_2)),
            );
        } else if front && !sub {
            let cw = if centre { 0.66 } else { 0.6 };
            let half = cw / 2.0;
            r.add(cuboid(cw, 0.34, 0.3), DARK, base.then(at(0.0, 0.23, 0.0)));
            r.add(
                cuboid(cw + 0.05, 0.03, 0.34),
                WOOD,
                base.then(at(0.0, 0.415, 0.0)),
            );
            for q in [-1.0f32, 1.0] {
                r.plain(
                    cuboid(half - 0.05, 0.26, 0.012),
                    WOOD,
                    base.then(at(q * half / 2.0, 0.23, 0.152)),
                );
                r.plain(
                    cuboid(0.02, 0.05, 0.02),
                    BRASS,
                    base.then(at(q * 0.035, 0.25, 0.165)),
                );
                r.plain(
                    cuboid(0.04, 0.06, 0.24),
                    DARK,
                    base.then(at(q * (half - 0.04), 0.03, 0.0)),
                );
            }
        } else if !sub {
            let stand = base.then(Affine::ry(turn));
            r.add(
                cuboid(0.28, 0.035, 0.34),
                DARK,
                stand.then(at(0.0, 0.018, 0.0)),
            );
            for q in [-1.0f32, 1.0] {
                r.add(
                    cuboid(0.06, foot - 0.05, 0.045),
                    WOOD,
                    stand.then(at(0.0, foot / 2.0, q * 0.09)),
                );
            }
            r.add(
                cuboid(bw - 0.03, 0.03, bd - 0.04),
                DARK,
                stand.then(at(0.0, foot - 0.015, 0.0)),
            );
        }
        let body = base
            .then(at(0.0, foot + bh / 2.0, 0.0))
            .then(Affine::ry(turn));
        r.add(cuboid(bw, bh, bd), CASE, body);
        r.plain(
            cuboid(bw - 0.05, bh - 0.05, 0.012),
            BLACK,
            body.then(at(0.0, 0.0, bd / 2.0 + 0.003)),
        );
        if !front {
            r.plain(
                cuboid(bw * 0.4, bh * 0.25, 0.012),
                BLACK,
                body.then(at(0.0, -bh * 0.18, -bd / 2.0 - 0.004)),
            );
        }
        if sideways {
            for q in [-1.0f32, 1.0] {
                r.plain(
                    cuboid(0.008, bh * 0.14, bd * 0.6),
                    DARK,
                    body.then(at(q * (bw / 2.0 + 0.002), -bh * 0.3, 0.0)),
                );
            }
        }
        let face = bd / 2.0 + 0.006;
        let cones: &[(f32, f32, f32)] = if sub {
            &[(0.15, 0.0, 0.0)]
        } else if centre {
            &[(0.065, -0.16, 0.0), (0.065, 0.16, 0.0), (0.03, 0.0, 0.0)]
        } else if top {
            &[(0.07, -0.1, 0.0), (0.07, 0.1, 0.0)]
        } else if sideways {
            &[(0.075, 0.0, -0.075), (0.038, 0.0, 0.09)]
        } else {
            &[(0.085, -0.08, -0.03), (0.042, 0.11, 0.06)]
        };
        for &(cr, x, y) in cones {
            for (k, color, out) in [(1.0, CONE, 0.012), (0.42, BLACK, 0.02)] {
                r.plain(
                    can(cr * k, cr * k, 0.012),
                    color,
                    body.then(at(x, y, face + out)).then(Affine::rx(PI / 2.0)),
                );
            }
        }
    }
    r.casts = true;
}
