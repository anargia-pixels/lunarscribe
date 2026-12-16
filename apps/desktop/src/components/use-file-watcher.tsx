import { Button } from "@lunarscribe/components/ui/button";
import { toast } from "@lunarscribe/components/ui/toast";
import { useEffect } from "react";

import type { WatchedFile, WatchedFileChange } from "@/lib/editor-files";
import { useBufferStore } from "@/stores/buffer-store";

/** The files behind open buffers, in a form main can resolve. */
function getWatchedFiles(): WatchedFile[] {
  return useBufferStore.getState().buffers.flatMap((buffer): WatchedFile[] => {
    if (buffer.externalPath) {
      return [{ kind: "external", path: buffer.externalPath }];
    }

    return buffer.fileName ? [{ kind: "saved", name: buffer.fileName }] : [];
  });
}

/** A held buffer's open toast, and the saved text it held against. */
type OpenQuestion = { toastId: string; savedContent: string };

/** The open question for each held buffer, by buffer id. */
const openQuestions = new Map<string, OpenQuestion>();

/**
 * Asks which text wins when another program writes a file whose buffer has unsaved edits.
 * Saves wait until the user picks; a later change replaces this toast with its own text.
 */
function askWhichVersion(change: WatchedFileChange, id: string) {
  const name = change.kind === "saved" ? change.name : change.path;
  const previous = openQuestions.get(id);

  // Forget the older toast first, so its onClose does not release the held saves.
  if (previous !== undefined) {
    openQuestions.delete(id);
    toast.close(previous.toastId);
  }

  const choose = (keep: "file" | "buffer") => {
    if (openQuestions.get(id)?.toastId !== toastId) {
      return;
    }

    openQuestions.delete(id);
    useBufferStore.getState().resolveWatchedFile(id, change.content, keep);
    toast.close(toastId);
  };

  const toastId = toast.add({
    type: "warning",
    title: "File changed outside Lunarscribe",
    description: (
      <span className="grid gap-3">
        <span>
          <code>{name}</code> changed while this buffer had unsaved edits. Pick
          the text to keep.
        </span>
        <span className="flex gap-2">
          <Button size="sm" onClick={() => choose("buffer")}>
            Keep my edits
          </Button>
          <Button size="sm" variant="outline" onClick={() => choose("file")}>
            Load the file
          </Button>
        </span>
      </span>
    ),
    timeout: 0,
    // Closing without a choice lets saves run again; a saved file's save then reports the conflict.
    onClose: () => {
      if (openQuestions.get(id)?.toastId === toastId) {
        openQuestions.delete(id);
        useBufferStore.getState().releaseWatchedFile(id);
      }
    },
  });

  const savedContent =
    useBufferStore.getState().buffers.find((buffer) => buffer.id === id)
      ?.savedContent ?? "";

  openQuestions.set(id, { toastId, savedContent });
}

/**
 * Closes questions whose buffer closed or loaded new saved text another way, such as a
 * sync pull or a reload, so a stale choice cannot overwrite it.
 */
function closeStaleQuestions() {
  const { buffers } = useBufferStore.getState();

  for (const [id, question] of openQuestions) {
    const buffer = buffers.find((candidate) => candidate.id === id);

    if (!buffer || buffer.savedContent !== question.savedContent) {
      toast.close(question.toastId);
    }
  }
}

/** Reloads open buffers when another program, such as an agent, writes their files. */
export function useFileWatcher() {
  useEffect(() => {
    let watchedKey = "";

    const watch = () => {
      const files = getWatchedFiles();
      const key = JSON.stringify(files);

      if (key !== watchedKey) {
        watchedKey = key;
        window.lunarscribe.watchFiles(files);
      }
    };

    watch();

    const unsubscribeBuffers = useBufferStore.subscribe(() => {
      watch();
      closeStaleQuestions();
    });

    const unsubscribeChanges = window.lunarscribe.onWatchedFileChanged(
      (change) => {
        const heldId = useBufferStore.getState().applyWatchedFile(change);

        if (heldId !== null) {
          askWhichVersion(change, heldId);
        }
      },
    );

    return () => {
      unsubscribeBuffers();
      unsubscribeChanges();
      window.lunarscribe.watchFiles([]);

      for (const question of openQuestions.values()) {
        toast.close(question.toastId);
      }
    };
  }, []);
}
