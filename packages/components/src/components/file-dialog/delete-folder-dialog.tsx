import { ConfirmationDialog } from "@lunarscribe/components/confirmation-dialog/confirmation-dialog";
import { useAsyncAction } from "@lunarscribe/components/hooks/use-async-action";

/**
 * Confirms deleting a folder with everything in it, keeping failures in the dialog.
 * With `toTrash`, the copy says the folder goes to the system trash.
 */
export function DeleteFolderDialog({
  name,
  fileCount,
  onClose,
  onDelete,
  toTrash = false,
}: {
  name: string;
  fileCount: number;
  onClose: () => void;
  onDelete: () => Promise<void>;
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

  return (
    <ConfirmationDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      title={toTrash ? "Move folder to trash?" : "Delete folder?"}
      description={
        toTrash
          ? `${moved} to the system trash. You can restore ${fileCount === 0 ? "it" : "them"} from there.`
          : `Are you sure you want to delete “${name}”? This deletes ${contents}, and cannot be undone.`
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
