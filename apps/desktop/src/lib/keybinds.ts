import type { Keybind } from "@lunarscribe/components/hint/hint";
import {
  defineAppHotkeys,
  formatForAria,
  formatForDisplay,
} from "@tanstack/react-hotkeys";
import type { AppHotkeyBinding, AppHotkeyId } from "@tanstack/react-hotkeys";

/**
 * Every keybind in the desktop app, with its default. The settings window lists these and
 * the user's changes override them; each one is registered where its action lives.
 */
export const appHotkeys = defineAppHotkeys({
  "file.save": {
    hotkey: "Mod+S",
    meta: { name: "Save file", group: "Files" },
    options: { requireReset: true },
  },
  "file.search": {
    hotkey: "Control+E",
    meta: { name: "Search files", group: "Files" },
    options: { requireReset: true },
  },
  "file.switch-1": {
    hotkey: "Mod+1",
    meta: { name: "Open file 1", group: "Files" },
  },
  "file.switch-2": {
    hotkey: "Mod+2",
    meta: { name: "Open file 2", group: "Files" },
  },
  "file.switch-3": {
    hotkey: "Mod+3",
    meta: { name: "Open file 3", group: "Files" },
  },
  "file.switch-4": {
    hotkey: "Mod+4",
    meta: { name: "Open file 4", group: "Files" },
  },
  "file.switch-5": {
    hotkey: "Mod+5",
    meta: { name: "Open file 5", group: "Files" },
  },
  "file.switch-6": {
    hotkey: "Mod+6",
    meta: { name: "Open file 6", group: "Files" },
  },
  "file.switch-7": {
    hotkey: "Mod+7",
    meta: { name: "Open file 7", group: "Files" },
  },
  "file.switch-8": {
    hotkey: "Mod+8",
    meta: { name: "Open file 8", group: "Files" },
  },
  "file.switch-9": {
    hotkey: "Mod+9",
    meta: { name: "Open file 9", group: "Files" },
  },
  "view.sidebar": {
    hotkey: "Mod+Shift+B",
    meta: { name: "Toggle sidebar", group: "View" },
    options: { requireReset: true },
  },
  "view.outline": {
    hotkey: "Mod+Alt+B",
    meta: { name: "Toggle outline", group: "View" },
    options: { requireReset: true },
  },
  "view.theme": {
    hotkey: "Mod+D",
    meta: { name: "Toggle dark mode", group: "View" },
    options: { requireReset: true },
  },
  "view.zoom-in": {
    hotkey: { default: "Mod+=", alternates: ["Mod++"] },
    meta: { name: "Zoom in", group: "View" },
  },
  "view.zoom-out": {
    hotkey: { default: "Mod+-", alternates: ["Mod+_"] },
    meta: { name: "Zoom out", group: "View" },
  },
  "view.zoom-reset": {
    hotkey: "Mod+0",
    meta: { name: "Reset zoom", group: "View" },
  },
});

declare module "@tanstack/react-hotkeys" {
  interface Register {
    appHotkeys: typeof appHotkeys;
  }
}

/**
 * Options for view keybinds whose keys the drawing editor also uses, such as Ctrl+D to
 * duplicate and Ctrl and +, - or 0 to zoom the canvas. While focus is on the drawing,
 * these keybinds stand aside, so the drawing editor gets its keys. In a text field of
 * the drawing, such as a text element, the drawing ignores them, so they stay on.
 */
export const YIELD_TO_DRAWING = {
  enabled: () => {
    const focused = document.activeElement;

    return (
      !focused?.closest(".excalidraw") ||
      focused instanceof HTMLInputElement ||
      focused instanceof HTMLTextAreaElement
    );
  },
};

/** The quick file switch keybinds, one for each of the first nine files in the sidebar. */
export const QUICK_SWITCH_IDS: readonly AppHotkeyId[] = [
  "file.switch-1",
  "file.switch-2",
  "file.switch-3",
  "file.switch-4",
  "file.switch-5",
  "file.switch-6",
  "file.switch-7",
  "file.switch-8",
  "file.switch-9",
];

/** A keybind's keys as separate labels for a `Hint`, or nothing while it is unassigned. */
export function keybindKeys(hotkey: AppHotkeyBinding) {
  if (hotkey === null) {
    return undefined;
  }

  // The recorder saves single chords, so a sequence's steps only come from code.
  return [formatForDisplay(hotkey, { parts: true })].flat(2);
}

/** A keybind's keys and `aria-keyshortcuts` value for a shared component, or `null` while unassigned. */
export function toKeybind(hotkey: AppHotkeyBinding): Keybind | null {
  const keys = keybindKeys(hotkey);
  const aria = hotkey === null ? undefined : formatForAria(hotkey);

  return keys === undefined || aria === undefined ? null : { keys, aria };
}

/** Whether `id` names a keybind in the catalog, such as the id of a conflicting keybind. */
export function isAppHotkeyId(id: string): id is AppHotkeyId {
  return Object.hasOwn(appHotkeys, id);
}
