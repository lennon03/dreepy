//! Head tracking with the phone (`docs/next/SYNC_AND_HEAD.md`): the orientation math and the UDP datagrams. No sockets and no
//! clock in here; times are seconds from any fixed point.
//!
//! Frames. Head: x right, y forward, z up (also OpenJOC's listener frame). Phone (Android's device axes): x right of the
//! screen, y towards its top, z out of the screen. The phone's quaternion maps device axes to a world whose z is up.
//!
//! The result, [`HeadTracker::pose`], maps head axes now to the head's axes when "I'm facing straight ahead" was said: the
//! identity is straight ahead, a turn to the left is a positive rotation about z.

use std::f64::consts::PI;

/// The phone's UDP port.
pub const PORT: u16 = 47810;

// ---------- quaternions ----------

/// A rotation, `w + xi + yj + zk`, of unit length.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Quat {
    pub w: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Default for Quat {
    fn default() -> Self {
        Quat::IDENTITY
    }
}

impl Quat {
    pub const IDENTITY: Quat = Quat { w: 1.0, x: 0.0, y: 0.0, z: 0.0 };

    /// None for a quaternion of no length or with a number that is none.
    pub fn new(w: f64, x: f64, y: f64, z: f64) -> Option<Quat> {
        let n = (w * w + x * x + y * y + z * z).sqrt();
        (n.is_finite() && n > 1e-6).then(|| Quat { w: w / n, x: x / n, y: y / n, z: z / n })
    }

    /// A turn of `angle` radians about the unit `axis`, by the right hand rule.
    pub fn about(axis: [f64; 3], angle: f64) -> Quat {
        let (s, c) = (angle / 2.0).sin_cos();
        Quat { w: c, x: axis[0] * s, y: axis[1] * s, z: axis[2] * s }
    }

    /// `self` after `first`: `a.mul(b)` turns by b, then by a.
    #[allow(clippy::should_implement_trait)]
    pub fn mul(self, first: Quat) -> Quat {
        let (a, b) = (self, first);
        Quat {
            w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
            x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
            y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
            z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
        }
    }

    pub fn inverse(self) -> Quat {
        Quat { w: self.w, x: -self.x, y: -self.y, z: -self.z }
    }

    pub fn rotate(self, v: [f64; 3]) -> [f64; 3] {
        let q = Quat { w: 0.0, x: v[0], y: v[1], z: v[2] };
        let r = self.mul(q).mul(self.inverse());
        [r.x, r.y, r.z]
    }

    /// The size of the turn from `self` to `to`, radians, 0..pi.
    pub fn angle_to(self, to: Quat) -> f64 {
        let dot = self.w * to.w + self.x * to.x + self.y * to.y + self.z * to.z;
        2.0 * dot.abs().min(1.0).acos()
    }

    /// The share `t` of the shortest way from `self` to `to`.
    pub fn slerp(self, to: Quat, t: f64) -> Quat {
        let mut dot = self.w * to.w + self.x * to.x + self.y * to.y + self.z * to.z;
        let sign = if dot < 0.0 { -1.0 } else { 1.0 };
        dot = (dot * sign).min(1.0);
        let (a, b) = if dot > 0.9995 {
            (1.0 - t, t * sign)
        } else {
            let angle = dot.acos();
            (((1.0 - t) * angle).sin() / angle.sin(), sign * (t * angle).sin() / angle.sin())
        };
        Quat::new(
            a * self.w + b * to.w,
            a * self.x + b * to.x,
            a * self.y + b * to.y,
            a * self.z + b * to.z,
        )
        .unwrap_or(to)
    }

    /// Where the head points, in degrees, for a meter: (turned left, looking up, tilted to the right).
    pub fn yaw_pitch_roll_deg(self) -> (f64, f64, f64) {
        let forward = self.rotate([0.0, 1.0, 0.0]);
        let right = self.rotate([1.0, 0.0, 0.0]);
        let up = self.rotate([0.0, 0.0, 1.0]);
        let yaw = (-forward[0]).atan2(forward[1]);
        let pitch = forward[2].clamp(-1.0, 1.0).asin();
        let roll = (-right[2]).atan2(up[2]);
        (yaw * 180.0 / PI, pitch * 180.0 / PI, roll * 180.0 / PI)
    }
}

// ---------- how the phone sits on the head ----------

/// A direction as the listener sees it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Facing {
    Forward,
    Backward,
    Left,
    Right,
    Up,
    Down,
}

impl Facing {
    pub const ALL: [Facing; 6] = [Facing::Forward, Facing::Backward, Facing::Left, Facing::Right, Facing::Up, Facing::Down];

    pub fn vector(self) -> [f64; 3] {
        match self {
            Facing::Forward => [0.0, 1.0, 0.0],
            Facing::Backward => [0.0, -1.0, 0.0],
            Facing::Left => [-1.0, 0.0, 0.0],
            Facing::Right => [1.0, 0.0, 0.0],
            Facing::Up => [0.0, 0.0, 1.0],
            Facing::Down => [0.0, 0.0, -1.0],
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Facing::Forward => "forward",
            Facing::Backward => "backward",
            Facing::Left => "left",
            Facing::Right => "right",
            Facing::Up => "up",
            Facing::Down => "down",
        }
    }

    pub fn from_name(name: &str) -> Option<Facing> {
        Facing::ALL.into_iter().find(|f| f.name() == name)
    }

    /// True when the two directions are at right angles.
    pub fn perpendicular(self, other: Facing) -> bool {
        let (a, b) = (self.vector(), other.vector());
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2] == 0.0
    }
}

fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/// Which way the phone's screen faces and which way its top points. They are at right angles: 24 choices.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mounting {
    screen: Facing,
    top: Facing,
}

impl Default for Mounting {
    /// Lying on top of the head, screen up, top to the front.
    fn default() -> Self {
        Mounting { screen: Facing::Up, top: Facing::Forward }
    }
}

impl Mounting {
    pub fn new(screen: Facing, top: Facing) -> Option<Mounting> {
        screen.perpendicular(top).then_some(Mounting { screen, top })
    }

    pub fn screen(self) -> Facing {
        self.screen
    }

    pub fn top(self) -> Facing {
        self.top
    }

    /// Another screen direction; the top stays when it can.
    pub fn with_screen(self, screen: Facing) -> Mounting {
        let top = [self.top, Facing::Up, Facing::Forward].into_iter().find(|t| screen.perpendicular(*t));
        Mounting { screen, top: top.unwrap_or(Facing::Right) }
    }

    /// The rotation that takes the phone's axes to the head's.
    pub fn device_to_head(self) -> Quat {
        let (z, y) = (self.screen.vector(), self.top.vector());
        let x = cross(y, z);
        // the matrix has x, y, z as its columns
        from_matrix([[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]])
    }
}

fn from_matrix(m: [[f64; 3]; 3]) -> Quat {
    let trace = m[0][0] + m[1][1] + m[2][2];
    let (w, x, y, z) = if trace > 0.0 {
        let s = (trace + 1.0).sqrt() * 2.0;
        (s / 4.0, (m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s)
    } else if m[0][0] > m[1][1] && m[0][0] > m[2][2] {
        let s = (1.0 + m[0][0] - m[1][1] - m[2][2]).sqrt() * 2.0;
        ((m[2][1] - m[1][2]) / s, s / 4.0, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s)
    } else if m[1][1] > m[2][2] {
        let s = (1.0 + m[1][1] - m[0][0] - m[2][2]).sqrt() * 2.0;
        ((m[0][2] - m[2][0]) / s, (m[0][1] + m[1][0]) / s, s / 4.0, (m[1][2] + m[2][1]) / s)
    } else {
        let s = (1.0 + m[2][2] - m[0][0] - m[1][1]).sqrt() * 2.0;
        ((m[1][0] - m[0][1]) / s, (m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, s / 4.0)
    };
    Quat::new(w, x, y, z).unwrap_or_default()
}

// ---------- tracking ----------

/// Without a reading for this long, the head eases back to straight ahead.
pub const STALE_S: f64 = 0.5;
/// Time constant of the way back.
const EASE_S: f64 = 0.3;
/// Time constant of catching up after a break in the readings.
const CATCH_UP_S: f64 = 0.08;

/// The phone's readings turned into the head's pose.
///
/// The turn since "straight ahead" is taken in the world (whose z is gravity), so turning left and right is right however
/// the phone sits, even at a slant. The mounting only says which way the listener was facing then, which decides what
/// counts as looking up and what as tilting.
#[derive(Debug, Clone, Default)]
pub struct HeadTracker {
    mounting: Mounting,
    /// The phone's quaternion that is "straight ahead".
    reference: Option<Quat>,
    last: Option<(u32, Quat, f64)>,
    shown: Quat,
    shown_at: f64,
    catching_up: bool,
}

/// Wrapping compare of sequence numbers.
pub fn newer(sequence: u32, than: u32) -> bool {
    (sequence.wrapping_sub(than) as i32) > 0
}

impl HeadTracker {
    pub fn new(mounting: Mounting) -> Self {
        HeadTracker { mounting, ..Self::default() }
    }

    pub fn mounting(&self) -> Mounting {
        self.mounting
    }

    pub fn set_mounting(&mut self, mounting: Mounting) {
        self.mounting = mounting;
    }

    /// The phone forgot the session and opened another: its numbering starts again. Its world is the same, so "straight
    /// ahead" stays.
    pub fn new_session(&mut self) {
        self.last = None;
    }

    /// Another connection: "straight ahead" is taken again. The head stays where it was and eases from there.
    pub fn new_connection(&mut self) {
        self.reference = None;
        self.last = None;
    }

    /// One reading. False when it is older than one that came already, or is no rotation. The first reading of a session is
    /// straight ahead until [`Self::recentre`] says otherwise.
    pub fn reading(&mut self, sequence: u32, w: f64, x: f64, y: f64, z: f64, now: f64) -> bool {
        if self.last.is_some_and(|(s, _, _)| !newer(sequence, s)) {
            return false;
        }
        let Some(q) = Quat::new(w, x, y, z) else {
            return false;
        };
        if self.last.is_none_or(|(_, _, at)| now - at > STALE_S) {
            self.catching_up = true;
        }
        self.reference.get_or_insert(q);
        self.last = Some((sequence, q, now));
        true
    }

    /// "I'm facing straight ahead". False without a reading to take.
    pub fn recentre(&mut self) -> bool {
        let Some((_, q, _)) = self.last else {
            return false;
        };
        self.reference = Some(q);
        self.shown = Quat::IDENTITY;
        self.catching_up = false;
        true
    }

    /// True while readings arrive.
    pub fn live(&self, now: f64) -> bool {
        self.last.is_some_and(|(_, _, at)| now - at <= STALE_S)
    }

    /// The head's turn since "straight ahead", as of the last reading.
    fn measured(&self) -> Quat {
        let (Some((_, q, _)), Some(reference)) = (self.last, self.reference) else {
            return Quat::IDENTITY;
        };
        let head = reference.mul(self.mounting.device_to_head().inverse());
        let mut forward = head.rotate([0.0, 1.0, 0.0]);
        if forward[0].hypot(forward[1]) < 0.3 {
            // facing straight up or down by this mounting: take the heading from the right ear
            forward = cross([0.0, 0.0, 1.0], head.rotate([1.0, 0.0, 0.0]));
        }
        let heading = Quat::about([0.0, 0.0, 1.0], (-forward[0]).atan2(forward[1]));
        heading.inverse().mul(q.mul(reference.inverse())).mul(heading)
    }

    /// Where the head is now. Without readings it eases back to straight ahead.
    pub fn pose(&mut self, now: f64) -> Quat {
        let dt = (now - self.shown_at).clamp(0.0, 1.0);
        self.shown_at = now;
        let share = |tau: f64| 1.0 - (-dt / tau).exp();
        if !self.live(now) {
            self.shown = self.shown.slerp(Quat::IDENTITY, share(EASE_S));
            if self.shown.angle_to(Quat::IDENTITY) < 0.001 {
                self.shown = Quat::IDENTITY;
            }
            return self.shown;
        }
        let target = self.measured();
        if self.catching_up && self.shown.angle_to(target) > 0.03 {
            self.shown = self.shown.slerp(target, share(CATCH_UP_S));
        } else {
            self.catching_up = false;
            self.shown = target;
        }
        self.shown
    }
}

// ---------- the wire ----------

const MAGIC: &[u8; 4] = b"DRHT";
const VERSION: u8 = 1;
const HEADER: usize = 8;

/// Why the phone said no.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Denied {
    WrongCode,
    LockedOut,
    Busy,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Datagram {
    Hello { code: [u8; 6] },
    Welcome { session: u32, rate: u16, sensor: u8 },
    Denied(Denied),
    Keepalive { session: u32, nonce: u32 },
    Echo { session: u32, nonce: u32 },
    Orientation { session: u32, sequence: u32, time_us: u64, w: f32, x: f32, y: f32, z: f32 },
    Bye { session: u32 },
}

impl Datagram {
    pub fn encode(&self) -> Vec<u8> {
        let kind: u8 = match self {
            Datagram::Hello { .. } => 1,
            Datagram::Welcome { .. } => 2,
            Datagram::Denied(_) => 3,
            Datagram::Keepalive { .. } => 4,
            Datagram::Echo { .. } => 5,
            Datagram::Orientation { .. } => 6,
            Datagram::Bye { .. } => 7,
        };
        let mut out = Vec::with_capacity(40);
        out.extend_from_slice(MAGIC);
        out.extend_from_slice(&[VERSION, kind, 0, 0]);
        let mut put = |b: &[u8]| out.extend_from_slice(b);
        match *self {
            Datagram::Hello { code } => put(&code),
            Datagram::Welcome { session, rate, sensor } => {
                put(&session.to_be_bytes());
                put(&rate.to_be_bytes());
                put(&[sensor, 0]);
            }
            Datagram::Denied(why) => put(&[match why {
                Denied::WrongCode => 1,
                Denied::LockedOut => 2,
                Denied::Busy => 3,
            }]),
            Datagram::Keepalive { session, nonce } | Datagram::Echo { session, nonce } => {
                put(&session.to_be_bytes());
                put(&nonce.to_be_bytes());
            }
            Datagram::Orientation { session, sequence, time_us, w, x, y, z } => {
                put(&session.to_be_bytes());
                put(&sequence.to_be_bytes());
                put(&time_us.to_be_bytes());
                for v in [w, x, y, z] {
                    put(&v.to_be_bytes());
                }
            }
            Datagram::Bye { session } => put(&session.to_be_bytes()),
        }
        out
    }

    /// None for another magic, version, type or length.
    pub fn decode(data: &[u8]) -> Option<Datagram> {
        if data.len() < HEADER || &data[..4] != MAGIC || data[4] != VERSION {
            return None;
        }
        let body = &data[HEADER..];
        let u32_at = |o: usize| u32::from_be_bytes([body[o], body[o + 1], body[o + 2], body[o + 3]]);
        let f32_at = |o: usize| f32::from_bits(u32_at(o));
        Some(match (data[5], body.len()) {
            (1, 6) => Datagram::Hello { code: body.try_into().ok()? },
            (2, 8) => Datagram::Welcome {
                session: u32_at(0),
                rate: u16::from_be_bytes([body[4], body[5]]),
                sensor: body[6],
            },
            (3, 1) => Datagram::Denied(match body[0] {
                1 => Denied::WrongCode,
                2 => Denied::LockedOut,
                3 => Denied::Busy,
                _ => return None,
            }),
            (4, 8) => Datagram::Keepalive { session: u32_at(0), nonce: u32_at(4) },
            (5, 8) => Datagram::Echo { session: u32_at(0), nonce: u32_at(4) },
            (6, 32) => Datagram::Orientation {
                session: u32_at(0),
                sequence: u32_at(4),
                time_us: (u64::from(u32_at(8)) << 32) | u64::from(u32_at(12)),
                w: f32_at(16),
                x: f32_at(20),
                y: f32_at(24),
                z: f32_at(28),
            },
            (7, 4) => Datagram::Bye { session: u32_at(0) },
            _ => return None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const X: [f64; 3] = [1.0, 0.0, 0.0];
    const Y: [f64; 3] = [0.0, 1.0, 0.0];
    const Z: [f64; 3] = [0.0, 0.0, 1.0];

    fn deg(d: f64) -> f64 {
        d * PI / 180.0
    }

    fn close(a: [f64; 3], b: [f64; 3]) -> bool {
        a.iter().zip(&b).all(|(a, b)| (a - b).abs() < 1e-9)
    }

    fn mountings() -> Vec<Mounting> {
        Facing::ALL
            .into_iter()
            .flat_map(|s| Facing::ALL.into_iter().filter_map(move |t| Mounting::new(s, t)))
            .collect()
    }

    /// What the phone would send for a head at `head` (head axes to world) with the phone mounted as `m`.
    fn phone(head: Quat, m: Mounting) -> Quat {
        head.mul(m.device_to_head())
    }

    fn feed(t: &mut HeadTracker, seq: u32, q: Quat, now: f64) -> Quat {
        assert!(t.reading(seq, q.w, q.x, q.y, q.z, now));
        t.pose(now)
    }

    #[test]
    fn there_are_24_mountings_and_each_points_the_phone_as_said() {
        assert_eq!(mountings().len(), 24);
        for m in mountings() {
            let q = m.device_to_head();
            assert!(close(q.rotate(Z), m.screen().vector()), "{m:?}");
            assert!(close(q.rotate(Y), m.top().vector()), "{m:?}");
            assert!(close(q.rotate(X), cross(m.top().vector(), m.screen().vector())), "{m:?}");
        }
        assert!(Mounting::new(Facing::Up, Facing::Down).is_none());
        for m in mountings() {
            for screen in Facing::ALL {
                let changed = m.with_screen(screen);
                assert!(Mounting::new(changed.screen(), changed.top()).is_some());
            }
        }
    }

    #[test]
    fn every_mounting_and_heading_gives_the_turns_as_they_are() {
        // (turn of the head in its own axes, what the forward direction becomes)
        let turns = [
            ("left", Quat::about(Z, deg(40.0)), [-deg(40.0).sin(), deg(40.0).cos(), 0.0]),
            ("right", Quat::about(Z, deg(-40.0)), [deg(40.0).sin(), deg(40.0).cos(), 0.0]),
            ("up", Quat::about(X, deg(25.0)), [0.0, deg(25.0).cos(), deg(25.0).sin()]),
            ("down", Quat::about(X, deg(-25.0)), [0.0, deg(25.0).cos(), -deg(25.0).sin()]),
            ("tilt", Quat::about(Y, deg(20.0)), [0.0, 1.0, 0.0]),
        ];
        for m in mountings() {
            // the phone's world has its own north
            for heading in [0.0, 100.0, -170.0] {
                let ahead = Quat::about(Z, deg(heading));
                for (name, turn, forward) in turns {
                    let mut t = HeadTracker::new(m);
                    feed(&mut t, 1, phone(ahead, m), 0.0);
                    let at = feed(&mut t, 2, phone(ahead.mul(turn), m), 0.01);
                    // a fresh tracker is catching up: give it time
                    let pose = (3..300).fold(at, |_, n| feed(&mut t, n, phone(ahead.mul(turn), m), 0.01 * f64::from(n)));
                    assert!(pose.angle_to(turn) < 1e-6, "{m:?} {heading} {name}: {pose:?}");
                    assert!(close(pose.rotate(Y), forward), "{m:?} {heading} {name}");
                }
            }
        }
    }

    #[test]
    fn turning_left_moves_what_was_ahead_to_the_right() {
        let m = Mounting::default();
        let mut t = HeadTracker::new(m);
        feed(&mut t, 1, phone(Quat::IDENTITY, m), 0.0);
        t.recentre();
        let pose = feed(&mut t, 2, phone(Quat::about(Z, deg(90.0)), m), 0.01);
        // the source ahead, as the head hears it
        assert!(close(pose.inverse().rotate(Y), X));
        let (yaw, pitch, roll) = pose.yaw_pitch_roll_deg();
        assert!((yaw - 90.0).abs() < 1e-6 && pitch.abs() < 1e-6 && roll.abs() < 1e-6);
    }

    #[test]
    fn a_wrong_mounting_or_a_slanted_phone_still_turns_the_right_way() {
        for actual in mountings() {
            // the phone also sits a bit askew
            let skew = Quat::about([0.6, 0.0, 0.8], deg(15.0));
            let q = |head: Quat| head.mul(skew).mul(actual.device_to_head());
            for set in mountings() {
                let mut t = HeadTracker::new(set);
                feed(&mut t, 1, q(Quat::IDENTITY), 0.0);
                for n in 2..300 {
                    feed(&mut t, n, q(Quat::about(Z, deg(30.0))), f64::from(n) * 0.01);
                }
                let (yaw, pitch, roll) = t.pose(3.0).yaw_pitch_roll_deg();
                assert!((yaw - 30.0).abs() < 1e-6 && pitch.abs() < 1e-6 && roll.abs() < 1e-6, "{actual:?} {set:?}");
            }
        }
    }

    #[test]
    fn recentring_makes_the_present_pose_straight_ahead() {
        let m = Mounting::new(Facing::Backward, Facing::Up).unwrap();
        let mut t = HeadTracker::new(m);
        assert!(!t.recentre());
        feed(&mut t, 1, phone(Quat::IDENTITY, m), 0.0);
        let turned = Quat::about(Z, deg(70.0));
        feed(&mut t, 2, phone(turned, m), 0.01);
        assert!(t.recentre());
        assert!(feed(&mut t, 3, phone(turned, m), 0.02).angle_to(Quat::IDENTITY) < 1e-6);
        // and looking up from there is looking up, not tilting
        let up = turned.mul(Quat::about(X, deg(30.0)));
        let (yaw, pitch, roll) = feed(&mut t, 4, phone(up, m), 0.03).yaw_pitch_roll_deg();
        assert!(yaw.abs() < 1e-6 && (pitch - 30.0).abs() < 1e-6 && roll.abs() < 1e-6, "{yaw} {pitch} {roll}");
    }

    #[test]
    fn sequence_numbers_wrap_and_old_packets_are_dropped() {
        assert!(newer(2, 1) && !newer(1, 2) && !newer(1, 1));
        assert!(newer(0, u32::MAX) && newer(5, u32::MAX - 5) && !newer(u32::MAX, 0));
        let mut t = HeadTracker::new(Mounting::default());
        assert!(t.reading(u32::MAX - 1, 1.0, 0.0, 0.0, 0.0, 0.0));
        assert!(t.reading(2, 1.0, 0.0, 0.0, 0.0, 0.01));
        assert!(!t.reading(u32::MAX, 1.0, 0.0, 0.0, 0.0, 0.02));
        assert!(!t.reading(3, 0.0, 0.0, 0.0, 0.0, 0.02), "not a rotation");
        assert!(!t.reading(3, f64::NAN, 0.0, 0.0, 0.0, 0.02));
        t.new_session();
        assert!(t.reading(1, 1.0, 0.0, 0.0, 0.0, 0.03));
        t.new_connection();
        assert!(!t.recentre());
    }

    #[test]
    fn without_readings_it_eases_back_and_then_returns_without_a_jump() {
        let m = Mounting::default();
        let mut t = HeadTracker::new(m);
        feed(&mut t, 1, phone(Quat::IDENTITY, m), 0.0);
        let turned = phone(Quat::about(Z, deg(90.0)), m);
        feed(&mut t, 2, turned, 0.01);
        for n in 1..=100 {
            feed(&mut t, 2 + n, turned, 0.01 + 0.01 * f64::from(n));
        }
        let yaw = |q: Quat| q.yaw_pitch_roll_deg().0;
        assert!((yaw(t.pose(1.01)) - 90.0).abs() < 0.1);
        // still held for half a second
        assert!((yaw(t.pose(1.4)) - 90.0).abs() < 0.1);
        let mut now = 1.4;
        let mut last = 90.0;
        while now < 5.0 {
            now += 0.01;
            let y = yaw(t.pose(now));
            assert!(y <= last + 1e-9 && last - y < 5.0, "a smooth way back: {last} {y}");
            last = y;
        }
        assert_eq!(t.pose(now), Quat::IDENTITY);
        // readings again: no jump
        for n in 0..200 {
            now += 0.01;
            let y = yaw(feed(&mut t, 200 + n, turned, now));
            assert!((y - last).abs() < 15.0, "{last} {y}");
            last = y;
        }
        assert!((last - 90.0).abs() < 0.1);
    }

    #[test]
    fn datagrams_are_the_bytes_of_the_spec() {
        let all = [
            (Datagram::Hello { code: *b"012345" }, 14),
            (Datagram::Welcome { session: 7, rate: 100, sensor: 1 }, 16),
            (Datagram::Denied(Denied::Busy), 9),
            (Datagram::Keepalive { session: 0xffff_fffe, nonce: 3 }, 16),
            (Datagram::Echo { session: 1, nonce: u32::MAX }, 16),
            (Datagram::Orientation { session: 1, sequence: 2, time_us: 1 << 40, w: 1.0, x: -0.5, y: 0.25, z: 0.0 }, 40),
            (Datagram::Bye { session: 9 }, 12),
        ];
        for (d, length) in all {
            let bytes = d.encode();
            assert_eq!(bytes.len(), length, "{d:?}");
            assert_eq!(Datagram::decode(&bytes), Some(d));
            assert_eq!(Datagram::decode(&bytes[..length - 1]), None);
            assert_eq!(Datagram::decode(&[bytes.as_slice(), &[0]].concat()), None);
        }
        assert_eq!(
            Datagram::Welcome { session: 0x0102_0304, rate: 100, sensor: 1 }.encode(),
            [0x44, 0x52, 0x48, 0x54, 1, 2, 0, 0, 1, 2, 3, 4, 0, 100, 1, 0]
        );
        let mut other = Datagram::Bye { session: 1 }.encode();
        other[4] = 2;
        assert_eq!(Datagram::decode(&other), None);
        other[4] = 1;
        other[0] = b'X';
        assert_eq!(Datagram::decode(&other), None);
    }
}
