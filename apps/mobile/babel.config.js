module.exports = (api) => {
  api.cache(true);

  return {
    presets: ["babel-preset-expo"],
    plugins: [
      "./icon-imports-babel-plugin.js",
      "./excalidraw-assets-babel-plugin.js",
    ],
  };
};
