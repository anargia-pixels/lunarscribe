import {
  type FileExtension,
  getFileExtension,
  isPdfFileName,
  isSyncedFileName,
  isViewedFileName,
  stemOf,
  toFileStem,
} from "@lunarscribe/utils/file-kinds";
import type { FileSearchMatch } from "@lunarscribe/utils/file-search";
import { imageMimeType, isImageFileName } from "@lunarscribe/utils/images";
import { createOperationQueue } from "@lunarscribe/utils/operation-queue";
import {
  baseNameOf,
  folderOf,
  isSafeSavedPath,
  joinSavedPath,
  toFolderName,
} from "@lunarscribe/utils/saved-paths";
import type { SavedEntries } from "@lunarscribe/utils/saved-paths";
import { isSameSyncContent } from "@lunarscribe/utils/sync/types";
import type { SyncContent } from "@lunarscribe/utils/sync/types";
import { Directory, File, FileMode, Paths } from "expo-file-system";

/** Saved markdown and drawings, in `lunarscribe/` inside the app's Documents folder. */
const folder = new Directory(Paths.document, "lunarscribe");

// Every write goes through one queue, so a save never races a rename or delete.
const queueFileOperation = createOperationQueue();

const FOLDER_KEY = "documents-folder";

/** The parts of a saved path; rejects paths that would leave the folder. */
function partsOf(name: string) {
  if (!isSafeSavedPath(name)) {
    throw new Error(`The path ${JSON.stringify(name)} is not a saved file.`);
  }

  return name.split("/");
}

function fileOf(name: string) {
  return new File(folder, ...partsOf(name));
}

function directoryOf(path: string) {
  return path ? new Directory(folder, ...partsOf(path)) : folder;
}

/** Creates the folder that will hold `name`, with any folders above it. */
function ensureParent(name: string) {
  const parent = directoryOf(folderOf(name));

  if (!parent.exists) {
    parent.create({ intermediates: true, idempotent: true });
  }
}

/** `<stem><extension>` in `parent`, or `<stem>_1<extension>`, ... when another file has it. */
function availableName(
  parent: string,
  stem: string,
  extension: string,
  previousName: string | null,
) {
  let name = joinSavedPath(parent, `${stem}${extension}`);

  for (
    let suffix = 1;
    name !== previousName && fileOf(name).exists;
    suffix += 1
  ) {
    name = joinSavedPath(parent, `${stem}_${suffix}${extension}`);
  }

  return name;
}

/** A saved file's extension, kept when it moves; images and PDFs keep theirs as written. */
function extensionOf(name: string) {
  return (
    getFileExtension(name) ??
    (isViewedFileName(name) ? name.slice(name.lastIndexOf(".")) : "")
  );
}

/** The `file://` URI of a saved image, for native image views; null when it is missing. */
export function imageUri(name: string) {
  const file = fileOf(name);

  return file.exists ? file.uri : null;
}

/** A saved SVG's markup, for the SVG renderer; native image views cannot draw SVG. */
export function readSvg(name: string) {
  return queueFileOperation(FOLDER_KEY, () => fileOf(name).text());
}

function removeFile(name: string) {
  const file = fileOf(name);

  if (file.exists) {
    file.delete();
  }
}

function ensureFolder() {
  if (!folder.exists) {
    folder.create({ intermediates: true, idempotent: true });
  }
}

/**
 * Saved files and folders, named by their paths and sorted; hidden entries are skipped.
 * `isListed` picks the files by name: markdown, drawings, images, and PDFs unless set.
 */
export function listEntries(
  isListed = (name: string) =>
    getFileExtension(name) !== null || isViewedFileName(name),
): SavedEntries {
  ensureFolder();

  const entries: SavedEntries = { files: [], folders: [] };

  function walk(directory: Directory, relative: string) {
    for (const entry of directory.list()) {
      if (entry.name.startsWith(".")) {
        continue;
      }

      const path = joinSavedPath(relative, entry.name);

      if (entry instanceof Directory) {
        entries.folders.push(path);
        walk(entry, path);
      } else if (isListed(entry.name)) {
        entries.files.push(path);
      }
    }
  }

  walk(folder, "");
  entries.files.sort((left, right) => left.localeCompare(right));
  entries.folders.sort((left, right) => left.localeCompare(right));

  return entries;
}

/** Saved notes, drawings, image, and PDF paths, sorted. */
export function listFiles() {
  return listEntries().files;
}

/** Every saved image path, for resolving embeds. */
export function listImageNames() {
  return listEntries(isImageFileName).files;
}

/** A saved image as a data URL the editor page can load, or null when it is missing. */
export async function readImageDataUrl(name: string) {
  const file = fileOf(name);

  return file.exists
    ? `data:${imageMimeType(name)};base64,${await file.base64()}`
    : null;
}

/** A saved PDF's size in bytes, or null when it is missing. */
export function readPdfSize(name: string) {
  return queueFileOperation(FOLDER_KEY, async () => {
    const file = fileOf(name);

    return file.exists ? file.size : null;
  });
}

/**
 * Up to `length` bytes of a saved PDF from `offset`, as base64, so a large file reaches
 * the PDF page in pieces rather than as one huge string.
 */
export function readPdfChunk(name: string, offset: number, length: number) {
  return queueFileOperation(FOLDER_KEY, async () => {
    const handle = fileOf(name).open(FileMode.ReadOnly);

    try {
      handle.offset = offset;

      const bytes = handle.readBytes(length);
      let binary = "";

      // In slices, as one call takes only so many arguments.
      for (let start = 0; start < bytes.length; start += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
      }

      return btoa(binary);
    } finally {
      handle.close();
    }
  });
}

/**
 * Copies `from` over `to`. The native copy streams the file, so a large one never has to
 * fit in memory. It fails for some `content:` sources, which are read and written instead.
 */
async function copyContents(from: File, to: File) {
  try {
    await from.copy(to, { overwrite: true });
  } catch (error) {
    console.warn("Unable to copy the picked file, reading it instead.", error);
    to.write(await from.bytes());
  }
}

/**
 * Copies a PDF into the top folder as `fileName`, never over another file, and returns its
 * name. A PDF already saved under that name is reused, so opening it again adds no copy.
 */
export function importPdf(source: File, fileName: string) {
  return queueFileOperation(FOLDER_KEY, async () => {
    ensureFolder();

    const title = fileName.replace(/\.pdf$/iu, "");

    const stem = toFileStem(title).replace(/^\.+/u, "") || "document";
    // Hidden, so a copy that is not finished is never listed.
    const copy = new File(folder, ".import.pdf");

    try {
      await copyContents(source, copy);

      // Also the numbered names, as another PDF may already hold `<stem>.pdf`.
      const saved = folder.list().find((entry) => {
        const isSameStem =
          entry.name === `${stem}.pdf` ||
          (entry.name.startsWith(`${stem}_`) &&
            /^\d+\.pdf$/u.test(entry.name.slice(stem.length + 1)));

        return (
          isSameStem &&
          entry instanceof File &&
          entry.size === copy.size &&
          entry.md5 === copy.md5
        );
      });

      if (saved) {
        return saved.name;
      }

      const name = availableName("", stem, ".pdf", null);

      await copy.move(fileOf(name));

      return name;
    } finally {
      // `move` points `copy` at the new file, so only a leftover is removed.
      const leftover = new File(folder, ".import.pdf");

      if (leftover.exists) {
        leftover.delete();
      }
    }
  });
}

export function readFile(name: string) {
  return queueFileOperation(FOLDER_KEY, () => fileOf(name).text());
}

/**
 * Writes `<title><extension>` in the folder of `previousName`, or in `parent` for a new
 * file, removing `previousName` if the title changed. Never overwrites another file: on
 * a clash it uses `<title>_N<extension>`. Returns the name saved under.
 */
export function saveFile(
  previousName: string | null,
  parent: string,
  title: string,
  extension: FileExtension,
  content: string,
) {
  return queueFileOperation(FOLDER_KEY, async () => {
    ensureFolder();

    const stem = toFileStem(title) || "untitled";

    const name = availableName(
      previousName === null ? parent : folderOf(previousName),
      stem,
      extension,
      previousName,
    );

    ensureParent(name);
    fileOf(name).write(content);

    if (previousName && previousName !== name) {
      removeFile(previousName);
    }

    return name;
  });
}

export function deleteFile(name: string) {
  return queueFileOperation(FOLDER_KEY, async () => removeFile(name));
}

/** Moves a saved file into `parent` (`""` for the top level); returns its new name. */
export function moveFile(name: string, parent: string) {
  return queueFileOperation(FOLDER_KEY, async () => {
    if (folderOf(name) === parent) {
      return name;
    }

    const moved = availableName(parent, stemOf(name), extensionOf(name), null);

    ensureParent(moved);
    await fileOf(name).move(fileOf(moved));

    return moved;
  });
}

/** Renames a saved image or PDF to `<title><its extension>` in its folder; returns its new name. */
export function renameViewedFile(name: string, title: string) {
  return queueFileOperation(FOLDER_KEY, async () => {
    const stem = toFileStem(title);

    if (!stem || stem.startsWith(".")) {
      throw new Error("Enter a name for the file.");
    }

    const renamed = availableName(
      folderOf(name),
      stem,
      extensionOf(name),
      name,
    );

    if (renamed !== name) {
      await fileOf(name).move(fileOf(renamed));
    }

    return renamed;
  });
}

/** A folder path nothing uses yet, so creating or renaming never merges two. */
function assertNewFolder(path: string) {
  if (directoryOf(path).exists || fileOf(path).exists) {
    throw new Error(`A file or folder named “${baseNameOf(path)}” exists.`);
  }
}

/** Creates a folder named `input` inside `parent`; returns its path. */
export function createFolder(parent: string, input: string) {
  return queueFileOperation(FOLDER_KEY, async () => {
    const path = joinSavedPath(parent, toFolderName(input));

    assertNewFolder(path);
    directoryOf(path).create({ intermediates: true });

    return path;
  });
}

/** Renames a folder in place; returns its new path. */
export function renameFolder(path: string, input: string) {
  return queueFileOperation(FOLDER_KEY, async () => {
    const name = toFolderName(input);
    const renamed = joinSavedPath(folderOf(path), name);

    if (renamed === path) {
      return path;
    }

    assertNewFolder(renamed);
    directoryOf(path).rename(name);

    return renamed;
  });
}

/** Deletes a folder and everything inside it. */
export function deleteFolder(path: string) {
  return queueFileOperation(FOLDER_KEY, async () => {
    const directory = directoryOf(path);

    if (directory.exists) {
      directory.delete();
    }
  });
}

/**
 * A saved file as sync reads it: text, or bytes for an image. `fileTime` is its
 * modification time on this device.
 */
export type SavedFileRecord = {
  name: string;
  content: SyncContent;
  fileTime: number;
};

async function readRecord(name: string): Promise<SavedFileRecord | null> {
  const file = fileOf(name);

  if (!file.exists) {
    return null;
  }

  return {
    name,
    content: isImageFileName(name) ? await file.bytes() : await file.text(),
    fileTime: file.modificationTime ?? 0,
  };
}

/**
 * Every synced file, images included, or only `name`, read inside the queue that
 * processes local saves.
 */
export function readSyncedFiles(name: string | null) {
  return queueFileOperation(FOLDER_KEY, async () => {
    const records: SavedFileRecord[] = [];

    const names = name === null ? listEntries(isSyncedFileName).files : [name];

    for (const candidate of names) {
      const record = await readRecord(candidate);

      if (record) {
        records.push(record);
      }
    }

    return records;
  });
}

/**
 * Writes, or deletes when `content` is null, a file pulled by sync, only if it still
 * matches `snapshot`. Returns null when the file changed in the meantime, otherwise
 * the new modification time (0 once deleted).
 */
export function applySyncedFile(
  name: string,
  snapshot: SavedFileRecord | null,
  content: SyncContent | null,
) {
  return queueFileOperation(FOLDER_KEY, async () => {
    const current = await readRecord(name);

    if (
      !isSameSyncContent(current?.content, snapshot?.content) ||
      current?.fileTime !== snapshot?.fileTime
    ) {
      return null;
    }

    if (content === null) {
      removeFile(name);

      return 0;
    }

    const file = fileOf(name);

    ensureParent(name);
    file.write(content);

    return file.modificationTime ?? 0;
  });
}

/** Case-insensitive search over file names, then over each file's lines. */
export async function searchFiles(query: string): Promise<FileSearchMatch[]> {
  const needle = query.trim().toLowerCase();

  if (!needle) {
    return [];
  }

  const matches: FileSearchMatch[] = [];

  for (const name of listFiles()) {
    if (name.toLowerCase().includes(needle)) {
      matches.push({ name });

      continue;
    }

    // Drawings are scene JSON, images and PDFs are bytes; only their names are searchable.
    if (
      getFileExtension(name) === ".draw" ||
      isImageFileName(name) ||
      isPdfFileName(name)
    ) {
      continue;
    }

    const line = (await readFile(name))
      .split("\n")
      .find((candidate) => candidate.toLowerCase().includes(needle));

    if (line !== undefined) {
      matches.push({ name, lineContent: line.trim() });
    }
  }

  return matches;
}
