#include <jni.h>
#include <android/log.h>
#include <cstdlib>
#include <string>
#include <vector>

#include "node.h"

namespace {
constexpr const char* kTag = "TingMuniNode";
}

extern "C" JNIEXPORT jint JNICALL
Java_com_tingmuni_app_NodeRunner_startNode(JNIEnv* env, jclass, jobjectArray arguments) {
    const jsize count = env->GetArrayLength(arguments);
    std::vector<std::string> args;
    args.reserve(static_cast<size_t>(count));

    for (jsize i = 0; i < count; i += 1) {
        auto value = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        if (value == nullptr) {
            args.emplace_back();
            continue;
        }
        const char* chars = env->GetStringUTFChars(value, nullptr);
        if (chars != nullptr) {
            args.emplace_back(chars);
            env->ReleaseStringUTFChars(value, chars);
        } else {
            args.emplace_back();
        }
        env->DeleteLocalRef(value);
    }

    std::vector<char*> argv;
    argv.reserve(args.size() + 1);
    for (auto& arg : args) {
        argv.push_back(arg.data());
    }
    argv.push_back(nullptr);

    __android_log_print(ANDROID_LOG_INFO, kTag, "starting Node with %d args", static_cast<int>(args.size()));
    const int code = node::Start(static_cast<int>(args.size()), argv.data());
    __android_log_print(ANDROID_LOG_INFO, kTag, "Node exited with code %d", code);
    return code;
}
