plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Updates install over the existing app only when signed with the same private key.
// The key is not in the repository; without it, a build uses Android Studio's own debug key.
val releaseKey = rootProject.file("signing/release.jks")

android {
    namespace = "kr.gks.moneymanager"
    compileSdk = 35

    defaultConfig {
        applicationId = "kr.gks.moneymanager"
        minSdk = 26
        targetSdk = 34
        versionCode = 6
        versionName = "6.0"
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
    testOptions {
        unitTests.isIncludeAndroidResources = true
    }
}

dependencies {
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
}
