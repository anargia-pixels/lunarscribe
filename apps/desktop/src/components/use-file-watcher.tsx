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

/** The open question for each file, so a newer change replaces the older toast. */
const openQuestions = new Map<string, string>();

/**
 * Asks which text wins when another program writes a file whose buffer has unsaved edits.
 * Saves wait until the user picks; a later change replaces this toast with its own text.
 */
function askWhichVersion(change: WatchedFileChange) {
  const name = change.kind === "saved" ? change.name : change.path;
  const key = `${change.kind}:${name}`;
  const previous = openQuestions.get(key);

  // Forget the older toast first, so its onClose does not release the held saves.
  if (previous !== undefined) {
    openQuestions.delete(key);
    toast.close(previous);
  }

  const choose = (keep: "file" | "buffer") => {
    openQuestions.delete(key);
    useBufferStore.getState().resolveWatchedFile(change, keep);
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
      if (openQuestions.get(key) === toastId) {
        openQuestions.delete(key);
        useBufferStore.getState().releaseWatchedFile(change);
      }
    },
  });

  openQuestions.set(key, toastId);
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
    const unsubscribeBuffers = useBufferStore.subscribe(watch);

    const unsubscribeChanges = window.lunarscribe.onWatchedFileChanged(
      (change) => {
        if (!useBufferStore.getState().applyWatchedFile(change)) {
          askWhichVersion(change);
        }
      },
    );

    return () => {
      unsubscribeBuffers();
      unsubscribeChanges();
      window.lunarscribe.watchFiles([]);
    };
  }, []);
}
