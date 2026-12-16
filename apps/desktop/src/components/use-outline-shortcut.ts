import { useAppHotkeys, useHotkey } from "@tanstack/react-hotkeys";

import { useSidebarStore } from "@/stores/sidebar-store";

/** The outline keybind, Ctrl+Alt+B (⌘+Alt+B on macOS) by default, toggles the outline sidebar. */
export function useOutlineShortcut() {
  const appHotkeys = useAppHotkeys();

  useHotkey(appHotkeys["view.outline"], () =>
    useSidebarStore.getState().toggleOutline(),
  );
}
