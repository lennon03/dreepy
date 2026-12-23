// From github.com/AnnChongS/BitPerfect-Android-DAC, bitperfect-usb-bridge, commit 8f4eedd (include/native_log.h). MIT, (c) 2026
// BitPerfect Audio Contributors (THIRD_PARTY.md). Cut down to logcat.
#pragma once

#ifdef __ANDROID__
#include <android/log.h>
#define BP_LOG(prio, ...) __android_log_print(prio, "DreepyUsb", __VA_ARGS__)
#else
#include <cstdio>
#define BP_LOG(prio, ...) (printf(__VA_ARGS__), printf("\n"))
#define ANDROID_LOG_DEBUG 3
#define ANDROID_LOG_INFO 4
#define ANDROID_LOG_WARN 5
#define ANDROID_LOG_ERROR 6
#endif

#define BP_LOGD(...) BP_LOG(ANDROID_LOG_DEBUG, __VA_ARGS__)
#define BP_LOGI(...) BP_LOG(ANDROID_LOG_INFO, __VA_ARGS__)
#define BP_LOGW(...) BP_LOG(ANDROID_LOG_WARN, __VA_ARGS__)
#define BP_LOGE(...) BP_LOG(ANDROID_LOG_ERROR, __VA_ARGS__)
