//! A small software renderer: triangles with a depth buffer, meshes made of boxes, cylinders and balls. No GPU, no shaders.

pub type V3 = [f32; 3];

pub fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
pub fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn mul(a: V3, k: f32) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
pub fn dot(a: V3, b: V3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn norm(a: V3) -> V3 {
    let l = dot(a, a).sqrt();
    if l > 1e-9 {
        mul(a, 1.0 / l)
    } else {
        [0.0, 1.0, 0.0]
    }
}
pub fn mix(a: V3, b: V3, t: f32) -> V3 {
    add(a, mul(sub(b, a), t))
}
/// "#rrggbb".
pub fn hex(s: &str) -> V3 {
    let n = u32::from_str_radix(&s[1..], 16).unwrap_or(0);
    [
        (n >> 16) as f32 / 255.0,
        ((n >> 8) & 255) as f32 / 255.0,
        (n & 255) as f32 / 255.0,
    ]
}
pub fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// A turn, a size and a place: `m` holds the columns.
#[derive(Clone, Copy, Debug)]
pub struct Affine {
    pub m: [V3; 3],
    pub t: V3,
}
impl Affine {
    pub const ONE: Affine = Affine {
        m: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        t: [0.0; 3],
    };
    pub fn at(x: f32, y: f32, z: f32) -> Affine {
        Affine {
            t: [x, y, z],
            ..Affine::ONE
        }
    }
    pub fn vec(&self, v: V3) -> V3 {
        add(
            add(mul(self.m[0], v[0]), mul(self.m[1], v[1])),
            mul(self.m[2], v[2]),
        )
    }
    pub fn point(&self, v: V3) -> V3 {
        add(self.vec(v), self.t)
    }
    /// `self` after `b`: `b` is in `self`'s own directions.
    pub fn then(&self, b: Affine) -> Affine {
        Affine {
            m: [self.vec(b.m[0]), self.vec(b.m[1]), self.vec(b.m[2])],
            t: self.point(b.t),
        }
    }
    pub fn rx(a: f32) -> Affine {
        let (s, c) = a.sin_cos();
        Affine {
            m: [[1.0, 0.0, 0.0], [0.0, c, s], [0.0, -s, c]],
            t: [0.0; 3],
        }
    }
    pub fn ry(a: f32) -> Affine {
        let (s, c) = a.sin_cos();
        Affine {
            m: [[c, 0.0, -s], [0.0, 1.0, 0.0], [s, 0.0, c]],
            t: [0.0; 3],
        }
    }
    pub fn rz(a: f32) -> Affine {
        let (s, c) = a.sin_cos();
        Affine {
            m: [[c, s, 0.0], [-s, c, 0.0], [0.0, 0.0, 1.0]],
            t: [0.0; 3],
        }
    }
    pub fn scale(x: f32, y: f32, z: f32) -> Affine {
        Affine {
            m: [[x, 0.0, 0.0], [0.0, y, 0.0], [0.0, 0.0, z]],
            t: [0.0; 3],
        }
    }
}

/// Triangles, three corners each, with the normal of each corner.
#[derive(Clone, Default)]
pub struct Geo {
    pub p: Vec<V3>,
    pub n: Vec<V3>,
}
impl Geo {
    fn tri(&mut self, p: [V3; 3], n: [V3; 3]) {
        self.p.extend_from_slice(&p);
        self.n.extend_from_slice(&n);
    }
    fn flat(&mut self, a: V3, b: V3, c: V3) {
        let n = norm(cross(sub(b, a), sub(c, a)));
        self.tri([a, b, c], [n; 3]);
    }
    fn quad(&mut self, a: V3, b: V3, c: V3, d: V3) {
        self.flat(a, b, c);
        self.flat(a, c, d);
    }
    pub fn push(&mut self, other: &Geo, by: Affine) {
        // normals go through the inverse transpose, which for turn times size is each column over its length squared
        let col = by.m.map(|c| mul(c, 1.0 / dot(c, c).max(1e-12)));
        for (p, n) in other.p.iter().zip(&other.n) {
            self.p.push(by.point(*p));
            self.n.push(norm(add(
                add(mul(col[0], n[0]), mul(col[1], n[1])),
                mul(col[2], n[2]),
            )));
        }
    }
    pub fn moved(&self, by: Affine) -> Geo {
        let mut g = Geo::default();
        g.push(self, by);
        g
    }
}

pub fn cuboid(w: f32, h: f32, d: f32) -> Geo {
    let (x, y, z) = (w / 2.0, h / 2.0, d / 2.0);
    let mut g = Geo::default();
    g.quad([-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]);
    g.quad([x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]);
    g.quad([x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]);
    g.quad([-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]);
    g.quad([-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]);
    g.quad([-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]);
    g
}

/// A surface turned about the upright: `profile` is (radius, height) from below to above.
pub fn lathe(profile: &[(f32, f32)], sides: usize) -> Geo {
    let mut g = Geo::default();
    let corner = |(r, y): (f32, f32), i: usize| {
        let a = i as f32 / sides as f32 * std::f32::consts::TAU;
        [r * a.sin(), y, r * a.cos()]
    };
    let normal = |from: (f32, f32), to: (f32, f32), i: usize| {
        let a = i as f32 / sides as f32 * std::f32::consts::TAU;
        let (dr, dy) = (to.0 - from.0, to.1 - from.1);
        norm([dy * a.sin(), -dr, dy * a.cos()])
    };
    for w in profile.windows(2) {
        for i in 0..sides {
            let (a, b, c, d) = (
                corner(w[0], i),
                corner(w[0], i + 1),
                corner(w[1], i + 1),
                corner(w[1], i),
            );
            let (n0, n1) = (normal(w[0], w[1], i), normal(w[0], w[1], i + 1));
            g.tri([a, b, c], [n0, n1, n1]);
            g.tri([a, c, d], [n0, n1, n0]);
        }
    }
    g
}

/// A cylinder or cone about the upright, its middle at the origin.
pub fn can(top: f32, bottom: f32, h: f32) -> Geo {
    let y = h / 2.0;
    let mut g = lathe(&[(bottom, -y), (top, y)], 14);
    for i in 0..14 {
        let p = |r: f32, y: f32, i: usize| {
            let a = i as f32 / 14.0 * std::f32::consts::TAU;
            [r * a.sin(), y, r * a.cos()]
        };
        g.flat([0.0, y, 0.0], p(top, y, i), p(top, y, i + 1));
        g.flat([0.0, -y, 0.0], p(bottom, -y, i + 1), p(bottom, -y, i));
    }
    g
}

pub fn ball(r: f32, sides: usize) -> Geo {
    let rows = (sides as f32 * 0.7).round().max(3.0) as usize;
    let profile: Vec<_> = (0..=rows)
        .map(|j| {
            let a = j as f32 / rows as f32 * std::f32::consts::PI;
            (r * a.sin(), -r * a.cos())
        })
        .collect();
    let mut g = lathe(&profile, sides);
    for (p, n) in g.p.iter().zip(g.n.iter_mut()) {
        *n = norm(*p);
    }
    g
}

/// A corner on the picture: pixels, one over the depth, its place and normal in the room.
#[derive(Clone, Copy)]
pub struct Corner {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub p: V3,
    pub n: V3,
}

/// Calls `pixel(index, one over depth, place, normal)` for every pixel the triangle covers on a `width` x `height` picture.
pub fn fill(
    width: usize,
    height: usize,
    c: [Corner; 3],
    mut pixel: impl FnMut(usize, f32, V3, V3),
) {
    let [a, b, d] = c;
    let area = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
    if !(area.abs() > 1e-9) {
        return;
    }
    let lo_x = a.x.min(b.x).min(d.x).max(0.0).floor() as usize;
    let lo_y = a.y.min(b.y).min(d.y).max(0.0).floor() as usize;
    let hi_x = a.x.max(b.x).max(d.x).min(width as f32).ceil().max(0.0) as usize;
    let hi_y = a.y.max(b.y).max(d.y).min(height as f32).ceil().max(0.0) as usize;
    let inv = 1.0 / area;
    for y in lo_y..hi_y.min(height) {
        for x in lo_x..hi_x.min(width) {
            let (px, py) = (x as f32 + 0.5, y as f32 + 0.5);
            let u = ((b.x - px) * (d.y - py) - (b.y - py) * (d.x - px)) * inv;
            let v = ((d.x - px) * (a.y - py) - (d.y - py) * (a.x - px)) * inv;
            let t = 1.0 - u - v;
            if u < -1e-5 || v < -1e-5 || t < -1e-5 {
                continue;
            }
            let w = u * a.w + v * b.w + t * d.w;
            let (ka, kb, kd) = (u * a.w / w, v * b.w / w, t * d.w / w);
            let p = add(add(mul(a.p, ka), mul(b.p, kb)), mul(d.p, kd));
            let n = add(add(mul(a.n, ka), mul(b.n, kb)), mul(d.n, kd));
            pixel(y * width + x, w, p, n);
        }
    }
}
