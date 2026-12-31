import { ActionDialog } from "@lunarscribe/components/action-dialog/action-dialog";
import { useAsyncAction } from "@lunarscribe/components/hooks/use-async-action";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@lunarscribe/components/ui/field";
import { Input } from "@lunarscribe/components/ui/input";
import { useId, useState } from "react";

/** The file name a typed title saves as, and whether another file already has it. */
export type RenameCheck = { fileName: string; isTaken: boolean };

/**
 * Edits the name while keeping the extension, and reports failures without closing.
 * With `check`, it shows the file name the title saves as, and blocks a taken name.
 */
export function RenameFileDialog({
  name,
  initialTitle,
  onClose,
  onRename,
  check,
}: {
  name: string;
  initialTitle: string;
  onClose: () => void;
  onRename: (title: string) => Promise<void>;
  check?: (title: string) => RenameCheck | null;
}) {
  const [title, setTitle] = useState(initialTitle);

  const { run, isPending, error } = useAsyncAction(
    "Unable to rename the file.",
  );

  const inputId = useId();
  const hintId = useId();
  const trimmed = title.trim();
  const result = trimmed && check ? check(trimmed) : null;
  const isTaken = result?.isTaken ?? false;

  return (
    <ActionDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      title="Rename file"
      description={`Choose a new name for “${name}”. The extension stays the same.`}
      hideDescription
      confirmLabel="Rename"
      pending={isPending}
      error={error}
      disabled={!trimmed || isTaken}
      onConfirm={() =>
        void run(async () => {
          await onRename(trimmed);
          onClose();
        })
      }
    >
      <Field data-invalid={isTaken || undefined}>
        <FieldLabel htmlFor={inputId}>Name</FieldLabel>
        <Input
          id={inputId}
          value={title}
          disabled={isPending}
          aria-invalid={isTaken || undefined}
          aria-describedby={result ? hintId : undefined}
          onChange={(event) => setTitle(event.target.value)}
          onFocus={(event) => event.target.select()}
          required
        />
        {result &&
          (isTaken ? (
            <FieldError id={hintId}>
              A file named “{result.fileName}” is already in this folder.
            </FieldError>
          ) : (
            <FieldDescription id={hintId}>
              Saves as <code>{result.fileName}</code>
            </FieldDescription>
          ))}
      </Field>
    </ActionDialog>
  );
}
