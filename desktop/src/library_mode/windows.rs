//! The form and bus Windows states for an output: the opened one, and the default one when none was chosen (shared output
//! may follow it).

use windows::{
    Win32::{
        Devices::{FunctionDiscovery::PKEY_Device_EnumeratorName, FunctionDiscovery::PKEY_Device_FriendlyName},
        Media::Audio::{
            IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, PKEY_AudioEndpoint_FormFactor, eConsole, eRender,
        },
        System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, STGM_READ},
    },
    core::HSTRING,
};

use super::{Opened, Output};

fn describe(device: &IMMDevice) -> windows::core::Result<Output> {
    // SAFETY: plain reads of a property store that lives through them
    unsafe {
        let store = device.OpenPropertyStore(STGM_READ)?;
        let text = |key| store.GetValue(key).map(|v| v.to_string()).unwrap_or_default();
        let form = store.GetValue(&PKEY_AudioEndpoint_FormFactor).ok().and_then(|v| u32::try_from(&v).ok());
        let form = match form {
            Some(1) => "speaker",
            Some(2) => "lineout",
            Some(3) => "headphone",
            Some(5) => "headset",
            Some(6) => "handset",
            Some(8) => "spdif",
            Some(9) => "tv",
            _ => "",
        };
        let bus = text(&PKEY_Device_EnumeratorName).to_uppercase();
        let bus = if bus.starts_with("BTH") {
            "bluetooth".to_owned()
        } else if bus == "USB" {
            "usb".to_owned()
        } else {
            bus
        };
        Ok(Output { name: text(&PKEY_Device_FriendlyName), form: form.to_owned(), bus, port: String::new() })
    }
}

fn look(opened: &Opened) -> windows::core::Result<Vec<Output>> {
    // SAFETY: COM is set up on this thread first; an error from it (already set up another way) does no harm
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        // the player's id may carry its backend's name in front of the endpoint id
        let id = opened.uid.find('{').map_or(opened.uid.as_str(), |at| &opened.uid[at..]);
        let mut outputs = vec![describe(&all.GetDevice(&HSTRING::from(id))?)?];
        if !opened.chosen {
            outputs.push(describe(&all.GetDefaultAudioEndpoint(eRender, eConsole)?)?);
        }
        Ok(outputs)
    }
}

pub fn outputs(opened: &Opened) -> Vec<Output> {
    look(opened).unwrap_or_default()
}
