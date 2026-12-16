import { useAppHotkeys, useHotkeys } from "@tanstack/react-hotkeys";
import { useEffect } from "react";

import { YIELD_TO_DRAWING } from "@/lib/keybinds";
import { useZoomStore } from "@/stores/zoom-store";

/**
 * The zoom keybinds, Ctrl or Cmd with +, - and 0 by default, zoom the window. = and _
 * cover keyboards where + needs Shift. Matching them also stops Electron's default menu
 * from zooming a second time. In a drawing, the same keys zoom the canvas instead.
 */
export function useZoomShortcut() {
  const percent = useZoomStore((state) => state.percent);
  const appHotkeys = useAppHotkeys();

  useEffect(() => {
    window.lunarscribe.setZoomFactor(percent / 100);
  }, [percent]);

  useHotkeys([
    {
      hotkey: appHotkeys["view.zoom-in"],
      callback: () => useZoomStore.getState().stepZoom(1),
      options: YIELD_TO_DRAWING,
    },
    {
      hotkey: appHotkeys["view.zoom-out"],
      callback: () => useZoomStore.getState().stepZoom(-1),
      options: YIELD_TO_DRAWING,
    },
    {
      hotkey: appHotkeys["view.zoom-reset"],
      callback: () => useZoomStore.getState().setPercent(100),
      options: YIELD_TO_DRAWING,
    },
  ]);
}
