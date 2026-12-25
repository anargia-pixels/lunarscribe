/** Metro resolves bundled HTML files to an asset module ID. */
declare module "*.html" {
  const asset: number;
  export default asset;
}

/** Uniwind compiles the global stylesheet; importing it has no exports. */
declare module "*.css";

/** Metro resolves a bundled WebAssembly file to an asset module ID. */
declare module "*.wasm" {
  const asset: number;
  export default asset;
}
