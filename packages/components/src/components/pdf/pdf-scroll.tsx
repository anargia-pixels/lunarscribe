import { baseNameOf } from "@lunarscribe/utils/saved-paths";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { PdfPage } from "./pdf-page";
import {
  BOTTOM_PADDING,
  clampZoom,
  GAP,
  MAX_FIT_SCALE,
  NO_RECTS,
  type PdfPosition,
  type PdfViewProps,
  SIDE_PADDING,
  useZoomGestures,
} from "./pdf-view";

/** Pages rendered above and below the visible ones, so scrolling shows no blanks. */
const OVERSCAN = 1;

type Anchor = PdfPosition & {
  /** Where in the viewport the spot sits. */
  x: number;
  y: number;
  /** How far across the content the spot sits, from 0 to 1. */
  across: number;
};

/** The index of the page at `y` in the content. */
function pageAt(tops: number[], y: number) {
  let low = 0;
  let high = tops.length - 1;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if ((tops[middle] ?? 0) <= y) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return low;
}

/** All pages in one scroll, fitted to the width. Only those near the viewport render. */
export function PdfScroll({
  ref,
  doc,
  name,
  pageColor,
  initialPosition,
  matches,
  activeMatch,
  onFollow,
  onRead,
  onZoom,
}: PdfViewProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef(initialPosition);
  const anchorRef = useRef<Anchor | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [visible, setVisible] = useState({ first: 0, last: 0 });

  const widest = useMemo(
    () => Math.max(1, ...doc.pages.map((page) => page.width)),
    [doc],
  );

  const scale =
    viewport.width === 0
      ? 0
      : Math.min(
          MAX_FIT_SCALE,
          Math.max(1, viewport.width - SIDE_PADDING * 2) / widest,
        ) * zoom;

  const layout = useMemo(() => {
    const tops: number[] = [];
    let y = GAP;

    for (const page of doc.pages) {
      tops.push(y);
      y += page.height * scale + GAP;
    }

    return {
      tops,
      height: y + BOTTOM_PADDING,
      width: widest * scale + SIDE_PADDING * 2,
    };
  }, [doc, scale, widest]);

  const spotOf = useCallback(
    (page: number, fraction: number) =>
      (layout.tops[page] ?? 0) +
      fraction * (doc.pages[page]?.height ?? 0) * scale,
    [doc, layout, scale],
  );

  /** Reads the visible pages and reports where the reader is. */
  const follow = useCallback(() => {
    const scroller = scrollerRef.current;

    if (!scroller || scale === 0 || layout.tops.length === 0) {
      return;
    }

    const { scrollTop, clientHeight, scrollHeight } = scroller;

    const spotAt = (y: number) => {
      const page = pageAt(layout.tops, y);

      return {
        page,
        fraction:
          (y - (layout.tops[page] ?? 0)) /
          ((doc.pages[page]?.height ?? 1) * scale),
      };
    };

    const position = spotAt(scrollTop);
    const isAtBottom = scrollTop + clientHeight >= scrollHeight - 2;

    positionRef.current = position;

    const first = Math.max(0, position.page - OVERSCAN);

    const last = Math.min(
      doc.pages.length - 1,
      pageAt(layout.tops, scrollTop + clientHeight) + OVERSCAN,
    );

    setVisible((previous) =>
      previous.first === first && previous.last === last
        ? previous
        : { first, last },
    );

    const current = pageAt(layout.tops, scrollTop + clientHeight / 3);

    onRead({
      position,
      // Entries above this line are the sections read so far.
      line: spotAt(
        scrollTop +
          (isAtBottom ? clientHeight : Math.min(clientHeight / 4, 160)),
      ),
      current,
      last: current,
    });
  }, [doc, layout, scale, onRead]);

  // Keeps the reading spot when zooming or when the viewer changes width.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const anchor = anchorRef.current;

    anchorRef.current = null;

    if (!scroller || scale === 0) {
      return;
    }

    const { page, fraction } = anchor ?? positionRef.current;

    scroller.scrollTop = spotOf(page, fraction) - (anchor?.y ?? 0);

    if (anchor) {
      scroller.scrollLeft = anchor.across * layout.width - anchor.x;
    } else {
      scroller.scrollLeft = (layout.width - scroller.clientWidth) / 2;
    }

    follow();
  }, [follow, layout, scale, spotOf]);

  useEffect(() => {
    const scroller = scrollerRef.current;

    if (!scroller) {
      return;
    }

    const observer = new ResizeObserver(() =>
      setViewport({
        width: scroller.clientWidth,
        height: scroller.clientHeight,
      }),
    );

    observer.observe(scroller);
    // So the arrow and page keys scroll without a click first.
    scroller.focus({ preventScroll: true });

    return () => observer.disconnect();
  }, []);

  /** Zooms about a point of the viewport, its middle unless given. */
  const zoomTo = (
    next: number,
    x = viewport.width / 2,
    y = viewport.height / 2,
  ) => {
    const scroller = scrollerRef.current;
    const clamped = clampZoom(next);

    if (!scroller || scale === 0 || clamped === zoom) {
      return;
    }

    const page = pageAt(layout.tops, scroller.scrollTop + y);

    anchorRef.current = {
      page,
      fraction:
        (scroller.scrollTop + y - (layout.tops[page] ?? 0)) /
        ((doc.pages[page]?.height ?? 1) * scale),
      x,
      y,
      across:
        (scroller.scrollLeft + x) /
        Math.max(layout.width, scroller.clientWidth),
    };

    setZoom(clamped);
  };

  useZoomGestures(scrollerRef, contentRef, (factor, x, y) =>
    zoomTo(zoom * factor, x, y),
  );

  const reportZoom = useEffectEvent(onZoom);

  useEffect(() => reportZoom(zoom), [zoom]);

  useImperativeHandle(ref, () => ({
    zoomTo: (next) => zoomTo(next),
    goTo: (page, offset) => {
      const scroller = scrollerRef.current;

      if (scroller) {
        scroller.scrollTop = spotOf(page, offset) - GAP;
      }
    },
    showMatch: (match, barHeight) => {
      const scroller = scrollerRef.current;
      const rect = match.rects[0];
      const page = doc.pages[match.page];

      if (!scroller || !rect || !page) {
        return;
      }

      const top = spotOf(match.page, rect.y);
      const bottom = top + rect.height * page.height * scale;

      if (
        top < scroller.scrollTop + barHeight + GAP ||
        bottom > scroller.scrollTop + scroller.clientHeight - BOTTOM_PADDING
      ) {
        scroller.scrollTop = top - scroller.clientHeight / 3;
      }

      const pageLeft =
        (Math.max(layout.width, scroller.clientWidth) - page.width * scale) / 2;

      const left = pageLeft + rect.x * page.width * scale;

      if (
        left < scroller.scrollLeft ||
        left > scroller.scrollLeft + scroller.clientWidth
      ) {
        scroller.scrollLeft = left - scroller.clientWidth / 2;
      }
    },
  }));

  const contentStyle: CSSProperties &
    Record<"--content-width" | "--content-height", string> = {
    "--content-width": `${layout.width}px`,
    "--content-height": `${layout.height}px`,
  };

  return (
    <section
      ref={scrollerRef}
      tabIndex={-1}
      aria-label={`PDF ${baseNameOf(name)}`}
      className="bg-muted editor-scrollbar absolute inset-0 touch-pan-x touch-pan-y overflow-auto overscroll-contain outline-none"
      onScroll={follow}
    >
      <div
        ref={contentRef}
        className="relative h-(--content-height) w-(--content-width) min-w-full"
        style={contentStyle}
      >
        {scale > 0 &&
          doc.pages
            .slice(visible.first, visible.last + 1)
            .map((size, offset) => {
              const index = visible.first + offset;

              return (
                <PdfPage
                  key={`${index}:${size.rotation}`}
                  doc={doc}
                  index={index}
                  size={size}
                  scale={scale}
                  top={layout.tops[index] ?? 0}
                  pageColor={pageColor}
                  matches={matches.get(index) ?? NO_RECTS}
                  activeMatch={
                    activeMatch?.page === index ? activeMatch.rects : null
                  }
                  onFollow={onFollow}
                />
              );
            })}
      </div>
    </section>
  );
}
