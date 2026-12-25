//! Asking each system where the sound goes. The reading of the answers is pure and tested; the asking is not.

use serde_json::Value;

use super::{Opened, Output};

/// `pw-dump` of PipeWire: the sinks our streams (`pid`) are linked to; before there is a link, the chosen or default sink.
pub fn parse_pipewire(dump: &Value, pid: u32, device: &Opened) -> Vec<Output> {
    let objects: &[Value] = dump.as_array().map(Vec::as_slice).unwrap_or_default();
    let kind = |o: &Value, k: &str| o["type"].as_str().is_some_and(|t| t.ends_with(k));
    let prop = |o: &Value, name: &str| match &o["info"]["props"][name] {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        _ => String::new(),
    };
    let id = |o: &Value| o["id"].as_u64().unwrap_or(u64::MAX).to_string();
    let find = |k: &str, wanted: &str| objects.iter().find(|o| kind(o, k) && id(o) == wanted);
    let pid = pid.to_string();

    let ours: Vec<String> = objects
        .iter()
        .filter(|o| kind(o, "Node") && prop(o, "media.class") == "Stream/Output/Audio")
        .filter(|o| {
            prop(o, "application.process.id") == pid
                || find("Client", &prop(o, "client.id"))
                    .is_some_and(|c| prop(c, "pipewire.sec.pid") == pid || prop(c, "application.process.id") == pid)
        })
        .map(id)
        .collect();
    let linked: Vec<String> = objects
        .iter()
        .filter(|o| kind(o, "Link"))
        .filter(|o| ours.contains(&o["info"]["output-node-id"].to_string()))
        .map(|o| o["info"]["input-node-id"].to_string())
        .collect();

    let sinks: Vec<&Value> = objects.iter().filter(|o| kind(o, "Node") && prop(o, "media.class").starts_with("Audio/")).collect();
    let mut targets: Vec<&Value> = sinks.iter().copied().filter(|o| linked.contains(&id(o))).collect();
    // a link to something that is no sink (another program's input) is unknown, so nothing is allowed
    if linked.iter().any(|l| !targets.iter().any(|t| id(t) == *l)) {
        return Vec::new();
    }
    if targets.is_empty() {
        let chosen = device.chosen.then(|| {
            sinks.iter().copied().find(|o| {
                let name = prop(o, "node.name");
                !name.is_empty() && (device.uid == name || device.uid.ends_with(&format!(":{name}")))
            })
        });
        let default = || {
            let name = objects
                .iter()
                .filter(|o| kind(o, "Metadata") && o["props"]["metadata.name"] == "default")
                .flat_map(|o| o["metadata"].as_array().map(Vec::as_slice).unwrap_or_default())
                .find(|m| m["key"] == "default.audio.sink")
                .and_then(|m| m["value"]["name"].as_str())?;
            sinks.iter().copied().find(|o| prop(o, "node.name") == name)
        };
        targets.extend(chosen.flatten().or_else(default));
    }

    targets
        .into_iter()
        .map(|node| {
            let card = find("Device", &prop(node, "device.id"));
            let both = |name: &str| {
                let own = prop(node, name);
                if own.is_empty() { card.map(|c| prop(c, name)).unwrap_or_default() } else { own }
            };
            let part = prop(node, "card.profile.device");
            let port = card
                .and_then(|c| c["info"]["params"]["Route"].as_array())
                .and_then(|routes| routes.iter().find(|r| r["direction"] == "Output" && r["device"].to_string() == part))
                .and_then(|r| r["name"].as_str())
                .unwrap_or_default()
                .to_owned();
            let api = both("device.api");
            let name = [prop(node, "node.description"), prop(node, "node.name")].into_iter().find(|s| !s.is_empty());
            Output {
                name: name.unwrap_or_default(),
                form: both("device.form-factor"),
                bus: if api == "bluez5" { "bluetooth".into() } else { both("device.bus") },
                port,
            }
        })
        .collect()
}

/// `system_profiler -json SPAudioDataType` of macOS: the chosen output, else the default one.
pub fn parse_mac(report: &Value, device: &Opened) -> Vec<Output> {
    let items: Vec<&Value> = report["SPAudioDataType"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|group| group["_items"].as_array().into_iter().flatten())
        .collect();
    let chosen = device.chosen.then(|| items.iter().find(|i| i["_name"].as_str() == Some(&device.name))).flatten();
    let default = || items.iter().find(|i| i["coreaudio_default_audio_output_device"] == "spaudio_yes");
    chosen
        .or_else(default)
        .into_iter()
        .map(|item| {
            let text = |k: &str| item[k].as_str().unwrap_or_default().to_owned();
            let name = text("_name");
            let said = format!("{name} {}", text("coreaudio_output_source")).to_lowercase();
            let port = ["headphone", "speaker"].into_iter().find(|w| said.contains(w)).unwrap_or_default();
            Output {
                name,
                form: String::new(),
                bus: text("coreaudio_device_transport").trim_start_matches("coreaudio_device_type_").to_owned(),
                port: port.to_owned(),
            }
        })
        .collect()
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn json_of(program: &str, args: &[&str]) -> Option<Value> {
    let out = std::process::Command::new(program).args(args).output().ok()?;
    out.status.success().then(|| serde_json::from_slice(&out.stdout).ok()).flatten()
}

/// Exclusive mode on an ALSA card: PipeWire lets go of it, so only a USB card can be told apart. The built-in socket is
/// refused, as the driver may move it to the speakers.
#[cfg(target_os = "linux")]
pub fn alsa_output(device: &Opened) -> Option<Output> {
    let card = device.uid.split("hw:CARD=").nth(1)?.split(',').next()?;
    let usb = std::path::Path::new("/proc/asound").join(card).join("usbid").exists();
    Some(Output { name: device.name.clone(), bus: if usb { "usb" } else { "" }.into(), ..Output::default() })
}

#[cfg(target_os = "linux")]
pub fn outputs(device: &Opened) -> Vec<Output> {
    if let Some(card) = alsa_output(device) {
        return vec![card];
    }
    json_of("pw-dump", &["--no-colors"])
        .map(|dump| parse_pipewire(&dump, std::process::id(), device))
        .unwrap_or_default()
}

#[cfg(target_os = "macos")]
pub fn outputs(device: &Opened) -> Vec<Output> {
    json_of("system_profiler", &["-json", "SPAudioDataType"])
        .map(|report| parse_mac(&report, device))
        .unwrap_or_default()
}

#[cfg(target_os = "windows")]
#[path = "windows.rs"]
mod windows_outputs;
#[cfg(target_os = "windows")]
pub use windows_outputs::outputs;

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
pub fn outputs(_: &Opened) -> Vec<Output> {
    Vec::new()
}

/// Looks again as the outputs change, for as long as Library mode is on.
pub fn watch() {
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        mpsc,
    };
    use std::time::Duration;

    static RUNNING: AtomicBool = AtomicBool::new(false);
    if RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| {
        let (tell, told) = mpsc::channel::<()>();
        // PipeWire says at once that something changed; elsewhere the look is only repeated
        #[cfg(target_os = "linux")]
        let mut monitor = std::process::Command::new("pw-dump")
            .args(["--monitor", "--no-colors"])
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null())
            .spawn()
            .ok();
        #[cfg(target_os = "linux")]
        if let Some(out) = monitor.as_mut().and_then(|m| m.stdout.take()) {
            let tell = tell.clone();
            std::thread::spawn(move || {
                use std::io::Read;
                let (mut out, mut buf) = (out, [0u8; 65536]);
                while out.read(&mut buf).is_ok_and(|n| n > 0) && tell.send(()).is_ok() {}
            });
        }
        let every = Duration::from_millis(if cfg!(target_os = "windows") { 250 } else { 1000 });
        while super::on() {
            if told.recv_timeout(every).is_ok() {
                std::thread::sleep(Duration::from_millis(10));
                while told.try_recv().is_ok() {}
            }
            super::check();
        }
        drop(tell);
        #[cfg(target_os = "linux")]
        if let Some(mut m) = monitor {
            let _ = m.kill();
            let _ = m.wait();
        }
        RUNNING.store(false, Ordering::SeqCst);
        // switched on again while this one was ending
        if super::on() {
            watch();
        }
    });
}
