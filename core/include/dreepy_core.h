/* The C ABI of dreepy-core: processing from C++ (the Android USB DAC driver) without copies.
 * A handle comes from Processor.handle() in Kotlin (UniFFI). Settings are applied from Kotlin; only processing is here.
 * Link against libdreepy_core.so. */
#ifndef DREEPY_CORE_H
#define DREEPY_CORE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Keeps the processor alive beyond the Kotlin object. Every retain needs one release. Call retain while the Kotlin
 * object is still alive. */
void dreepy_processor_retain(uint64_t handle);
void dreepy_processor_release(uint64_t handle);

/* Processes `frames` frames of interleaved float samples in place, with the channel count the processor was made with.
 * One thread at a time. Never blocks on the thread that changes settings. */
void dreepy_processor_process_f32(uint64_t handle, float *interleaved, size_t frames);

/* Clears filter and convolution state (seek). Call from the processing thread. */
void dreepy_processor_reset(uint64_t handle);

#ifdef __cplusplus
}
#endif

#endif
