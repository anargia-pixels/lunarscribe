import { ConfirmationDialog } from "@lunarscribe/components/confirmation-dialog/confirmation-dialog";
import { useAsyncAction } from "@lunarscribe/components/hooks/use-async-action";

/**
 * Keeps deletion failures in the confirmation dialog so the user can retry. With
 * `toTrash`, the copy says the file goes to the system trash, where it can be restored.
 */
export function DeleteFileDialog({
  name,
  onClose,
  onDelete,
  toTrash = false,
}: {
  name: string;
  onClose: () => void;
  onDelete: () => Promise<void>;
  toTrash?: boolean;
}) {
  const { run, isPending, error } = useAsyncAction(
    "Unable to delete the file.",
  );

  return (
    <ConfirmationDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      title={toTrash ? "Move file to trash?" : "Delete file?"}
      description={
        toTrash
          ? `“${name}” moves to the system trash. You can restore it from there.`
          : `Are you sure you want to delete “${name}”? This cannot be undone.`
      }
      confirmLabel={toTrash ? "Move to trash" : "Delete"}
      pending={isPending}
      error={error}
      onConfirm={() =>
        void run(async () => {
          await onDelete();
          onClose();
        })
      }
    />
  );
}
