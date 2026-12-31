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
import { toast } from "@lunarscribe/components/ui/toast";
import {
  formatForDisplay,
  isCustomHotkey,
  normalizeHotkey,
  useAppHotkeys,
  useCustomHotkeys,
  useHotkeyRecorder,
} from "@tanstack/react-hotkeys";
import type {
  AppHotkey,
  AppHotkeyId,
  Hotkey,
  HotkeyChord,
} from "@tanstack/react-hotkeys";
import { useState } from "react";

import { isAppHotkeyId, keybindKeys, QUICK_SWITCH_IDS } from "@/lib/keybinds";
import { useKeybindStore } from "@/stores/keybind-store";

/** Keys the editor and the window keep, so no keybind can take them. */
const RESERVED_KEYS = new Map<string, string>([
  ["Mod+A", "Select all"],
  ["Mod+C", "Copy"],
  ["Mod+V", "Paste"],
  ["Mod+X", "Cut"],
  ["Mod+Z", "Undo"],
  ["Mod+Shift+Z", "Redo"],
  ["Mod+Y", "Redo"],
  ["Mod+W", "Close window"],
  ["Mod+Q", "Quit"],
]);

/** A modifier and a number from 1 to 9, such as `Mod+3`; the prefix is `Mod+`. */
const NUMBERED_CHORD = /^(?<modifiers>.+\+)[1-9]$/;

type Assignment = { id: AppHotkeyId; hotkey: Hotkey };

/** Recorded keys that other keybinds use, kept so "Use anyway" can take them over. */
type Conflict = { assignments: Assignment[]; others: Keybind[] };

type Keybind = { id: AppHotkeyId; name: string };

/** The keybind names in a list a sentence can hold, such as "Save file and Open file 2". */
function listNames(keybinds: readonly Keybind[]) {
  return new Intl.ListFormat("en", { type: "conjunction" }).format(
    keybinds.map((keybind) => keybind.name),
  );
}

/** The other keybinds in `conflicts`, once each, leaving out the row's own `ids`. */
function otherKeybinds(
  conflicts: readonly AppHotkey[],
  ids: readonly AppHotkeyId[],
): Keybind[] {
  const others = new Map<AppHotkeyId, Keybind>();

  for (const { id, meta } of conflicts) {
    if (isAppHotkeyId(id) && !ids.includes(id)) {
      others.set(id, { id, name: meta?.name ?? id });
    }
  }

  return [...others.values()];
}

/**
 * Remembers every keybind as it is now, and returns a function that shows a toast whose
 * Undo puts them back. Call it before a change, then show the toast after it.
 */
function prepareUndoToast(title: string) {
  const before = useKeybindStore.getState().customHotkeys;

  return () =>
    toast.add({
      title,
      actionProps: {
        children: "Undo",
        onClick: () => useKeybindStore.getState().setCustomHotkeys(before),
      },
    });
}

/**
 * One keybind row: a button that records new keys, a reset while it differs from the
 * default, and a way to take keys another keybind already uses. One row can set several
 * keybinds at once: `assignmentsFor` turns the recorded keys into each keybind's keys.
 */
function KeybindRow({
  name,
  description,
  recordingHint,
  keys,
  label,
  ids,
  isCustom,
  assignmentsFor,
  rejectReason,
}: {
  name: string;
  description?: string;
  recordingHint: string;
  keys: readonly string[] | undefined;
  /** The keys as text, such as "Ctrl+S", for the button's accessible name. */
  label: string | undefined;
  ids: readonly AppHotkeyId[];
  isCustom: boolean;
  assignmentsFor: (hotkey: HotkeyChord) => Assignment[];
  rejectReason?: (hotkey: HotkeyChord) => string | undefined;
}) {
  const { findConflicts, setCustomHotkey, resetCustomHotkey } =
    useCustomHotkeys();

  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);

  const assign = (assignments: readonly Assignment[]) => {
    for (const { id, hotkey } of assignments) {
      setCustomHotkey(id, hotkey);
    }
  };

  const clearError = () => {
    setError(null);
    setConflict(null);
  };

  const recorder = useHotkeyRecorder({
    validate: (hotkey, context) => {
      setConflict(null);

      const reserved = RESERVED_KEYS.get(normalizeHotkey(hotkey));

      if (reserved) {
        return `${formatForDisplay(hotkey)} is kept for ${reserved}.`;
      }

      const rejection = rejectReason?.(hotkey);

      if (rejection) {
        return rejection;
      }

      const assignments = assignmentsFor(hotkey);

      const others = otherKeybinds(
        assignments.flatMap((assignment) =>
          findConflicts(
            assignment.id,
            assignment.hotkey,
            assignment.hotkey === hotkey ? context : undefined,
          ),
        ),
        ids,
      );

      if (others.length === 0) {
        return true;
      }

      setConflict({ assignments, others });

      return `Already used by ${listNames(others)}.`;
    },
    onRecord: (hotkey) => {
      clearError();
      assign(assignmentsFor(hotkey));
    },
    onClear: () => {
      clearError();

      for (const id of ids) {
        setCustomHotkey(id, null);
      }
    },
    onCancel: clearError,
    onReject: (rejection) =>
      setError(rejection.message ?? "These keys cannot be used."),
  });

  const takeOverKeys = () => {
    if (!conflict) {
      return;
    }

    const showToast = prepareUndoToast(
      `${listNames(conflict.others)} is now unassigned`,
    );

    recorder.cancelRecording();

    for (const other of conflict.others) {
      setCustomHotkey(other.id, null);
    }

    assign(conflict.assignments);
    showToast();
  };

  return (
    <SettingsRow
      title={name}
      description={
        recorder.isRecording ? (
          <span className={error ? "text-destructive" : undefined}>
            {error ?? recordingHint}
          </span>
        ) : (
          description
        )
      }
    >
      <output className="sr-only">{error}</output>
      {recorder.isRecording && conflict && (
        <Button variant="ghost" onClick={takeOverKeys}>
          Use anyway
        </Button>
      )}
      {isCustom && !recorder.isRecording && (
        <Hint label="Reset to default">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Reset ${name} to default`}
            onClick={() => {
              for (const id of ids) {
                resetCustomHotkey(id);
              }
            }}
          >
            <HugeiconsIcon icon={RotateLeft01Icon} strokeWidth={2} />
          </Button>
        </Hint>
      )}
      <Button
        variant={recorder.isRecording ? "outline" : "ghost"}
        // The keys line up with the row's padding, not the button's.
        className="-mr-2.5"
        aria-label={
          recorder.isRecording
            ? `${name}, recording`
            : `${name}, ${label ?? "unassigned"}`
        }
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
          <span className="text-muted-foreground font-normal">Unassigned</span>
        )}
      </Button>
    </SettingsRow>
  );
}

/** The row for one keybind, which records a single chord for it. */
function ActionKeybindRow({ id }: { id: AppHotkeyId }) {
  const appHotkey = useAppHotkeys()[id];

  return (
    <KeybindRow
      name={appHotkey.meta?.name ?? id}
      recordingHint="Press the new keys. Backspace unassigns it; Escape cancels."
      keys={keybindKeys(appHotkey.hotkey)}
      label={
        appHotkey.hotkey === null
          ? undefined
          : formatForDisplay(appHotkey.hotkey)
      }
      ids={[id]}
      isCustom={isCustomHotkey(appHotkey)}
      assignmentsFor={(hotkey) => [{ id, hotkey }]}
    />
  );
}

/**
 * The nine quick file switch keybinds as one row: they share a modifier, so recording
 * the modifier with any number sets all nine.
 */
function QuickSwitchRow() {
  const appHotkeys = useAppHotkeys();
  const first = appHotkeys["file.switch-1"].hotkey;
  const keys = keybindKeys(first);

  return (
    <KeybindRow
      name="Open file by number"
      description="Hold the modifier to number the files in the sidebar, then press a number."
      recordingHint="Hold a modifier and press any number. Backspace unassigns them; Escape cancels."
      keys={keys && [...keys.slice(0, -1), "1–9"]}
      label={
        first === null
          ? undefined
          : formatForDisplay(first).replace(/1$/, "1 to 9")
      }
      ids={QUICK_SWITCH_IDS}
      isCustom={QUICK_SWITCH_IDS.some((id) => isCustomHotkey(appHotkeys[id]))}
      rejectReason={(hotkey) =>
        NUMBERED_CHORD.test(normalizeHotkey(hotkey))
          ? undefined
          : "Hold a modifier and press a number from 1 to 9."
      }
      assignmentsFor={(hotkey) => {
        const modifiers =
          NUMBERED_CHORD.exec(normalizeHotkey(hotkey))?.groups?.modifiers ?? "";

        return QUICK_SWITCH_IDS.map((id, index) => ({
          id,
          hotkey: normalizeHotkey(`${modifiers}${index + 1}`),
        }));
      }}
    />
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

  const resetAll = () => {
    const showToast = prepareUndoToast("Keybinds reset to their defaults");

    resetCustomHotkeys();
    showToast();
  };

  return (
    <SettingsPane>
      {[...groups].map(([group, items], index) => (
        <SettingsGroup
          key={group}
          title={group}
          action={
            index === 0 && (
              <Button
                variant="ghost"
                disabled={!hasCustomHotkeys}
                onClick={resetAll}
              >
                <HugeiconsIcon icon={RotateLeft01Icon} strokeWidth={2} />
                Reset all
              </Button>
            )
          }
        >
          {items.map((appHotkey) =>
            appHotkey.id === "file.switch-1" ? (
              <QuickSwitchRow key={appHotkey.id} />
            ) : QUICK_SWITCH_IDS.includes(appHotkey.id) ? null : (
              <ActionKeybindRow key={appHotkey.id} id={appHotkey.id} />
            ),
          )}
        </SettingsGroup>
      ))}
    </SettingsPane>
  );
}
