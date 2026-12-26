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
  { key: "org.gradle.workers.max", value: "2" },
  // Default to the shipping ABI so bare Gradle release builds do not compile all 4 ABIs.
  // `expo run:android` and `-PreactNativeArchitectures=...` still override this.
  { key: "reactNativeArchitectures", value: "arm64-v8a" },
];

const LINT_BLOCK = `    lint {
        checkReleaseBuilds false
        abortOnError false
    }`;

// Cap Ninja's C++ parallelism per subproject so concurrent CMake builds (Reanimated,
// Worklets, Screens, App) do not spawn 10-20 clang++ processes and exhaust RAM.
const CMAKE_POOL_BLOCK = `
subprojects { sub ->
  ["com.android.application", "com.android.library"].each { pluginId ->
    sub.plugins.withId(pluginId) {
      sub.android.defaultConfig.externalNativeBuild.cmake.arguments(
        "-DCMAKE_JOB_POOLS=compile=2;link=1",
        "-DCMAKE_JOB_POOL_COMPILE=compile",
        "-DCMAKE_JOB_POOL_LINK=link"
      )
    }
  }
}
`;

/**
 * Sets Gradle build cache, memory, worker caps, default ABI, CMake job pools, and
 * skips release lint across third-party subprojects on every `expo prebuild` without
 * changing the app's native runtime code or fingerprint.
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
    if (
      modConfig.modResults.language === "groovy" &&
      !modConfig.modResults.contents.includes("checkReleaseBuilds false")
    ) {
      modConfig.modResults.contents = modConfig.modResults.contents.replace(
        /\n(\s*androidResources\s*\{)/u,
        `\n${LINT_BLOCK}\n$1`,
      );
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
