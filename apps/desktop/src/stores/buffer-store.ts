import { errorMessage } from "@lunarscribe/utils/error-message";
import {
  type EditorKind,
  kindOf,
  toBufferTitle,
  BUFFER_EXTENSIONS,
  stemOf,
  getFileExtension,
  isTextFile,
  isViewedFileName,
  isPdfFileName,
} from "@lunarscribe/utils/file-kinds";
import { isImageFileName, rewriteImageEmbeds } from "@lunarscribe/utils/images";
import { createOperationQueue } from "@lunarscribe/utils/operation-queue";
import { assertNotPendingDelete } from "@lunarscribe/utils/pending-deletes";
import {
  folderOf,
  isInFolder,
  replaceFolder,
} from "@lunarscribe/utils/saved-paths";
import type { SyncedFileChange } from "@lunarscribe/utils/sync/types";
import { useRef } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { shallow } from "zustand/shallow";

import { fileKey } from "@/lib/editor-files";
import type {
  ExternalFile,
  FileTarget,
  WatchedFileChange,
} from "@/lib/editor-files";
import { rethrowWithoutIpcPrefix } from "@/lib/ipc-errors";
import { useFileAccessStore } from "@/stores/file-access-store";
import { createBufferFileWrites } from "@/stores/file-writes";

// Types

/** One open document; `content` is the source of truth its editor loads from and saves to. */
export type TextBuffer = {
  id: string;
  title: string;
  kind: EditorKind;
  /** Markdown, or the Excalidraw scene JSON for a drawing; empty for a new drawing. */
  content: string;
  savedContent: string | null;
  syncRevision: number;
  /** Saved file in the documents folder, or null until the first save. */
  fileName: string | null;
  /** Folder a new buffer is first saved in, `""` for the top level; a saved file keeps its own. */
  folder: string;
  /** Original text file outside the documents folder; edits save back here. */
  externalPath: string | null;
};

export type BufferStore = {
  buffers: TextBuffer[];
  activeId: string;
  /** The image or PDF in the viewer: a saved name, or an external PDF's absolute path. */
  viewedFile: string | null;
  /** File shown when the app last closed, reopened on launch; null for an unsaved buffer. */
  lastOpenedFileName: string | null;
  externalFiles: ExternalFile[];
  lastOpenedExternalPath: string | null;
  /** Failed external opens, retained until dismissed or another batch is opened. */
  fileError: string | null;
  clearFileError: () => void;
  applySyncedFiles: (changes: SyncedFileChange[]) => string[];
  /**
   * Loads markdown another program wrote. When the buffer has pending edits, it keeps
   * them, holds its saves and returns its id, so the user can pick a version.
   */
  applyWatchedFile: (change: WatchedFileChange) => string | null;
  /**
   * Settles a change `applyWatchedFile` held buffer `id` for: "file" loads `content`
   * and drops the edits; "buffer" keeps the edits and saves them over the file.
   */
  resolveWatchedFile: (
    id: string,
    content: string,
    keep: "file" | "buffer",
  ) => void;
  /** Lets buffer `id` save again after its question closed without a choice. */
  releaseWatchedFile: (id: string) => void;
  renameBuffer: (id: string, title: string) => void;
  setContent: (id: string, content: string) => void;
  saveActiveBuffer: () => Promise<string>;
  forceSyncFile: (name: string) => Promise<void>;
  /** Replaces the saved file and its buffer with the remote copy, discarding pending edits. */
  forcePullFile: (name: string) => Promise<void>;
  /** Opens a saved note or drawing as a buffer, or shows a saved image in the viewer. */
  openFile: (name: string) => Promise<void>;
  openExternalFiles: (paths: string[]) => Promise<void>;
  /** Starts an untitled buffer that saves into `folder`, `""` for the top level. */
  createBuffer: (
    kind: EditorKind,
    fileNames: string[],
    folder?: string,
  ) => void;
  /**
   * Switches away from a file or folder that is about to be deleted, keeping its
   * buffer. Returns how to show it again after Undo.
   */
  leaveDeleted: (path: string) => () => void;
  /** Moves a saved file to the trash, or deletes it for good when `permanent`. */
  deleteFile: (name: string, permanent?: boolean) => Promise<void>;
  /** Moves a saved file into `folder`, after writing pending edits. */
  moveFile: (name: string, folder: string) => Promise<void>;
  /** Renames a folder and repoints open buffers inside it; returns its new path. */
  renameFolder: (path: string, name: string) => Promise<string>;
  /** Trashes a folder with everything inside, or deletes it for good when `permanent`, and closes buffers it held. */
  deleteFolder: (path: string, permanent?: boolean) => Promise<void>;
  renameFile: (target: FileTarget, title: string) => Promise<void>;
  removeExternalFile: (
    target: Extract<FileTarget, { kind: "external" }>,
  ) => Promise<void>;
};

/** Markdown shown by the welcome buffer on first launch. */
const WELCOME_MARKDOWN = `# Welcome to Lunarscribe

Write in markdown and it turns into rich text as you type. Everything on this page is editable, so try it out.

## Writing

- \`# \` through \`###### \` for headings
- \`- \` or \`1. \` for lists, and \`- [ ] \` for a checklist
- \`> \` for quotes, and \`[!NOTE] \`, \`[!WARNING] \` or \`[!CAUTION] \` at the start of a quote for an alert
- \`**bold**\`, \`*italic*\`, \`__underline__\`, \`~~strike~~\` and \`==highlight==\` for inline marks
- \`x^2^\` and \`H~2~O\` for superscript and subscript

You can **bold**, *italicize*, __underline__, ~~strike~~ and ==highlight== text, write x^2^ and H~2~O, or add \`inline code\`.

> A quote keeps the words you want to remember.
> It can run over several lines.

> [!NOTE]
> A note points out something worth knowing.

> [!WARNING]
> A warning flags something that needs care.

> [!CAUTION]
> A caution marks an action that is destructive or cannot be undone.

## Lists

1. Write a draft
2. Edit it
3. Share it

- [x] Open Lunarscribe
- [ ] Write something

## Math

Wrap math in \`$\` to keep it in a sentence, like $E = mc^2$, or in \`$$\` to give it its own line:

$$
\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}
$$

## Tables

| Shortcut | Result |
| :-- | :-- |
| \`**text**\` | **bold** |
| \`*text*\` | *italic* |
| \`==text==\` | ==highlight== |

## Code

\`\`\`ts
function greet(name: string) {
  return "Hello, " + name + "!";
}
\`\`\`
`;

/** Returns a copy of `buffers` with the buffer that has `id` patched. */
function patchBuffer(
  buffers: TextBuffer[],
  id: string,
  patch:
    | Pick<TextBuffer, "title">
    | Pick<TextBuffer, "content">
    | Pick<TextBuffer, "fileName">,
) {
  return buffers.map((buffer) =>
    buffer.id === id ? { ...buffer, ...patch } : buffer,
  );
}

/** Keeps a renamed saved file's access time and scroll position under its new name. */
function moveSavedAccess(fromName: string, toName: string) {
  useFileAccessStore
    .getState()
    .moveAccess(
      fileKey({ kind: "saved", name: fromName }),
      fileKey({ kind: "saved", name: toName }),
    );
}

/** Saved file names inside `folder` that have an access time or a remembered position. */
function trackedNamesInFolder(folder: string) {
  const savedPrefix = fileKey({ kind: "saved", name: "" });

  const { accessedAt, scrollTops, pdfPositions } =
    useFileAccessStore.getState();

  return [
    ...new Set(
      [accessedAt, scrollTops, pdfPositions].flatMap((entries) =>
        Object.keys(entries),
      ),
    ),
  ].flatMap((key) => {
    const name = key.slice(savedPrefix.length);

    return key.startsWith(savedPrefix) && isInFolder(name, folder)
      ? [name]
      : [];
  });
}

/** Keeps the access times and scroll positions of files in a renamed folder under their new names. */
function moveFolderAccess(fromFolder: string, toFolder: string) {
  for (const name of trackedNamesInFolder(fromFolder)) {
    moveSavedAccess(name, replaceFolder(name, fromFolder, toFolder));
  }
}

/** The `fileKey` of a buffer's saved or external file; null until it is first saved. */
export function bufferFileKey(
  buffer: Pick<TextBuffer, "fileName" | "externalPath" | "title">,
) {
  if (buffer.fileName !== null) {
    return fileKey({ kind: "saved", name: buffer.fileName });
  }

  return buffer.externalPath === null
    ? null
    : fileKey({
        kind: "external",
        path: buffer.externalPath,
        name: buffer.title,
      });
}

/** Open buffers whose saved file sits inside `folder`. */
function buffersInFolder(folder: string) {
  return useBufferStore
    .getState()
    .buffers.filter(
      (buffer) =>
        buffer.fileName !== null && isInFolder(buffer.fileName, folder),
    );
}

/** A welcome buffer that no file holds, reused when the shown file is deleted. */
function createWelcomeBuffer(): TextBuffer {
  return {
    id: crypto.randomUUID(),
    title: "welcome",
    kind: "markdown",
    content: WELCOME_MARKDOWN,
    savedContent: null,
    syncRevision: 0,
    fileName: null,
    folder: "",
    externalPath: null,
  };
}

// Store

const initialBuffer = createWelcomeBuffer();

// One queue implementation orders file identities, stable buffer IDs, and external selection.
const queueOperation = createOperationQueue();

function findFileBuffer(target: FileTarget) {
  return (
    useBufferStore
      .getState()
      .buffers.find((buffer) =>
        target.kind === "saved"
          ? buffer.fileName === target.name
          : buffer.externalPath === target.path,
      ) ?? null
  );
}

/** The open buffer behind a watched file, if any. */
function findWatchedBuffer(buffers: TextBuffer[], change: WatchedFileChange) {
  return buffers.find((buffer) =>
    change.kind === "saved"
      ? buffer.fileName === change.name
      : buffer.externalPath === change.path,
  );
}

const FILE_OPERATION_POLICIES = {
  renameSaved: { save: "keep", close: false },
  renameExternal: { save: "flush", close: false },
  delete: { save: "keep", close: true },
  remove: { save: "flush", close: true },
  forceSync: { save: "flush", close: false },
  forcePull: { save: "keep", close: false },
  move: { save: "flush", close: false },
} as const;

type FileOperationPolicy =
  (typeof FILE_OPERATION_POLICIES)[keyof typeof FILE_OPERATION_POLICIES];

/** Resolve once, then serialize against saves and apply the operation's explicit save policy. */
function applyFileOperation(
  target: FileTarget,
  policy: FileOperationPolicy,
  operation: (buffer: TextBuffer | null) => Promise<void>,
) {
  const apply = async () => {
    await bufferRestored;

    const open = findFileBuffer(target);

    if (!open) {
      await operation(null);

      return;
    }

    await bufferFileWrites.queueBufferWrite(open.id, async () => {
      const buffer =
        useBufferStore
          .getState()
          .buffers.find((candidate) => candidate.id === open.id) ?? null;

      if (buffer && policy.save === "flush") {
        await bufferFileWrites.writeBuffer(buffer.id, "manual");
      }

      await operation(buffer);

      if (policy.close) {
        closeFileBuffer(buffer);
      }
    });
  };

  // External opens and lifecycle actions share request order, including unopened tracked entries.
  const key = target.kind === "external" ? "external-files" : fileKey(target);

  return queueOperation(key, apply);
}

/** Closing an active file consistently returns to an untouched welcome buffer. */
function selectFallbackBuffer(buffers: TextBuffer[], activeId: string) {
  const active = buffers.find((buffer) => buffer.id === activeId);

  const fallback =
    active ??
    buffers.find(
      (buffer) =>
        buffer.fileName === null &&
        buffer.externalPath === null &&
        buffer.content === WELCOME_MARKDOWN,
    ) ??
    createWelcomeBuffer();

  return {
    buffers: buffers.includes(fallback) ? buffers : [...buffers, fallback],
    activeId: fallback.id,
  };
}

/** Called only after the disk operation succeeds, so failures retain edits and their timer. */
function closeFileBuffer(buffer: TextBuffer | null) {
  if (!buffer) {
    return;
  }

  bufferFileWrites.discardSaveTimer(buffer.id);
  useBufferStore.setState((state) =>
    selectFallbackBuffer(
      state.buffers.filter((candidate) => candidate.id !== buffer.id),
      state.activeId,
    ),
  );
}

/**
 * Open buffers and the active selection; each edit is saved to disk 2s after typing stops.
 * Persists the external file list and last selection; buffer contents are read from disk.
 */
export const useBufferStore = create<BufferStore>()(
  persist(
    (set, get) => ({
      buffers: [initialBuffer],
      activeId: initialBuffer.id,
      viewedFile: null,
      lastOpenedFileName: null,
      externalFiles: [],
      lastOpenedExternalPath: null,
      fileError: null,
      clearFileError: () => set({ fileError: null }),
      applySyncedFiles: (changes) => {
        const conflicts: string[] = [];

        for (const change of changes) {
          const buffer = get().buffers.find(
            (candidate) => candidate.fileName === change.name,
          );

          if (!buffer) {
            continue;
          }

          // The file watcher may have loaded this download already.
          if (
            buffer.content === change.after &&
            buffer.savedContent === change.after
          ) {
            continue;
          }

          if (
            buffer.content !== change.before ||
            buffer.title !== stemOf(change.name)
          ) {
            conflicts.push(change.name);

            continue;
          }

          bufferFileWrites.discardSaveTimer(buffer.id);

          if (change.after === null) {
            closeFileBuffer(buffer);
          } else {
            const content = change.after;
            set((state) => ({
              buffers: state.buffers.map((candidate) =>
                candidate.id === buffer.id
                  ? {
                      ...candidate,
                      content,
                      savedContent: content,
                      syncRevision: candidate.syncRevision + 1,
                    }
                  : candidate,
              ),
            }));
          }
        }

        return conflicts;
      },

      applyWatchedFile: (change) => {
        const buffer = findWatchedBuffer(get().buffers, change);

        // Lunarscribe's own saves come back through the watcher too.
        if (!buffer || change.content === buffer.savedContent) {
          return null;
        }

        if (buffer.content !== buffer.savedContent) {
          // Saving now would overwrite or fail against the new file; the user picks a version first.
          bufferFileWrites.holdSaves(buffer.id);

          return buffer.id;
        }

        bufferFileWrites.discardSaveTimer(buffer.id);
        set((state) => ({
          buffers: state.buffers.map((candidate) =>
            candidate.id === buffer.id
              ? {
                  ...candidate,
                  content: change.content,
                  savedContent: change.content,
                  syncRevision: candidate.syncRevision + 1,
                }
              : candidate,
          ),
        }));

        return null;
      },

      releaseWatchedFile: (id) => bufferFileWrites.releaseSaves(id),

      resolveWatchedFile: (id, content, keep) => {
        bufferFileWrites.releaseSaves(id);

        if (!get().buffers.some((buffer) => buffer.id === id)) {
          return;
        }

        bufferFileWrites.discardSaveTimer(id);
        set((state) => ({
          buffers: state.buffers.map((candidate) =>
            candidate.id === id
              ? {
                  ...candidate,
                  // The file's text becomes the saved base, so the next save replaces it.
                  savedContent: content,
                  ...(keep === "file" && {
                    content,
                    syncRevision: candidate.syncRevision + 1,
                  }),
                }
              : candidate,
          ),
        }));

        if (keep === "buffer") {
          bufferFileWrites.scheduleSave(id);
        }
      },

      renameBuffer: (id, rawTitle) => {
        const title = toBufferTitle(rawTitle);

        set((state) => ({
          buffers: patchBuffer(state.buffers, id, { title }),
        }));
        bufferFileWrites.scheduleSave(id);
      },

      setContent: (id, content) => {
        set((state) => ({
          buffers: patchBuffer(state.buffers, id, { content }),
        }));
        bufferFileWrites.scheduleSave(id);
      },

      saveActiveBuffer: async () => {
        const id = get().activeId;
        const result = await bufferFileWrites.saveBufferNow(id);

        if (result.status !== "saved") {
          throw new Error("The buffer is no longer open.");
        }

        return result.fileName;
      },

      forceSyncFile: (name) =>
        applyFileOperation(
          { kind: "saved", name },
          FILE_OPERATION_POLICIES.forceSync,
          async (buffer) => {
            const current = buffer
              ? get().buffers.find((candidate) => candidate.id === buffer.id)
              : null;

            await window.lunarscribe.forceSyncFile(current?.fileName ?? name);
          },
        ),

      forcePullFile: (name) =>
        applyFileOperation(
          { kind: "saved", name },
          FILE_OPERATION_POLICIES.forcePull,
          async (buffer) => {
            const current = buffer
              ? get().buffers.find((candidate) => candidate.id === buffer.id)
              : null;

            const change = await window.lunarscribe.forcePullFile(
              current?.fileName ?? name,
            );

            if (!current) {
              return;
            }

            if (change.after === null) {
              closeFileBuffer(current);

              return;
            }

            const content = change.after;
            bufferFileWrites.discardSaveTimer(current.id);
            set((state) => ({
              buffers: state.buffers.map((candidate) =>
                candidate.id === current.id
                  ? {
                      ...candidate,
                      title: stemOf(change.name),
                      content,
                      savedContent: content,
                      syncRevision: candidate.syncRevision + 1,
                    }
                  : candidate,
              ),
            }));
          },
        ),

      openFile: (name) =>
        queueOperation(fileKey({ kind: "saved", name }), async () => {
          await bufferRestored;
          assertNotPendingDelete(name);

          if (isViewedFileName(name)) {
            set({ viewedFile: name });

            return;
          }

          await openSavedFile(name);
        }),

      openExternalFiles: (paths) =>
        queueOperation("external-files", async () => {
          await bufferRestored;

          const failed: string[] = [];

          for (const path of paths) {
            try {
              await openExternalFile(path);
            } catch (error) {
              failed.push(
                `${path}: ${errorMessage(error, "Unable to open text file.")}`,
              );
            }
          }

          set({ fileError: failed.length ? failed.join("\n") : null });
        }),

      createBuffer: (kind, fileNames, folder = "") => {
        // An empty, never-saved buffer is reused instead of stacking up more untitled ones.
        const blank = get().buffers.find(
          (buffer) =>
            buffer.kind === kind &&
            buffer.fileName === null &&
            buffer.externalPath === null &&
            !buffer.content.trim(),
        );

        if (blank) {
          set((state) => ({
            buffers: state.buffers.map((buffer) =>
              buffer.id === blank.id ? { ...buffer, folder } : buffer,
            ),
            activeId: blank.id,
            viewedFile: null,
          }));

          return;
        }

        const taken = new Set([
          ...fileNames.map(stemOf),
          ...get().buffers.map((buffer) => buffer.title),
        ]);

        let title = "untitled";

        for (let suffix = 1; taken.has(title); suffix += 1) {
          title = `untitled_${suffix}`;
        }

        const buffer: TextBuffer = {
          id: crypto.randomUUID(),
          title,
          kind,
          content: "",
          savedContent: null,
          syncRevision: 0,
          fileName: null,
          folder,
          externalPath: null,
        };

        set((state) => ({
          buffers: [...state.buffers, buffer],
          activeId: buffer.id,
          viewedFile: null,
        }));
      },

      leaveDeleted: (path) => {
        const { buffers, activeId, viewedFile } = get();

        // A new buffer meant for the folder must not autosave into it meanwhile.
        const kept = buffers.map((buffer) =>
          buffer.fileName === null && isInFolder(buffer.folder, path)
            ? { ...buffer, folder: "" }
            : buffer,
        );

        const active = kept.find((buffer) => buffer.id === activeId);

        const isActive =
          active !== undefined &&
          active.fileName !== null &&
          isInFolder(active.fileName, path);

        const isViewed = viewedFile !== null && isInFolder(viewedFile, path);

        let shownId = activeId;
        let shownBuffers = kept;

        if (isActive) {
          const fallback = selectFallbackBuffer(
            kept.filter((buffer) => buffer !== active),
            activeId,
          );

          shownId = fallback.activeId;
          shownBuffers = [...fallback.buffers, active];
        }

        set({
          buffers: shownBuffers,
          activeId: shownId,
          viewedFile: isViewed ? null : viewedFile,
        });

        return () => {
          const current = get();

          // Stay put when the user has opened something else since.
          if (
            (!isActive && !isViewed) ||
            current.activeId !== shownId ||
            current.viewedFile !== null
          ) {
            return;
          }

          set({ activeId, viewedFile: isViewed ? viewedFile : null });
        };
      },

      // Delete discards pending edits only after deletion; Remove flushes them before closing.
      deleteFile: (name, permanent = false) =>
        applyFileOperation(
          { kind: "saved", name },
          FILE_OPERATION_POLICIES.delete,
          async (buffer) => {
            await window.lunarscribe
              .deleteFile(buffer?.fileName ?? name, permanent)
              .catch(rethrowWithoutIpcPrefix);
            useFileAccessStore
              .getState()
              .forgetScrollTops([
                fileKey({ kind: "saved", name: buffer?.fileName ?? name }),
              ]);

            if (get().viewedFile === name) {
              set({ viewedFile: null });
            }
          },
        ),

      moveFile: async (name, folder) => {
        let movedImage: string | null = null;

        await applyFileOperation(
          { kind: "saved", name },
          FILE_OPERATION_POLICIES.move,
          async (buffer) => {
            const current = buffer
              ? (get().buffers.find((candidate) => candidate.id === buffer.id)
                  ?.fileName ?? name)
              : name;

            const moved = await window.lunarscribe.moveFile(current, folder);

            if (buffer) {
              set((state) => ({
                buffers: state.buffers.map((candidate) =>
                  candidate.id === buffer.id
                    ? { ...candidate, fileName: moved, folder }
                    : candidate,
                ),
              }));
            }

            moveSavedAccess(current, moved);

            if (isViewedFileName(current) && moved !== current) {
              // Only images are embedded, so only their moves update notes.
              movedImage = isImageFileName(current) ? moved : null;
              set((state) => ({
                viewedFile:
                  state.viewedFile === current ? moved : state.viewedFile,
              }));
            }
          },
        );

        if (movedImage) {
          await updateImageEmbeds(name, movedImage);
        }
      },

      renameFolder: (path, name) =>
        queueOperation(`folder:${path}`, async () => {
          await bufferRestored;

          // Write pending edits first, so no later save looks for a file under the old path.
          for (const buffer of buffersInFolder(path)) {
            if (
              buffer.content !== buffer.savedContent ||
              buffer.title !== stemOf(buffer.fileName ?? "")
            ) {
              await bufferFileWrites.saveBufferNow(buffer.id);
            }
          }

          const renamed = await window.lunarscribe.renameFolder(path, name);

          if (renamed === path) {
            return path;
          }

          set((state) => ({
            buffers: state.buffers.map((buffer) => {
              if (
                buffer.fileName !== null &&
                isInFolder(buffer.fileName, path)
              ) {
                const fileName = replaceFolder(buffer.fileName, path, renamed);

                return { ...buffer, fileName, folder: folderOf(fileName) };
              }

              return buffer.fileName === null && isInFolder(buffer.folder, path)
                ? {
                    ...buffer,
                    folder: replaceFolder(buffer.folder, path, renamed),
                  }
                : buffer;
            }),
            viewedFile:
              state.viewedFile !== null && isInFolder(state.viewedFile, path)
                ? replaceFolder(state.viewedFile, path, renamed)
                : state.viewedFile,
          }));
          moveFolderAccess(path, renamed);

          return renamed;
        }),

      deleteFolder: (path, permanent = false) =>
        queueOperation(`folder:${path}`, async () => {
          await bufferRestored;

          const inside = buffersInFolder(path);

          for (const buffer of inside) {
            bufferFileWrites.discardSaveTimer(buffer.id);
          }

          await window.lunarscribe
            .deleteFolder(path, permanent)
            .catch(rethrowWithoutIpcPrefix);
          useFileAccessStore
            .getState()
            .forgetScrollTops(
              trackedNamesInFolder(path).map((name) =>
                fileKey({ kind: "saved", name }),
              ),
            );

          for (const buffer of inside) {
            closeFileBuffer(buffer);
          }

          // New buffers meant for the folder save at the top level instead of recreating it.
          set((state) => ({
            buffers: state.buffers.map((buffer) =>
              buffer.fileName === null && isInFolder(buffer.folder, path)
                ? { ...buffer, folder: "" }
                : buffer,
            ),
            viewedFile:
              state.viewedFile !== null && isInFolder(state.viewedFile, path)
                ? null
                : state.viewedFile,
          }));
        }),

      renameFile: async (target, rawTitle) => {
        if (target.kind === "saved" && isViewedFileName(target.name)) {
          await renameViewedFile(target.name, rawTitle);

          return;
        }

        await applyFileOperation(
          target,
          target.kind === "external"
            ? FILE_OPERATION_POLICIES.renameExternal
            : FILE_OPERATION_POLICIES.renameSaved,
          async (buffer) => {
            if (target.kind === "external") {
              await renameExternalFile(target.path, rawTitle);

              return;
            }

            const title = toBufferTitle(rawTitle.trim());

            if (!title) {
              throw new Error("Enter a name for the file.");
            }

            if (!buffer) {
              const content = await window.lunarscribe.readFile(target.name);

              const name = await window.lunarscribe.saveFile(
                target.name,
                folderOf(target.name),
                title,
                getFileExtension(target.name) ??
                  BUFFER_EXTENSIONS[kindOf(target.name)],
                content,
                content,
              );

              moveSavedAccess(target.name, name);

              return;
            }

            set((state) => ({
              buffers: patchBuffer(state.buffers, buffer.id, { title }),
            }));

            try {
              await bufferFileWrites.writeBuffer(buffer.id, "manual");
            } catch (cause) {
              // A failed sidebar rename must not turn into a delayed rename via autosave.
              set((state) => ({
                buffers: state.buffers.map((candidate) =>
                  candidate.id === buffer.id && candidate.title === title
                    ? { ...candidate, title: buffer.title }
                    : candidate,
                ),
              }));
              throw cause;
            }

            const renamed = get().buffers.find(
              (candidate) => candidate.id === buffer.id,
            );

            if (renamed?.fileName) {
              moveSavedAccess(target.name, renamed.fileName);
            }
          },
        );
      },

      removeExternalFile: (target) =>
        applyFileOperation(target, FILE_OPERATION_POLICIES.remove, async () => {
          set((state) => ({
            externalFiles: state.externalFiles.filter(
              (file) => file.path !== target.path,
            ),
            viewedFile:
              state.viewedFile === target.path ? null : state.viewedFile,
          }));
          useFileAccessStore.getState().forgetScrollTops([fileKey(target)]);
        }),
    }),
    {
      name: "lunarscribe-buffers",
      partialize: (state) => ({
        lastOpenedFileName: state.lastOpenedFileName,
        externalFiles: state.externalFiles,
        lastOpenedExternalPath: state.lastOpenedExternalPath,
      }),
    },
  ),
);

/** Renames a saved image or PDF in place; an image's embeds then point at the new name. */
async function renameViewedFile(name: string, title: string) {
  let renamed = name;

  await queueOperation(fileKey({ kind: "saved", name }), async () => {
    renamed = await window.lunarscribe.renameImage(name, title);
    moveSavedAccess(name, renamed);
    useBufferStore.setState((state) => ({
      viewedFile: state.viewedFile === name ? renamed : state.viewedFile,
    }));
  });

  if (isImageFileName(name) && renamed !== name) {
    await updateImageEmbeds(name, renamed);
  }
}

/**
 * Points every embed of the image `from` at `to` after it was renamed or moved, as
 * Obsidian updates links: in open buffers, which save as usual, and in saved notes on
 * disk. Throws once every note was tried, naming the ones left unchanged.
 */
async function updateImageEmbeds(from: string, to: string) {
  const { files } = await window.lunarscribe.listFiles();
  const imagesAfter = files.filter(isImageFileName);
  const imagesBefore = imagesAfter.map((name) => (name === to ? from : name));
  const failed: string[] = [];

  const rewrite = (markdown: string, note: string) =>
    rewriteImageEmbeds(markdown, note, from, to, imagesBefore, imagesAfter);

  for (const note of files.filter(isTextFile)) {
    try {
      // Ordered with opens of the same file, so a read never misses the rewrite.
      await queueOperation(fileKey({ kind: "saved", name: note }), async () => {
        const buffer = findFileBuffer({ kind: "saved", name: note });

        if (buffer) {
          const content = rewrite(buffer.content, note);

          if (content !== buffer.content) {
            useBufferStore.setState((state) => ({
              buffers: state.buffers.map((candidate) =>
                candidate.id === buffer.id
                  ? {
                      ...candidate,
                      content,
                      syncRevision: candidate.syncRevision + 1,
                    }
                  : candidate,
              ),
            }));
            bufferFileWrites.scheduleSave(buffer.id);
          }

          return;
        }

        const markdown = await window.lunarscribe.readFile(note);
        const content = rewrite(markdown, note);

        if (content !== markdown) {
          await window.lunarscribe.saveFile(
            note,
            folderOf(note),
            stemOf(note),
            getFileExtension(note) ?? BUFFER_EXTENSIONS.markdown,
            content,
            markdown,
          );
        }
      });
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

/** Reuse an open saved buffer, or read it before selecting it. */
async function openSavedFile(name: string) {
  const open = findFileBuffer({ kind: "saved", name });

  if (open) {
    useBufferStore.setState({ activeId: open.id, viewedFile: null });

    return;
  }

  const content = await window.lunarscribe.readFile(name);

  const buffer: TextBuffer = {
    id: crypto.randomUUID(),
    title: stemOf(name),
    kind: kindOf(name),
    content,
    savedContent: content,
    syncRevision: 0,
    fileName: name,
    folder: folderOf(name),
    externalPath: null,
  };

  useBufferStore.setState((state) => ({
    buffers: [...state.buffers, buffer],
    activeId: buffer.id,
    viewedFile: null,
  }));
}

/** Rename a tracked source entry and patch both its canonical path and any open buffer. */
async function renameExternalFile(path: string, title: string) {
  const file = useBufferStore
    .getState()
    .externalFiles.find((candidate) => candidate.path === path);

  if (!file) {
    throw new Error("The external file is no longer tracked.");
  }

  // Main only renames a file opened this session.
  await (isPdfFileName(file.name)
    ? window.lunarscribe.openExternalPdf(file.sourcePath ?? path)
    : window.lunarscribe.readExternalFile(file.sourcePath ?? path));

  const renamed = await window.lunarscribe.renameExternalFile(
    path,
    file.sourcePath ?? path,
    title,
  );

  useFileAccessStore
    .getState()
    .moveAccess(
      fileKey({ kind: "external", path, name: file.name }),
      fileKey({ kind: "external", ...renamed }),
    );

  useBufferStore.setState((state) => ({
    viewedFile: state.viewedFile === path ? renamed.path : state.viewedFile,
    externalFiles: state.externalFiles.map((candidate) =>
      candidate.path === path ? renamed : candidate,
    ),
    buffers: state.buffers.map((buffer) =>
      buffer.externalPath === path
        ? { ...buffer, externalPath: renamed.path, title: stemOf(renamed.name) }
        : buffer,
    ),
  }));
}

/** Tracks an external PDF and shows it in the viewer, in place of the editor. */
async function viewExternalPdf(path: string) {
  const trackedFile = useBufferStore
    .getState()
    .externalFiles.find((file) => file.path === path);

  const file = await window.lunarscribe.openExternalPdf(
    trackedFile?.sourcePath ?? path,
  );

  useBufferStore.setState((state) => ({
    externalFiles: state.externalFiles.some(
      (external) => external.path === file.path,
    )
      ? state.externalFiles.map((tracked) =>
          tracked.path === file.path ? file : tracked,
        )
      : [...state.externalFiles, file],
    viewedFile: file.path,
  }));
}

/** Opens one external buffer, retaining its source path and reusing an already-open buffer. */
async function openExternalFile(path: string) {
  if (isPdfFileName(path)) {
    await viewExternalPdf(path);

    return;
  }

  const { buffers, externalFiles } = useBufferStore.getState();

  const openBuffer = buffers.find((buffer) => buffer.externalPath === path);

  if (openBuffer) {
    useBufferStore.setState({ activeId: openBuffer.id, viewedFile: null });

    return;
  }

  const trackedFile = externalFiles.find((file) => file.path === path);

  const file = await window.lunarscribe.readExternalFile(
    trackedFile?.sourcePath ?? path,
  );

  useBufferStore.setState((state) => {
    // Canonical paths reuse a buffer opened through a different symlink.
    const existingBuffer = state.buffers.find(
      (buffer) => buffer.externalPath === file.path,
    );

    if (existingBuffer) {
      return { activeId: existingBuffer.id, viewedFile: null };
    }

    const buffer: TextBuffer = {
      id: crypto.randomUUID(),
      title: stemOf(file.name),
      kind: "markdown",
      content: file.markdown,
      savedContent: file.markdown,
      syncRevision: 0,
      fileName: null,
      folder: "",
      externalPath: file.path,
    };

    const externalFile: ExternalFile = {
      path: file.path,
      name: file.name,
      sourcePath: file.sourcePath,
    };

    const hasTrackedFile = state.externalFiles.some(
      (external) => external.path === file.path,
    );

    return {
      buffers: [...state.buffers, buffer],
      externalFiles: hasTrackedFile
        ? state.externalFiles.map((tracked) =>
            tracked.path === file.path ? externalFile : tracked,
          )
        : [...state.externalFiles, externalFile],
      activeId: buffer.id,
      viewedFile: null,
    };
  });
}

const bufferFileWrites = createBufferFileWrites(useBufferStore);

// Persisted selection

// Tracks the shown buffer's file, so opening, saving under a new name and deleting all
// keep the persisted name current. Showing a file, or typing in it, counts as accessing it.
useBufferStore.subscribe((state) => {
  const buffer = state.buffers.find(
    (candidate) => candidate.id === state.activeId,
  );

  const fileName = buffer?.fileName ?? null;
  const externalPath = buffer?.externalPath ?? null;
  const { recordAccess } = useFileAccessStore.getState();

  const key = buffer ? bufferFileKey(buffer) : null;

  if (key !== null) {
    recordAccess(key);
  }

  if (
    fileName !== state.lastOpenedFileName ||
    externalPath !== state.lastOpenedExternalPath
  ) {
    useBufferStore.setState({
      lastOpenedFileName: fileName,
      lastOpenedExternalPath: externalPath,
    });
  }
});

// Reopen the last file; if it is gone, the welcome buffer stays and the name is cleared.
async function restoreLastBuffer() {
  const { lastOpenedFileName, lastOpenedExternalPath } =
    useBufferStore.getState();

  if (lastOpenedExternalPath) {
    await openExternalFile(lastOpenedExternalPath).catch((error) => {
      useBufferStore.setState({
        fileError: `${lastOpenedExternalPath}: ${errorMessage(error, "Unable to reopen text file.")}`,
      });
    });

    return;
  }

  if (lastOpenedFileName) {
    await openSavedFile(lastOpenedFileName).catch(() =>
      useBufferStore.setState({ lastOpenedFileName: null }),
    );
  }
}

/** File-open requests wait for restoration so their selection wins on cold launch. */
const bufferRestored = restoreLastBuffer();

// Hooks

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
