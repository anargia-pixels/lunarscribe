const { transformSync } = require("esbuild");

/**
 * Minifies Metro JS modules with esbuild instead of Terser. DOM components run
 * minification across large pre-bundled dependencies (Excalidraw, Mermaid,
 * Cytoscape), where Terser spikes V8 heap and stalls worker threads.
 */
function minifier({ code, map, filename, config }) {
  const shouldEmitMap = Boolean(map) && config?.sourceMap !== false;

  const result = transformSync(code, {
    loader: "js",
    minify: true,
    target: "es2020",
    charset: "ascii",
    legalComments: "none",
    sourcefile: filename,
    sourcemap: shouldEmitMap ? "external" : false,
  });

  if (!shouldEmitMap || !result.map) {
    return { code: result.code };
  }

  let parsedMap;

  return {
    code: result.code,
    get map() {
      if (parsedMap == null) {
        parsedMap = {
          ...JSON.parse(result.map),
          sources: [filename],
        };
      }

      return parsedMap;
    },
  };
}

module.exports = minifier;
