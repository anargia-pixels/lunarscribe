import { ScrollArea } from "@lunarscribe/components/ui/scroll-area";
import type { KeyboardEvent, ReactNode } from "react";

/** A file or folder row's button; the arrow keys move focus between these. */
const ROW_SELECTOR = '[data-sidebar="menu-button"]';

/** The row a navigation key moves focus to, or undefined for other keys and the ends. */
function nextRow(rows: HTMLElement[], index: number, key: string) {
  switch (key) {
    case "ArrowDown":
      return rows[index + 1];
    case "ArrowUp":
      return index > 0 ? rows[index - 1] : undefined;
    case "Home":
      return rows[0];
    case "End":
      return rows.at(-1);
    default:
      return undefined;
  }
}

/**
 * Tree keys for a file or folder row's button: Up and Down move between visible rows,
 * Home and End go to the first and last, and Right and Left open and close a folder.
 */
export function handleRowKeys(event: KeyboardEvent<HTMLElement>) {
  const row = event.currentTarget;
  const list = row.closest("[data-sidebar-file-list]");

  if (!list) {
    return;
  }

  const expanded = row.getAttribute("aria-expanded");

  if (
    (event.key === "ArrowRight" && expanded === "false") ||
    (event.key === "ArrowLeft" && expanded === "true")
  ) {
    event.preventDefault();
    row.click();

    return;
  }

  const rows = [...list.querySelectorAll<HTMLElement>(ROW_SELECTOR)].filter(
    (candidate) => candidate.checkVisibility(),
  );

  const next = nextRow(rows, rows.indexOf(row), event.key);

  if (next) {
    event.preventDefault();
    next.focus();
  }
}

/**
 * The sidebar's scrolling file list: saved files and tracked external files together.
 * `emptyMessage` shows instead of `children` while there is nothing to list. The arrow
 * keys move between rows, so Tab does not have to step through every file.
 */
export function SidebarFileList({
  emptyMessage,
  children,
}: {
  emptyMessage: string | null;
  children: ReactNode;
}) {
  return (
    <ScrollArea
      render={<section data-sidebar-file-list />}
      aria-label="Files"
      className="min-h-0 flex-1 [&>[data-slot=scroll-area-viewport]]:overscroll-contain"
    >
      {emptyMessage === null ? (
        <div className="px-2">{children}</div>
      ) : (
        <p className="text-muted-foreground px-4 py-8 text-center text-sm">
          {emptyMessage}
        </p>
      )}
    </ScrollArea>
  );
}
