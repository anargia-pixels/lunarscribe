import { readdir } from "node:fs/promises";
import { join } from "node:path";

import {
  getFileExtension,
  isViewedFileName,
} from "@lunarscribe/utils/file-kinds";
import { isSafeSavedPath, joinSavedPath } from "@lunarscribe/utils/saved-paths";
import type { SavedEntries } from "@lunarscribe/utils/saved-paths";

/** Files the sidebar lists: markdown, drawings, images, and PDFs. */
export function isListedFileName(name: string) {
  return getFileExtension(name) !== null || isViewedFileName(name);
}

/** The disk path of a saved file or folder; rejects names that would leave `folder`. */
export function resolveSavedPath(folder: string, name: string) {
  if (!isSafeSavedPath(name)) {
    throw new Error(`The path ${JSON.stringify(name)} is not a saved file.`);
  }

  return join(folder, name);
}

/**
 * Saved files and folders under `folder`, named by their relative paths. Hidden entries,
 * such as `.git`, are skipped, and symlinked folders are never followed. `isListed`
 * picks the files by name: markdown, drawings, images, and PDFs unless set.
 */
export async function listSavedEntries(
  folder: string,
  isListed = isListedFileName,
): Promise<SavedEntries> {
  const entries: SavedEntries = { files: [], folders: [] };

  async function walk(relative: string) {
    for (const entry of await readdir(join(folder, relative), {
      withFileTypes: true,
    })) {
      if (entry.name.startsWith(".")) {
        continue;
      }

      const path = joinSavedPath(relative, entry.name);

      if (entry.isDirectory()) {
        entries.folders.push(path);
        await walk(path);
      } else if (isListed(entry.name)) {
        entries.files.push(path);
      }
    }
  }

  await walk("");

  return entries;
}
