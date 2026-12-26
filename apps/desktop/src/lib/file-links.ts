import type { FileLink } from "@lunarscribe/components/editor/markdown-editor";
import { toast } from "@lunarscribe/components/ui/toast";
import {
  getFileExtension,
  isTextFile,
  isPdfFileName,
} from "@lunarscribe/utils/file-kinds";
import { resolveRelativeImagePath } from "@lunarscribe/utils/images";
import { folderOf } from "@lunarscribe/utils/saved-paths";

import { useBufferStore } from "@/stores/buffer-store";

/** The buffer a link was clicked in; its file's folder anchors relative links. */
export type LinkSource = {
  fileName: string | null;
  folder: string;
  externalPath: string | null;
};

type LinkedSection = {
  fileName: string | null;
  externalPath: string | null;
  section: string;
};

/** The file a link is opening, and the heading to jump to once its editor mounts. */
let pending: LinkedSection | null = null;

/**
 * The `#section` of the link that opened `buffer`, read when its editor mounts. Any
 * mount takes the pending section, so one left by a failed open cannot jump later.
 */
export function takeLinkedSection(buffer: LinkSource) {
  const taken = pending;

  pending = null;

  return taken !== null &&
    taken.fileName === buffer.fileName &&
    taken.externalPath === buffer.externalPath
    ? taken.section
    : null;
}

/** `text` with `%`-escapes decoded, or as is when it has a malformed one. */
function decodeEscapes(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Whether a link that names no file reads as a web address, such as `example.com` or
 * `www.example.com/page?q=1`, rather than a missing note such as `plan.md`.
 */
function isWebAddress(path: string) {
  const host = path.split(/[/?]/u)[0] ?? "";

  return (
    /^[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}$/iu.test(host) &&
    getFileExtension(host) === null &&
    !isPdfFileName(host)
  );
}

/** The saved file `path` points to from `folder`, else from the top level; a name can leave out `.md`. */
async function findSavedFile(folder: string, path: string) {
  const { files } = await window.lunarscribe.listFiles();
  const saved = new Set(files);
  const written = [...new Set([path, decodeEscapes(path)])];

  for (const base of [folder, ""]) {
    for (const candidate of written.flatMap((name) => [name, `${name}.md`])) {
      const name = resolveRelativeImagePath(base, candidate);

      if (name !== null && saved.has(name)) {
        return name;
      }
    }
  }

  return null;
}

/** `path` resolved on disk next to the external file at `externalPath`; a name can leave out `.md`. */
function resolveExternalPath(externalPath: string, path: string) {
  const decoded = decodeEscapes(path);

  const parts = decoded.startsWith("/")
    ? []
    : externalPath.split("/").slice(0, -1);

  for (const part of decoded.split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part !== "" && part !== ".") {
      parts.push(part);
    }
  }

  const resolved = `/${parts.filter(Boolean).join("/")}`;

  return getFileExtension(resolved) === null && !isPdfFileName(resolved)
    ? `${resolved}.md`
    : resolved;
}

/** Reports a link that names no file. */
function showNotFound(path: string) {
  toast.add({
    type: "error",
    title: "File not found",
    description: `Lunarscribe couldn't find “${path}”.`,
  });
}

/**
 * Opens the file a relative link in `source` points to, jumping to its section once its
 * editor mounts. Links in an external file resolve next to it on disk. A link that names
 * no file but reads as a web address opens in the browser. Resolves true when the link
 * points to `source` itself, so its editor jumps instead.
 */
export async function openFileLink(
  source: LinkSource,
  { path, section, webUrl }: FileLink,
) {
  const { openFile, openExternalFiles } = useBufferStore.getState();

  pending = null;

  if (source.externalPath !== null) {
    // Main cannot list the folder of an external file, so a web-like link goes to the browser.
    if (isWebAddress(path)) {
      window.open(webUrl, "_blank", "noopener");

      return false;
    }

    const linked = resolveExternalPath(source.externalPath, path);

    if (linked === source.externalPath) {
      return true;
    }

    if (!isTextFile(linked) && !isPdfFileName(linked)) {
      showNotFound(path);

      return false;
    }

    pending =
      section === null || isPdfFileName(linked)
        ? null
        : { fileName: null, externalPath: linked, section };
    await openExternalFiles([linked]);

    return false;
  }

  const folder =
    source.fileName === null ? source.folder : folderOf(source.fileName);

  const name = await findSavedFile(folder, path);

  if (name === null) {
    if (isWebAddress(path)) {
      window.open(webUrl, "_blank", "noopener");
    } else {
      showNotFound(path);
    }

    return false;
  }

  if (name === source.fileName) {
    return true;
  }

  // Only a text file opens in the markdown editor, which reads the section.
  pending =
    section !== null && isTextFile(name)
      ? { fileName: name, externalPath: null, section }
      : null;

  try {
    await openFile(name);
  } catch (error) {
    pending = null;
    toast.add({
      type: "error",
      title: "Unable to open the file",
      description: error instanceof Error ? error.message : String(error),
    });
  }

  return false;
}
