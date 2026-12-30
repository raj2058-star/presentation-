# GKS Money Manager 2027

An offline Android app: a Kotlin `WebView` around `app/src/main/assets/index.html`.

- **Install:** `GKS-Money-Manager-2027.apk`
- **Build:** open this folder in Android Studio, or run `./gradlew assembleDebug` (needs the Android SDK, platform 35).
- **Test:** `./gradlew testDebugUnitTest`

To make updates that install over the existing app, unzip the private signing key so that
`signing/release.jks` and `signing/password.txt` are in this folder. Never commit them.
