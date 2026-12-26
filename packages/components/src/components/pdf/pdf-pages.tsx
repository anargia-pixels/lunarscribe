import {
  BookOpen02Icon,
  MinusSignIcon,
  PaintBoardIcon,
  PlusSignIcon,
  RotateCcwSquareIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@lunarscribe/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@lunarscribe/components/ui/dropdown-menu";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  type PdfDocument,
  type PdfLinkTarget,
  type PdfRect,
  turnRect,
} from "../../lib/pdf-engine";
import type { Outline } from "../editor/plugins/heading-outline-plugin";
import { PdfBook } from "./pdf-book";
import { PdfFindBar, usePdfSearch } from "./pdf-find";
import { PdfScroll } from "./pdf-scroll";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  PAGE_COLORS,
  type PdfLayout,
  type PdfPageColor,
  type PdfPosition,
  type PdfRead,
  type PdfViewHandle,
  turnDocument,
  ZOOM_STEP,
} from "./pdf-view";

/** How long the reader rests before the reading position is saved. */
const SAVE_DELAY_MS = 300;

const LAYOUTS = [
  { value: "scroll", label: "Scrolling" },
  { value: "page", label: "Single page" },
  { value: "spread", label: "Two pages" },
] as const;

const COLOR_NAMES = ["original", "sepia", "dark"] as const;

let openedCount = 0;

/** What the app keeps for the viewer and does for it. */
export type PdfViewerSettings = {
  pageColor: PdfPageColor;
  onPageColorChange: (pageColor: PdfPageColor) => void;
  layout: PdfLayout;
  onLayoutChange: (layout: PdfLayout) => void;
  /** Where the reader left this PDF. */
  initialPosition: PdfPosition | null;
  onPositionChange: (position: PdfPosition) => void;
  /** Opens a web or mail address outside the app. */
  onOpenUrl: (url: string) => void;
};

/**
 * The open document: its pages as one scroll or as a book, with zoom, search, links,
 * page number and outline tracking.
 */
export function PdfPages({
  doc,
  name,
  pageColor,
  onPageColorChange,
  layout,
  onLayoutChange,
  initialPosition,
  onPositionChange,
  onOpenUrl,
  onOutlineChange,
}: PdfViewerSettings & {
  doc: PdfDocument;
  name: string;
  onOutlineChange: (outline: Outline | null) => void;
}) {
  const viewRef = useRef<PdfViewHandle>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const find = usePdfSearch(doc);

  // Where the view now shown opened; a new layout opens where the last one was.
  const [start, setStart] = useState<PdfPosition>(() =>
    // The file may have lost pages since the position was saved.
    initialPosition && initialPosition.page < doc.pages.length
      ? initialPosition
      : { page: 0, fraction: 0 },
  );

  const positionRef = useRef(start);
  // The picked entry stays active until the reader moves on their own.
  const pickedRef = useRef<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [shown, setShown] = useState({ current: start.page, last: start.page });
  const [activeKey, setActiveKey] = useState<string | null>(null);

  // Quarter turns clockwise the reader gave the pages.
  const [turns, setTurns] = useState(initialPosition?.turns ?? 0);
  const turnedDoc = useMemo(() => turnDocument(doc, turns), [doc, turns]);

  // Keys are unique across documents, so one PDF's folded entries stay its own.
  const [entries] = useState(() => {
    openedCount += 1;

    return doc.headings.map((heading, index) => ({
      ...heading,
      key: `pdf-${openedCount}:${index}`,
      slug: "",
    }));
  });

  // A spot down an upright page is elsewhere on a turned one, so jumps go to page tops.
  const headings = useMemo(
    () =>
      turns === 0
        ? entries
        : entries.map((heading) => ({ ...heading, offset: 0 })),
    [entries, turns],
  );

  // Saved once the reader rests, and at once when the PDF leaves.
  const saveRef = useRef(onPositionChange);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    saveRef.current = onPositionChange;
  });

  const flush = useCallback(() => {
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
      saveRef.current(positionRef.current);
    }
  }, []);

  useEffect(() => {
    window.addEventListener("pagehide", flush);

    return () => {
      flush();
      window.removeEventListener("pagehide", flush);
    };
  }, [flush]);

  const save = useCallback(
    (position: PdfPosition) => {
      positionRef.current = position;
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );

  const onRead = useCallback(
    ({ position, line, current, last }: PdfRead) => {
      const previous = positionRef.current;

      if (
        previous.page !== position.page ||
        previous.fraction !== position.fraction
      ) {
        save({ ...position, turns: previous.turns });
      }

      setShown((shownBefore) =>
        shownBefore.current === current && shownBefore.last === last
          ? shownBefore
          : { current, last },
      );

      let active: string | null = null;
      let reached = { page: -1, offset: -1 };

      for (const heading of headings) {
        const isAbove =
          heading.page < line.page ||
          (heading.page === line.page && heading.offset <= line.fraction);

        const isLater =
          heading.page > reached.page ||
          (heading.page === reached.page && heading.offset >= reached.offset);

        if (isAbove && isLater) {
          active = heading.key;
          reached = heading;
        }
      }

      setActiveKey(pickedRef.current ?? active);
    },
    [headings, save],
  );

  const followLink = (target: PdfLinkTarget) => {
    if ("url" in target) {
      onOpenUrl(target.url);
    } else {
      pickedRef.current = null;
      viewRef.current?.goTo(target.page, turns === 0 ? target.offset : 0);
    }
  };

  // Any input of the reader's own ends the hold on the picked outline entry.
  useEffect(() => {
    const surface = surfaceRef.current;

    if (!surface) {
      return;
    }

    const release = () => {
      pickedRef.current = null;
    };

    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

    for (const input of inputs) {
      surface.addEventListener(input, release, { passive: true });
    }

    return () => {
      for (const input of inputs) {
        surface.removeEventListener(input, release);
      }
    };
  }, []);

  // Matches are found on the upright pages.
  const matches = useMemo(
    () =>
      turns === 0
        ? find.matches
        : find.matches.map((match) => ({
            ...match,
            rects: match.rects.map((rect) => turnRect(rect, turns)),
          })),
    [find.matches, turns],
  );

  const activeMatch = matches[find.index] ?? null;

  const showMatch = useEffectEvent(() => {
    if (activeMatch) {
      pickedRef.current = null;
      viewRef.current?.showMatch(
        activeMatch,
        findInputRef.current?.closest("search")?.offsetHeight ?? 0,
      );
    }
  });

  // The match as found: a turned copy is new on every search result, and would jump back.
  const foundMatch = find.matches[find.index];

  useEffect(() => showMatch(), [foundMatch, find.steps]);

  const openFind = () => {
    const selection = window.getSelection();

    const selected =
      selection && surfaceRef.current?.contains(selection.anchorNode)
        ? selection.toString().trim()
        : "";

    find.open(shown.current, selected.includes("\n") ? "" : selected);
    findInputRef.current?.focus();
    findInputRef.current?.select();
  };

  const onFindKey = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      (event.target instanceof Element &&
        event.target.closest('[role="dialog"], [role="alertdialog"]'))
    ) {
      return;
    }

    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === "f"
    ) {
      event.preventDefault();
      openFind();
    } else if (find.isOpen && event.key === "Escape") {
      event.preventDefault();
      find.close();
      surfaceRef.current?.querySelector("section")?.focus();
    }
  });

  useEffect(() => {
    const listen = (event: KeyboardEvent) => onFindKey(event);

    window.addEventListener("keydown", listen);

    return () => window.removeEventListener("keydown", listen);
  }, []);

  const matchesByPage = useMemo(() => {
    const byPage = new Map<number, PdfRect[][]>();

    for (const match of matches) {
      const onPage = byPage.get(match.page);

      if (onPage) {
        onPage.push(match.rects);
      } else {
        byPage.set(match.page, [match.rects]);
      }
    }

    return byPage;
  }, [matches]);

  const goToHeading = useEffectEvent((key: string) => {
    const heading = headings.find((candidate) => candidate.key === key);

    if (heading) {
      pickedRef.current = key;
      viewRef.current?.goTo(heading.page, heading.offset);
      setActiveKey(key);
    }
  });

  const report = useEffectEvent(onOutlineChange);

  useEffect(() => {
    report({ headings, activeKey, goToHeading: (key) => goToHeading(key) });
  }, [headings, activeKey]);

  useEffect(() => () => report(null), []);

  // Counterclockwise, as in Chrome's viewer. Each turn swaps portrait and landscape.
  const rotate = () => {
    const next = (turns + 3) % 4;

    save({ ...positionRef.current, turns: next });
    setTurns(next);
  };

  const viewProps = {
    ref: viewRef,
    doc: turnedDoc,
    name,
    pageColor,
    initialPosition: start,
    matches: matchesByPage,
    activeMatch,
    onFollow: followLink,
    onRead,
    onZoom: setZoom,
  };

  return (
    <>
      <div ref={surfaceRef} className="absolute inset-0">
        {layout === "scroll" ? (
          <PdfScroll {...viewProps} />
        ) : (
          <PdfBook key={layout} {...viewProps} isDouble={layout === "spread"} />
        )}
      </div>
      {find.isOpen && (
        <PdfFindBar find={find} page={shown.current} inputRef={findInputRef} />
      )}
      <div className="bg-background/95 absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg border p-1 text-xs whitespace-nowrap tabular-nums shadow-md select-none">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Find in PDF"
          onClick={() => (find.isOpen ? find.close() : openFind())}
        >
          <HugeiconsIcon icon={Search01Icon} strokeWidth={2} />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom out"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => viewRef.current?.zoomTo(zoom / ZOOM_STEP)}
        >
          <HugeiconsIcon icon={MinusSignIcon} strokeWidth={2} />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="w-14"
          aria-label="Fit page"
          onClick={() => viewRef.current?.zoomTo(1)}
        >
          {Math.round(zoom * 100)}%
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Zoom in"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => viewRef.current?.zoomTo(zoom * ZOOM_STEP)}
        >
          <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Rotate pages"
          title="Rotate pages"
          onClick={rotate}
        >
          <HugeiconsIcon icon={RotateCcwSquareIcon} strokeWidth={2} />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label="Page color" />
            }
          >
            <HugeiconsIcon icon={PaintBoardIcon} strokeWidth={2} />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" className="w-40">
            <DropdownMenuRadioGroup
              value={pageColor}
              onValueChange={(value) => {
                const next = COLOR_NAMES.find((item) => item === value);

                if (next) {
                  onPageColorChange(next);
                }
              }}
            >
              {COLOR_NAMES.map((item) => (
                <DropdownMenuRadioItem key={item} value={item} closeOnClick>
                  {PAGE_COLORS[item].label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label="Page layout" />
            }
          >
            <HugeiconsIcon icon={BookOpen02Icon} strokeWidth={2} />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" className="w-40">
            <DropdownMenuRadioGroup
              value={layout}
              onValueChange={(value) => {
                const next = LAYOUTS.find((item) => item.value === value);

                if (next && next.value !== layout) {
                  setStart(positionRef.current);
                  setZoom(1);
                  onLayoutChange(next.value);
                }
              }}
            >
              {LAYOUTS.map((item) => (
                <DropdownMenuRadioItem
                  key={item.value}
                  value={item.value}
                  closeOnClick
                >
                  {item.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <output aria-label="Page" className="text-muted-foreground px-2">
          {shown.current + 1}
          {shown.last > shown.current && `–${shown.last + 1}`} /{" "}
          {doc.pages.length}
        </output>
      </div>
    </>
  );
}
