import type {
  PdfLayout,
  PdfPageColor,
} from "@lunarscribe/components/pdf/pdf-viewer";
import { savedColorTheme } from "@lunarscribe/components/themes/color-themes";
import { Appearance } from "react-native";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { Theme } from "@/lib/editor-types";
import { fileStorage } from "@/lib/file-storage";

type AppearanceStore = {
  theme: Theme;
  lightColorTheme: string | null; // null = the colors in global.css
  darkColorTheme: string | null; // null = the colors in global.css
  /** Whether PDF pages show light on dark. */
  pdfPageColor: PdfPageColor;
  /** How PDF pages are laid out. */
  pdfLayout: PdfLayout;
  setTheme: (theme: Theme) => void;
  setPdfPageColor: (pdfPageColor: PdfPageColor) => void;
  setPdfLayout: (pdfLayout: PdfLayout) => void;
  setLightColorTheme: (colorTheme: string | null) => void;
  setDarkColorTheme: (colorTheme: string | null) => void;
  /** Drops both color themes, so the colors in global.css apply again. */
  resetColorThemes: () => void;
};

/** Remembers the theme and color themes across launches; the OS preference picks the first theme. */
export const useAppearanceStore = create<AppearanceStore>()(
  persist(
    (set) => ({
      theme: Appearance.getColorScheme() === "dark" ? "dark" : "light",
      lightColorTheme: null,
      darkColorTheme: null,
      pdfPageColor: "original",
      // Phones read PDFs as a book, one page at a time.
      pdfLayout: "page",
      setTheme: (theme) => set({ theme }),
      setPdfPageColor: (pdfPageColor) => set({ pdfPageColor }),
      setPdfLayout: (pdfLayout) => set({ pdfLayout }),
      setLightColorTheme: (lightColorTheme) => set({ lightColorTheme }),
      setDarkColorTheme: (darkColorTheme) => set({ darkColorTheme }),
      resetColorThemes: () =>
        set({ lightColorTheme: null, darkColorTheme: null }),
    }),
    {
      name: "lunarscribe-appearance",
      storage: fileStorage,
      // A dark theme saved before its palette became the default reads as the default.
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.setDarkColorTheme(
            savedColorTheme(state.darkColorTheme, "dark"),
          );
        }
      },
    },
  ),
);
