import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  jsonBoolean,
  jsonField,
  jsonNumber,
  parseJson,
} from "@lunarscribe/utils/sync/json";
import { app, screen } from "electron";
import type { BrowserWindow, Rectangle } from "electron";

type WindowState = {
  bounds: Rectangle;
  maximized: boolean;
};

const DEFAULT_SIZE = { width: 1100, height: 760 };

function statePath() {
  return join(app.getPath("userData"), "window-state.json");
}

/** Whether the saved bounds still overlap a connected display. */
function isOnScreen(bounds: Rectangle) {
  return screen.getAllDisplays().some(({ workArea }) => {
    const overlapWidth =
      Math.min(bounds.x + bounds.width, workArea.x + workArea.width) -
      Math.max(bounds.x, workArea.x);

    const overlapHeight =
      Math.min(bounds.y + bounds.height, workArea.y + workArea.height) -
      Math.max(bounds.y, workArea.y);

    return overlapWidth >= 100 && overlapHeight >= 100;
  });
}

function readWindowState(): WindowState | null {
  try {
    const state = parseJson(readFileSync(statePath(), "utf8"));
    const bounds = jsonField(state, "bounds") ?? null;

    return {
      bounds: {
        x: jsonNumber(bounds, "x"),
        y: jsonNumber(bounds, "y"),
        width: jsonNumber(bounds, "width"),
        height: jsonNumber(bounds, "height"),
      },
      maximized: jsonBoolean(state, "maximized"),
    };
  } catch {
    // A missing or malformed file opens the window at its default size.
    return null;
  }
}

/**
 * The editor window's size and position from the last session. The position is dropped
 * when it would fall off every connected display, so the window opens centered instead.
 */
export function loadWindowState() {
  const state = readWindowState();

  if (!state) {
    return { options: DEFAULT_SIZE, maximized: false };
  }

  const { bounds } = state;

  return {
    options: isOnScreen(bounds)
      ? bounds
      : { width: bounds.width, height: bounds.height },
    maximized: state.maximized,
  };
}

/** Saves the window's size, position and maximized state when it closes. */
export function trackWindowState(window: BrowserWindow) {
  window.on("close", () => {
    const state: WindowState = {
      bounds: window.getNormalBounds(),
      maximized: window.isMaximized(),
    };

    try {
      writeFileSync(statePath(), JSON.stringify(state));
    } catch (error) {
      console.error("Could not save the window state.", error);
    }
  });
}
