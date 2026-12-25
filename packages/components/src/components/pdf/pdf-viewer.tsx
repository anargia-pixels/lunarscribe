import {
  MinusSignIcon,
  Pdf01Icon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@lunarscribe/components/ui/alert";
import { Button } from "@lunarscribe/components/ui/button";
import { Spinner } from "@lunarscribe/components/ui/spinner";
import { errorMessage } from "@lunarscribe/utils/error-message";
import { baseNameOf } from "@lunarscribe/utils/saved-paths";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { OpenPdf, PdfDocument } from "../../lib/pdf-engine";
import type { Outline } from "../editor/plugins/heading-outline-plugin";

/** A saved PDF as the app read it. */
export type PdfSource =
  | { status: "ready"; bytes: Uint8Array<ArrayBuffer> }
  | { status: "missing" }
  | { status: "unavailable"; reason: string };

// Layout, in CSS pixels
const GAP = 12;

const SIDE_PADDING = 12;

/** Room under the last page, so the zoom controls never cover its end. */
const BOTTOM_PADDING = 56;

/** CSS pixels per point at which fitting the width stops enlarging pages. */
const MAX_FIT_SCALE = 1.75;

// Zoom is a multiple of the fitted width.
const MIN_ZOOM = 0.5;

const MAX_ZOOM = 5;

const ZOOM_STEP = 1.25;

/** Pages rendered above and below the visible ones, so scrolling shows no blanks. */
const OVERSCAN = 1;

/** Waits this long before rendering, so pages scrolled straight past are skipped. */
const RENDER_DELAY_MS = 40;

/** A spot in the document that survives a new scale: `fraction` down `page`. */
type Position = { page: number; fraction: number };

type Anchor = Position & {
  /** Where in the viewport the spot sits. */
  x: number;
  y: number;
  /** How far across the content the spot sits, from 0 to 1. */
  across: number;
};

let openedCount = 0;

function clampZoom(zoom: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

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

/** One page: a white sheet that renders its bitmap while it is near the viewport. */
function PdfPage({
  doc,
  index,
  scale,
  top,
  width,
  height,
}: {
  doc: PdfDocument;
  index: number;
  /** Device pixels per point. */
  scale: number;
  top: number;
  width: number;
  height: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;

    // The old bitmap stays on screen, stretched, until the new one replaces it.
    const timer = setTimeout(async () => {
      try {
        const bitmap = await doc.render(index, scale);
        const canvas = canvasRef.current;

        if (!isCurrent || !canvas) {
          return;
        }

        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas
          .getContext("2d")
          ?.putImageData(
            new ImageData(bitmap.pixels, bitmap.width, bitmap.height),
            0,
            0,
          );
        setProblem(null);
      } catch (error) {
        if (isCurrent) {
          setProblem(errorMessage(error, "This page could not be shown."));
        }
      }
    }, RENDER_DELAY_MS);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [doc, index, scale]);

  const pageStyle: CSSProperties &
    Record<"--page-top" | "--page-width" | "--page-height", string> = {
    "--page-top": `${top}px`,
    "--page-width": `${width}px`,
    "--page-height": `${height}px`,
  };

  return (
    <figure
      aria-label={`Page ${index + 1}`}
      className="absolute top-(--page-top) left-1/2 h-(--page-height) w-(--page-width) -translate-x-1/2 bg-white shadow-sm"
      style={pageStyle}
    >
      <canvas ref={canvasRef} className="size-full" />
      {problem && (
        <p className="absolute inset-0 p-4 text-center text-xs text-black">
          {problem}
        </p>
      )}
    </figure>
  );
}

/** The open document: pages in one scroll, with zoom, page number and outline tracking. */
function PdfPages({
  doc,
  name,
  onOutlineChange,
}: {
  doc: PdfDocument;
  name: string;
  onOutlineChange: (outline: Outline | null) => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef<Position>({ page: 0, fraction: 0 });
  const anchorRef = useRef<Anchor | null>(null);
  // The picked entry stays active until the reader scrolls on their own.
  const pickedRef = useRef<string | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [view, setView] = useState({ first: 0, last: 0, current: 0 });
  const [activeKey, setActiveKey] = useState<string | null>(null);

  // Keys are unique across documents, so one PDF's folded entries stay its own.
  const [headings] = useState(() => {
    openedCount += 1;

    return doc.headings.map((heading, index) => ({
      ...heading,
      key: `pdf-${openedCount}:${index}`,
      slug: "",
    }));
  });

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

  /** Reads the visible pages, the reading position and the active entry. */
  const follow = useCallback(() => {
    const scroller = scrollerRef.current;

    if (!scroller || scale === 0 || layout.tops.length === 0) {
      return;
    }

    const { scrollTop, clientHeight, scrollHeight } = scroller;
    const page = pageAt(layout.tops, scrollTop);
    const pageHeight = (doc.pages[page]?.height ?? 1) * scale;

    positionRef.current = {
      page,
      fraction: (scrollTop - (layout.tops[page] ?? 0)) / pageHeight,
    };

    const isAtBottom = scrollTop + clientHeight >= scrollHeight - 2;

    // The last entry above this line is the section being read.
    const line =
      scrollTop + (isAtBottom ? clientHeight : Math.min(clientHeight / 4, 160));

    const first = Math.max(0, page - OVERSCAN);

    const last = Math.min(
      doc.pages.length - 1,
      pageAt(layout.tops, scrollTop + clientHeight) + OVERSCAN,
    );

    const current = pageAt(layout.tops, scrollTop + clientHeight / 3);

    setView((previous) =>
      previous.first === first &&
      previous.last === last &&
      previous.current === current
        ? previous
        : { first, last, current },
    );

    let active: string | null = null;
    let activeSpot = -1;

    for (const heading of headings) {
      const spot = spotOf(heading.page, heading.offset);

      if (spot <= line && spot >= activeSpot) {
        active = heading.key;
        activeSpot = spot;
      }
    }

    setActiveKey(pickedRef.current ?? active);
  }, [doc, headings, layout, scale, spotOf]);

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

  const zoomBy = useEffectEvent((factor: number, x: number, y: number) =>
    zoomTo(zoom * factor, x, y),
  );

  // Pinch on touch screens, and Ctrl with the wheel, which trackpad pinches send.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;

    if (!scroller || !content) {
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

      const bounds = scroller.getBoundingClientRect();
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
      zoomBy(pinch.factor, pinch.x, pinch.y);
      pinch = null;
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }

      event.preventDefault();

      const bounds = scroller.getBoundingClientRect();
      // Mouse wheels send large steps; trackpad pinches small ones.
      const delta = Math.max(-20, Math.min(20, event.deltaY));

      zoomBy(
        Math.exp(-delta / 100),
        event.clientX - bounds.left,
        event.clientY - bounds.top,
      );
    };

    // Any input of the reader's own ends the hold on the picked outline entry.
    const release = () => {
      pickedRef.current = null;
    };

    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

    for (const input of inputs) {
      scroller.addEventListener(input, release, { passive: true });
    }

    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchmove", onTouchMove, { passive: false });
    scroller.addEventListener("touchend", onTouchEnd);
    scroller.addEventListener("touchcancel", onTouchEnd);
    scroller.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      for (const input of inputs) {
        scroller.removeEventListener(input, release);
      }

      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchend", onTouchEnd);
      scroller.removeEventListener("touchcancel", onTouchEnd);
      scroller.removeEventListener("wheel", onWheel);
    };
  }, []);

  const goToHeading = useEffectEvent((key: string) => {
    const heading = headings.find((candidate) => candidate.key === key);
    const scroller = scrollerRef.current;

    if (!heading || !scroller) {
      return;
    }

    pickedRef.current = key;
    scroller.scrollTop = spotOf(heading.page, heading.offset) - GAP;
    setActiveKey(key);
  });

  const report = useEffectEvent(onOutlineChange);

  useEffect(() => {
    report({ headings, activeKey, goToHeading: (key) => goToHeading(key) });
  }, [headings, activeKey]);

  useEffect(() => () => report(null), []);

  const contentStyle: CSSProperties &
    Record<"--content-width" | "--content-height", string> = {
    "--content-width": `${layout.width}px`,
    "--content-height": `${layout.height}px`,
  };

  return (
    <>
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
            doc.pages.slice(view.first, view.last + 1).map((page, offset) => {
              const index = view.first + offset;

              return (
                <PdfPage
                  key={index}
                  doc={doc}
                  index={index}
                  scale={scale * Math.min(window.devicePixelRatio, 3)}
                  top={layout.tops[index] ?? 0}
                  width={page.width * scale}
                  height={page.height * scale}
                />
              );
            })}
        </div>
      </section>
      <div className="bg-background/95 absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg border p-1 text-xs whitespace-nowrap tabular-nums shadow-md select-none">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom out"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => zoomTo(zoom / ZOOM_STEP)}
        >
          <HugeiconsIcon icon={MinusSignIcon} strokeWidth={2} />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="w-14"
          aria-label="Fit width"
          onClick={() => zoomTo(1)}
        >
          {Math.round(zoom * 100)}%
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom in"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => zoomTo(zoom * ZOOM_STEP)}
        >
          <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
        </Button>
        <output aria-label="Page" className="text-muted-foreground px-2">
          {view.current + 1} / {doc.pages.length}
        </output>
      </div>
    </>
  );
}

/**
 * Shows a saved PDF as one scroll of pages fitted to the width. Only the pages near the
 * viewport are rendered. `onOutlineChange` receives its table of contents for the
 * outline sidebar, and null once the PDF leaves. `source` is null while the app reads
 * the file, and `openPdf` must be stable.
 */
export function PdfViewer({
  name,
  source,
  openPdf,
  onOutlineChange,
}: {
  name: string;
  source: PdfSource | null;
  openPdf: OpenPdf;
  onOutlineChange: (outline: Outline | null) => void;
}) {
  const bytes = source?.status === "ready" ? source.bytes : null;

  const [opened, setOpened] = useState<{
    bytes: Uint8Array;
    doc: PdfDocument | null;
    problem: string | null;
  } | null>(null);

  useEffect(() => {
    if (!bytes) {
      return;
    }

    let isCurrent = true;
    let openedDoc: PdfDocument | null = null;

    openPdf(bytes).then(
      (doc) => {
        if (!isCurrent) {
          doc.close();

          return;
        }

        openedDoc = doc;
        setOpened({ bytes, doc, problem: null });
      },
      (error) => {
        if (isCurrent) {
          setOpened({
            bytes,
            doc: null,
            problem: errorMessage(error, "The file could not be read."),
          });
        }
      },
    );

    return () => {
      isCurrent = false;
      openedDoc?.close();
    };
  }, [bytes, openPdf]);

  const current = opened?.bytes === bytes ? opened : null;

  const problem =
    source?.status === "missing"
      ? {
          title: "PDF not found",
          description: `“${baseNameOf(name)}” was moved or deleted.`,
        }
      : source?.status === "unavailable"
        ? { title: "PDF unavailable", description: source.reason }
        : current?.problem
          ? { title: "PDF couldn't open", description: current.problem }
          : null;

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      {problem ? (
        <div className="flex h-full items-center justify-center p-8">
          <div className="w-full max-w-md">
            <Alert>
              <HugeiconsIcon icon={Pdf01Icon} strokeWidth={2} />
              <AlertTitle>{problem.title}</AlertTitle>
              <AlertDescription>{problem.description}</AlertDescription>
            </Alert>
          </div>
        </div>
      ) : current?.doc ? (
        <PdfPages
          doc={current.doc}
          name={name}
          onOutlineChange={onOutlineChange}
        />
      ) : (
        <div className="flex h-full items-center justify-center">
          <Spinner aria-label="Opening PDF" />
        </div>
      )}
    </div>
  );
}
