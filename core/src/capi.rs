//! The C ABI (`include/dreepy_core.h`): processing from C++ without copies. A handle is a `Processor`'s shared state.

use std::sync::Arc;

use crate::dsp::Shared;

/// # Safety
/// `handle` must come from `Processor::handle` (or a retain of it) and still be alive.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dreepy_processor_retain(handle: u64) {
    if handle != 0 {
        unsafe { Arc::increment_strong_count(handle as usize as *const Shared) };
    }
}

/// # Safety
/// Only after a matching `dreepy_processor_retain`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dreepy_processor_release(handle: u64) {
    if handle != 0 {
        unsafe { Arc::decrement_strong_count(handle as usize as *const Shared) };
    }
}

/// # Safety
/// `handle` must be alive; `interleaved` must hold `frames` times the processor's channel count floats.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dreepy_processor_process_f32(handle: u64, interleaved: *mut f32, frames: usize) {
    if handle == 0 || interleaved.is_null() || frames == 0 {
        return;
    }
    let shared = unsafe { &*(handle as usize as *const Shared) };
    let Some(len) = frames.checked_mul(shared.channels()) else { return };
    let samples = unsafe { std::slice::from_raw_parts_mut(interleaved, len) };
    let samples = std::cell::Cell::from_mut(samples).as_slice_of_cells();
    shared.process_frames(frames, |i| f64::from(samples[i].get()), |i, v| samples[i].set(v as f32));
}

/// # Safety
/// `handle` must be alive.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dreepy_processor_reset(handle: u64) {
    if handle != 0 {
        unsafe { &*(handle as usize as *const Shared) }.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn processes_in_place_and_outlives_its_maker() {
        let shared = Shared::new(48000, 2);
        shared.set_lab(Some(crate::types::LabStage { gain_db: -6.020599913279624, filters: vec![] }), 0.0);
        let handle = Arc::as_ptr(&shared) as usize as u64;
        unsafe { dreepy_processor_retain(handle) };
        drop(shared);
        let mut pcm = [1.0f32; 8];
        unsafe { dreepy_processor_process_f32(handle, pcm.as_mut_ptr(), 4) };
        assert!(pcm.iter().all(|v| (v - 0.5).abs() < 1e-6), "{pcm:?}");
        unsafe {
            dreepy_processor_reset(handle);
            dreepy_processor_release(handle);
            dreepy_processor_process_f32(0, pcm.as_mut_ptr(), 4);
        }
    }
}
