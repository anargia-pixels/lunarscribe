import { toast } from "@lunarscribe/components/ui/toast";
import { errorMessage } from "@lunarscribe/utils/error-message";
import {
  holdDelete,
  releaseDelete,
  UNDO_DELETE_MS,
} from "@lunarscribe/utils/pending-deletes";
import { baseNameOf } from "@lunarscribe/utils/saved-paths";

/**
 * Hides a saved file or folder and shows an Undo toast. `remove` runs when the toast
 * times out or is dismissed. If it fails, the item comes back with the reason, and
 * `removePermanently` is offered when given. `onUndo` puts the screen back.
 */
export function deleteWithUndo({
  path,
  remove,
  removePermanently,
  onUndo,
}: {
  path: string;
  remove: () => Promise<void>;
  removePermanently?: () => Promise<void>;
  onUndo?: () => void;
}) {
  const name = baseNameOf(path);
  const failure = `Unable to delete “${name}”`;
  let isUndone = false;

  function reportFailure(reason: string) {
    if (!removePermanently) {
      toast.add({ type: "error", title: failure, description: reason });

      return;
    }

    const failureId = toast.add({
      type: "error",
      title: failure,
      description: `${reason} A permanent delete cannot be undone.`,
      timeout: 0,
      actionProps: {
        children: "Delete permanently",
        onClick: () => {
          toast.close(failureId);
          void removePermanently().catch((error) => {
            toast.add({
              type: "error",
              title: failure,
              description: errorMessage(error, "The delete failed."),
            });
          });
        },
      },
    });
  }

  async function commit() {
    try {
      await remove();
    } catch (error) {
      reportFailure(errorMessage(error, "The delete failed."));
    } finally {
      releaseDelete(path);
    }
  }

  holdDelete(path);

  const id = toast.add({
    title: `Deleted “${name}”`,
    timeout: UNDO_DELETE_MS,
    actionProps: {
      children: "Undo",
      onClick: () => {
        isUndone = true;
        releaseDelete(path);
        onUndo?.();
        toast.close(id);
      },
    },
    onClose: () => {
      if (!isUndone) {
        void commit();
      }
    },
  });
}
