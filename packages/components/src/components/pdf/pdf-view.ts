import { type Ref, type RefObject, useEffect, useEffectEvent } from "react";

import {
  type PdfDocument,
  type PdfLinkTarget,
  type PdfRect,
  turnRect,
  turnSize,
} from "../../lib/pdf-engine";
import type { PdfMatch } from "./pdf-find";

/** How pages are laid out: one scroll, or a book showing one page or two. */
export type PdfLayout = "scroll" | "page" | "spread";

/**
 * How pages are colored. `paper` is what shows behind the page, and `veil` is the paper
 * that a page's front shows faintly through when its back is seen.
 */
export const PAGE_COLORS = {
  original: {
    label: "Original",
    paper: "white",
    veil: "rgb(255 255 255 / 0.85)",
  },
  sepia: {
    label: "Sepia",
    paper: "rgb(244 234 210)",
    veil: "rgb(244 234 210 / 0.85)",
  },
  dark: { label: "Dark", paper: "black", veil: "rgb(20 20 20 / 0.85)" },
} as const;

export type PdfPageColor = keyof typeof PAGE_COLORS;

/**
 * A spot in the document that survives a new scale: `fraction` down `page`. `turns` are
 * the quarter turns clockwise the reader gave the pages.
 */
export type PdfPosition = { page: number; fraction: number; turns?: number };

/** The document with every page turned `turns` quarter turns clockwise. */
export function turnDocument(doc: PdfDocument, turns: number): PdfDocument {
  if (turns === 0) {
    return doc;
  }

  return {
    ...doc,
    pages: doc.pages.map((page) => turnSize(page, turns)),
    render: (page, scale) => doc.render(page, scale, turns),
    content: async (page) => {
      const { runs, links } = await doc.content(page);

      // The text layer turns with the page's rotation, so only links move here.
      return {
        runs,
        links: links.map((link) => ({
          ...link,
          rect: turnRect(link.rect, turns),
        })),
      };
    },
  };
}

/** What a view reports as the reader moves. */
export type PdfRead = {
  /** Where to reopen the PDF. */
  position: PdfPosition;
  /** Outline entries above this spot have been reached. */
  line: PdfPosition;
  /** The first and last page to count as shown. */
  current: number;
  last: number;
};

/** What the viewer asks of the view showing the pages. */
export type PdfViewHandle = {
  goTo: (page: number, offset: number) => void;
  /** Brings a search match out from under the find bar, `barHeight` tall. */
  showMatch: (match: PdfMatch, barHeight: number) => void;
  zoomTo: (zoom: number) => void;
};

export type PdfViewProps = {
  ref: Ref<PdfViewHandle>;
  doc: PdfDocument;
  name: string;
  pageColor: PdfPageColor;
  /** Read once, as the view opens. */
  initialPosition: PdfPosition;
  matches: Map<number, PdfRect[][]>;
  activeMatch: PdfMatch | null;
  onFollow: (target: PdfLinkTarget) => void;
  /** Must be stable. */
  onRead: (read: PdfRead) => void;
  onZoom: (zoom: number) => void;
};

// Layout, in CSS pixels
export const GAP = 12;

export const SIDE_PADDING = 12;

/** Room under the last page, so the controls never cover its end. */
export const BOTTOM_PADDING = 56;

/** CSS pixels per point at which fitting stops enlarging pages. */
export const MAX_FIT_SCALE = 1.75;

// Zoom is a multiple of the fitted size.
export const MIN_ZOOM = 0.5;

export const MAX_ZOOM = 5;

export const ZOOM_STEP = 1.25;

export const NO_RECTS: PdfRect[][] = [];

export function clampZoom(zoom: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * Zooms by pinching on touch screens, and by Ctrl with the wheel, which trackpad pinches
 * send. `zoomBy` gets the factor and the point of the surface to keep still.
 */
export function useZoomGestures(
  surfaceRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  zoomBy: (factor: number, x: number, y: number) => void,
) {
  const apply = useEffectEvent(zoomBy);

  useEffect(() => {
    const surface = surfaceRef.current;
    const content = contentRef.current;

    if (!surface || !content) {
      return;
    }

    let pinch: {
      distance: number;
      factor: number;
      x: number;
      y: number;
    } | null = null;

    const spread = (touches: TouchList) => {
      const [first, second] = [touches[0], touches[1]];

      return first && second
        ? Math.hypot(
            first.clientX - second.clientX,
            first.clientY - second.clientY,
          )
        : 0;
    };

    const onTouchStart = (event: TouchEvent) => {
      const [first, second] = [event.touches[0], event.touches[1]];

      if (!first || !second) {
        return;
      }

      const bounds = surface.getBoundingClientRect();
      const x = (first.clientX + second.clientX) / 2 - bounds.left;
      const y = (first.clientY + second.clientY) / 2 - bounds.top;

      pinch = { distance: spread(event.touches), factor: 1, x, y };

      const box = content.getBoundingClientRect();

      content.style.transformOrigin = `${bounds.left + x - box.left}px ${bounds.top + y - box.top}px`;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length < 2) {
        return;
      }

      event.preventDefault();
      pinch.factor = spread(event.touches) / pinch.distance;
      // A transform is instant; the pages render again once the fingers lift.
      content.style.transform = `scale(${pinch.factor})`;
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (!pinch || event.touches.length >= 2) {
        return;
      }

      content.style.transform = "";
      apply(pinch.factor, pinch.x, pinch.y);
      pinch = null;
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }

      event.preventDefault();

      const bounds = surface.getBoundingClientRect();
      // Mouse wheels send large steps; trackpad pinches small ones.
      const delta = Math.max(-20, Math.min(20, event.deltaY));

      apply(
        Math.exp(-delta / 100),
        event.clientX - bounds.left,
        event.clientY - bounds.top,
      );
    };

    surface.addEventListener("touchstart", onTouchStart, { passive: true });
    surface.addEventListener("touchmove", onTouchMove, { passive: false });
    surface.addEventListener("touchend", onTouchEnd);
    surface.addEventListener("touchcancel", onTouchEnd);
    surface.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      surface.removeEventListener("touchstart", onTouchStart);
      surface.removeEventListener("touchmove", onTouchMove);
      surface.removeEventListener("touchend", onTouchEnd);
      surface.removeEventListener("touchcancel", onTouchEnd);
      surface.removeEventListener("wheel", onWheel);
    };
  }, [surfaceRef, contentRef]);
}
