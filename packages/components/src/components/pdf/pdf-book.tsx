import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@lunarscribe/components/ui/button";
import { baseNameOf } from "@lunarscribe/utils/saved-paths";
import {
  type CSSProperties,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { type Curl, type CurlSheet, drawCurl } from "./pdf-curl";
import { PdfPage } from "./pdf-page";
import {
  BOTTOM_PADDING,
  clampZoom,
  GAP,
  MAX_FIT_SCALE,
  NO_RECTS,
  type PdfViewProps,
  SIDE_PADDING,
  useZoomGestures,
  PAGE_COLORS,
} from "./pdf-view";

/** A full turn's duration. */
const TURN_MS = 450;

/** Movement before a press counts as a drag, in CSS pixels. */
const SLOP = 10;

/** Taps this close to a side, as a share of the width, turn the page. */
const TAP_EDGE = 0.22;

/** A release turns the page past this share of the turn, or when flicked. */
const COMMIT_SHARE = 0.25;

const FLICK_PX_PER_MS = 0.4;

/** Time between pages turned by the wheel, so one swipe of a trackpad turns one. */
const WHEEL_PAUSE_MS = 200;

/** Pixel density of the curl, lower than the pages' so every frame stays quick. */
const MAX_CURL_RATIO = 2;

/** The pages shown together; null is the empty side beside a cover or a last page. */
type Spread = (number | null)[];

type Turn = {
  direction: 1 | -1;
  curl: Curl;
  /** How much of the turn is done, from 0 to 1. */
  done: number;
  frame: number;
};

/** A book shows the cover alone on the right, then facing pairs. */
function spreadsOf(pageCount: number, isDouble: boolean): Spread[] {
  if (!isDouble) {
    return Array.from({ length: pageCount }, (_, page) => [page]);
  }

  const spreads: Spread[] = [[null, 0]];

  for (let page = 1; page < pageCount; page += 2) {
    spreads.push([page, page + 1 < pageCount ? page + 1 : null]);
  }

  return spreads;
}

function pagesOf(spread: Spread | undefined) {
  return (spread ?? []).filter((page) => page !== null);
}

function hasSelection() {
  return window.getSelection()?.isCollapsed === false;
}

/**
 * The PDF as a book: one page or two facing ones fitted to the screen, turned with a
 * curl by swiping, tapping a side, or the arrow keys.
 */
export function PdfBook({
  ref,
  doc,
  name,
  isDouble,
  pageColor,
  initialPosition,
  matches,
  activeMatch,
  onFollow,
  onRead,
  onZoom,
}: PdfViewProps & {
  /** Shows two facing pages. */
  isDouble: boolean;
}) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const curlRef = useRef<HTMLCanvasElement>(null);
  const turnRef = useRef<Turn | null>(null);
  const zoomRatioRef = useRef<{ ratio: number; x: number; y: number }>(null);

  const spreads = useMemo(
    () => spreadsOf(doc.pages.length, isDouble),
    [doc, isDouble],
  );

  const spreadOf = (page: number) =>
    Math.max(
      0,
      spreads.findIndex((spread) => spread.includes(page)),
    );

  const [index, setIndex] = useState(() => {
    const { page, fraction } = initialPosition;
    // A scroll resting in the gap above a page reads as the very end of the one before.
    const isPast = fraction > 0.99 && page < doc.pages.length - 1;

    return spreadOf(isPast ? page + 1 : page);
  });

  // Kept beside the state, as turns can follow before the next render.
  const indexRef = useRef(index);
  const [isTurning, setTurning] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  const largest = useMemo(
    () => ({
      width: Math.max(1, ...doc.pages.map((page) => page.width)),
      height: Math.max(1, ...doc.pages.map((page) => page.height)),
    }),
    [doc],
  );

  const columns = isDouble ? 2 : 1;

  const scale =
    viewport.width === 0
      ? 0
      : Math.min(
          MAX_FIT_SCALE,
          Math.max(1, viewport.width - SIDE_PADDING * 2) /
            (largest.width * columns),
          Math.max(1, viewport.height - GAP - BOTTOM_PADDING) / largest.height,
        ) * zoom;

  const width = Math.max(
    viewport.width,
    largest.width * columns * scale + SIDE_PADDING * 2,
  );

  const height = Math.max(
    viewport.height,
    largest.height * scale + GAP + BOTTOM_PADDING,
  );

  const top = Math.max(
    GAP,
    (height - BOTTOM_PADDING - largest.height * scale) / 2,
  );

  /** Where `page` lies: beside the spine of a spread, or in the middle. */
  const placeOf = (page: number, side: number) => {
    const size = doc.pages[page] ?? largest;
    const pageWidth = size.width * scale;

    return {
      x: isDouble
        ? width / 2 - (side === 0 ? pageWidth : 0)
        : (width - pageWidth) / 2,
      y: top + ((largest.height - size.height) * scale) / 2,
      width: pageWidth,
      height: size.height * scale,
    };
  };

  /** A copy of a mounted page's bitmap on its paper, ready to draw in strips. */
  const pictureOf = (
    page: number | null,
    sheetWidth: number,
    sheetHeight: number,
    paint?: (context: CanvasRenderingContext2D) => void,
  ) => {
    const picture = document.createElement("canvas");
    const ratio = Math.min(window.devicePixelRatio, MAX_CURL_RATIO);

    picture.width = Math.max(1, Math.round(sheetWidth * ratio));
    picture.height = Math.max(1, Math.round(sheetHeight * ratio));

    const context = picture.getContext("2d");

    const source = surfaceRef.current?.querySelector<HTMLCanvasElement>(
      `[data-page="${page}"] canvas`,
    );

    if (context) {
      context.fillStyle = PAGE_COLORS[pageColor].paper;
      context.fillRect(0, 0, picture.width, picture.height);
      context.filter =
        pageColor === "dark" ? "invert(1) hue-rotate(180deg)" : "none";
      context.globalCompositeOperation =
        pageColor === "sepia" ? "multiply" : "source-over";
      paint?.(context);

      if (source) {
        context.drawImage(source, 0, 0, picture.width, picture.height);
      }
    }

    return picture;
  };

  /** Gathers the pictures for turning forward from `from` to `to`. */
  const curlOf = (from: Spread, to: Spread): Curl | null => {
    const sheet = (page: number, side: number): CurlSheet => {
      const place = placeOf(page, side);

      return { ...place, image: pictureOf(page, place.width, place.height) };
    };

    const leaf = from[isDouble ? 1 : 0];

    if (leaf === null || leaf === undefined) {
      return null;
    }

    const front = sheet(leaf, 1);
    const [left] = from;
    const under = to[isDouble ? 1 : 0];
    const still: CurlSheet[] = [];

    if (isDouble && left !== null && left !== undefined) {
      still.push(sheet(left, 0));
    }

    if (under !== null && under !== undefined) {
      still.push(sheet(under, 1));
    }

    // A single page's back shows its front faintly through the paper.
    const back = isDouble
      ? pictureOf(to[0] ?? null, front.width, front.height)
      : pictureOf(leaf, front.width, front.height, (context) => {
          context.translate(context.canvas.width, 0);
          context.scale(-1, 1);
        });

    if (!isDouble) {
      const context = back.getContext("2d");

      if (context) {
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.filter = "none";
        context.globalCompositeOperation = "source-over";
        context.fillStyle = PAGE_COLORS[pageColor].veil;
        context.fillRect(0, 0, back.width, back.height);
      }
    }

    // The single page turns about its own left edge.
    return { still, front, back, isDark: pageColor === "dark" };
  };

  const draw = (turn: Turn) => {
    const canvas = curlRef.current;
    const surface = surfaceRef.current;
    const context = canvas?.getContext("2d");

    if (!canvas || !surface || !context) {
      return;
    }

    const ratio = Math.min(window.devicePixelRatio, MAX_CURL_RATIO);
    const canvasWidth = Math.round(surface.clientWidth * ratio);
    const canvasHeight = Math.round(surface.clientHeight * ratio);

    if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) {
      canvas.width = canvasWidth;
      canvas.height = canvasHeight;
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, surface.clientWidth, surface.clientHeight);
    // Turning back plays the forward turn of the earlier page in reverse.
    drawCurl(
      context,
      turn.curl,
      turn.direction === 1 ? turn.done : 1 - turn.done,
    );
  };

  const show = (next: number) => {
    indexRef.current = next;
    setIndex(next);
  };

  /** Ends the turn at once, on the next page if `isKept`. */
  const settle = (isKept: boolean) => {
    const turn = turnRef.current;

    if (!turn) {
      return;
    }

    cancelAnimationFrame(turn.frame);
    turnRef.current = null;
    setTurning(false);

    if (isKept) {
      show(indexRef.current + turn.direction);
    }
  };

  /** Starts a turn, unless there is no page that way or the reader has zoomed in. */
  const begin = (direction: 1 | -1) => {
    const here = spreads[indexRef.current];
    const there = spreads[indexRef.current + direction];

    if (!here || !there || zoom > 1 || scale === 0) {
      return false;
    }

    const curl = direction === 1 ? curlOf(here, there) : curlOf(there, here);

    if (!curl) {
      return false;
    }

    turnRef.current = { direction, curl, done: 0, frame: 0 };
    draw(turnRef.current);
    setTurning(true);

    return true;
  };

  /** Plays the rest of the turn, or takes it back. */
  const finish = (isKept: boolean) => {
    const turn = turnRef.current;

    if (!turn) {
      return;
    }

    cancelAnimationFrame(turn.frame);

    const from = turn.done;
    const to = isKept ? 1 : 0;
    const duration = TURN_MS * Math.max(0.35, Math.abs(to - from));
    const start = performance.now();

    const step = (now: number) => {
      const time = Math.min(1, Math.max(0, now - start) / duration);

      // Ease out, as a page slows while it settles.
      turn.done = from + (to - from) * (1 - (1 - time) ** 3);
      draw(turn);

      if (time < 1) {
        turn.frame = requestAnimationFrame(step);
      } else {
        settle(isKept);
      }
    };

    turn.frame = requestAnimationFrame(step);
  };

  /** Turns a whole page, without the curl when motion is reduced or zoomed in. */
  const turnPage = (direction: 1 | -1) => {
    settle(true);

    const next = indexRef.current + direction;

    if (!spreads[next]) {
      return;
    }

    if (
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      begin(direction)
    ) {
      finish(true);
    } else {
      show(next);
      surfaceRef.current?.scrollTo({ top: 0, left: 0 });
    }
  };

  const zoomTo = (
    next: number,
    x = viewport.width / 2,
    y = viewport.height / 2,
  ) => {
    const clamped = clampZoom(next);

    if (clamped !== zoom) {
      settle(false);
      zoomRatioRef.current = { ratio: clamped / zoom, x, y };
      setZoom(clamped);
    }
  };

  useZoomGestures(surfaceRef, contentRef, (factor, x, y) =>
    zoomTo(zoom * factor, x, y),
  );

  // Keeps the zoomed spot still.
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    const anchor = zoomRatioRef.current;

    zoomRatioRef.current = null;

    if (surface && anchor) {
      const { ratio, x, y } = anchor;

      surface.scrollLeft = (surface.scrollLeft + x) * ratio - x;
      surface.scrollTop = (surface.scrollTop + y) * ratio - y;
    }
  }, [zoom]);

  useImperativeHandle(ref, () => ({
    zoomTo: (next) => zoomTo(next),
    goTo: (page) => {
      settle(false);
      show(spreadOf(page));
    },
    showMatch: (match) => {
      settle(false);
      show(spreadOf(match.page));

      const rect = match.rects[0];
      const surface = surfaceRef.current;

      if (rect && surface && zoom > 1) {
        const side = spreads[spreadOf(match.page)]?.indexOf(match.page) ?? 0;
        const place = placeOf(match.page, side);

        surface.scrollTo({
          left: place.x + rect.x * place.width - surface.clientWidth / 2,
          top: place.y + rect.y * place.height - surface.clientHeight / 3,
        });
      }
    },
  }));

  // Swipes, taps on the sides, the wheel and the arrow keys.
  const gestureRef = useRef<{
    pointer: number;
    x: number;
    y: number;
    at: number;
    hadSelection: boolean;
  } | null>(null);

  const wheeledAtRef = useRef(0);

  /** The drag that turns a whole page. */
  const reach = () => largest.width * scale * (isDouble ? 1.8 : 1.3);

  const onPointerDown = useEffectEvent((event: PointerEvent) => {
    const target = event.target instanceof Element ? event.target : null;

    if (!event.isPrimary) {
      // A second finger means a pinch.
      gestureRef.current = null;
      finish(false);

      return;
    }

    // A mouse drag over text or a link selects or follows it.
    if (
      zoom > 1 ||
      event.button !== 0 ||
      (event.pointerType === "mouse" && target?.closest("span, button"))
    ) {
      return;
    }

    settle(true);
    gestureRef.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      at: event.timeStamp,
      hadSelection: hasSelection(),
    };
  });

  const onPointerMove = useEffectEvent((event: PointerEvent) => {
    const gesture = gestureRef.current;

    if (!gesture || gesture.pointer !== event.pointerId) {
      return;
    }

    const x = event.clientX - gesture.x;
    const y = event.clientY - gesture.y;

    if (!turnRef.current) {
      if (Math.abs(x) < SLOP || Math.abs(x) < Math.abs(y)) {
        return;
      }

      // Dragging a selection handle is not a swipe.
      if (hasSelection() || !begin(x < 0 ? 1 : -1)) {
        gestureRef.current = null;

        return;
      }

      surfaceRef.current?.setPointerCapture(event.pointerId);
    }

    const turn = turnRef.current;

    if (turn) {
      turn.done = Math.min(1, Math.max(0, (-x * turn.direction) / reach()));
      draw(turn);
    }
  });

  const onPointerUp = useEffectEvent((event: PointerEvent) => {
    const gesture = gestureRef.current;
    const surface = surfaceRef.current;

    gestureRef.current = null;

    if (!gesture || gesture.pointer !== event.pointerId || !surface) {
      return;
    }

    const turn = turnRef.current;
    const x = event.clientX - gesture.x;
    const elapsed = Math.max(1, event.timeStamp - gesture.at);

    if (turn) {
      const speed = (-x * turn.direction) / elapsed;

      finish(
        event.type === "pointerup" &&
          (speed > FLICK_PX_PER_MS ||
            (turn.done > COMMIT_SHARE && speed > -FLICK_PX_PER_MS)),
      );

      return;
    }

    const target = event.target instanceof Element ? event.target : null;

    if (
      event.type !== "pointerup" ||
      Math.hypot(x, event.clientY - gesture.y) > SLOP ||
      elapsed > 300 ||
      gesture.hadSelection ||
      target?.closest("button")
    ) {
      return;
    }

    const bounds = surface.getBoundingClientRect();
    const across = (event.clientX - bounds.left) / bounds.width;

    if (across < TAP_EDGE) {
      turnPage(-1);
    } else if (across > 1 - TAP_EDGE) {
      turnPage(1);
    }
  });

  const onWheel = useEffectEvent((event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || zoom > 1) {
      return;
    }

    event.preventDefault();

    const delta =
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX
        : event.deltaY;

    // Counted from the last event, so a trackpad's momentum turns one page only.
    const isNewSwipe = event.timeStamp - wheeledAtRef.current > WHEEL_PAUSE_MS;

    if (Math.abs(delta) > 4) {
      wheeledAtRef.current = event.timeStamp;

      if (isNewSwipe) {
        turnPage(delta > 0 ? 1 : -1);
      }
    }
  });

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (zoom > 1 || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    if (
      event.key === "ArrowRight" ||
      event.key === "PageDown" ||
      event.key === " "
    ) {
      event.preventDefault();
      turnPage(1);
    } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      turnPage(-1);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      settle(false);
      show(event.key === "Home" ? 0 : spreads.length - 1);
    }
  });

  useEffect(() => {
    const surface = surfaceRef.current;

    if (!surface) {
      return;
    }

    const observer = new ResizeObserver(() =>
      setViewport({
        width: surface.clientWidth,
        height: surface.clientHeight,
      }),
    );

    const down = (event: PointerEvent) => onPointerDown(event);
    const move = (event: PointerEvent) => onPointerMove(event);
    const up = (event: PointerEvent) => onPointerUp(event);
    const wheel = (event: WheelEvent) => onWheel(event);
    const key = (event: KeyboardEvent) => onKeyDown(event);

    observer.observe(surface);
    surface.addEventListener("pointerdown", down);
    surface.addEventListener("pointermove", move);
    surface.addEventListener("pointerup", up);
    surface.addEventListener("pointercancel", up);
    surface.addEventListener("wheel", wheel, { passive: false });
    surface.addEventListener("keydown", key);
    // So the arrow keys turn pages without a click first.
    surface.focus({ preventScroll: true });

    return () => {
      observer.disconnect();
      surface.removeEventListener("pointerdown", down);
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerup", up);
      surface.removeEventListener("pointercancel", up);
      surface.removeEventListener("wheel", wheel);
      surface.removeEventListener("keydown", key);
      cancelAnimationFrame(turnRef.current?.frame ?? 0);
    };
  }, []);

  const read = useEffectEvent((shown: number) => {
    const pages = pagesOf(spreads[shown]);
    const first = pages[0] ?? 0;
    const last = pages.at(-1) ?? first;

    onRead({
      position: { page: first, fraction: 0 },
      line: { page: last, fraction: 1 },
      current: first,
      last,
    });
  });

  useEffect(() => read(index), [index]);

  const reportZoom = useEffectEvent(onZoom);

  useEffect(() => reportZoom(zoom), [zoom]);

  const contentStyle: CSSProperties &
    Record<"--content-width" | "--content-height", string> = {
    "--content-width": `${width}px`,
    "--content-height": `${height}px`,
  };

  // The neighbors stay rendered but hidden, so a turn has its pictures ready.
  const mounted = [index - 1, index, index + 1].flatMap((spread) =>
    pagesOf(spreads[spread]).map((page) => ({
      page,
      side: spreads[spread]?.indexOf(page) ?? 0,
      isShown: spread === index,
    })),
  );

  return (
    <>
      <section
        ref={surfaceRef}
        tabIndex={-1}
        aria-label={`PDF ${baseNameOf(name)}`}
        className={`bg-muted editor-scrollbar absolute inset-0 overflow-auto overscroll-contain outline-none ${zoom > 1 ? "touch-pan-x touch-pan-y" : "touch-none"}`}
      >
        <div
          ref={contentRef}
          className="relative h-(--content-height) w-(--content-width)"
          style={contentStyle}
        >
          {scale > 0 &&
            mounted.map(({ page, side, isShown }) => {
              const size = doc.pages[page];
              const place = placeOf(page, side);

              return (
                size && (
                  <PdfPage
                    key={`${page}:${size.rotation}`}
                    doc={doc}
                    index={page}
                    size={size}
                    scale={scale}
                    left={place.x}
                    top={place.y}
                    isHidden={!isShown || isTurning}
                    pageColor={pageColor}
                    matches={matches.get(page) ?? NO_RECTS}
                    activeMatch={
                      activeMatch?.page === page ? activeMatch.rects : null
                    }
                    onFollow={onFollow}
                  />
                )
              );
            })}
        </div>
      </section>
      <canvas
        ref={curlRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 size-full ${isTurning ? "" : "invisible"}`}
      />
      {/* Touch screens swipe or tap the sides instead. */}
      <Button
        variant="ghost"
        size="icon-lg"
        aria-label="Previous page"
        disabled={!spreads[index - 1]}
        className="absolute top-1/2 left-2 -translate-y-1/2 pointer-coarse:hidden"
        onClick={() => turnPage(-1)}
      >
        <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
      </Button>
      {/* Touch screens swipe or tap the sides instead. */}
      <Button
        variant="ghost"
        size="icon-lg"
        aria-label="Next page"
        disabled={!spreads[index + 1]}
        className="absolute top-1/2 right-2 -translate-y-1/2 pointer-coarse:hidden"
        onClick={() => turnPage(1)}
      >
        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={2} />
      </Button>
    </>
  );
}
