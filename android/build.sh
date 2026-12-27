#!/bin/bash
# Builds the phone app: android/build.sh <folder with key.p12 and key.txt> <apk to write>
# Needs Ubuntu's packages aapt apksigner zipalign dalvik-exchange libandroid-23-java, a JDK, and Playwright for the icons.
# An update installs over the app on a phone only when it is signed with the same key and has a higher versionCode (AndroidManifest.xml).
set -euo pipefail
key=$(realpath "$1"); apk=$(realpath -m "$2"); cd "$(dirname "$0")/.."
sdk=/usr/lib/android-sdk/platforms/android-23/android.jar
w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
mkdir -p "$w/gen" "$w/classes" "$w/dex" "$w/assets"
node android/build_web.mjs "$w/assets/web"
cp -r android/res "$w/res"; node android/icons.cjs "$w/res"
aapt package -f -m -M android/AndroidManifest.xml -S "$w/res" -A "$w/assets" -I "$sdk" -J "$w/gen" -0 arsc -F "$w/app.apk"
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath "$sdk" -d "$w/classes" "$w"/gen/org/locallidraughts/studies/R.java android/java/org/locallidraughts/studies/*.java
dalvik-exchange --dex --min-sdk-version=24 --output="$w/dex/classes.dex" "$w/classes"
(cd "$w/dex" && aapt add "$w/app.apk" classes.dex >/dev/null)
zipalign -f 4 "$w/app.apk" "$w/aligned.apk"
apksigner sign --ks "$key/key.p12" --ks-pass "file:$key/key.txt" --out "$apk" "$w/aligned.apk"
rm -f "$apk.idsig"
apksigner verify --min-sdk-version 24 "$apk" && zipalign -c 4 "$apk" && ls -l "$apk"
