const { transformSync } = require("esbuild");

/**
 * Minifies Metro JS modules with esbuild instead of Terser. DOM components run
 * minification across large pre-bundled dependencies (Excalidraw, Mermaid,
 * Cytoscape), where Terser spikes V8 heap and stalls worker threads.
 */
function minifier({ code, filename }) {
  const result = transformSync(code, {
    loader: "js",
    minify: true,
    target: "es2020",
    charset: "ascii",
    legalComments: "none",
    sourcefile: filename,
  });

  return { code: result.code };
}

module.exports = minifier;
