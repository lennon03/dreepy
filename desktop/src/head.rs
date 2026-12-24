//! Head tracking with the phone, the player's side: the UDP client of `docs/next/SYNC_AND_HEAD.md`, the head's pose for the
//! Atmos decoder, and how little audio is queued ahead while it runs. The math and the datagrams are `dreepy_core::head`.

use std::{
    io::ErrorKind,
    net::{SocketAddr, UdpSocket},
    sync::{
        LazyLock, Mutex, MutexGuard,
        atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering},
    },
    time::{Duration, Instant},
};

use dreepy_core::head::{Datagram, Denied, HeadTracker, Mounting, PORT, Quat};
use dreepy_sync::client::parse_address;
use tracing::warn;

use super::state;

const HELLO_EVERY: Duration = Duration::from_millis(500);
const GIVE_UP: Duration = Duration::from_secs(5);
const KEEPALIVE_EVERY: Duration = Duration::from_secs(1);
/// Silent for this long, the computer says hello again: the phone may have forgotten it.
const SILENT: Duration = Duration::from_millis(1500);
/// How long a head that is no longer followed takes to come back before the plain render returns.
const WIND_DOWN: Duration = Duration::from_millis(1800);
/// The sensor's period, as the phone is asked to use it.
pub const SENSOR_MS: f64 = 10.0;
/// Audio queued in the device's own buffer while tracking.
const DEVICE_RING_MS: u32 = 40;
/// The buffer of the output device itself (upstream asks for 20 ms), which this program cannot see into.
const DEVICE_BUFFER_MS: f64 = 20.0;
/// OpenJOC crossfades new filters in over this.
const CROSSFADE_MS: f64 = 5.0;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Status {
    /// Not connected; why the last connection ended.
    Off(Option<String>),
    Connecting,
    Connected,
    /// Connected, but nothing has come for a while.
    Waiting,
}

struct Link {
    status: Status,
    tracker: HeadTracker,
    rtt_ms: Option<f64>,
    /// Counts connections, so that an old thread ends.
    connection: usize,
}

static LINK: LazyLock<Mutex<Link>> = LazyLock::new(|| {
    Mutex::new(Link {
        status: Status::Off(None),
        tracker: HeadTracker::default(),
        rtt_ms: None,
        connection: 0,
    })
});
static EPOCH: LazyLock<Instant> = LazyLock::new(Instant::now);

/// Atmos songs are decoded with a listener that turns.
static TRACKING: AtomicBool = AtomicBool::new(false);
/// The song that plays is a binaural Atmos render, so the queues are kept short while tracking.
static HEADPHONE_SONG: AtomicBool = AtomicBool::new(false);
static RATE: AtomicU32 = AtomicU32::new(48_000);
/// Frames queued between the decoder and the device, as last seen.
static QUEUED: AtomicUsize = AtomicUsize::new(0);

fn link() -> MutexGuard<'static, Link> {
    LINK.lock().unwrap_or_else(|e| e.into_inner())
}

fn now() -> f64 {
    EPOCH.elapsed().as_secs_f64()
}

pub fn status() -> Status {
    link().status.clone()
}

/// Where the head is.
pub fn pose() -> Quat {
    link().tracker.pose(now())
}

pub fn tracking() -> bool {
    TRACKING.load(Ordering::Acquire)
}

pub fn set_mounting(mounting: Mounting) {
    link().tracker.set_mounting(mounting);
}

/// "I'm facing straight ahead".
pub fn recentre() -> bool {
    link().tracker.recentre()
}

pub fn set_headphone_song(on: bool) {
    HEADPHONE_SONG.store(on, Ordering::Release);
}

pub fn set_rate(rate: u32) {
    RATE.store(rate, Ordering::Release);
}

fn short_queues() -> bool {
    TRACKING.load(Ordering::Relaxed) && HEADPHONE_SONG.load(Ordering::Relaxed)
}

/// Upstream's engine asks before it decodes more: true when `queued` frames already wait for the device.
pub fn hold_decode(queued: usize) -> bool {
    short_queues() && queued >= dreepy_core::atmos::PULL_FRAMES
}

/// Upstream's engine asks before it moves `waiting` frames to the device, whose own queue holds `in_device`.
pub fn hold_device(in_device: usize, waiting: usize) -> bool {
    if !short_queues() {
        return false;
    }
    QUEUED.store(in_device + waiting, Ordering::Relaxed);
    in_device >= (RATE.load(Ordering::Relaxed) * DEVICE_RING_MS / 1000) as usize
}

/// The delay from a movement of the head to the sound that follows it, in parts (ms).
#[derive(Debug, Clone, Copy)]
pub struct Latency {
    pub round_trip: f64,
    pub sensor: f64,
    /// Queued audio as seen, plus the device's buffer and the crossfade.
    pub audio: f64,
    /// True when `audio` was measured while a song was playing.
    pub measured: bool,
}

impl Latency {
    pub fn total(&self) -> f64 {
        self.round_trip + self.sensor + self.audio
    }
}

pub fn latency() -> Option<Latency> {
    let round_trip = link().rtt_ms?;
    let measured = short_queues() && QUEUED.load(Ordering::Relaxed) > 0;
    let queued = if measured {
        QUEUED.load(Ordering::Relaxed) as f64 * 1000.0 / f64::from(RATE.load(Ordering::Relaxed))
    } else {
        f64::from(DEVICE_RING_MS)
    };
    Some(Latency {
        round_trip,
        sensor: SENSOR_MS,
        audio: queued + DEVICE_BUFFER_MS + CROSSFADE_MS,
        measured,
    })
}

/// "192.168.1.20" or with a port, as the phone shows it.
pub fn phone_address(text: &str) -> Option<SocketAddr> {
    let mut address = parse_address(text)?;
    if !text.trim().trim_end_matches('/').contains(':') {
        address.set_port(PORT);
    }
    Some(address)
}

/// Ends connection `connection`, unless another has replaced it already.
fn end(connection: usize, why: Option<String>) {
    let mut l = link();
    if l.connection != connection {
        return;
    }
    close(&mut l, why);
}

fn close(l: &mut Link, why: Option<String>) {
    l.connection += 1;
    l.status = Status::Off(why);
    l.rtt_ms = None;
    // no more readings: the head eases back
    l.tracker.new_session();
    // then the plain render returns, unless another connection has begun
    let ended = l.connection;
    std::thread::spawn(move || {
        std::thread::sleep(WIND_DOWN);
        let same = link().connection == ended;
        if same && TRACKING.swap(false, Ordering::AcqRel) {
            state::spatial_changed();
        }
    });
}

pub fn disconnect() {
    close(&mut link(), None);
}

/// Connects to the phone's head tracker. What is wrong shows in [`status`].
pub fn connect(address: &str, code: &str) {
    let problem = |why: &str| link().status = Status::Off(Some(why.into()));
    let Some(address) = phone_address(address) else {
        return problem("That is not an address of your network. It looks like 192.168.1.20.");
    };
    let code = code.trim().as_bytes();
    let Ok(code) = <[u8; 6]>::try_from(code) else {
        return problem("Type the 6-digit code the phone shows.");
    };
    if !code.iter().all(u8::is_ascii_digit) {
        return problem("Type the 6-digit code the phone shows.");
    }
    let socket = UdpSocket::bind(("0.0.0.0", 0))
        .and_then(|s| {
            s.connect(address)?;
            s.set_read_timeout(Some(Duration::from_millis(20)))?;
            Ok(s)
        });
    let socket = match socket {
        Ok(s) => s,
        Err(e) => return problem(&format!("Could not open a connection: {e}")),
    };
    let connection = {
        let mut l = link();
        l.connection += 1;
        l.status = Status::Connecting;
        l.rtt_ms = None;
        l.tracker.new_connection();
        l.connection
    };
    let spawned = std::thread::Builder::new()
        .name("dreepy-head".into())
        .spawn(move || run(&socket, code, connection));
    if let Err(e) = spawned {
        warn!("Dreepy's head tracking: {e}");
        problem("Could not start.");
    }
}

/// One connection: hellos, keepalives and what the phone sends, until it ends or another replaces it.
fn run(socket: &UdpSocket, code: [u8; 6], connection: usize) {
    let send = |d: Datagram| {
        // a lost datagram is sent again; a refused one (no listener yet) shows as silence
        let _ = socket.send(&d.encode());
    };
    let begun = Instant::now();
    let mut session = None;
    let (mut heard, mut hello_at, mut alive_at) = (Instant::now(), None::<Instant>, Instant::now());
    let mut reading_at = Instant::now();
    let mut nonce = 0u32;
    let mut sent: [(u32, Instant); 8] = [(0, begun); 8];
    let mut buffer = [0u8; 64];
    loop {
        if link().connection != connection {
            if let Some(session) = session {
                send(Datagram::Bye { session });
            }
            return;
        }
        let silent = session.is_none() || heard.elapsed() > SILENT;
        if silent && hello_at.is_none_or(|at| at.elapsed() >= HELLO_EVERY) {
            if session.is_none() && begun.elapsed() >= GIVE_UP {
                return end(
                    connection,
                    Some("The phone did not answer. Is its head tracker screen open, on the same network?".into()),
                );
            }
            send(Datagram::Hello { code });
            hello_at = Some(Instant::now());
        }
        if let Some(session) = session {
            if alive_at.elapsed() >= KEEPALIVE_EVERY {
                nonce += 1;
                sent[nonce as usize % sent.len()] = (nonce, Instant::now());
                send(Datagram::Keepalive { session, nonce });
                alive_at = Instant::now();
            }
            let status = if reading_at.elapsed() > SILENT { Status::Waiting } else { Status::Connected };
            let mut l = link();
            if l.connection == connection {
                l.status = status;
            }
        }
        let length = match socket.recv(&mut buffer) {
            Ok(n) => n,
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => continue,
            // ICMP "nothing there" after a send: the same as silence
            Err(_) => {
                std::thread::sleep(Duration::from_millis(20));
                continue;
            }
        };
        match Datagram::decode(&buffer[..length]) {
            Some(Datagram::Welcome { session: new, .. }) => {
                heard = Instant::now();
                if session != Some(new) {
                    session = Some(new);
                    reading_at = Instant::now();
                    // a keepalive at once, for the round trip
                    alive_at = Instant::now() - KEEPALIVE_EVERY;
                    link().tracker.new_session();
                    if !TRACKING.swap(true, Ordering::AcqRel) {
                        state::spatial_changed();
                    }
                }
            }
            Some(Datagram::Denied(why)) => {
                // to a repeated hello of a live session the phone only says no once its code changed
                return end(
                    connection,
                    Some(
                        match why {
                            Denied::WrongCode => "The code is not the one the phone shows.",
                            Denied::LockedOut => "Too many wrong codes. Wait half a minute, then use the phone's new code.",
                            Denied::Busy => "Another computer is connected to the phone.",
                        }
                        .into(),
                    ),
                );
            }
            Some(Datagram::Echo { session: s, nonce: n }) if Some(s) == session => {
                heard = Instant::now();
                let (was, at) = sent[n as usize % sent.len()];
                if was == n {
                    let ms = at.elapsed().as_secs_f64() * 1000.0;
                    let mut l = link();
                    l.rtt_ms = Some(l.rtt_ms.map_or(ms, |old| old * 0.8 + ms * 0.2));
                }
            }
            Some(Datagram::Orientation { session: s, sequence, w, x, y, z, .. }) if Some(s) == session => {
                (heard, reading_at) = (Instant::now(), Instant::now());
                let at = now();
                link()
                    .tracker
                    .reading(sequence, w.into(), x.into(), y.into(), z.into(), at);
            }
            Some(Datagram::Bye { session: s }) if Some(s) == session => {
                return end(connection, Some("The phone closed its head tracker.".into()));
            }
            _ => {}
        }
    }
}
