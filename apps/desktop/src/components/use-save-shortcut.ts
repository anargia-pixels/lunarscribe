import { reportFileError } from "@lunarscribe/components/lib/file-feedback";
import { toast } from "@lunarscribe/components/ui/toast";
import { useAppHotkeys, useHotkey } from "@tanstack/react-hotkeys";
import { createElement } from "react";

import { useBufferStore } from "@/stores/buffer-store";
import { useSyncStore } from "@/stores/sync-store";

/** Push a shortcut save without repeating sync feedback. */
async function pushSavedFile(fileName: string) {
  try {
    await window.lunarscribe.syncFiles(fileName);
  } catch (cause) {
    if (!useSyncStore.getState().error) {
      reportFileError(
        cause,
        "File saved; sync pending",
        "Try syncing again after the current sync finishes.",
      );
    }
  }
}

/** The save keybind saves the active buffer and pushes it when sync is on. */
export function useSaveShortcut() {
  const appHotkeys = useAppHotkeys();

  useHotkey(appHotkeys["file.save"], async () => {
    const id = useBufferStore.getState().activeId;

    try {
      const fileName = await useBufferStore.getState().saveActiveBuffer();

      const buffer = useBufferStore
        .getState()
        .buffers.find((candidate) => candidate.id === id);

      toast.add({
        type: "success",
        title: "File saved",
        description: createElement("code", null, fileName),
      });

      if (buffer?.fileName && useSyncStore.getState().provider) {
        await pushSavedFile(buffer.fileName);
      }
    } catch (cause) {
      reportFileError(
        cause,
        "Unable to save file",
        "The file could not be saved.",
      );
    }
  });
}
