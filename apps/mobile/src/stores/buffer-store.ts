import { errorMessage } from "@lunarscribe/utils/error-message";
import type { EditorKind } from "@lunarscribe/utils/file-kinds";
import {
  BUFFER_EXTENSIONS,
  getFileExtension,
  isViewedFileName,
  kindOf,
  stemOf,
  toBufferTitle,
} from "@lunarscribe/utils/file-kinds";
import { isImageFileName, rewriteImageEmbeds } from "@lunarscribe/utils/images";
import { createOperationQueue } from "@lunarscribe/utils/operation-queue";
import { assertNotPendingDelete } from "@lunarscribe/utils/pending-deletes";
import {
  folderOf,
  isInFolder,
  replaceFolder,
} from "@lunarscribe/utils/saved-paths";
import type { SavedEntries } from "@lunarscribe/utils/saved-paths";
import type { SyncedFileChange } from "@lunarscribe/utils/sync/types";
import { Debouncer } from "@tanstack/pacer/debouncer";
import { useRef } from "react";
import { AppState } from "react-native";
import { create } from "zustand";
import { shallow } from "zustand/shallow";

import * as documentsFolder from "@/lib/documents-folder";
import { syncService } from "@/lib/sync/sync-service";
import { usePdfPositionStore } from "@/stores/pdf-position-store";

// Types
/** One open piece of writing; `content` is the source of truth its editor loads from and saves to. */
export type TextBuffer = {
  id: string;
  title: string;
  kind: EditorKind;
  /** Markdown, or the Excalidraw scene JSON for a drawing; empty for a new drawing. */
  content: string;
  /** Bumped when content is replaced from outside the editor, so the editor reloads it. */
  syncRevision: number;
  /** Saved file in the documents folder, or null until the first save. */
  fileName: string | null;
  /** Folder a new buffer is first saved in, `""` for the top level; a saved file keeps its own. */
  folder: string;
  /** Content as last saved or loaded, so sync can tell which buffers have pending edits. */
  savedContent: string | null;
};

type BufferStore = {
  buffers: TextBuffer[];
  activeId: string | null;
  /** Saved files and folders in the documents folder, named by their paths. */
  entries: SavedEntries;
  /** The last failed file operation, shown until dismissed. */
  fileError: string | null;
  clearFileError: () => void;
  refreshFiles: () => void;
  setContent: (id: string, content: string) => void;
  /** Starts an untitled buffer that saves into `folder`, `""` for the top level. */
  createBuffer: (kind: EditorKind, folder?: string) => void;
  openFile: (name: string) => Promise<void>;
  /** Writes pending edits now instead of waiting for the save timer. */
  flushBuffer: (id: string) => Promise<void>;
  renameFile: (name: string, title: string) => Promise<void>;
  deleteFile: (name: string) => Promise<void>;
  /** Moves a saved file into `folder`, after writing pending edits. */
  moveFile: (name: string, folder: string) => Promise<void>;
  createFolder: (parent: string, name: string) => Promise<void>;
  /** Renames a folder and repoints open buffers inside it. */
  renameFolder: (path: string, name: string) => Promise<void>;
  /** Deletes a folder with everything inside and closes buffers it held. */
  deleteFolder: (path: string) => Promise<void>;
  /** Overwrites the remote copy with the saved file, after writing pending edits. */
  forceSyncFile: (name: string) => Promise<void>;
  /** Replaces the saved file and its buffer with the remote copy, discarding pending edits. */
  forcePullFile: (name: string) => Promise<void>;
  /**
   * Reloads buffers whose files sync pulled. Returns the names it skipped because their
   * buffers have pending edits.
   */
  applySyncedFiles: (changes: SyncedFileChange[]) => string[];
};

// Save queue and timers
// Saves, renames and deletes of one buffer run in request order.
const queueBufferWrite = createOperationQueue();

const saveDebouncers = new Map<string, Debouncer<() => undefined>>();

let nextBufferId = 0;

/** Buffer IDs only live in memory, so a counter keeps them unique. */
function createBufferId() {
  nextBufferId += 1;

  return `buffer-${nextBufferId}`;
}

// Buffer helpers
function findBuffer(predicate: (buffer: TextBuffer) => boolean) {
  return useBufferStore.getState().buffers.find(predicate) ?? null;
}

/**
 * Points every embed of the image `from` at `to` after it was renamed or moved, as
 * Obsidian updates links: in open buffers, which save as usual, and in saved notes.
 * Throws once every note was tried, naming the ones left unchanged.
 */
async function updateImageEmbeds(from: string, to: string) {
  const files = documentsFolder.listFiles();
  const imagesAfter = files.filter(isImageFileName);
  const imagesBefore = imagesAfter.map((name) => (name === to ? from : name));
  const failed: string[] = [];

  const notes = files.filter(
    (name) => getFileExtension(name) !== null && kindOf(name) === "markdown",
  );

  for (const note of notes) {
    try {
      const buffer = findBuffer((candidate) => candidate.fileName === note);

      const markdown =
        buffer?.content ?? (await documentsFolder.readFile(note));

      const content = rewriteImageEmbeds(
        markdown,
        note,
        from,
        to,
        imagesBefore,
        imagesAfter,
      );

      if (content === markdown) {
        continue;
      }

      if (buffer) {
        updateBuffer(buffer.id, (current) => ({
          content,
          syncRevision: current.syncRevision + 1,
        }));
        scheduleSave(buffer.id);
      } else {
        await documentsFolder.saveFile(
          note,
          folderOf(note),
          stemOf(note),
          getFileExtension(note) ?? BUFFER_EXTENSIONS.markdown,
          content,
        );
      }
    } catch {
      failed.push(note);
    }
  }

  if (failed.length) {
    throw new Error(
      `Embeds of the image in ${failed.join(", ")} still point at ${from}. Update them by hand.`,
    );
  }
}

/** Merges the fields `update` returns into the buffer with `id`. */
function updateBuffer(
  id: string,
  update: (buffer: TextBuffer) => Partial<TextBuffer>,
) {
  useBufferStore.setState((state) => ({
    buffers: state.buffers.map((buffer) =>
      buffer.id === id ? { ...buffer, ...update(buffer) } : buffer,
    ),
  }));
}

/** Adds a buffer and shows it in the editor. */
function openBuffer(fields: Omit<TextBuffer, "id" | "syncRevision">) {
  const id = createBufferId();

  useBufferStore.setState((state) => ({
    buffers: [...state.buffers, { ...fields, id, syncRevision: 0 }],
    activeId: id,
  }));
}

/** Removes a buffer and its save timer, without writing pending edits. */
function closeBuffer(id: string) {
  discardSaveTimer(id);
  useBufferStore.setState((state) => ({
    buffers: state.buffers.filter((buffer) => buffer.id !== id),
    activeId: state.activeId === id ? null : state.activeId,
  }));
}

function reportFileError(cause: unknown, fallback: string) {
  useBufferStore.setState({ fileError: errorMessage(cause, fallback) });
}

/** Writes the latest buffer and records its file name; an automatic save skips an empty new buffer. */
async function writeBuffer(id: string, mode: "automatic" | "manual") {
  const buffer = findBuffer((candidate) => candidate.id === id);

  if (!buffer) {
    return;
  }

  if (
    mode === "automatic" &&
    buffer.fileName === null &&
    !buffer.content.trim()
  ) {
    return;
  }

  const fileName = await documentsFolder.saveFile(
    buffer.fileName,
    buffer.folder,
    buffer.title,
    getFileExtension(buffer.fileName ?? "") ?? BUFFER_EXTENSIONS[buffer.kind],
    buffer.content,
  );

  updateBuffer(id, (current) => ({
    fileName,
    savedContent: buffer.content,
    // Keep a newer rename; otherwise adopt the save's collision suffix.
    title: current.title === buffer.title ? stemOf(fileName) : current.title,
  }));
  useBufferStore.getState().refreshFiles();
}

/** Restarts the buffer's 2s save timer. */
function scheduleSave(id: string) {
  const debouncer =
    saveDebouncers.get(id) ??
    new Debouncer(
      () => {
        void queueBufferWrite(id, () => writeBuffer(id, "automatic")).catch(
          (error) => reportFileError(error, "Changes could not be saved."),
        );
      },
      { wait: 2000 },
    );

  saveDebouncers.set(id, debouncer);
  debouncer.maybeExecute();
}

function discardSaveTimer(id: string) {
  saveDebouncers.get(id)?.cancel();
  saveDebouncers.delete(id);
}

// Store
/** Open buffers and the active selection; each edit is saved 2s after typing stops. */
export const useBufferStore = create<BufferStore>()((set, get) => ({
  buffers: [],
  activeId: null,
  entries: { files: [], folders: [] },
  fileError: null,
  clearFileError: () => set({ fileError: null }),

  refreshFiles: () => {
    try {
      set({ entries: documentsFolder.listEntries() });
    } catch (error) {
      reportFileError(error, "The saved file list could not be loaded.");
    }
  },

  setContent: (id, content) => {
    updateBuffer(id, () => ({ content }));
    scheduleSave(id);
  },

  createBuffer: (kind, folder = "") => {
    // An empty, never-saved buffer is reused instead of stacking up more untitled ones.
    const blank = get().buffers.find(
      (buffer) =>
        buffer.kind === kind &&
        buffer.fileName === null &&
        !buffer.content.trim(),
    );

    if (blank) {
      updateBuffer(blank.id, () => ({ folder }));
      set({ activeId: blank.id });

      return;
    }

    const taken = new Set([
      ...get().entries.files.map(stemOf),
      ...get().buffers.map((buffer) => buffer.title),
    ]);

    let title = "untitled";

    for (let suffix = 1; taken.has(title); suffix += 1) {
      title = `untitled_${suffix}`;
    }

    openBuffer({
      title,
      kind,
      content: "",
      fileName: null,
      folder,
      savedContent: null,
    });
  },

  openFile: async (name) => {
    assertNotPendingDelete(name);

    const open = findBuffer((buffer) => buffer.fileName === name);

    if (open) {
      set({ activeId: open.id });

      return;
    }

    const content = await documentsFolder.readFile(name);

    openBuffer({
      title: stemOf(name),
      kind: kindOf(name),
      content,
      fileName: name,
      folder: folderOf(name),
      savedContent: content,
    });
  },

  flushBuffer: (id) => {
    saveDebouncers.get(id)?.cancel();

    return queueBufferWrite(id, () => writeBuffer(id, "automatic"));
  },

  renameFile: async (name, rawTitle) => {
    if (isViewedFileName(name)) {
      const renamed = await documentsFolder.renameViewedFile(name, rawTitle);

      usePdfPositionStore.getState().movePositions(name, renamed);
      get().refreshFiles();

      // Only images are embedded, so only their renames update notes.
      if (isImageFileName(name) && renamed !== name) {
        await updateImageEmbeds(name, renamed);
      }

      return;
    }

    const title = toBufferTitle(rawTitle.trim());

    if (!title) {
      throw new Error("Enter a name for the file.");
    }

    const open = findBuffer((buffer) => buffer.fileName === name);

    if (!open) {
      const content = await documentsFolder.readFile(name);

      await documentsFolder.saveFile(
        name,
        folderOf(name),
        title,
        getFileExtension(name) ?? BUFFER_EXTENSIONS[kindOf(name)],
        content,
      );
      get().refreshFiles();

      return;
    }

    saveDebouncers.get(open.id)?.cancel();
    await queueBufferWrite(open.id, async () => {
      updateBuffer(open.id, () => ({ title }));

      try {
        await writeBuffer(open.id, "manual");
      } catch (cause) {
        // A failed rename must not turn into a delayed rename via autosave.
        updateBuffer(open.id, (buffer) =>
          buffer.title === title ? { title: open.title } : {},
        );
        throw cause;
      }
    });
  },

  deleteFile: async (name) => {
    const open = findBuffer((buffer) => buffer.fileName === name);

    const remove = async () => {
      await documentsFolder.deleteFile(name);
      usePdfPositionStore.getState().forgetPositions(name);

      if (open) {
        closeBuffer(open.id);
      }

      get().refreshFiles();
    };

    await (open ? queueBufferWrite(open.id, remove) : remove());
  },

  moveFile: async (name, folder) => {
    const open = findBuffer((buffer) => buffer.fileName === name);

    if (!open) {
      const moved = await documentsFolder.moveFile(name, folder);

      usePdfPositionStore.getState().movePositions(name, moved);
      get().refreshFiles();

      if (isImageFileName(name) && moved !== name) {
        await updateImageEmbeds(name, moved);
      }

      return;
    }

    saveDebouncers.get(open.id)?.cancel();
    await queueBufferWrite(open.id, async () => {
      await writeBuffer(open.id, "automatic");

      const current =
        findBuffer((buffer) => buffer.id === open.id)?.fileName ?? name;

      const moved = await documentsFolder.moveFile(current, folder);

      updateBuffer(open.id, () => ({ fileName: moved, folder }));
    });
    get().refreshFiles();
  },

  createFolder: async (parent, name) => {
    await documentsFolder.createFolder(parent, name);
    get().refreshFiles();
  },

  renameFolder: async (path, name) => {
    const inside = get().buffers.filter(
      (buffer) => buffer.fileName !== null && isInFolder(buffer.fileName, path),
    );

    // Write pending edits first, so no later save looks for a file under the old path.
    for (const buffer of inside) {
      await get().flushBuffer(buffer.id);
    }

    const renamed = await documentsFolder.renameFolder(path, name);

    usePdfPositionStore.getState().movePositions(path, renamed);

    set((state) => ({
      buffers: state.buffers.map((buffer) => {
        if (buffer.fileName !== null && isInFolder(buffer.fileName, path)) {
          const fileName = replaceFolder(buffer.fileName, path, renamed);

          return { ...buffer, fileName, folder: folderOf(fileName) };
        }

        return buffer.fileName === null && isInFolder(buffer.folder, path)
          ? { ...buffer, folder: replaceFolder(buffer.folder, path, renamed) }
          : buffer;
      }),
    }));
    get().refreshFiles();
  },

  deleteFolder: async (path) => {
    const inside = get().buffers.filter(
      (buffer) => buffer.fileName !== null && isInFolder(buffer.fileName, path),
    );

    for (const buffer of inside) {
      discardSaveTimer(buffer.id);
    }

    await documentsFolder.deleteFolder(path);
    usePdfPositionStore.getState().forgetPositions(path);

    for (const buffer of inside) {
      closeBuffer(buffer.id);
    }

    // New buffers meant for the folder save at the top level instead.
    set((state) => ({
      buffers: state.buffers.map((buffer) =>
        buffer.fileName === null && isInFolder(buffer.folder, path)
          ? { ...buffer, folder: "" }
          : buffer,
      ),
    }));
    get().refreshFiles();
  },

  forceSyncFile: async (name) => {
    const open = findBuffer((buffer) => buffer.fileName === name);

    if (!open) {
      await syncService.forcePush(name);

      return;
    }

    saveDebouncers.get(open.id)?.cancel();
    await queueBufferWrite(open.id, async () => {
      await writeBuffer(open.id, "manual");
      await syncService.forcePush(
        findBuffer((buffer) => buffer.id === open.id)?.fileName ?? name,
      );
    });
  },

  forcePullFile: async (name) => {
    const open = findBuffer((buffer) => buffer.fileName === name);

    if (!open) {
      await syncService.forcePull(name);
      get().refreshFiles();

      return;
    }

    // Hold the write queue, so no pending edit is saved over the pulled copy.
    discardSaveTimer(open.id);
    await queueBufferWrite(open.id, async () => {
      const change = await syncService.forcePull(
        findBuffer((buffer) => buffer.id === open.id)?.fileName ?? name,
      );

      const content = change.after;

      if (content === null) {
        closeBuffer(open.id);

        return;
      }

      discardSaveTimer(open.id);
      updateBuffer(open.id, (current) => ({
        title: stemOf(change.name),
        content,
        savedContent: content,
        syncRevision: current.syncRevision + 1,
      }));
    });
    get().refreshFiles();
  },

  applySyncedFiles: (changes) => {
    const conflicts: string[] = [];

    for (const change of changes) {
      const buffer = findBuffer(
        (candidate) => candidate.fileName === change.name,
      );

      if (!buffer) {
        continue;
      }

      if (
        buffer.content !== change.before ||
        buffer.title !== stemOf(change.name)
      ) {
        conflicts.push(change.name);

        continue;
      }

      const content = change.after;

      if (content === null) {
        closeBuffer(buffer.id);

        continue;
      }

      discardSaveTimer(buffer.id);
      updateBuffer(buffer.id, (current) => ({
        content,
        savedContent: content,
        syncRevision: current.syncRevision + 1,
      }));
    }

    get().refreshFiles();

    return conflicts;
  },
}));

// App lifecycle
// Write edits still on their timer; the OS can kill a backgrounded app.
AppState.addEventListener("change", (state) => {
  if (state !== "active") {
    for (const debouncer of saveDebouncers.values()) {
      debouncer.flush();
    }
  }
});

/** Whether two versions of a buffer differ only in `content`, which changes on every keystroke. */
function differsOnlyInContent(first: TextBuffer, second: TextBuffer) {
  return shallow({ ...first, content: "" }, { ...second, content: "" });
}

/**
 * Returns the buffer currently shown in the editor. Typing does not re-render the
 * caller, so `content` can be behind; read it with `useBufferStore.getState()`.
 */
export function useActiveBuffer() {
  const shown = useRef<TextBuffer | undefined>(undefined);

  return useBufferStore((state) => {
    const buffer = state.buffers.find(({ id }) => id === state.activeId);

    if (
      !buffer ||
      !shown.current ||
      !differsOnlyInContent(shown.current, buffer)
    ) {
      shown.current = buffer;
    }

    return shown.current;
  });
}
