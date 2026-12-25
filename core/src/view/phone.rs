//! The head with the phone on it, for the head tracking page: where to fix the phone, and how the head is turned.

use std::f32::consts::{FRAC_PI_2, PI};

use crate::head::{Facing, Mounting};

use super::raster::*;

/// x right, y up, forward is -z.
fn way(f: Facing) -> V3 {
    match f {
        Facing::Forward => [0.0, 0.0, -1.0],
        Facing::Backward => [0.0, 0.0, 1.0],
        Facing::Left => [-1.0, 0.0, 0.0],
        Facing::Right => [1.0, 0.0, 0.0],
        Facing::Up => [0.0, 1.0, 0.0],
        Facing::Down => [0.0, -1.0, 0.0],
    }
}

/// The picture as RGBA, clear around the head. Angles in degrees: left, up and a lean to the right are positive.
pub fn draw(
    mounting: Mounting,
    yaw: f32,
    pitch: f32,
    roll: f32,
    width: usize,
    height: usize,
) -> Vec<u8> {
    let pose = Affine::ry(yaw.to_radians())
        .then(Affine::rx(pitch.to_radians()))
        .then(Affine::rz(-roll.to_radians()));
    let mut parts: Vec<(Geo, V3)> = Vec::new();
    let skin = hex("#b9bac2");
    let dark = hex("#4a4b55");
    let mut head = Geo::default();
    head.push(&ball(0.5, 28), Affine::scale(0.86, 1.1, 0.98));
    head.push(
        &can(0.0, 0.1, 0.24),
        Affine::at(0.0, -0.04, -0.52).then(Affine::rx(-FRAC_PI_2)),
    );
    parts.push((head, skin));
    parts.push((
        can(0.17, 0.2, 0.3).moved(Affine::at(0.0, -0.62, 0.05)),
        skin,
    ));
    for s in [-1.0f32, 1.0] {
        parts.push((
            ball(0.12, 12).moved(Affine::at(s * 0.44, 0.0, 0.0).then(Affine::scale(0.6, 1.3, 1.1))),
            dark,
        ));
        parts.push((ball(0.042, 8).moved(Affine::at(s * 0.15, 0.1, -0.47)), dark)); // eyes
    }
    // the headphones' band
    for i in 0..20 {
        let a = -PI / 2.0 + (i as f32 + 0.5) / 20.0 * PI;
        let at = Affine::at(0.5 * a.sin(), 0.6 * a.cos(), 0.0).then(Affine::rz(-a));
        parts.push((cuboid(0.09, 0.05, 0.1).moved(at), dark));
    }

    // the phone, on the side of the head its screen faces away from the head
    let screen = way(mounting.screen());
    let top = way(mounting.top());
    let right = cross(top, screen);
    let out = match mounting.screen() {
        Facing::Up => 0.68,
        Facing::Down => -0.68, // screen to the head: it lies on top
        Facing::Left | Facing::Right => 0.6,
        Facing::Forward | Facing::Backward => 0.62,
    };
    let lies = Affine {
        m: [right, top, screen],
        t: mul(screen, out),
    };
    parts.push((cuboid(0.34, 0.68, 0.055).moved(lies), hex("#23242b")));
    parts.push((
        cuboid(0.3, 0.62, 0.004).moved(lies.then(Affine::at(0.0, 0.0, 0.031))),
        hex("#507fc4"),
    ));
    parts.push((
        cuboid(0.12, 0.035, 0.004).moved(lies.then(Affine::at(0.0, 0.27, 0.034))),
        hex("#e8eaf0"),
    )); // the speaker slot at the top
    parts.push((
        ball(0.035, 10).moved(lies.then(Affine::at(-0.08, 0.2, -0.035))),
        hex("#8f8f9b"),
    )); // the camera at the back
    // an arrow on the screen to the phone's top
    parts.push((
        cuboid(0.035, 0.2, 0.004).moved(lies.then(Affine::at(0.0, -0.02, 0.034))),
        hex("#e8eaf0"),
    ));
    for s in [-1.0f32, 1.0] {
        parts.push((
            cuboid(0.035, 0.11, 0.004).moved(
                lies.then(Affine::at(s * 0.035, 0.05, 0.035))
                    .then(Affine::rz(s * 0.75)),
            ),
            hex("#e8eaf0"),
        ));
    }

    for part in &mut parts {
        part.0 = part.0.moved(pose);
    }
    // "ahead", which stays when the head turns
    let mut ahead = Geo::default();
    ahead.push(&cuboid(0.035, 0.02, 0.45), Affine::at(0.0, -0.78, -0.85));
    ahead.push(
        &can(0.0, 0.09, 0.2),
        Affine::at(0.0, -0.78, -1.16).then(Affine::rx(-FRAC_PI_2)),
    );
    parts.push((ahead, hex("#d0a35e")));

    // seen from behind, to the right and above
    let from_left = mounting.screen() == Facing::Left;
    let (az, el, far) = (if from_left { -0.6f32 } else { 0.6 }, 0.42f32, 8.0);
    let to = [az.sin() * el.cos(), el.sin(), az.cos() * el.cos()];
    let side = norm(cross([0.0, 1.0, 0.0], to));
    let up = cross(to, side);
    let scale = width.min(height) as f32 / 2.35;
    // twice as large, then halved, for smooth edges
    let (w2, h2) = (width * 2, height * 2);
    let corner = |p: V3, n: V3| {
        let depth = far - dot(p, to);
        let k = far / depth;
        Corner {
            x: w2 as f32 / 2.0 + dot(p, side) * k * scale * 2.0,
            y: h2 as f32 / 2.0 - (dot(p, up) * k - 0.02) * scale * 2.0,
            w: 1.0 / depth,
            p,
            n,
        }
    };
    let mut depth = vec![0.0f32; w2 * h2];
    let mut color = vec![[0.0f32; 4]; w2 * h2];
    let light = norm([-0.4, 0.8, 0.5]);
    for (geo, paint) in &parts {
        for (p, n) in geo.p.chunks_exact(3).zip(geo.n.chunks_exact(3)) {
            fill(
                w2,
                h2,
                [corner(p[0], n[0]), corner(p[1], n[1]), corner(p[2], n[2])],
                |i, z, _, n| {
                    if z > depth[i] {
                        depth[i] = z;
                        let c = mul(*paint, 0.55 + 0.55 * dot(norm(n), light).max(0.0));
                        color[i] = [c[0], c[1], c[2], 1.0];
                    }
                },
            );
        }
    }
    let mut out = Vec::with_capacity(width * height * 4);
    for y in 0..height {
        for x in 0..width {
            let mut s = [0.0f32; 4];
            for i in [
                2 * y * w2 + 2 * x,
                2 * y * w2 + 2 * x + 1,
                (2 * y + 1) * w2 + 2 * x,
                (2 * y + 1) * w2 + 2 * x + 1,
            ] {
                for k in 0..4 {
                    s[k] += color[i][k];
                }
            }
            let a = s[3] / 4.0;
            for k in 0..3 {
                out.push(
                    (if s[3] > 0.0 { s[k] / s[3] } else { 0.0 }.clamp(0.0, 1.0) * 255.0) as u8,
                );
            }
            out.push((a * 255.0) as u8);
        }
    }
    out
}
