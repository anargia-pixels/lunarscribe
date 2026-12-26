// Re-bundle JS, DOM web bundles, expo-updates manifest, expo-constants config, and
// AndroidManifest versionName into a prebuilt base APK with the same native runtime
// fingerprint, then 16KB-align and re-sign it. Exits with code 2 when a full Gradle
// build is required (mismatched fingerprint or changed res/ assets).
// With --expect-same, run on the APK that Gradle just built from this checkout, it fails
// unless the repack rebuilds the same files, so a drifted bundler setting is caught.
// Usage: bun scripts/repack-apk.ts <base-apk> <output-apk> <version-name> <runtime> [--expect-same]
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";

import {
  jsonArray,
  jsonNumber,
  jsonString,
  parseJson,
} from "@lunarscribe/utils/sync/json";
import { $ } from "bun";

const FALLBACK_EXIT_CODE = 2;

const EXPECTED_PACKAGE = "com.lunarscribe.app";

const EXPECTED_VERSION_CODE = "1";

const PROJECT_ROOT = join(import.meta.dir, "..");

const EDITOR_BUNDLES = "assets/www.bundle/";

const HERMES_MAGIC = new Uint8Array([
  0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f,
]);

// ZIP constants
const ZIP_LFH_SIG = 0x04034b50;

const ZIP_CDH_SIG = 0x02014b50;

const ZIP_EOCD_SIG = 0x06054b50;

const ZIP_STORED = 0;

const ZIP_DEFLATED = 8;

const DOS_TIME = 0x0821; // 01:01:02 (matches AGP deterministic timestamps)

const DOS_DATE = 0x0221; // 1981-01-01

// AXML constants
const RES_XML_TYPE = 0x0003;

const RES_STRING_POOL_TYPE = 0x0001;

const RES_XML_RESOURCE_MAP_TYPE = 0x0180;

const RES_XML_START_ELEMENT_TYPE = 0x0102;

const UTF8_FLAG = 1 << 8;

const SORTED_FLAG = 1 << 0;

const ATTR_VERSION_NAME_RES_ID = 0x0101021c;

const TYPE_STRING = 0x03;

const textEncoder = new TextEncoder();

const textDecoder = new TextDecoder();

type ZipEntry = {
  name: string;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  rawData: Uint8Array;
};

/** Exit with code 2 so CI falls back cleanly to a full Gradle build. */
function fallback(reason: string): never {
  console.log(`Repack fallback: ${reason}`);
  process.exit(FALLBACK_EXIT_CODE);
}

/** Parse all Central Directory entries of a standard (non-ZIP64) APK archive. */
function readZipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);

  for (let offset = bytes.length - 22; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) === ZIP_EOCD_SIG) {
      eocdOffset = offset;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw new Error("Invalid APK: EOCD record not found.");
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const entries: ZipEntry[] = [];
  let cursor = cdOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (view.getUint32(cursor, true) !== ZIP_CDH_SIG) {
      throw new Error("Invalid APK: corrupt Central Directory header.");
    }

    const method = view.getUint16(cursor + 10, true);
    const crc32 = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const lfhOffset = view.getUint32(cursor + 42, true);

    const name = textDecoder.decode(
      bytes.subarray(cursor + 46, cursor + 46 + nameLen),
    );

    if (view.getUint32(lfhOffset, true) !== ZIP_LFH_SIG) {
      throw new Error(`Invalid APK: corrupt local header for ${name}.`);
    }

    const lfhNameLen = view.getUint16(lfhOffset + 26, true);
    const lfhExtraLen = view.getUint16(lfhOffset + 28, true);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const rawData = bytes.subarray(dataStart, dataStart + compressedSize);

    entries.push({
      name,
      method,
      crc32,
      compressedSize,
      uncompressedSize,
      rawData,
    });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

/** Decompress one ZIP entry to raw bytes. */
function inflateEntry(entry: ZipEntry): Uint8Array {
  if (entry.method === ZIP_STORED) {
    return entry.rawData;
  }

  if (entry.method === ZIP_DEFLATED) {
    return new Uint8Array(inflateRawSync(entry.rawData));
  }

  throw new Error(
    `Unsupported ZIP compression method ${entry.method} for ${entry.name}.`,
  );
}

/** Build a new ZIP entry from uncompressed bytes. */
function createZipEntry(
  name: string,
  content: Uint8Array,
  stored: boolean,
): ZipEntry {
  const crc32 = Bun.hash.crc32(content);
  const rawData = stored ? content : new Uint8Array(deflateRawSync(content));

  return {
    name,
    method: stored ? ZIP_STORED : ZIP_DEFLATED,
    crc32,
    compressedSize: rawData.length,
    uncompressedSize: content.length,
    rawData,
  };
}

/** Serialize ZIP entries verbatim without recompressing existing payloads. */
function writeZipEntries(entries: ZipEntry[]): Uint8Array {
  const encodedNames = entries.map((entry) => textEncoder.encode(entry.name));
  let localTotal = 0;
  let cdTotal = 0;

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const nameBytes = encodedNames[index];

    if (!entry || !nameBytes) {
      continue;
    }

    localTotal += 30 + nameBytes.length + entry.compressedSize;
    cdTotal += 46 + nameBytes.length;
  }

  const output = new Uint8Array(localTotal + cdTotal + 22);
  const view = new DataView(output.buffer);
  const offsets: number[] = [];
  let cursor = 0;

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const nameBytes = encodedNames[index];

    if (!entry || !nameBytes) {
      continue;
    }

    offsets.push(cursor);
    view.setUint32(cursor, ZIP_LFH_SIG, true);
    view.setUint16(cursor + 4, 20, true);
    view.setUint16(cursor + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(cursor + 8, entry.method, true);
    view.setUint16(cursor + 10, DOS_TIME, true);
    view.setUint16(cursor + 12, DOS_DATE, true);
    view.setUint32(cursor + 14, entry.crc32, true);
    view.setUint32(cursor + 18, entry.compressedSize, true);
    view.setUint32(cursor + 22, entry.uncompressedSize, true);
    view.setUint16(cursor + 26, nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true);
    output.set(nameBytes, cursor + 30);
    output.set(entry.rawData, cursor + 30 + nameBytes.length);
    cursor += 30 + nameBytes.length + entry.compressedSize;
  }

  const cdStart = cursor;

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const nameBytes = encodedNames[index];
    const lfhOffset = offsets[index] ?? 0;

    if (!entry || !nameBytes) {
      continue;
    }

    view.setUint32(cursor, ZIP_CDH_SIG, true);
    view.setUint16(cursor + 4, 20, true);
    view.setUint16(cursor + 6, 20, true);
    view.setUint16(cursor + 8, 0x0800, true);
    view.setUint16(cursor + 10, entry.method, true);
    view.setUint16(cursor + 12, DOS_TIME, true);
    view.setUint16(cursor + 14, DOS_DATE, true);
    view.setUint32(cursor + 16, entry.crc32, true);
    view.setUint32(cursor + 20, entry.compressedSize, true);
    view.setUint32(cursor + 24, entry.uncompressedSize, true);
    view.setUint16(cursor + 28, nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true);
    view.setUint16(cursor + 32, 0, true);
    view.setUint16(cursor + 34, 0, true);
    view.setUint16(cursor + 36, 0, true);
    view.setUint32(cursor + 38, 0, true);
    view.setUint32(cursor + 42, lfhOffset, true);
    output.set(nameBytes, cursor + 46);
    cursor += 46 + nameBytes.length;
  }

  view.setUint32(cursor, ZIP_EOCD_SIG, true);
  view.setUint16(cursor + 4, 0, true);
  view.setUint16(cursor + 6, 0, true);
  view.setUint16(cursor + 8, entries.length, true);
  view.setUint16(cursor + 10, entries.length, true);
  view.setUint32(cursor + 12, cdTotal, true);
  view.setUint32(cursor + 16, cdStart, true);
  view.setUint16(cursor + 20, 0, true);

  return output;
}

/** Encode one string entry for an Android AXML string pool (UTF-8 or UTF-16LE). */
function encodeAxmlString(value: string, isUtf8: boolean): Uint8Array {
  if (isUtf8) {
    const utf8 = textEncoder.encode(value);
    const charLen = value.length;
    const byteLen = utf8.length;

    if (charLen >= 0x80 || byteLen >= 0x80) {
      throw new Error("Version string exceeds short AXML UTF-8 length.");
    }

    const result = new Uint8Array(2 + byteLen + 1);

    result[0] = charLen;
    result[1] = byteLen;
    result.set(utf8, 2);
    result[2 + byteLen] = 0;

    return result;
  }

  const charLen = value.length;

  if (charLen >= 0x8000) {
    throw new Error("Version string exceeds short AXML UTF-16 length.");
  }

  const result = new Uint8Array(2 + charLen * 2 + 2);
  const view = new DataView(result.buffer);

  view.setUint16(0, charLen, true);

  for (let index = 0; index < charLen; index += 1) {
    view.setUint16(2 + index * 2, value.charCodeAt(index), true);
  }

  view.setUint16(2 + charLen * 2, 0, true);

  return result;
}

/**
 * Append `versionName` to the AXML string pool and repoint only the `<manifest>`
 * element's `android:versionName` attribute to the new string index.
 */
function patchManifestVersionName(
  axml: Uint8Array,
  versionName: string,
): Uint8Array {
  const view = new DataView(axml.buffer, axml.byteOffset, axml.byteLength);

  if (view.getUint16(0, true) !== RES_XML_TYPE) {
    throw new Error("AndroidManifest.xml is not a binary AXML document.");
  }

  const headerSize = view.getUint16(2, true);
  const spOffset = headerSize;

  if (view.getUint16(spOffset, true) !== RES_STRING_POOL_TYPE) {
    throw new Error("AndroidManifest.xml does not start with a string pool.");
  }

  const spHeaderSize = view.getUint16(spOffset + 2, true);
  const spChunkSize = view.getUint32(spOffset + 4, true);
  const stringCount = view.getUint32(spOffset + 8, true);
  const styleCount = view.getUint32(spOffset + 12, true);
  const flags = view.getUint32(spOffset + 16, true);
  const stringsStart = view.getUint32(spOffset + 20, true);
  const stylesStart = view.getUint32(spOffset + 24, true);
  const isUtf8 = (flags & UTF8_FLAG) !== 0;

  const oldStringsDataStart = spOffset + stringsStart;

  const oldStringsDataEnd =
    styleCount > 0 ? spOffset + stylesStart : spOffset + spChunkSize;

  const oldStringsData = axml.subarray(oldStringsDataStart, oldStringsDataEnd);

  const oldStylesData =
    styleCount > 0
      ? axml.subarray(spOffset + stylesStart, spOffset + spChunkSize)
      : new Uint8Array(0);

  const encodedVersion = encodeAxmlString(versionName, isUtf8);
  const rawNewStringsLen = oldStringsData.length + encodedVersion.length;
  const paddedNewStringsLen = (rawNewStringsLen + 3) & ~3;
  const newStringsData = new Uint8Array(paddedNewStringsLen);

  newStringsData.set(oldStringsData, 0);
  newStringsData.set(encodedVersion, oldStringsData.length);

  const newStringIndex = stringCount;
  const newStringCount = stringCount + 1;
  const newStringsStart = spHeaderSize + (newStringCount + styleCount) * 4;

  const newStylesStart =
    styleCount > 0 ? newStringsStart + newStringsData.length : 0;

  const newSpChunkSize =
    newStringsStart + newStringsData.length + oldStylesData.length;

  const restStart = spOffset + spChunkSize;
  const restBytes = new Uint8Array(axml.subarray(restStart));

  const restView = new DataView(
    restBytes.buffer,
    restBytes.byteOffset,
    restBytes.byteLength,
  );

  // Locate the string pool index for android:versionName (0x0101021c) in the resource map,
  // then update only that attribute in the <manifest> start element.
  let versionNameAttrIndex = -1;
  let patched = false;
  let cursor = 0;

  while (cursor + 8 <= restBytes.length) {
    const chunkType = restView.getUint16(cursor, true);
    const chunkHeaderSize = restView.getUint16(cursor + 2, true);
    const chunkSize = restView.getUint32(cursor + 4, true);

    if (chunkSize < 8) {
      break;
    }

    if (chunkType === RES_XML_RESOURCE_MAP_TYPE) {
      const idCount = Math.floor((chunkSize - chunkHeaderSize) / 4);

      for (let index = 0; index < idCount; index += 1) {
        if (
          restView.getUint32(cursor + chunkHeaderSize + index * 4, true) ===
          ATTR_VERSION_NAME_RES_ID
        ) {
          versionNameAttrIndex = index;
          break;
        }
      }
    } else if (
      chunkType === RES_XML_START_ELEMENT_TYPE &&
      versionNameAttrIndex >= 0
    ) {
      const attrStart = restView.getUint16(cursor + chunkHeaderSize + 8, true);
      const attrSize = restView.getUint16(cursor + chunkHeaderSize + 10, true);
      const attrCount = restView.getUint16(cursor + chunkHeaderSize + 12, true);

      for (let index = 0; index < attrCount; index += 1) {
        const attrOffset =
          cursor + chunkHeaderSize + attrStart + index * attrSize;

        const nameIndex = restView.getInt32(attrOffset + 4, true);

        if (nameIndex === versionNameAttrIndex) {
          restView.setInt32(attrOffset + 8, newStringIndex, true);
          restView.setUint8(attrOffset + 15, TYPE_STRING);
          restView.setInt32(attrOffset + 16, newStringIndex, true);
          patched = true;
          break;
        }
      }

      break;
    }

    cursor += chunkSize;
  }

  if (!patched) {
    throw new Error(
      "Could not find android:versionName attribute in AndroidManifest.xml.",
    );
  }

  // Assemble the updated AXML file.
  const totalSize = headerSize + newSpChunkSize + restBytes.length;
  const output = new Uint8Array(totalSize);
  const outView = new DataView(output.buffer);

  output.set(axml.subarray(0, headerSize), 0);
  outView.setUint32(4, totalSize, true);

  outView.setUint16(spOffset, RES_STRING_POOL_TYPE, true);
  outView.setUint16(spOffset + 2, spHeaderSize, true);
  outView.setUint32(spOffset + 4, newSpChunkSize, true);
  outView.setUint32(spOffset + 8, newStringCount, true);
  outView.setUint32(spOffset + 12, styleCount, true);
  outView.setUint32(spOffset + 16, flags & ~SORTED_FLAG, true);
  outView.setUint32(spOffset + 20, newStringsStart, true);
  outView.setUint32(spOffset + 24, newStylesStart, true);

  const oldOffsetsStart = spOffset + spHeaderSize;
  const oldStringOffsetsLen = stringCount * 4;
  const oldStyleOffsetsLen = styleCount * 4;

  output.set(
    axml.subarray(oldOffsetsStart, oldOffsetsStart + oldStringOffsetsLen),
    oldOffsetsStart,
  );
  outView.setUint32(
    oldOffsetsStart + oldStringOffsetsLen,
    oldStringsData.length,
    true,
  );

  if (oldStyleOffsetsLen > 0) {
    output.set(
      axml.subarray(
        oldOffsetsStart + oldStringOffsetsLen,
        oldOffsetsStart + oldStringOffsetsLen + oldStyleOffsetsLen,
      ),
      oldOffsetsStart + newStringCount * 4,
    );
  }

  output.set(newStringsData, spOffset + newStringsStart);

  if (oldStylesData.length > 0) {
    output.set(oldStylesData, spOffset + newStylesStart);
  }

  output.set(restBytes, spOffset + newSpChunkSize);

  return output;
}

/** Build a canonical sorted list of res/ assets from an expo-updates app.manifest. */
function extractResourceSignature(manifestJson: string): string[] {
  const parsed = parseJson(manifestJson);
  const assets = jsonArray(parsed, "assets");
  const signature: string[] = [];

  for (const asset of assets) {
    const folder = jsonString(asset, "resourcesFolder");
    const filename = jsonString(asset, "resourcesFilename");
    const scale = jsonNumber(asset, "scale");
    const hash = jsonString(asset, "packagerHash");

    signature.push(`${folder}/${filename}@${scale}:${hash}`);
  }

  signature.sort();

  return signature;
}

/** Locate the newest installed Android SDK build-tools directory containing aapt2/zipalign/apksigner. */
function findBuildToolsDir(): string {
  const androidHome =
    process.env.ANDROID_HOME ??
    process.env.ANDROID_SDK_ROOT ??
    join(process.env.HOME ?? "", "Android/Sdk");

  const buildToolsRoot = join(androidHome, "build-tools");

  if (!existsSync(buildToolsRoot)) {
    throw new Error(
      `Android SDK build-tools directory not found at ${buildToolsRoot}.`,
    );
  }

  const versions = readdirSync(buildToolsRoot)
    .filter((entry) => !entry.startsWith("."))
    .sort((left, right) =>
      right.localeCompare(left, undefined, { numeric: true }),
    );

  for (const version of versions) {
    const candidate = join(buildToolsRoot, version);

    if (
      existsSync(join(candidate, "aapt2")) &&
      existsSync(join(candidate, "zipalign")) &&
      existsSync(join(candidate, "apksigner"))
    ) {
      return candidate;
    }
  }

  throw new Error(
    `No Android build-tools with aapt2/zipalign/apksigner found in ${buildToolsRoot}.`,
  );
}

/** Recursively list all files under `directory`, returning paths relative to `directory`. */
function listRelativeFiles(directory: string, prefix = ""): string[] {
  if (!existsSync(directory)) {
    return [];
  }

  const results: string[] = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      results.push(...listRelativeFiles(join(directory, entry.name), rel));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }

  results.sort();

  return results;
}

/** True when `entryName` is an APK v1/JAR signature file that apksigner must replace. */
function isJarSignatureEntry(entryName: string): boolean {
  if (!entryName.startsWith("META-INF/")) {
    return false;
  }

  const rest = entryName.slice("META-INF/".length);

  if (rest.includes("/")) {
    return false;
  }

  return (
    rest === "MANIFEST.MF" ||
    rest.endsWith(".SF") ||
    rest.endsWith(".RSA") ||
    rest.endsWith(".DSA") ||
    rest.endsWith(".EC")
  );
}

/** Assert the Hermes bytecode header on a compiled bundle. */
function hasHermesMagic(bytes: Uint8Array): boolean {
  if (bytes.length < HERMES_MAGIC.length) {
    return false;
  }

  for (let index = 0; index < HERMES_MAGIC.length; index += 1) {
    if (bytes[index] !== HERMES_MAGIC[index]) {
      return false;
    }
  }

  return true;
}

/** Resolve host platform directory name for `hermesc`. */
function hermesHostDir(): string {
  if (process.platform === "darwin") {
    return "osx-bin";
  }

  if (process.platform === "linux") {
    return "linux64-bin";
  }

  throw new Error(`Unsupported host platform: ${process.platform}`);
}

/** An entry's bytes, without the parts that differ between two faithful builds. */
function comparableBytes(entry: ZipEntry): Uint8Array {
  const bytes = inflateEntry(entry);

  if (entry.name !== "assets/index.android.bundle") {
    return bytes;
  }

  // Hermes records a hash of its input after the header, and one of itself at the end.
  // The input differs only by the source map comment Gradle's bundle ends with.
  const copy = new Uint8Array(bytes.subarray(0, bytes.length - 20));

  copy.fill(0, 12, 32);

  return copy;
}

/**
 * Metro numbers the modules of the editor pages in the order it finds them, so their
 * chunk names differ between builds. The pages, file count and total size still match,
 * and each page must find its scripts.
 */
function assertSameEditors(before: ZipEntry[], after: ZipEntry[]) {
  const totalsOf = (entries: ZipEntry[]) => {
    const pages: string[] = [];
    let count = 0;
    let size = 0;

    for (const entry of entries) {
      if (entry.name.startsWith(EDITOR_BUNDLES)) {
        count += 1;
        size += entry.uncompressedSize;

        if (entry.name.endsWith(".html")) {
          pages.push(entry.name);
        }
      }
    }

    return { pages: pages.sort().join(), count, size };
  };

  const expected = totalsOf(before);
  const actual = totalsOf(after);

  if (
    expected.pages !== actual.pages ||
    expected.count !== actual.count ||
    Math.abs(expected.size - actual.size) > expected.size / 1000
  ) {
    throw new Error(
      `The repack does not rebuild the editor pages: ${actual.count} files of ${actual.size} bytes, not ${expected.count} of ${expected.size}.`,
    );
  }

  const names = new Set(after.map(({ name }) => name));

  for (const entry of after) {
    if (
      !entry.name.startsWith(EDITOR_BUNDLES) ||
      !entry.name.endsWith(".html")
    ) {
      continue;
    }

    const html = textDecoder.decode(inflateEntry(entry));

    for (const [, script] of html.matchAll(/src="\.\/([^"]+\.js)"/gu)) {
      if (!names.has(`${EDITOR_BUNDLES}${script}`)) {
        throw new Error(`${entry.name} asks for a missing script: ${script}`);
      }
    }
  }
}

/** Fails unless `after` holds the files of `before`, apart from version and build time. */
function assertSameFiles(before: ZipEntry[], after: ZipEntry[]) {
  const comparable = (entries: ZipEntry[]) =>
    new Map(
      entries.flatMap((entry) =>
        entry.name === "AndroidManifest.xml" ||
        entry.name === "assets/app.manifest" ||
        entry.name.startsWith(EDITOR_BUNDLES) ||
        isJarSignatureEntry(entry.name)
          ? []
          : [[entry.name, entry] as const],
      ),
    );

  const expected = comparable(before);
  const actual = comparable(after);

  const changed = [...new Set([...expected.keys(), ...actual.keys()])].filter(
    (name) => {
      const left = expected.get(name);
      const right = actual.get(name);

      return (
        !left ||
        !right ||
        Buffer.compare(comparableBytes(left), comparableBytes(right)) !== 0
      );
    },
  );

  if (changed.length > 0) {
    throw new Error(
      `The repack does not rebuild this APK: ${changed.slice(0, 10).join(", ")}`,
    );
  }
}

async function repackApk(
  baseApkPath: string,
  outputApkPath: string,
  targetVersion: string,
  expectedRuntime: string,
  isExpectedSame: boolean,
) {
  const keystorePath = join(PROJECT_ROOT, "android/app/debug.keystore");
  const buildToolsDir = findBuildToolsDir();
  const aapt2 = join(buildToolsDir, "aapt2");
  const zipalign = join(buildToolsDir, "zipalign");
  const apksigner = join(buildToolsDir, "apksigner");

  if (!existsSync(baseApkPath)) {
    fallback(`Base APK not found at ${baseApkPath}.`);
  }

  if (!existsSync(keystorePath)) {
    fallback(`Keystore not found at ${keystorePath}.`);
  }

  // 1. Read the base APK and check its embedded runtime fingerprint and manifest.
  const baseBytes = await Bun.file(baseApkPath).bytes();
  const baseEntries = readZipEntries(baseBytes);
  const baseByName = new Map(baseEntries.map((entry) => [entry.name, entry]));

  const fingerprintEntry = baseByName.get("assets/fingerprint");

  if (!fingerprintEntry) {
    fallback("Base APK has no assets/fingerprint.");
  }

  const baseFingerprint = textDecoder
    .decode(inflateEntry(fingerprintEntry))
    .trim();

  if (baseFingerprint !== expectedRuntime) {
    fallback(
      `Base APK runtime ${baseFingerprint} does not match ${expectedRuntime}.`,
    );
  }

  const baseManifestEntry = baseByName.get("assets/app.manifest");
  const baseAndroidManifestEntry = baseByName.get("AndroidManifest.xml");

  if (!baseManifestEntry || !baseAndroidManifestEntry) {
    fallback("Base APK is missing assets/app.manifest or AndroidManifest.xml.");
  }

  const baseResourceSignature = extractResourceSignature(
    textDecoder.decode(inflateEntry(baseManifestEntry)),
  );

  // 2. Build the fresh JS bundle, Hermes bytecode, DOM web bundles, app.manifest, and app.config.
  const tempRoot = process.env.RUNNER_TEMP ?? "/var/tmp";
  const workDir = await mkdtemp(join(tempRoot, "lunarscribe-repack-"));

  try {
    const assetsDir = join(workDir, "assets");
    const resDir = join(workDir, "res");
    const updatesDir = join(workDir, "updates");
    const configDir = join(workDir, "config");

    await $`mkdir -p ${assetsDir} ${resDir} ${updatesDir} ${configDir}`.quiet();

    const fromProject = createRequire(join(PROJECT_ROOT, "package.json"));
    const fromExpo = createRequire(fromProject.resolve("expo/package.json"));

    const fromReactNative = createRequire(
      fromProject.resolve("react-native/package.json"),
    );

    const expoCli = fromExpo.resolve("@expo/cli");

    const hermesCompilerDir = dirname(
      fromReactNative.resolve("hermes-compiler/package.json"),
    );

    const hermesc = join(
      hermesCompilerDir,
      "hermesc",
      hermesHostDir(),
      "hermesc",
    );

    const expoUpdatesDir = dirname(
      fromProject.resolve("expo-updates/package.json"),
    );

    const expoConstantsDir = dirname(
      fromProject.resolve("expo-constants/package.json"),
    );

    const entryFile = (
      await $`node -e "require('expo/scripts/resolveAppEntry')" ${PROJECT_ROOT} android absolute`
        .cwd(PROJECT_ROOT)
        .text()
    ).trim();

    const bundlePath = join(assetsDir, "index.android.bundle");
    const bytecodePath = `${bundlePath}.hbc`;

    // The arguments React Native's Gradle plugin passes; Hermes does the minifying.
    await $`node ${expoCli} export:embed --platform android --dev false --entry-file ${entryFile} --bundle-output ${bundlePath} --assets-dest ${resDir} --minify false`
      .cwd(PROJECT_ROOT)
      .env({ ...process.env, NODE_ENV: "production" });

    // Compile Hermes bytecode, generate expo-updates app.manifest, and serialize
    // expo-constants app.config concurrently; each writes to a distinct path.
    await Promise.all([
      $`${hermesc} -w -emit-binary -max-diagnostic-width=80 -O -g0 -out ${bytecodePath} ${bundlePath}`.cwd(
        PROJECT_ROOT,
      ),
      $`node ${join(expoUpdatesDir, "utils/build/createUpdatesResources.js")} android ${PROJECT_ROOT} ${updatesDir} all ${entryFile}`
        .cwd(PROJECT_ROOT)
        .env({
          ...process.env,
          NODE_ENV: "production",
          EXPO_UPDATES_FINGERPRINT_OVERRIDE: expectedRuntime,
        }),
      $`node ${join(expoConstantsDir, "scripts/build/getAppConfig.js")} ${PROJECT_ROOT} ${configDir}`
        .cwd(PROJECT_ROOT)
        .env({ ...process.env, NODE_ENV: "production" }),
    ]);

    const bytecodeBytes = await Bun.file(bytecodePath).bytes();

    if (!hasHermesMagic(bytecodeBytes)) {
      throw new Error("Compiled bundle does not have Hermes bytecode header.");
    }

    // 3. Verify embedded res/ assets match the base APK's resource table.
    const nextManifestBytes = await Bun.file(
      join(updatesDir, "app.manifest"),
    ).bytes();

    const nextResourceSignature = extractResourceSignature(
      textDecoder.decode(nextManifestBytes),
    );

    if (
      baseResourceSignature.length !== nextResourceSignature.length ||
      baseResourceSignature.some(
        (item, index) => item !== nextResourceSignature[index],
      )
    ) {
      fallback(
        "Embedded Android res/ assets changed; full Gradle build required to update resources.arsc.",
      );
    }

    // 4. Patch android:versionName in AndroidManifest.xml and repack the APK ZIP.
    const patchedManifestBytes = patchManifestVersionName(
      inflateEntry(baseAndroidManifestEntry),
      targetVersion,
    );

    const nextAppConfigBytes = await Bun.file(
      join(configDir, "app.config"),
    ).bytes();

    const replacedEntries: ZipEntry[] = [];

    for (const entry of baseEntries) {
      if (
        entry.name === "AndroidManifest.xml" ||
        entry.name === "assets/index.android.bundle" ||
        entry.name === "assets/app.manifest" ||
        entry.name === "assets/app.config" ||
        entry.name.startsWith(EDITOR_BUNDLES) ||
        isJarSignatureEntry(entry.name)
      ) {
        continue;
      }

      replacedEntries.push(entry);
    }

    replacedEntries.push(
      createZipEntry("AndroidManifest.xml", patchedManifestBytes, false),
      createZipEntry("assets/index.android.bundle", bytecodeBytes, true),
      createZipEntry("assets/app.manifest", nextManifestBytes, false),
      createZipEntry("assets/app.config", nextAppConfigBytes, false),
    );

    const wwwBundleDir = join(assetsDir, "www.bundle");

    for (const relPath of listRelativeFiles(wwwBundleDir)) {
      const fileBytes = await Bun.file(join(wwwBundleDir, relPath)).bytes();

      replacedEntries.push(
        createZipEntry(`${EDITOR_BUNDLES}${relPath}`, fileBytes, false),
      );
    }

    const unsignedApk = join(workDir, "unsigned.apk");
    const alignedApk = join(workDir, "aligned.apk");
    const resolvedOut = resolve(outputApkPath);

    await Bun.write(unsignedApk, writeZipEntries(replacedEntries));
    await $`${zipalign} -f -P 16 4 ${unsignedApk} ${alignedApk}`.quiet();
    await $`${apksigner} sign --ks ${keystorePath} --ks-pass pass:android --ks-key-alias androiddebugkey --key-pass pass:android --v1-signing-enabled false --v2-signing-enabled true --out ${resolvedOut} ${alignedApk}`.quiet();

    // 5. Fail-closed verification of the signed output APK.
    await $`${apksigner} verify --verbose ${resolvedOut}`.quiet();
    await $`${zipalign} -c -P 16 4 ${resolvedOut}`.quiet();

    const badging = await $`${aapt2} dump badging ${resolvedOut}`.text();
    const firstLine = badging.split("\n")[0] ?? "";
    const expectedPrefix = `package: name='${EXPECTED_PACKAGE}' versionCode='${EXPECTED_VERSION_CODE}' versionName='${targetVersion}'`;

    if (!firstLine.startsWith(expectedPrefix)) {
      throw new Error(
        `Repacked APK badging mismatch.\nExpected: ${expectedPrefix}\nActual:   ${firstLine}`,
      );
    }

    const outEntries = readZipEntries(await Bun.file(resolvedOut).bytes());
    const outByName = new Map(outEntries.map((entry) => [entry.name, entry]));
    const outBundle = outByName.get("assets/index.android.bundle");
    const outResources = outByName.get("resources.arsc");
    const outFingerprint = outByName.get("assets/fingerprint");

    if (!outBundle || outBundle.method !== ZIP_STORED) {
      throw new Error(
        "assets/index.android.bundle must be stored uncompressed.",
      );
    }

    if (!outResources || outResources.method !== ZIP_STORED) {
      throw new Error("resources.arsc must be stored uncompressed.");
    }

    if (
      !outFingerprint ||
      textDecoder.decode(inflateEntry(outFingerprint)).trim() !==
        expectedRuntime
    ) {
      throw new Error("Repacked APK fingerprint verification failed.");
    }

    if (isExpectedSame) {
      assertSameFiles(baseEntries, outEntries);
      assertSameEditors(baseEntries, outEntries);
    }

    console.log(
      `Repacked APK ${resolvedOut} (version ${targetVersion}, runtime ${expectedRuntime}, ${outEntries.length} entries).`,
    );
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

const [baseApk, outputApk, versionName, runtime, option] = Bun.argv.slice(2);

if (!baseApk || !outputApk || !versionName || !runtime) {
  throw new Error(
    "Usage: bun scripts/repack-apk.ts <base-apk> <output-apk> <version-name> <runtime> [--expect-same]",
  );
}

await repackApk(
  resolve(baseApk),
  resolve(outputApk),
  versionName,
  runtime,
  option === "--expect-same",
);
