import java.security.MessageDigest

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Updates install over the existing app only when signed with the same private key.
// The key is not in the repository; without it, a build uses Android Studio's own debug key.
val llamaSource = providers.gradleProperty("gks.llama").orNull // an existing copy of llama.cpp, to build without downloading it

/** The speech engine is not in a public package index, so its fixed release is fetched once and checked. */
val speechEngine = layout.buildDirectory.file("speech/sherpa-onnx-1.13.8.aar").get().asFile
if (!speechEngine.exists()) {
    val given = providers.gradleProperty("gks.sherpa").orNull
    val bytes = (given?.let { file(it).toURI() } ?: uri("https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.13.8/sherpa-onnx-static-link-onnxruntime-1.13.8.aar")).toURL().readBytes()
    val sum = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    check(sum == "b22c3fc1b6a45666d28892bb2f7694beeb77a8362d7ebd77c1a5431ec9435471") { "The speech engine download is damaged." }
    speechEngine.parentFile.mkdirs()
    speechEngine.writeBytes(bytes)
}
val releaseKey = rootProject.file("signing/release.jks")

android {
    namespace = "kr.gks.moneymanager"
    compileSdk = 35

    defaultConfig {
        applicationId = "kr.gks.moneymanager"
        minSdk = 26
        targetSdk = 34
        versionCode = 9
        versionName = "9.0"
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
        externalNativeBuild { cmake { arguments += listOfNotNull("-DANDROID_STL=c++_shared", "-DCMAKE_BUILD_TYPE=Release", llamaSource?.let { "-DGKS_LLAMA_SRC=$it" }) } }
    }

    signingConfigs {
        if (releaseKey.exists()) {
            create("personal") {
                storeFile = releaseKey
                storePassword = rootProject.file("signing/password.txt").readText().trim()
                keyAlias = "gks"
                keyPassword = storePassword
            }
        }
    }

    buildTypes {
        debug {
            // This is the APK that goes on a real phone, so keep its data closed to USB debugging.
            isDebuggable = false
            signingConfigs.findByName("personal")?.let { signingConfig = it }
        }
        release {
            signingConfigs.findByName("personal")?.let { signingConfig = it }
        }
        // For sync tests against the Firebase emulators on a computer. Never installed on a real phone.
        create("emulatorTest") {
            initWith(getByName("debug"))
            applicationIdSuffix = ".test"
            isDebuggable = true
            matchingFallbacks += "debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    // The phone app and the web app are the same files.
    sourceSets {
        getByName("debug").assets.srcDir("../web/public")
        getByName("release").assets.srcDir("../web/public")
        getByName("emulatorTest").assets.srcDir("../web/build/test")
    }
    ndkVersion = "28.2.13676358"
    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt"); version = "3.22.1+" } }
    packaging {
        jniLibs {
            useLegacyPackaging = true // the engine looks for its processor libraries as files
            pickFirsts += "**/libc++_shared.so"
        }
    }
    // Only for browsers: the phone has its own, faster engine.
    androidResources { ignoreAssetsPattern = "!llm:!llm.html:!llm.js:!sw.js:!app.webmanifest:!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~" }
    testOptions {
        unitTests.isIncludeAndroidResources = true
    }
}

dependencies {
    implementation("androidx.core:core:1.13.1")
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    implementation(files(speechEngine))
    implementation("org.apache.commons:commons-compress:1.27.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
}
