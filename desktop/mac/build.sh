#!/bin/bash
# 打包 Mac 版，產生 desktop/mac/dist/Lexora.app 與 Lexora.dmg
# 連到自己架的網站：LEXORA_URL=https://example.com ./build.sh
set -euo pipefail
cd "$(dirname "$0")"

URL="${LEXORA_URL:-https://languagesnotes.kansoapp.org}"
VERSION="${VERSION:-1.0.0}"
NAME="Lexora"
MIN="12.0"
APP="dist/$NAME.app"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

rm -rf "$APP" "dist/$NAME.dmg"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

# Apple 晶片與 Intel 都能用；兩份程式和圖示同時處理
swiftc -O -swift-version 5 -target "arm64-apple-macos$MIN" main.swift -o "$WORK/arm64" & ARM=$!
swiftc -O -swift-version 5 -target "x86_64-apple-macos$MIN" main.swift -o "$WORK/x86_64" & INTEL=$!
swift icon.swift ../../web/public/icon.svg "$WORK/icon.iconset" & ICON=$!
wait $ARM; wait $INTEL; wait $ICON
lipo -create "$WORK/arm64" "$WORK/x86_64" -output "$APP/Contents/MacOS/$NAME"

iconutil -c icns "$WORK/icon.iconset" -o "$APP/Contents/Resources/icon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleExecutable</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>org.kansoapp.lexora</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundleDevelopmentRegion</key><string>zh-Hant</string>
  <key>CFBundleLocalizations</key><array><string>zh-Hant</string><string>en</string><string>ja</string></array>
  <key>LSMinimumSystemVersion</key><string>$MIN</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.education</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>發音與口說練習需要用麥克風錄下你說的話。</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>用來辨識你在發音與口說練習中說了什麼。</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>LexoraURL</key><string>$URL</string>
</dict></plist>
PLIST
# 權限說明跟著系統語言
strings() {
  mkdir "$APP/Contents/Resources/$1.lproj"
  printf '"NSMicrophoneUsageDescription" = "%s";\n"NSSpeechRecognitionUsageDescription" = "%s";\n' "$2" "$3" > "$APP/Contents/Resources/$1.lproj/InfoPlist.strings"
}
strings zh-Hant "發音與口說練習需要用麥克風錄下你說的話。" "用來辨識你在發音與口說練習中說了什麼。"
strings en "Pronunciation and speaking practice record what you say." "Recognizes what you said in pronunciation and speaking practice."
strings ja "発音と会話の練習で、あなたの声を録音します。" "発音と会話の練習で、話した内容を認識します。"
plutil -lint -s "$APP/Contents/Info.plist"

# 預設是本機簽章；有 Apple 開發者憑證時用 SIGN_ID 指定
SIGN_ID="${SIGN_ID:--}"
codesign --force --sign "$SIGN_ID" "$APP"
codesign --verify --strict "$APP"

mkdir "$WORK/dmg"
cp -R "$APP" "$WORK/dmg/"
ln -s /Applications "$WORK/dmg/Applications"
hdiutil create -quiet -volname "$NAME" -srcfolder "$WORK/dmg" -format UDZO "dist/$NAME.dmg"
echo "完成：$PWD/$APP、$PWD/dist/$NAME.dmg（$URL）"
