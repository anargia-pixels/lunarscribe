import { RotateLeft01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Hint } from "@lunarscribe/components/hint/hint";
import {
  SettingsGroup,
  SettingsPane,
  SettingsRow,
} from "@lunarscribe/components/settings-dialog/settings-pane";
import { Button } from "@lunarscribe/components/ui/button";
import { Kbd, KbdGroup } from "@lunarscribe/components/ui/kbd";
import {
  isCustomHotkey,
  useAppHotkeys,
  useCustomHotkeys,
  useHotkeyRecorder,
} from "@tanstack/react-hotkeys";
import type { AppHotkeyId } from "@tanstack/react-hotkeys";
import { useState } from "react";

import { keybindKeys } from "@/lib/keybinds";

/** One keybind: a button that records new keys, and a reset while it differs from the default. */
function KeybindRow({ id }: { id: AppHotkeyId }) {
  const appHotkey = useAppHotkeys()[id];

  const { findConflicts, setCustomHotkey, resetCustomHotkey } =
    useCustomHotkeys();

  const [error, setError] = useState<string | null>(null);

  const recorder = useHotkeyRecorder({
    validate: (hotkey, context) => {
      const [conflict] = findConflicts(id, hotkey, context);

      return conflict
        ? `Already used by ${conflict.meta?.name ?? conflict.id}.`
        : true;
    },
    onRecord: (hotkey, context) => {
      setError(null);
      setCustomHotkey(id, hotkey, context);
    },
    onClear: () => {
      setError(null);
      setCustomHotkey(id, null);
    },
    onCancel: () => setError(null),
    onReject: (rejection) =>
      setError(rejection.message ?? "These keys cannot be used."),
  });

  const keys = keybindKeys(appHotkey.hotkey);
  const name = appHotkey.meta?.name ?? id;

  const description = recorder.isRecording
    ? (error ??
      "Press the new keys. Backspace clears the keybind; Escape cancels.")
    : undefined;

  return (
    <SettingsRow title={name} description={description}>
      {isCustomHotkey(appHotkey) && !recorder.isRecording && (
        <Hint label="Reset to default">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Reset ${name} to default`}
            onClick={() => resetCustomHotkey(id)}
          >
            <HugeiconsIcon icon={RotateLeft01Icon} strokeWidth={2} />
          </Button>
        </Hint>
      )}
      <Button
        variant="outline"
        aria-label={`Change keybind for ${name}`}
        aria-pressed={recorder.isRecording}
        onClick={
          recorder.isRecording
            ? recorder.cancelRecording
            : recorder.startRecording
        }
      >
        {recorder.isRecording ? (
          "Press keys…"
        ) : keys ? (
          <KbdGroup>
            {keys.map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}
          </KbdGroup>
        ) : (
          "Unassigned"
        )}
      </Button>
    </SettingsRow>
  );
}

/** Every keybind in groups, each one recordable, with a reset for all of them. */
export function KeybindsPane() {
  const appHotkeys = useAppHotkeys();
  const { customHotkeys, resetCustomHotkeys } = useCustomHotkeys();

  const groups = Map.groupBy(
    Object.values(appHotkeys),
    (appHotkey) => appHotkey.meta?.group ?? "Other",
  );

  const hasCustomHotkeys = Object.keys(customHotkeys).length > 0;

  return (
    <SettingsPane>
      {[...groups].map(([group, items], index) => (
        <SettingsGroup
          key={group}
          title={group}
          description={
            group === "Quick file switch"
              ? "Hold the modifier to number the files in the sidebar, then press a number to open one."
              : undefined
          }
          action={
            index === 0 && (
              <Button
                variant="ghost"
                disabled={!hasCustomHotkeys}
                onClick={resetCustomHotkeys}
              >
                <HugeiconsIcon icon={RotateLeft01Icon} strokeWidth={2} />
                Reset all
              </Button>
            )
          }
        >
          {items.map((appHotkey) => (
            <KeybindRow key={appHotkey.id} id={appHotkey.id} />
          ))}
        </SettingsGroup>
      ))}
    </SettingsPane>
  );
}
