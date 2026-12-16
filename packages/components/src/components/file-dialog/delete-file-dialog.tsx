import { ConfirmationDialog } from "@lunarscribe/components/confirmation-dialog/confirmation-dialog";
import { useAsyncAction } from "@lunarscribe/components/hooks/use-async-action";
import { useState } from "react";

/**
 * Keeps deletion failures in the confirmation dialog so the user can retry. With
 * `toTrash`, the copy says the file goes to the system trash, where it can be restored.
 * If the trash fails and `onDeletePermanently` is given, the dialog then offers that.
 */
export function DeleteFileDialog({
  name,
  onClose,
  onDelete,
  onDeletePermanently,
  toTrash = false,
}: {
  name: string;
  onClose: () => void;
  onDelete: () => Promise<void>;
  onDeletePermanently?: () => Promise<void>;
  toTrash?: boolean;
}) {
  const { run, isPending, error } = useAsyncAction(
    "Unable to delete the file.",
  );

  // Set once moving to the trash failed, so the next confirm deletes for good.
  const [isPermanent, setIsPermanent] = useState(false);
  const isTrash = toTrash && !isPermanent;

  let title = "Delete file?";
  let description = `Are you sure you want to delete “${name}”? This cannot be undone.`;
  let confirmLabel = "Delete";

  if (isTrash) {
    title = "Move file to trash?";
    description = `“${name}” moves to the system trash. You can restore it from there.`;
    confirmLabel = "Move to trash";
  } else if (isPermanent) {
    title = "Delete file permanently?";
    description = `“${name}” could not move to the system trash. Delete it permanently instead? This cannot be undone.`;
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
