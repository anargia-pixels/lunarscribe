import { reportFileError } from "@lunarscribe/components/lib/file-feedback";
import { formatFileMessage } from "@lunarscribe/components/lib/file-message";
import { toast } from "@lunarscribe/components/ui/toast";
import { stemOf } from "@lunarscribe/utils/file-kinds";
import type { SyncConflict } from "@lunarscribe/utils/sync/types";
import { createElement, useEffect } from "react";

import type { SyncStatus } from "@/lib/sync";
import { useBufferStore } from "@/stores/buffer-store";
import { useSyncStore } from "@/stores/sync-store";

/** Keep conflicts visible until the user dismisses the toast. */
function reportConflicts(conflicts: SyncConflict[]) {
  if (conflicts.length) {
    toast.add({
      type: "error",
      title: "Sync conflict",
      description: createElement(
        "div",
        { className: "flex flex-col gap-2" },
        ...conflicts.map(({ name, reason }) =>
          createElement(
            "p",
            { key: name },
            createElement("code", null, name),
            ": ",
            reason,
          ),
        ),
      ),
      timeout: 0,
    });
  }
}

/** Connects background notifications and protects buffers with pending edits. */
export function useSync() {
  useEffect(() => {
    let successTimer: ReturnType<typeof setTimeout> | undefined;
    let hasPendingEdits = false;
    let hasBufferConflicts = false;
    // The protected names last sent, so an edit that changes none of them sends nothing.
    let protectedKey: string | null = null;

    const clearSuccess = () => {
      clearTimeout(successTimer);
      useSyncStore.setState({ hasSyncedSuccessfully: false });
    };

    const protect = () => {
      const names: string[] = [];

      for (const buffer of useBufferStore.getState().buffers) {
        if (
          buffer.fileName &&
          (buffer.content !== buffer.savedContent ||
            buffer.title !== stemOf(buffer.fileName))
        ) {
          names.push(buffer.fileName);
        }
      }

      hasPendingEdits = names.length > 0;

      if (hasPendingEdits) {
        clearSuccess();
      }

      const key = names.join("\n");

      if (key !== protectedKey) {
        protectedKey = key;
        window.lunarscribe.protectSyncFiles(names);
      }
    };

    protect();
    const unsubscribeBuffers = useBufferStore.subscribe(protect);

    const receiveStatus = (status: SyncStatus) => {
      useSyncStore.setState(status);

      if (
        status.isBusy ||
        status.error ||
        status.isSignInRequired ||
        !status.provider
      ) {
        clearSuccess();
      }

      if (status.isBusy) {
        hasBufferConflicts = false;
      }

      if (status.error && !status.isBusy) {
        toast.add({
          type: "error",
          title: status.isSignInRequired ? "Sign-in required" : "Sync failed",
          description: formatFileMessage(status.error),
        });
      }
    };

    let hasReceivedStatus = false;

    const unsubscribeStatus = window.lunarscribe.onSyncStatus((status) => {
      hasReceivedStatus = true;
      receiveStatus(status);
    });

    const unsubscribeResult = window.lunarscribe.onSyncResult((result) => {
      reportConflicts(result.conflicts);
      clearSuccess();

      if (!result.conflicts.length && !hasPendingEdits && !hasBufferConflicts) {
        useSyncStore.setState({ hasSyncedSuccessfully: true });
        successTimer = setTimeout(clearSuccess, 3000);
      }
    });

    const unsubscribeFiles = window.lunarscribe.onSyncedFiles((changes) => {
      const conflicts = useBufferStore.getState().applySyncedFiles(changes);

      if (conflicts.length) {
        hasBufferConflicts = true;
        clearSuccess();
      }

      reportConflicts(
        conflicts.map((name) => ({
          name,
          reason:
            "This buffer has pending edits. They were preserved; compare them with the saved file before continuing.",
        })),
      );
    });

    let isActive = true;
    void window.lunarscribe
      .getSyncStatus()
      .then((status) => {
        if (isActive && !hasReceivedStatus) {
          receiveStatus(status);
        }
      })
      .catch((cause) => {
        if (isActive) {
          reportFileError(
            cause,
            "Unable to load sync status",
            "Try reopening Lunarscribe.",
          );
        }
      });

    // Downloads from this sync reach the buffers through the listeners above.
    window.lunarscribe.startupSync();

    return () => {
      isActive = false;
      clearSuccess();
      unsubscribeBuffers();
      unsubscribeStatus();
      unsubscribeResult();
      unsubscribeFiles();
    };
  }, []);
}
