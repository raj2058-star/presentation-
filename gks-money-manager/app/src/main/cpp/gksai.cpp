#include <android/log.h>
#include <jni.h>
#include "engine.h"

static Engine engine;

static std::string bytes(JNIEnv *env, jbyteArray a) {
    std::string s(env->GetArrayLength(a), 0);
    env->GetByteArrayRegion(a, 0, (jsize) s.size(), reinterpret_cast<jbyte *>(&s[0]));
    return s;
}
// Bytes, because Java's own text format changes characters outside the basic plane.
static jbyteArray bytes(JNIEnv *env, const std::string &s) {
    auto a = env->NewByteArray((jsize) s.size());
    env->SetByteArrayRegion(a, 0, (jsize) s.size(), reinterpret_cast<const jbyte *>(s.data()));
    return a;
}

#define API(type, name) extern "C" JNIEXPORT type JNICALL Java_kr_gks_moneymanager_ai_Llama_##name

API(void, start)(JNIEnv *env, jobject, jbyteArray libraries) {
    // Only problems are written to the phone's log. Questions and answers never are.
    llama_log_set([](ggml_log_level level, const char *text, void *) {
        if (level == GGML_LOG_LEVEL_ERROR) __android_log_write(ANDROID_LOG_ERROR, "GKS AI", text);
    }, nullptr);
    ggml_backend_load_all_from_path(bytes(env, libraries).c_str());
    llama_backend_init();
}
API(jbyteArray, load)(JNIEnv *env, jobject, jbyteArray path, jint context, jint threads) { return bytes(env, engine.load(bytes(env, path), context, threads)); }
API(void, unload)(JNIEnv *, jobject) { engine.unload(); }
API(void, stop)(JNIEnv *, jobject) { engine.stop(); }
API(jbyteArray, about)(JNIEnv *env, jobject) { return bytes(env, engine.meta("general.architecture") + "|" + engine.meta("general.name")); }
API(jbyteArray, generate)(JNIEnv *env, jobject, jbyteArray prompt, jbyteArray grammar, jint limit, jfloat temp, jobject listener) {
    const auto method = env->GetMethodID(env->GetObjectClass(listener), "onText", "([B)V");
    return bytes(env, engine.generate(bytes(env, prompt), bytes(env, grammar), limit, temp, [&](const std::string &text) {
        auto piece = bytes(env, text);
        env->CallVoidMethod(listener, method, piece);
        env->DeleteLocalRef(piece);
        return !env->ExceptionCheck();
    }));
}
