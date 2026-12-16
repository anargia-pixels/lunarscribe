import { ConfirmationDialog } from "@lunarscribe/components/confirmation-dialog/confirmation-dialog";
import { useAsyncAction } from "@lunarscribe/components/hooks/use-async-action";
import { useState } from "react";

/**
 * Confirms deleting a folder with everything in it, keeping failures in the dialog.
 * With `toTrash`, the copy says the folder goes to the system trash. If the trash fails
 * and `onDeletePermanently` is given, the dialog then offers that.
 */
export function DeleteFolderDialog({
  name,
  fileCount,
  onClose,
  onDelete,
  onDeletePermanently,
  toTrash = false,
}: {
  name: string;
  fileCount: number;
  onClose: () => void;
  onDelete: () => Promise<void>;
  onDeletePermanently?: () => Promise<void>;
  toTrash?: boolean;
}) {
  const { run, isPending, error } = useAsyncAction(
    "Unable to delete the folder.",
  );

  const contents =
    fileCount === 0
      ? "this empty folder"
      : `it and the ${fileCount === 1 ? "file" : `${fileCount} files`} inside`;

  const files = fileCount === 1 ? "the file" : `the ${fileCount} files`;

  const moved =
    fileCount === 0 ? `“${name}” moves` : `“${name}” and ${files} inside move`;

  // Set once moving to the trash failed, so the next confirm deletes for good.
  const [isPermanent, setIsPermanent] = useState(false);
  const isTrash = toTrash && !isPermanent;

  let title = "Delete folder?";
  let description = `Are you sure you want to delete “${name}”? This deletes ${contents}, and cannot be undone.`;
  let confirmLabel = "Delete";

  if (isTrash) {
    title = "Move folder to trash?";
    description = `${moved} to the system trash. You can restore ${fileCount === 0 ? "it" : "them"} from there.`;
    confirmLabel = "Move to trash";
  } else if (isPermanent) {
    title = "Delete folder permanently?";
    description = `“${name}” could not move to the system trash. Delete ${contents} permanently instead? This cannot be undone.`;
    confirmLabel = "Delete permanently";
  }

  return (
    <ConfirmationDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      pending={isPending}
      error={error}
      onConfirm={() =>
        void run(async () => {
          if (isPermanent && onDeletePermanently) {
            await onDeletePermanently();
          } else {
            try {
              await onDelete();
            } catch (deleteError) {
              setIsPermanent(toTrash && onDeletePermanently !== undefined);
              throw deleteError;
            }
          }

          onClose();
        })
      }
    />
  );
}
