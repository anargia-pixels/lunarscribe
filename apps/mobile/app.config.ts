import type { ConfigContext, ExpoConfig } from "expo/config";
import {
  withAppBuildGradle,
  withGradleProperties,
  withProjectBuildGradle,
} from "expo/config-plugins";

import names from "../../packages/infra/names.json";
import codeSigning from "./certs/code-signing.json";
import publicCredentials from "./src/lib/sync/public-creds.json";

const GRADLE_BUILD_PROPERTIES = [
  {
    key: "org.gradle.jvmargs",
    value: "-Xmx3g -XX:MaxMetaspaceSize=768m -Dfile.encoding=UTF-8",
  },
  { key: "org.gradle.caching", value: "true" },
  { key: "org.gradle.configuration-cache", value: "true" },
  { key: "org.gradle.workers.max", value: "4" },
  // Default to the shipping ABI so bare Gradle release builds do not compile all 4 ABIs.
  // `expo run:android` and `-PreactNativeArchitectures=...` still override this.
  { key: "reactNativeArchitectures", value: "arm64-v8a" },
];

const LINT_BLOCK = `    lint {
        checkReleaseBuilds false
        abortOnError false
    }`;

// Tune CMake release builds across every native subproject:
// - Cap Ninja compile/link jobs so parallel CMake tasks use available cores without
//   running multiple memory-heavy lld links at once.
// - Drop DWARF debug info (-g0) in RelWithDebInfo; stripReleaseDebugSymbols discards it
//   anyway, and omitting it cuts compile time, link time, disk I/O, and RAM.
// - Disable Clang PCH timestamps so ccache can reuse PCH-dependent objects across builds.
// - Attach a shared precompiled header to :app and its autolinked codegen targets.
const CMAKE_POOL_BLOCK = `
subprojects { sub ->
  ["com.android.application", "com.android.library"].each { pluginId ->
    sub.plugins.withId(pluginId) {
      def cmakeArgs = [
        "-DCMAKE_JOB_POOLS=compile=4;link=1",
        "-DCMAKE_JOB_POOL_COMPILE=compile",
        "-DCMAKE_JOB_POOL_LINK=link",
        "-DCMAKE_C_FLAGS_RELWITHDEBINFO=-O2 -DNDEBUG -g0",
        "-DCMAKE_CXX_FLAGS_RELWITHDEBINFO=-O2 -DNDEBUG -g0 -Xclang -fno-pch-timestamp",
      ]
      if (sub.name == "app") {
        cmakeArgs.add("-DCMAKE_PROJECT_appmodules_INCLUDE=\${rootProject.projectDir}/../android-codegen-pch.cmake")
      }
      sub.android.defaultConfig.externalNativeBuild.cmake.arguments(*cmakeArgs)
    }
  }
}
`;

/**
 * Replaces eager `[...].execute(null, rootDir).text.trim()` calls in the generated
 * `app/build.gradle` with Gradle `providers.exec` so Gradle's configuration cache works.
 */
function rewriteExecForConfigurationCache(contents: string) {
  return contents.replaceAll(
    /\[([^\n]+)\]\.execute\(null,\s*rootDir\)\.text\.trim\(\)/gu,
    "providers.exec { workingDir(rootDir); commandLine($1) }.standardOutput.asText.get().trim()",
  );
}

/**
 * Sets Gradle build cache, memory, worker caps, default ABI, CMake optimizations,
 * Hermes flags, configuration-cache-safe exec providers, and skips release lint across
 * third-party subprojects on every `expo prebuild` without changing the app's native
 * runtime code or fingerprint.
 */
function withAndroidBuildPerformance(expoConfig: ExpoConfig): ExpoConfig {
  const withProps = withGradleProperties(expoConfig, (modConfig) => {
    for (const { key, value } of GRADLE_BUILD_PROPERTIES) {
      const existing = modConfig.modResults.find(
        (item) => item.type === "property" && item.key === key,
      );

      if (existing && existing.type === "property") {
        existing.value = value;
      } else {
        modConfig.modResults.push({ type: "property", key, value });
      }
    }

    return modConfig;
  });

  const withAppGradle = withAppBuildGradle(withProps, (modConfig) => {
    if (modConfig.modResults.language === "groovy") {
      modConfig.modResults.contents = rewriteExecForConfigurationCache(
        modConfig.modResults.contents,
      );

      if (!/^\s*hermesFlags\s*=/mu.test(modConfig.modResults.contents)) {
        modConfig.modResults.contents = modConfig.modResults.contents.replace(
          /(\n\s*bundleCommand\s*=\s*"export:embed")/u,
          '$1\n    hermesFlags = ["-O", "-g0"]',
        );
      }

      if (!modConfig.modResults.contents.includes("checkReleaseBuilds false")) {
        modConfig.modResults.contents = modConfig.modResults.contents.replace(
          /\n(\s*androidResources\s*\{)/u,
          `\n${LINT_BLOCK}\n$1`,
        );
      }
    }

    return modConfig;
  });

  return withProjectBuildGradle(withAppGradle, (modConfig) => {
    if (
      modConfig.modResults.language === "groovy" &&
      !modConfig.modResults.contents.includes("CMAKE_JOB_POOLS")
    ) {
      // Insert before `apply plugin: "com.facebook.react.rootproject"`, which forces
      // early evaluation of `:app` via `evaluationDependsOn(":app")`.
      modConfig.modResults.contents = modConfig.modResults.contents.replace(
        /(apply plugin:\s*["']expo-root-project["'])/u,
        `${CMAKE_POOL_BLOCK.trimStart()}\n$1`,
      );
    }

    return modConfig;
  });
}

/**
 * Google redirects a native sign-in to the reversed client ID, so each client's
 * scheme is registered once its ID is set. Expo cannot load `src/` modules here,
 * so this repeats `googleRedirectScheme`.
 */
function googleScheme(clientId: string) {
  return clientId.trim()
    ? [
        `com.googleusercontent.apps.${clientId.trim().replace(".apps.googleusercontent.com", "")}`,
      ]
    : [];
}

export default ({ config, projectRoot }: ConfigContext): ExpoConfig =>
  withAndroidBuildPerformance({
    ...config,
    name: "Lunarscribe",
    slug: "lunarscribe",
    version: "0.13.58",
    orientation: "default",
    // The desktop app icon. Absolute, because Expo Go requests it as `/assets/<path>`
    // and a leading `../` collapses out of that URL.
    icon: `${projectRoot}/../../assets/icons/512x512.png`,
    userInterfaceStyle: "automatic",
    ios: {
      bundleIdentifier: "com.lunarscribe.app",
      supportsTablet: true,
      // Lists the app under "Open in" for PDFs, without taking them over.
      infoPlist: {
        CFBundleDocumentTypes: [
          {
            CFBundleTypeName: "PDF",
            CFBundleTypeRole: "Viewer",
            LSHandlerRank: "Alternate",
            LSItemContentTypes: ["com.adobe.pdf"],
          },
        ],
        LSSupportsOpeningDocumentsInPlace: false,
      },
    },
    android: {
      package: "com.lunarscribe.app",
      softwareKeyboardLayoutMode: "resize",
      // The moon on the icon's own dark background. Without it, Android shrinks the
      // square icon onto a white circle.
      adaptiveIcon: {
        foregroundImage: "./assets/icon/adaptive-foreground.png",
        monochromeImage: "./assets/icon/adaptive-monochrome.png",
        backgroundColor: "#181825",
      },
      // Offers the app under "Open with" for PDFs.
      intentFilters: [
        {
          action: "VIEW",
          category: ["DEFAULT", "BROWSABLE"],
          data: [
            { scheme: "content", mimeType: "application/pdf" },
            { scheme: "file", mimeType: "application/pdf" },
          ],
        },
      ],
    },
    scheme: [
      "lunarscribe",
      ...googleScheme(publicCredentials.googleIosClientId),
      ...googleScheme(publicCredentials.googleAndroidClientId),
    ],
    plugins: [
      "expo-router",
      "expo-secure-store",
      "expo-web-browser",
      "expo-updates",
      [
        "expo-splash-screen",
        {
          // The theme backgrounds from globals.css. At 128dp the square icon fits
          // inside the circle that Android 12 and later crop the splash icon to.
          image: `${projectRoot}/../../assets/icons/512x512.png`,
          imageWidth: 128,
          backgroundColor: "#f5f1e6",
          dark: { backgroundColor: "#1e1e2e" },
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
    },
    // The runtime is a fingerprint of the native code. An OTA update applies only to an
    // APK with the same fingerprint; fingerprint.config.js keeps the app version out.
    runtimeVersion: { policy: "fingerprint" },
    updates: {
      url: `https://${names.updatesDomain}/manifest`, // see apps/update-server
      checkAutomatically: "ON_LOAD",
      fallbackToCacheTimeout: 0, // start at once; the file list offers a restart once an update is ready
      codeSigningCertificate: codeSigning.certificate,
      codeSigningMetadata: { keyid: codeSigning.keyid, alg: "rsa-v1_5-sha256" },
    },
  });
