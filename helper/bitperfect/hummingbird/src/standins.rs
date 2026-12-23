//! What the copied Hummingbird files expect from the app around them. This file is ours; the other files under src/ are not.

// the copies keep code that only Hummingbird's app calls
#![allow(dead_code, unused_imports)]

pub mod devices;

pub mod media {
    pub mod pipeline;
    pub mod playback;
}

pub mod util {
    macro_rules! make_unknown_error {
        ($from:ty, $to:ty) => {
            impl From<$from> for $to {
                fn from(value: $from) -> Self {
                    <$to>::Unknown(value.to_string())
                }
            }
        };
    }
    pub(crate) use make_unknown_error;
}

/// Upstream's pop-up messages. The last one is kept, so the player can say why the device was refused.
pub mod toasts {
    use std::sync::Mutex;

    static LAST: Mutex<Option<String>> = Mutex::new(None);

    pub struct Toast(String);

    impl Toast {
        pub fn error(message: impl std::fmt::Display) -> Self {
            Toast(message.to_string())
        }
        pub fn persistent(self) -> Self {
            self
        }
    }

    pub fn emit_toast(toast: Toast) {
        *LAST.lock().unwrap() = Some(toast.0);
    }

    pub fn take_last() -> Option<String> {
        LAST.lock().unwrap().take()
    }
}

/// Upstream's tests count allocations on the audio path.
#[cfg(test)]
pub(crate) mod test_support {
    pub(crate) mod alloc_guard {
        use std::alloc::{GlobalAlloc, Layout, System};
        use std::cell::Cell;

        thread_local! {
            static COUNTING: Cell<bool> = const { Cell::new(false) };
            static ALLOCATIONS: Cell<u64> = const { Cell::new(0) };
        }

        struct CountingAllocator;

        unsafe impl GlobalAlloc for CountingAllocator {
            unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
                if COUNTING.with(Cell::get) {
                    ALLOCATIONS.with(|count| count.set(count.get() + 1));
                }
                unsafe { System.alloc(layout) }
            }
            unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
                unsafe { System.dealloc(ptr, layout) }
            }
        }

        #[global_allocator]
        static ALLOCATOR: CountingAllocator = CountingAllocator;

        pub(crate) fn count_allocations<T>(f: impl FnOnce() -> T) -> (T, u64) {
            ALLOCATIONS.with(|count| count.set(0));
            COUNTING.with(|counting| counting.set(true));
            let result = f();
            COUNTING.with(|counting| counting.set(false));
            (result, ALLOCATIONS.with(Cell::get))
        }
    }
}
