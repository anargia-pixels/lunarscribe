import { errorMessage } from "@lunarscribe/utils/error-message";
import {
  holdDelete,
  releaseDelete,
  UNDO_DELETE_MS,
} from "@lunarscribe/utils/pending-deletes";
import { baseNameOf } from "@lunarscribe/utils/saved-paths";
import { useToast } from "heroui-native";

/**
 * Returns a delete that hides a saved file or folder and shows an Undo toast. `remove`
 * runs when the toast times out or is swiped away; if it fails, the item comes back.
 */
export function useDeleteWithUndo() {
  const { toast } = useToast();

  return (
    path: string,
    remove: () => Promise<void>,
    onError: (message: string) => void,
  ) => {
    let isUndone = false;

    async function commit() {
      try {
        await remove();
      } catch (cause) {
        onError(errorMessage(cause, "The delete failed."));
      } finally {
        releaseDelete(path);
      }
    }

    holdDelete(path);

    const id = toast.show({
      label: `Deleted “${baseNameOf(path)}”`,
      actionLabel: "Undo",
      placement: "bottom",
      duration: UNDO_DELETE_MS,
      onActionPress: () => {
        isUndone = true;
        releaseDelete(path);
        toast.hide(id);
      },
      onHide: () => {
        if (!isUndone) {
          void commit();
        }
      },
    });
  };
}
