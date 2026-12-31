import { Button } from "@lunarscribe/components/ui/button";
import { useEffect, useRef } from "react";

/**
 * The second step of a risky action, shown where its button was, so no dialog opens over
 * the current one. The caller states what will happen beside it.
 */
export function InlineConfirm({
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  // The button that asked is gone, so focus moves to the safe choice.
  useEffect(() => cancelRef.current?.focus(), []);

  return (
    <>
      <Button ref={cancelRef} variant="outline" onClick={onCancel}>
        Cancel
      </Button>
      <Button variant="destructive" onClick={onConfirm}>
        {confirmLabel}
      </Button>
    </>
  );
}
