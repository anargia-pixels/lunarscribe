import { baseNameOf, isInFolder } from "./saved-paths";
import type { SavedEntries } from "./saved-paths";

/**
 * Saved files and folders the user deleted and can still bring back. Apps hide them at
 * once and delete them only when the Undo toast closes, so Undo has nothing to restore.
 */

/** How long a delete can be undone. */
export const UNDO_DELETE_MS = 10_000;

let pending: readonly string[] = [];

const listeners = new Set<() => void>();

function publish(next: readonly string[]) {
  pending = next;

  for (const listener of listeners) {
    listener();
  }
}

/** The paths waiting to be deleted; a new array after every change. */
export function pendingDeletes() {
  return pending;
}

export function onPendingDeletesChanged(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

export function holdDelete(path: string) {
  publish([...pending, path]);
}

export function releaseDelete(path: string) {
  publish(pending.filter((held) => held !== path));
}

/** Whether `name` is waiting to be deleted, itself or with a folder around it. */
export function isPendingDelete(name: string, paths = pending) {
  return paths.some((path) => isInFolder(name, path));
}

/** Throws for a file waiting to be deleted, so nothing is written into it meanwhile. */
export function assertNotPendingDelete(name: string) {
  if (isPendingDelete(name)) {
    throw new Error(
      `“${baseNameOf(name)}” was deleted. Press Undo to open it.`,
    );
  }
}

/** `entries` as the user should see them, without what is waiting to be deleted. */
export function withoutPendingDeletes(
  entries: SavedEntries,
  paths: readonly string[],
): SavedEntries {
  return {
    files: entries.files.filter((name) => !isPendingDelete(name, paths)),
    folders: entries.folders.filter((name) => !isPendingDelete(name, paths)),
  };
}
