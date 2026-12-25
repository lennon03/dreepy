//! Library mode, for a shared room: music never comes out of a loudspeaker, only headphones over Bluetooth, a wire or USB
//! (the phone app's `playback/LibraryMode.kt`). Here it is a ban on output devices.
//!
//! Nothing reaches a device until the one it goes to is known to be private: the player's engine asks before it moves audio
//! (`may_play`, which also silences the output callback), a watcher looks again when the computer's outputs change, and
//! the player pauses and says which output was refused. What cannot be told is refused.


#[cfg_attr(test, allow(dead_code))]
mod platform;

#[cfg(test)]
pub(crate) use platform::{parse_mac, parse_pipewire};

/// What the computer says of one place the sound can go.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Output {
    pub name: String,
    /// `headphone`, `headset`, `speaker`, `tv`... as the system states it; empty when it does not.
    pub form: String,
    /// `bluetooth`, `usb`, or anything else.
    pub bus: String,
    /// The socket in use, e.g. `analog-output-headphones`; empty when there is no choice.
    pub port: String,
}

/// Why `output` may not be used; `None` for headphones.
pub fn refusal(output: &Output) -> Option<&'static str> {
    let [name, form, bus, port] = [&output.name, &output.form, &output.bus, &output.port].map(|s| s.to_lowercase());
    let worn = |s: &str| s.contains("headphone") || s.contains("headset");
    let loud = |s: &str| ["speaker", "soundbar", "sound bar", "homepod"].iter().any(|w| s.contains(w));
    if (worn(&form) || form == "hearing-aid") && !loud(&port) {
        return None;
    }
    if worn(&port) {
        return None;
    }
    if loud(&port) || loud(&form) || port.contains("hdmi") {
        return Some("it is a loudspeaker");
    }
    // a stated kind that is not headphones; "internal" only says where the sound card is
    let stated = !form.is_empty() && form != "internal";
    if !stated && (bus == "usb" || bus == "bluetooth") && !loud(&name) {
        return None;
    }
    Some("it is not known to be headphones")
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Verdict {
    /// The output in question, for the page and the notice.
    pub name: String,
    /// Why it is refused; `None` when everything the sound goes to is headphones.
    pub why: Option<&'static str>,
}

/// Everything the sound goes to must be private, and there must be something.
pub fn judge(outputs: &[Output], opened: &str) -> Verdict {
    for output in outputs {
        if let Some(why) = refusal(output) {
            return Verdict { name: output.name.clone(), why: Some(why) };
        }
    }
    match outputs.first() {
        Some(first) => Verdict { name: first.name.clone(), why: None },
        None => Verdict { name: opened.to_owned(), why: Some("the computer does not say what it is") },
    }
}

/// The output the player opened.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Opened {
    pub uid: String,
    pub name: String,
    /// Chosen by the user, not whatever is the computer's default.
    pub chosen: bool,
}

#[derive(Default)]
struct State {
    on: bool,
    device: Option<Opened>,
    verdict: Option<Verdict>,
}

impl State {
    fn allowed(&self) -> bool {
        !self.on || self.verdict.as_ref().is_some_and(|v| v.why.is_none())
    }
}

// The player is one; tests play on their own threads, side by side.
#[cfg(not(test))]
mod store {
    use super::*;
    use std::sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    };

    static STATE: Mutex<State> = Mutex::new(State { on: false, device: None, verdict: None });
    /// What the audio callback reads: it may not wait.
    static ALLOWED: AtomicBool = AtomicBool::new(true);

    pub fn with<R>(f: impl FnOnce(&mut State) -> R) -> R {
        let mut state = STATE.lock().unwrap_or_else(|e| e.into_inner());
        let r = f(&mut state);
        ALLOWED.store(state.allowed(), Ordering::SeqCst);
        r
    }

    pub fn allowed() -> bool {
        ALLOWED.load(Ordering::Relaxed)
    }

    pub fn outputs(device: &Opened) -> Vec<Output> {
        platform::outputs(device)
    }
}

#[cfg(test)]
mod store {
    use super::*;
    use std::cell::RefCell;

    thread_local! {
        static STATE: RefCell<State> = RefCell::default();
        /// The computer's outputs, made up by the test.
        pub static FAKE: RefCell<Vec<Output>> = RefCell::default();
    }

    pub fn with<R>(f: impl FnOnce(&mut State) -> R) -> R {
        STATE.with(|s| f(&mut s.borrow_mut()))
    }

    pub fn allowed() -> bool {
        STATE.with(|s| s.borrow().allowed())
    }

    pub fn outputs(_: &Opened) -> Vec<Output> {
        FAKE.with(|f| f.borrow().clone())
    }
}

#[cfg(test)]
pub fn set_fake_outputs(outputs: Vec<Output>) {
    store::FAKE.with(|f| *f.borrow_mut() = outputs);
}

pub fn set(on: bool) {
    let changed = store::with(|s| {
        let changed = s.on != on;
        s.on = on;
        if changed {
            s.verdict = None;
        }
        changed
    });
    if on && changed {
        check();
        #[cfg(not(test))]
        platform::watch();
    }
}

pub fn on() -> bool {
    store::with(|s| s.on)
}

/// The player opened an output: looked at before anything goes to it.
pub fn opened(device: Opened) {
    store::with(|s| {
        if s.device.as_ref() != Some(&device) {
            s.verdict = None;
        }
        s.device = Some(device);
    });
    check();
}

/// Looks at the computer's outputs again.
pub fn check() {
    let Some(device) = store::with(|s| s.on.then(|| s.device.clone()).flatten()) else {
        return;
    };
    let verdict = judge(&store::outputs(&device), &device.name);
    store::with(|s| {
        // another output was opened meanwhile: its own look counts
        if s.device.as_ref() == Some(&device) {
            s.verdict = Some(verdict);
        }
    });
}

/// May audio be moved to the output now? Cheap, safe on the audio thread.
pub fn may_play() -> bool {
    store::allowed()
}

/// The refused output and why, when one has been looked at and may not be used.
pub fn refused() -> Option<(String, &'static str)> {
    store::with(|s| {
        let v = s.on.then_some(s.verdict.as_ref()).flatten()?;
        v.why.map(|why| (v.name.clone(), why))
    })
}

/// The output that is in use and allowed.
pub fn playing_to() -> Option<String> {
    store::with(|s| s.on.then_some(s.verdict.as_ref()).flatten().filter(|v| v.why.is_none()).map(|v| v.name.clone()))
}
