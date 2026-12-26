import { constants, existsSync, mkdirSync, watch } from "node:fs";
import {
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
} from "node:path";

import {
  getFileExtension,
  isPdfFileName,
  isViewedFileName,
  stemOf,
  toFileStem,
} from "@lunarscribe/utils/file-kinds";
import { createOperationQueue } from "@lunarscribe/utils/operation-queue";
import {
  baseNameOf,
  folderOf,
  joinSavedPath,
  toFolderName,
} from "@lunarscribe/utils/saved-paths";
import { Debouncer } from "@tanstack/pacer/debouncer";
import { app, BrowserWindow, ipcMain, shell } from "electron";

import type { PdfFile } from "../lib/bridge";
import { registerFileSearch } from "./file-search";
import { registerFileWatcher } from "./file-watcher";
import { registerImages } from "./images";
import { listSavedEntries, resolveSavedPath } from "./saved-path";
import { registerSync } from "./sync/sync-service";

/** A saved file's extension, kept when it moves; images and PDFs keep theirs as written. */
function extensionOf(name: string) {
  return (
    getFileExtension(name) ??
    (isViewedFileName(name) ? name.slice(name.lastIndexOf(".")) : "")
  );
}

/**
 * Moves a file or folder to the system trash, so a delete can be undone there. A path
 * that is already gone counts as deleted. When the trash fails, nothing is erased; the
 * user can then ask for a permanent delete.
 */
async function moveToTrash(path: string) {
  if (!existsSync(path)) {
    return;
  }

  try {
    await shell.trashItem(path);
  } catch (error) {
    const reason = error instanceof Error ? ` ${error.message}` : "";

    throw new Error(
      `Moving to the system trash failed, so nothing was deleted.${reason}`,
      { cause: error },
    );
  }
}

/** Deletes a file or folder for good when asked, else moves it to the system trash. */
function deletePath(path: string, permanent: boolean) {
  return permanent
    ? rm(path, { recursive: true, force: true })
    : moveToTrash(path);
}

/** Saves buffers as `<folder>/<title><extension>` in Documents/lunarscribe and tells windows when it changes. */
export function registerDocumentsFolder() {
  const queueFileOperation = createOperationQueue();
  const folder = join(app.getPath("documents"), "lunarscribe");
  const pathOf = (name: string) => resolveSavedPath(folder, name);

  /** `<stem><extension>` in `parent`, or `<stem>_1<extension>`, ... when another file has it. */
  const availableName = (
    parent: string,
    stem: string,
    extension: string,
    previousName: string | null,
  ) => {
    let name = joinSavedPath(parent, `${stem}${extension}`);

    // Never overwrite another file: take `<stem>_1`, `<stem>_2`, ... instead.
    for (
      let suffix = 1;
      name !== previousName && existsSync(pathOf(name));
      suffix += 1
    ) {
      name = joinSavedPath(parent, `${stem}_${suffix}${extension}`);
    }

    return name;
  };

  /** A folder that does not exist yet, so creating or renaming never merges two folders. */
  const assertNewFolder = (path: string) => {
    if (existsSync(pathOf(path))) {
      throw new Error(`A file or folder named “${baseNameOf(path)}” exists.`);
    }
  };

  mkdirSync(folder, { recursive: true });
  registerFileSearch(folder);
  registerFileWatcher(folder);
  const images = registerImages(folder, queueFileOperation);
  registerSync(folder, queueFileOperation);

  ipcMain.handle("files:list", () => listSavedEntries(folder));
  ipcMain.handle("files:path", (_event, name: string) => pathOf(name));
  ipcMain.handle("files:reveal", (_event, path: string) => {
    shell.showItemInFolder(path);
  });
  ipcMain.handle("files:read", (_event, name: string) =>
    queueFileOperation(folder, () => readFile(pathOf(name), "utf8")),
  );
  ipcMain.handle(
    "files:save",
    async (
      _event,
      previousName: string | null,
      parent: string,
      title: string,
      extension: string,
      content: string,
      expectedContent: string | null,
    ) => {
      return queueFileOperation(folder, async () => {
        if (previousName && expectedContent !== null) {
          let current: string;

          try {
            current = await readFile(pathOf(previousName), "utf8");
          } catch {
            throw new Error(
              "The saved file was removed or cannot be read. Your buffer is safe; copy your writing before reopening the saved file.",
            );
          }

          if (current !== expectedContent) {
            throw new Error(
              "The saved file changed since this buffer was loaded. Your edits were preserved. Copy your writing before reopening the saved file to resolve the conflict.",
            );
          }
        }

        // Slashes would make the written file differ from the name the buffer records.
        const stem = toFileStem(title) || "untitled";

        // A saved file stays in its folder; a new one goes where it was created.
        const name = availableName(
          previousName === null ? parent : folderOf(previousName),
          stem,
          extension,
          previousName,
        );

        await mkdir(dirname(pathOf(name)), { recursive: true });
        await writeFile(pathOf(name), content);

        if (previousName && previousName !== name) {
          await rm(pathOf(previousName), { force: true });
        }

        return name;
      });
    },
  );
  ipcMain.handle("files:move", (_event, name: string, parent: string) =>
    queueFileOperation(folder, async () => {
      if (folderOf(name) === parent) {
        return name;
      }

      const moved = availableName(
        parent,
        stemOf(name),
        extensionOf(name),
        null,
      );

      await mkdir(dirname(pathOf(moved)), { recursive: true });
      await rename(pathOf(name), pathOf(moved));

      return moved;
    }),
  );
  ipcMain.handle("images:rename", (_event, name: string, title: string) =>
    queueFileOperation(folder, async () => {
      if (!isViewedFileName(name)) {
        throw new Error("Only images and PDFs are renamed in place.");
      }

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
        await rename(pathOf(name), pathOf(renamed));
      }

      return renamed;
    }),
  );
  ipcMain.handle(
    "pdf:read",
    (_event, name: string, knownModifiedAt: number | null) =>
      queueFileOperation(folder, async (): Promise<PdfFile> => {
        if (!isPdfFileName(name)) {
          throw new Error("Only PDFs are read for the PDF viewer.");
        }

        const path = pathOf(name);

        if (!existsSync(path)) {
          return { status: "missing" };
        }

        const { mtimeMs } = await stat(path);

        return mtimeMs === knownModifiedAt
          ? { status: "unchanged" }
          : {
              status: "ready",
              bytes: new Uint8Array(await readFile(path)),
              modifiedAt: mtimeMs,
            };
      }),
  );
  ipcMain.handle("pdf:import", (_event, paths: string[]) =>
    queueFileOperation(folder, async () => {
      const names: string[] = [];

      for (const path of paths) {
        if (!isPdfFileName(path)) {
          throw new Error(`“${basename(path)}” isn't a PDF.`);
        }

        // A PDF already in the documents folder is opened where it is.
        const inside = relative(folder, path);

        if (!inside.startsWith("..") && !isAbsolute(inside)) {
          names.push(inside);

          continue;
        }

        // A leading dot would hide the copy from the sidebar.
        const stem =
          toFileStem(basename(path, extname(path))).replace(/^\.+/u, "") ||
          "document";

        const name = availableName("", stem, extname(path), null);

        await copyFile(path, pathOf(name), constants.COPYFILE_EXCL);
        names.push(name);
      }

      return names;
    }),
  );
  ipcMain.handle("files:delete", (_event, name: string, permanent: boolean) =>
    queueFileOperation(folder, () => deletePath(pathOf(name), permanent)),
  );
  ipcMain.handle("folders:create", (_event, parent: string, input: string) =>
    queueFileOperation(folder, async () => {
      const path = joinSavedPath(parent, toFolderName(input));

      assertNewFolder(path);
      await mkdir(pathOf(path), { recursive: true });

      return path;
    }),
  );
  ipcMain.handle("folders:rename", (_event, path: string, input: string) =>
    queueFileOperation(folder, async () => {
      const renamed = joinSavedPath(folderOf(path), toFolderName(input));

      if (renamed === path) {
        return path;
      }

      // Case-only renames on macOS see the old folder as already existing.
      if (renamed.toLowerCase() !== path.toLowerCase()) {
        assertNewFolder(renamed);
      }

      await rename(pathOf(path), pathOf(renamed));

      return renamed;
    }),
  );
  ipcMain.handle("folders:delete", (_event, path: string, permanent: boolean) =>
    queueFileOperation(folder, () => deletePath(pathOf(path), permanent)),
  );

  const notify = new Debouncer(
    async () => {
      const entries = await listSavedEntries(folder);

      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send("files:changed", entries);
      }
    },
    { wait: 100 },
  );

  // Recursive, so edits inside folders refresh the sidebar too.
  watch(folder, { recursive: true }, () => {
    images.invalidate();
    notify.maybeExecute();
  });
}
