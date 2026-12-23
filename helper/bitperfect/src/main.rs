//! dreepy-output, started by the Dreepy helper. One command per line of JSON on stdin, one message per line on stdout.
//! It ends when stdin closes, so it never outlives the helper (and never keeps the device).

mod decode;
mod fake;
mod live;
#[cfg(test)]
mod live_tests;
mod player;
mod status;
#[cfg(test)]
mod tests;

use std::{
    io::{BufRead, Write},
    path::PathBuf,
    sync::mpsc::{self, RecvTimeoutError},
    thread,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};

use player::{Player, State};

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "lowercase")]
enum Command {
    Load {
        load: String,
        path: PathBuf,
        #[serde(default)]
        start: f64,
        #[serde(default)]
        play: bool,
        #[serde(default)]
        device: Option<String>,
    },
    Play,
    Pause,
    Seek {
        to: f64,
    },
    Stop,
    /// Direct to DAC: live sound from the page in place of a song.
    LiveOpen {
        load: String,
        rate: u32,
        #[serde(default)]
        device: Option<String>,
    },
    Pcm {
        d: String,
    },
    LivePlay,
    LiveIdle {
        #[serde(default)]
        drain: bool,
    },
    LiveFlush,
    /// The system volume as a gain on the live sound, for one opening of the device.
    LiveGain {
        open: u32,
        db: f64,
        mute: bool,
    },
    Devices,
    Status,
    Quit,
}

fn send(message: &impl Serialize) {
    let Ok(line) = serde_json::to_string(message) else { return };
    let mut out = std::io::stdout().lock();
    // a closed pipe means the helper is gone
    if writeln!(out, "{line}").and_then(|()| out.flush()).is_err() {
        std::process::exit(0);
    }
}

fn main() {
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "warn".into()))
        .init();

    if std::env::args().any(|a| a == "--version") {
        println!("dreepy-output, Hummingbird output code {}", env!("CARGO_PKG_VERSION"));
        return;
    }

    let mut player = match Player::new() {
        Ok(player) => player,
        Err(message) => {
            send(&serde_json::json!({ "type": "unsupported", "message": message }));
            return;
        }
    };

    let (commands, inbox) = mpsc::channel();
    thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            match serde_json::from_str::<Command>(line.trim_start_matches('\u{feff}')) {
                Ok(command) => {
                    if commands.send(command).is_err() {
                        break;
                    }
                }
                Err(e) => eprintln!("bad command: {e}"),
            }
        }
    });

    let mut last = String::new();
    let mut said_at = Instant::now();
    'main: loop {
        let mut asked = false;
        let mut next = match inbox.recv_timeout(player.wait()) {
            Ok(command) => Some(command),
            Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => None,
        };
        // everything that waits, before the device is fed again
        while let Some(command) = next {
            match command {
                Command::Load { load, path, start, play, device } => player.load(load, &path, start, play, device),
                Command::Play => player.play(),
                Command::Pause => player.pause(),
                Command::Seek { to } => {
                    player.seek(to);
                    asked = true;
                }
                Command::Stop => player.stop(),
                Command::LiveOpen { load, rate, device } => {
                    player.live_open(load, rate, device);
                    asked = true;
                }
                Command::Pcm { d } => match live::decode_pcm(&d) {
                    Some(samples) => player.live_pcm(&samples),
                    None => eprintln!("bad samples"),
                },
                Command::LivePlay => player.live_play(),
                Command::LiveIdle { drain } => player.live_idle(drain),
                Command::LiveFlush => player.live_flush(),
                Command::LiveGain { open, db, mute } => player.live_gain(open, db, mute),
                Command::Devices => send(&serde_json::json!({ "type": "devices", "devices": player.devices() })),
                Command::Status => asked = true,
                Command::Quit => break 'main,
            }
            next = inbox.try_recv().ok();
        }
        player.step();

        // say it when something changed, and the position five times a second while playing
        let status = player.status();
        let key = format!("{:?} {:?} {:?} {:?} {} {} {}", status.load, status.state, status.bit_perfect, status.reason, status.error.as_ref().map_or("", |e| e.code), status.open, status.gain_wanted);
        let due = status.state == State::Playing && said_at.elapsed() >= Duration::from_millis(200);
        if asked || due || key != last {
            last = key;
            said_at = Instant::now();
            send(&status);
        }
    }
    player.stop();
}
