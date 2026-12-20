#!/bin/bash
# Builds the app and runs it on the given simulators (names or ids).
set -euo pipefail
cd "$(dirname "$0")"
xcodebuild -project CosmicSightlines.xcodeproj -scheme CosmicSightlines -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath build/dd-ios ARCHS=arm64 build 2>&1 | grep -E "error|BUILD" | sort -u
for s in "$@"; do (xcrun simctl install "$s" "build/dd-ios/Build/Products/Debug-iphonesimulator/Cosmic Sightlines.app" && xcrun simctl launch --terminate-running-process "$s" com.shakaibtariq.cosmicsightlines.test) & done
wait
