#!/usr/bin/env bash
# Names the native shell of the Android APK: the runtime, plus the build settings that the
# runtime fingerprint leaves out. A shell is reused only under the same name.
# Usage, from the repository root: android-shell-key.sh <runtime>
set -euo pipefail

runtime=$1

# The app version changes with every release, and the repack writes it anew.
settings=$(
  sed '/^ *version: "/d' apps/mobile/app.config.ts |
    cat - apps/mobile/android-codegen-pch.cmake \
      .github/workflows/release.yml .github/workflows/android-cache.yml |
    sha256sum | cut -c1-16
)

echo "$runtime-$settings"
