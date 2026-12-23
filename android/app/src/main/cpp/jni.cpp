// app.dreepy.player.usb.Engine's native half: one DAC at a time, over engine/usb_dac_engine.
#include "usb_dac_engine.h"

#include <jni.h>
#include <string>
#include <vector>

namespace {
bitperfect::UsbDacEngine& engine() {
    static bitperfect::UsbDacEngine instance;
    return instance;
}
jstring text(JNIEnv* env, bool ok, const std::string& error) { return ok ? nullptr : env->NewStringUTF(error.c_str()); }
}

#define ENGINE(type, name, ...) extern "C" JNIEXPORT type JNICALL Java_app_dreepy_player_usb_Engine_##name(JNIEnv* env, jclass, ##__VA_ARGS__)

ENGINE(jstring, nativeOpen, jint fd, jint vid, jint pid, jstring name, jboolean qualcomm) {
    const char* chars = env->GetStringUTFChars(name, nullptr);
    const std::string product = chars ? chars : "";
    if (chars) env->ReleaseStringUTFChars(name, chars);
    std::string error;
    return text(env, engine().open(fd, static_cast<uint16_t>(vid), static_cast<uint16_t>(pid), product, qualcomm, error), error);
}

ENGINE(void, nativeClose) { (void)env; engine().close(); }

ENGINE(jintArray, nativeFormats) {
    std::vector<jint> flat;
    for (const auto& f : engine().formats()) {
        flat.push_back(static_cast<jint>(f.first));
        flat.push_back(f.second);
    }
    jintArray out = env->NewIntArray(static_cast<jsize>(flat.size()));
    if (out) env->SetIntArrayRegion(out, 0, static_cast<jsize>(flat.size()), flat.data());
    return out;
}

ENGINE(jintArray, nativeVolumeRange) {
    int min = 0, max = 0, res = 0;
    if (!engine().volumeRange(min, max, res)) return nullptr;
    const jint values[3] = {min, max, res};
    jintArray out = env->NewIntArray(3);
    if (out) env->SetIntArrayRegion(out, 0, 3, values);
    return out;
}

ENGINE(jboolean, nativeSetVolume, jint q88) {
    (void)env;
    std::string error;
    return engine().setVolume(q88, error);
}

ENGINE(jstring, nativeConfigure, jint rate, jint bits) {
    std::string error;
    return text(env, engine().configure(static_cast<uint32_t>(rate), bits, error), error);
}

ENGINE(jint, nativeWrite, jbyteArray data, jint length) {
    if (length < 0 || length > env->GetArrayLength(data)) return 0;
    jbyte* bytes = env->GetByteArrayElements(data, nullptr);
    if (!bytes) return 0;
    const int took = engine().write(reinterpret_cast<const uint8_t*>(bytes), static_cast<size_t>(length));
    env->ReleaseByteArrayElements(data, bytes, JNI_ABORT);
    return took;
}

ENGINE(void, nativePause, jboolean paused) { (void)env; engine().setPaused(paused); }
ENGINE(void, nativeFlush) { (void)env; engine().flush(); }
ENGINE(void, nativeStop) { (void)env; engine().stop(); }

// {streaming, rate confirmed, transfers sent, errors, ran empty, bits, feedback Hz or 0}
ENGINE(jlongArray, nativeStats) {
    const auto s = engine().stats();
    const jlong values[7] = {s.stream.streaming, s.rateConfirmed, static_cast<jlong>(s.stream.completed),
                             static_cast<jlong>(s.stream.transferErrors), static_cast<jlong>(s.stream.underruns), s.bits,
                             s.stream.usingFeedback ? static_cast<jlong>(s.stream.feedbackHz) : 0};
    jlongArray out = env->NewLongArray(7);
    if (out) env->SetLongArrayRegion(out, 0, 7, values);
    return out;
}

// the DAC's descriptors in words, for Diagnostics (its strings are read as ASCII)
ENGINE(jstring, nativeReport) { return env->NewStringUTF(engine().report().c_str()); }
