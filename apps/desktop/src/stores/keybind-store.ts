import type { CustomHotkeys } from "@tanstack/react-hotkeys";
import { create } from "zustand";
import { persist } from "zustand/middleware";

type KeybindStore = {
  /** Keybinds the user changed from their defaults; `null` means unassigned. */
  customHotkeys: CustomHotkeys;
  setCustomHotkeys: (customHotkeys: CustomHotkeys) => void;
};

/**
 * The user's keybinds, remembered across launches. The hotkeys provider checks each entry
 * when it loads and ignores unknown ids and invalid keys.
 */
export const useKeybindStore = create<KeybindStore>()(
  persist(
    (set) => ({
      customHotkeys: {},
      setCustomHotkeys: (customHotkeys) => set({ customHotkeys }),
    }),
    {
      name: "lunarscribe-keybinds",
      merge: (persisted, current) => {
        if (
          !(persisted instanceof Object) ||
          !("customHotkeys" in persisted) ||
          !(persisted.customHotkeys instanceof Object)
        ) {
          return current;
        }

        // SAFETY: the value is an object, and the hotkeys provider drops unknown ids and invalid keys from it.
        const customHotkeys = persisted.customHotkeys as CustomHotkeys;

        return { ...current, customHotkeys };
      },
    },
  ),
);
