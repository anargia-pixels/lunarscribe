const { createHash } = require("node:crypto");

const { readFileSync } = require("node:fs");

const { join } = require("node:path");

const { getDefaultConfig } = require("expo/metro-config");

const { withUniwindConfig } = require("uniwind/metro");

const LOCAL_BUILD_PLUGINS = [
  "esbuild-minifier.js",
  "excalidraw-assets-babel-plugin.js",
  "icon-imports-babel-plugin.js",
  "inline-fonts-postcss-plugin.js",
  // The icon plugin writes file paths of the installed icon packages into the output.
  "../../bun.lock",
];

/** Hash local transform plugins and the lockfile, so changing one invalidates Metro's cache. */
function localPluginCacheVersion() {
  const hash = createHash("sha256");

  for (const file of LOCAL_BUILD_PLUGINS) {
    hash.update(file);
    hash.update(readFileSync(join(__dirname, file)));
  }

  return hash.digest("hex").slice(0, 12);
}

/**
 * Wrap a Metro cache store so:
 * 1. CSS outputs (Tailwind/PostCSS) are never cached on disk, because their output
 *    depends on classes scanned across source files rather than the CSS file alone.
 * 2. React Native's Gradle plugin always passes `--reset-cache` to `export:embed`,
 *    wiping the cache on every local release build; skip `clear()` during `export:embed`
 *    unless `METRO_RESET_CACHE` is set.
 */
function wrapCacheStore(store) {
  const preserveEmbedCache =
    process.argv.includes("export:embed") && !process.env.METRO_RESET_CACHE;

  return {
    name: store.name,
    get(key) {
      return store.get(key);
    },
    async set(key, value) {
      if (value?.output?.[0]?.data?.css != null) {
        return;
      }

      return store.set(key, value);
    },
    async clear() {
      if (preserveEmbedCache) {
        return;
      }

      return store.clear();
    },
  };
}

// Leave Expo's experimental tree shaking off: it emits Uniwind's style module outside
// a module wrapper, so release builds crash on startup with "Property 'require' doesn't exist".
const config = getDefaultConfig(__dirname);

config.cacheVersion = localPluginCacheVersion();

// PDFium's WebAssembly ships as an asset the PDF screen hands to its WebView.
config.resolver.assetExts = [...config.resolver.assetExts, "wasm"];

// Skip native sources and generated prebuild folders: they hold no JS and slow crawling.
config.resolver.blockList = [
  ...config.resolver.blockList,
  /\/apps\/mobile\/(android|ios)(\/.*)?$/,
  /\/node_modules\/(@[^/]+\/)?[^/.][^/]*\/(android|apple|cpp|ios|ReactAndroid|ReactApple|ReactCommon|sdks|third-party-podspecs)(\/.*)?$/,
];

// Each Metro worker thread holds a full V8 isolate; capping workers avoids multi-GB RSS
// spikes when Gradle runs native builds alongside JS bundling.
config.maxWorkers = Math.min(config.maxWorkers ?? 2, 2);

// Minify DOM bundles with esbuild instead of Terser to cut minification time and V8 heap.
config.transformer.minifierPath = require.resolve("./esbuild-minifier.js");

config.transformer.minifierConfig = {
  ...config.transformer.minifierConfig,
  sourceMap: false,
};

// Run the DOM page globals before any module of a page; see that file for why. Metro only
// runs it in bundles that import it. Expo ignores `getPolyfills` for web bundles.
const { getModulesRunBeforeMainModule } = config.serializer;

config.serializer.getModulesRunBeforeMainModule = (entryFile) => [
  ...getModulesRunBeforeMainModule(entryFile),
  require.resolve("./src/components/dom-page-globals.ts"),
];

// The editor DOM components are bundled for the web; pick production builds there,
// which is also the only condition Excalidraw's CSS export provides.
config.resolver.unstable_conditionsByPlatform = {
  ...config.resolver.unstable_conditionsByPlatform,
  web: ["browser", "production"],
};

const uniwindConfig = withUniwindConfig(config, {
  cssEntryFile: "./src/global.css",
  dtsFile: "./src/uniwind-types.d.ts",
});

uniwindConfig.cacheStores = Array.isArray(uniwindConfig.cacheStores)
  ? uniwindConfig.cacheStores.map(wrapCacheStore)
  : uniwindConfig.cacheStores;

module.exports = uniwindConfig;
