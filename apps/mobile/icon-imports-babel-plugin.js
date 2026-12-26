const { readFileSync } = require("node:fs");

const { dirname, join, resolve } = require("node:path");

const EXPORT_LINE =
  /^export\s*\{([^}]+)\}\s*from\s*["']\.\/([^"']+)["'];?\s*$/gmu;

const DEFAULT_AS = /^default\s+as\s+([A-Za-z0-9_$]+)$/u;

/** Parse a flat barrel file of `export { default as Name } from './file'` lines. */
function parseBarrel(filePath, targetPrefix, filePrefix) {
  const source = readFileSync(filePath, "utf8");
  const iconMap = new Map();

  for (const match of source.matchAll(EXPORT_LINE)) {
    const targetFile = match[2];

    if (!targetFile || !targetFile.startsWith(filePrefix)) {
      continue;
    }

    const stem = targetFile.slice(filePrefix.length).replace(/\.m?js$/u, "");
    const target = `${targetPrefix}${stem}`;

    for (const part of (match[1] ?? "").split(",")) {
      const alias = part.trim().match(DEFAULT_AS)?.[1];

      if (alias) {
        iconMap.set(alias, target);
      }
    }
  }

  return iconMap;
}

let cachedIconMaps = null;

/** Build the export maps once per worker from the installed packages. */
function getIconMaps() {
  if (cachedIconMaps) {
    return cachedIconMaps;
  }

  const maps = new Map();

  const hugeiconsPkg = require.resolve(
    "@hugeicons/core-free-icons/package.json",
    {
      paths: [__dirname, resolve(__dirname, "../../packages/components")],
    },
  );

  maps.set(
    "@hugeicons/core-free-icons",
    parseBarrel(
      join(dirname(hugeiconsPkg), "dist/esm/index.js"),
      "@hugeicons/core-free-icons/",
      "",
    ),
  );

  const lucideMain = require.resolve("lucide-react-native", {
    paths: [__dirname],
  });

  maps.set(
    "lucide-react-native",
    parseBarrel(
      resolve(dirname(lucideMain), "../esm/lucide-react-native.mjs"),
      "lucide-react-native/icons/",
      "icons/",
    ),
  );

  cachedIconMaps = maps;

  return maps;
}

/**
 * Rewrites barrel imports of `@hugeicons/core-free-icons` and `lucide-react-native`
 * to direct per-icon imports. Metro does not tree-shake barrels, so importing from
 * the package root otherwise bundles ~4,600 unused Hugeicons and ~2,200 Lucide icons.
 */
module.exports = ({ types }) => ({
  name: "icon-imports",
  visitor: {
    ImportDeclaration(path) {
      if (path.node.importKind === "type") {
        return;
      }

      const iconMap = getIconMaps().get(path.node.source.value);

      if (!iconMap) {
        return;
      }

      const remaining = [];
      const rewritten = [];

      for (const specifier of path.node.specifiers) {
        if (
          types.isImportSpecifier(specifier) &&
          specifier.importKind !== "type" &&
          types.isIdentifier(specifier.imported)
        ) {
          const target = iconMap.get(specifier.imported.name);

          if (target) {
            rewritten.push(
              types.importDeclaration(
                [types.importDefaultSpecifier(specifier.local)],
                types.stringLiteral(target),
              ),
            );
            continue;
          }
        }

        remaining.push(specifier);
      }

      if (rewritten.length === 0) {
        return;
      }

      const declarations = [];

      if (remaining.length > 0) {
        declarations.push(types.importDeclaration(remaining, path.node.source));
      }

      declarations.push(...rewritten);
      path.replaceWithMultiple(declarations);
    },
  },
});
