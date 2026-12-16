import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Hint, type Keybind } from "@lunarscribe/components/hint/hint";
import { Button } from "@lunarscribe/components/ui/button";
import { useEffect } from "react";

/** Where the dark mode toggle was pressed; the incoming theme is revealed from this point. */
export type ThemeRevealOrigin = {
  x: number;
  y: number;
};

/**
 * Flips between light and dark themes, revealing the new one from the toggle. It listens
 * for Ctrl+D (⌘+D on macOS) unless `keybind` is given: then the app listens for its own
 * keybind, and `null` means the user left it unassigned.
 */
export function DarkModeToggle({
  modKeyLabel,
  onToggle,
  keybind,
}: {
  modKeyLabel: string;
  onToggle: (origin: ThemeRevealOrigin) => void;
  keybind?: Keybind | null;
}) {
  const hasAppKeybind = keybind !== undefined;

  useEffect(() => {
    if (hasAppKeybind) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "d" &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.repeat &&
        !event.defaultPrevented
      ) {
        event.preventDefault();
        onToggle({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hasAppKeybind, onToggle]);

  return (
    <Hint
      label="Toggle theme"
      side="bottom"
      shortcut={hasAppKeybind ? keybind?.keys : [modKeyLabel, "D"]}
    >
      <Button
        variant="fluid"
        size="icon-sm"
        aria-label="Toggle theme"
        aria-keyshortcuts={keybind?.aria}
        onClick={(event) => onToggle({ x: event.clientX, y: event.clientY })}
      >
        <HugeiconsIcon
          icon={Sun03Icon}
          strokeWidth={2}
          className="scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90"
        />
        <HugeiconsIcon
          icon={Moon02Icon}
          strokeWidth={2}
          className="absolute scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0"
        />
      </Button>
    </Hint>
  );
}
