import { HotkeysProvider } from "@tanstack/react-hotkeys";
import type { ReactNode } from "react";

import { appHotkeys } from "@/lib/keybinds";
import { useKeybindStore } from "@/stores/keybind-store";

/**
 * Gives every component the keybinds with the user's changes applied. Keybinds listen in
 * the capture phase, so the markdown editor and Electron's menu never see them first.
 */
export function KeybindsProvider({ children }: { children: ReactNode }) {
  const customHotkeys = useKeybindStore((state) => state.customHotkeys);

  const setCustomHotkeys = useKeybindStore((state) => state.setCustomHotkeys);

  return (
    <HotkeysProvider
      appHotkeys={appHotkeys}
      customHotkeys={customHotkeys}
      onCustomHotkeysChange={setCustomHotkeys}
      defaultOptions={{ hotkey: { capture: true } }}
    >
      {children}
    </HotkeysProvider>
  );
}
