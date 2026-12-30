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
        versionCode = 3
        versionName = "3.0"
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
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    testOptions {
        unitTests.isIncludeAndroidResources = true
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
}
