#!/bin/bash
# Tests the Android side with the resources of a built app: android/test/phone.sh <apk>
set -euo pipefail
apk=$(realpath "$1"); cd "$(dirname "$0")/.."
w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
mkdir -p "$w/gen" "$w/unpacked"; cp -r test/phone "$w/phone"; cp -r java "$w/java"
sed -i "s#../../java#$w/java#" "$w/phone/pom.xml"
(cd "$w/unpacked" && unzip -q "$apk" 'assets/*')
cp -r res "$w/res"; mkdir -p "$w/res/mipmap-mdpi"; for i in icon icon_back icon_front; do unzip -p "$apk" "res/mipmap-mdpi-v4/$i.png" > "$w/res/mipmap-mdpi/$i.png"; done
aapt package -f -m -M AndroidManifest.xml -S "$w/res" -I /usr/lib/android-sdk/platforms/android-23/android.jar -J "$w/gen"
# aapt turns \\ into \, Robolectric reads the file as it is
sed 's#\\\\#\\#g' AndroidManifest.xml > "$w/AndroidManifest.xml"
mkdir -p "$w/phone/src/test/resources/com/android/tools"
printf 'android_merged_resources=%s\nandroid_merged_manifest=%s\nandroid_merged_assets=%s\nandroid_resource_apk=%s\nandroid_custom_package=org.locallidraughts.studies\n' "$w/res" "$w/AndroidManifest.xml" "$w/unpacked/assets" "$apk" > "$w/phone/src/test/resources/com/android/tools/test_config.properties"
export JAVA_HOME=/usr/lib/jvm/java-8-openjdk-amd64
cd "$w/phone"; mvn -q -B test -Dgen="$w/gen"
