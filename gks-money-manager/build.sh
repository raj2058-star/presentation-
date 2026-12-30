#!/usr/bin/env bash
# Builds GKS-Money-Manager-2027.apk without Android Studio. On Ubuntu/Debian first run:
#   apt-get install openjdk-21-jdk-headless aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
# Signs with signing/release.jks (password in signing/password.txt), creating both if missing.
# Keep that key: Android only installs an update over the old app if the key matches.
set -euo pipefail
cd "$(dirname "$0")"

VERSION_CODE=1
VERSION_NAME=1.0
PLATFORM=/usr/lib/android-sdk/platforms/android-23/android.jar
APK=GKS-Money-Manager-2027.apk

rm -rf build && mkdir -p build/classes build/dex signing

if [ ! -f signing/release.jks ]; then
  echo "No signing key found; creating a new one."
  (umask 077; head -c 18 /dev/urandom | base64 | tr '+/' 'ab' > signing/password.txt)
  keytool -genkeypair -keystore signing/release.jks -storetype PKCS12 -alias gks \
    -keyalg RSA -keysize 3072 -validity 10950 -dname "CN=GKS Money Manager" \
    -storepass:file signing/password.txt
fi

aapt2 compile --dir app/res -o build/res.zip
aapt2 link -I "$PLATFORM" --manifest app/AndroidManifest.xml -A app/assets \
  --min-sdk-version 26 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  -o build/unsigned.apk build/res.zip
javac -nowarn --release 8 -cp "$PLATFORM" -d build/classes $(find app/java -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output=build/dex/classes.dex build/classes
(cd build/dex && zip -q ../unsigned.apk classes.dex)
zipalign -f 4 build/unsigned.apk build/aligned.apk
apksigner sign --ks signing/release.jks --ks-pass file:signing/password.txt \
  --v4-signing-enabled false --out "$APK" build/aligned.apk
apksigner verify --verbose --min-sdk-version 26 "$APK" | grep -E '^Verif|v[23] scheme'
echo "Built $APK ($(du -h "$APK" | cut -f1))"
