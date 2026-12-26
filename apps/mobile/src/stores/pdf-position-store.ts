import type { PdfPosition } from "@lunarscribe/components/pdf/pdf-viewer";
import { isInFolder, replaceFolder } from "@lunarscribe/utils/saved-paths";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { fileStorage } from "@/lib/file-storage";

type PdfPositionStore = {
  /** Where each saved PDF was left, by its name. */
  positions: Record<string, PdfPosition>;
  setPosition: (name: string, position: PdfPosition) => void;
  /** Keeps the position of a renamed or moved file, or of the files in a renamed folder. */
  movePositions: (from: string, to: string) => void;
  /** Forgets a deleted file, or every file in a deleted folder. */
  forgetPositions: (path: string) => void;
};

/** Reopens each PDF where it was left, across launches. */
export const usePdfPositionStore = create<PdfPositionStore>()(
  persist(
    (set) => ({
      positions: {},
      setPosition: (name, position) =>
        set((state) => ({
          positions: { ...state.positions, [name]: position },
        })),
      movePositions: (from, to) =>
        set((state) => ({
          positions: Object.fromEntries(
            Object.entries(state.positions).map(([name, position]) => [
              name === from
                ? to
                : isInFolder(name, from)
                  ? replaceFolder(name, from, to)
                  : name,
              position,
            ]),
          ),
        })),
      forgetPositions: (path) =>
        set((state) => ({
          positions: Object.fromEntries(
            Object.entries(state.positions).filter(
              ([name]) => name !== path && !isInFolder(name, path),
            ),
          ),
        })),
    }),
    { name: "lunarscribe-pdf-positions", storage: fileStorage },
  ),
);
