import {
  ArrowDown02Icon,
  ArrowUp02Icon,
  Cancel01Icon,
  CaseSensitiveIcon,
  WholeWordIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Hint } from "@lunarscribe/components/hint/hint";
import { Button } from "@lunarscribe/components/ui/button";
import { Card, CardContent } from "@lunarscribe/components/ui/card";
import { Input } from "@lunarscribe/components/ui/input";
import { Toggle } from "@lunarscribe/components/ui/toggle";
import { type RefObject, useEffect, useState } from "react";

import type { PdfDocument, PdfRect } from "../../lib/pdf-engine";

/** Waits this long after typing before searching. */
const SEARCH_DELAY_MS = 150;

/** Pages searched between pauses that let the interface respond. */
const PAGES_PER_PAUSE = 8;

/** Pages searched between showing the matches found so far. */
const PAGES_PER_UPDATE = 24;

const MAX_MATCHES = 5000;

/** One occurrence of the query, with the boxes it covers on its page. */
export type PdfMatch = { page: number; rects: PdfRect[] };

const NO_MATCHES: PdfMatch[] = [];

/**
 * Searches the document page by page while the find bar is open. The page being read is
 * searched first, so the match to show appears before a long document is done.
 */
export function usePdfSearch(doc: PdfDocument) {
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  // The page being read when the search started; the first match from there is shown.
  const [origin, setOrigin] = useState(0);
  // The match stepped to, kept as itself since earlier pages can still add matches.
  const [picked, setPicked] = useState<PdfMatch | null>(null);
  // Counts steps, so stepping onto the same match scrolls to it again.
  const [steps, setSteps] = useState(0);

  const [result, setResult] = useState<{
    request: string;
    matches: PdfMatch[];
    isDone: boolean;
  } | null>(null);

  const request = JSON.stringify([query, matchCase, wholeWord]);

  useEffect(() => {
    if (!isOpen || query === "") {
      return;
    }

    let isCurrent = true;

    const run = async () => {
      const found: PdfMatch[] = [];
      let isShown = false;

      const publish = (isDone: boolean) => {
        isShown = found.length > 0;
        setResult({
          request: JSON.stringify([query, matchCase, wholeWord]),
          // Page order; the sort keeps the order of the matches on each page.
          matches: [...found].sort((first, next) => first.page - next.page),
          isDone,
        });
      };

      for (
        let searched = 0;
        searched < doc.pages.length && found.length < MAX_MATCHES;
        searched += 1
      ) {
        if (searched % PAGES_PER_PAUSE === 0) {
          await new Promise((resume) => setTimeout(resume));
        }

        if (!isCurrent) {
          return;
        }

        const page = (origin + searched) % doc.pages.length;
        const matches = await doc.search(page, query, { matchCase, wholeWord });

        if (!isCurrent) {
          return;
        }

        for (const rects of matches) {
          found.push({ page, rects });
        }

        if (
          (!isShown && found.length > 0) ||
          searched % PAGES_PER_UPDATE === PAGES_PER_UPDATE - 1
        ) {
          publish(false);
        }
      }

      publish(true);
    };

    const timer = setTimeout(
      () =>
        void run().catch((error) =>
          console.error("Unable to search the PDF.", error),
        ),
      SEARCH_DELAY_MS,
    );

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [doc, isOpen, query, matchCase, wholeWord, origin]);

  const current = isOpen && result?.request === request ? result : null;
  const matches = current?.matches ?? NO_MATCHES;
  const pickedAt = picked ? matches.indexOf(picked) : -1;
  const following = matches.findIndex((match) => match.page >= origin);

  // With no match from the origin on, the search wraps to the first one.
  const index =
    pickedAt >= 0
      ? pickedAt
      : following >= 0
        ? following
        : matches.length > 0
          ? 0
          : -1;

  const restart = (page: number) => {
    setOrigin(page);
    setPicked(null);
  };

  return {
    isOpen,
    query,
    matchCase,
    wholeWord,
    matches,
    index,
    steps,
    isSearching: isOpen && query !== "" && !current?.isDone,
    open: (page: number, selected: string) => {
      restart(page);
      setQuery((previous) => selected || previous);
      setOpen(true);
    },
    close: () => setOpen(false),
    search: (
      next: { query?: string; matchCase?: boolean; wholeWord?: boolean },
      page: number,
    ) => {
      restart(page);
      setQuery(next.query ?? query);
      setMatchCase(next.matchCase ?? matchCase);
      setWholeWord(next.wholeWord ?? wholeWord);
    },
    step: (direction: number) => {
      const count = matches.length;

      if (count > 0) {
        setPicked(matches[(index + direction + count) % count] ?? null);
        setSteps((value) => value + 1);
      }
    },
  };
}

function summary({
  query,
  matches,
  index,
  isSearching,
}: ReturnType<typeof usePdfSearch>) {
  if (query === "") {
    return "";
  }

  if (matches.length === 0) {
    return isSearching ? "Searching…" : "No results";
  }

  const more = isSearching || matches.length >= MAX_MATCHES ? "+" : "";

  return `${index + 1} of ${matches.length}${more}`;
}

/** The find bar over the pages, laid out like the editor's. */
export function PdfFindBar({
  find,
  page,
  inputRef,
}: {
  find: ReturnType<typeof usePdfSearch>;
  /** The page being read, where a new search starts. */
  page: number;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [inputRef]);

  return (
    <search
      aria-label="Find in PDF"
      className="absolute top-2 right-4 left-4 z-20 select-none sm:left-auto"
    >
      <Card size="xs">
        <CardContent>
          <div className="flex flex-wrap items-center gap-0.5 text-sm">
            <Input
              density="compact"
              ref={inputRef}
              aria-label="Find"
              placeholder="Find"
              enterKeyHint="search"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={find.query}
              aria-invalid={
                Boolean(find.query) &&
                !find.isSearching &&
                find.matches.length === 0
              }
              className="min-w-24 flex-1 sm:w-48"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  find.step(event.shiftKey ? -1 : 1);
                }
              }}
              onChange={(event) =>
                find.search({ query: event.target.value }, page)
              }
            />
            <Hint label="Match case">
              <Toggle
                size="icon-sm"
                aria-label="Match case"
                pressed={find.matchCase}
                onPressedChange={(matchCase) =>
                  find.search({ matchCase }, page)
                }
              >
                <HugeiconsIcon icon={CaseSensitiveIcon} strokeWidth={2} />
              </Toggle>
            </Hint>
            <Hint label="Match whole word">
              <Toggle
                size="icon-sm"
                aria-label="Match whole word"
                pressed={find.wholeWord}
                onPressedChange={(wholeWord) =>
                  find.search({ wholeWord }, page)
                }
              >
                <HugeiconsIcon icon={WholeWordIcon} strokeWidth={2} />
              </Toggle>
            </Hint>
            <output
              aria-live="polite"
              className="min-w-20 flex-1 text-center text-sm tabular-nums sm:flex-none"
            >
              {summary(find)}
            </output>
            <Hint label="Previous match" shortcut={["⇧", "Enter"]}>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Previous match"
                disabled={find.matches.length === 0}
                onClick={() => find.step(-1)}
              >
                <HugeiconsIcon icon={ArrowUp02Icon} strokeWidth={2} />
              </Button>
            </Hint>
            <Hint label="Next match (Enter)">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Next match"
                disabled={find.matches.length === 0}
                onClick={() => find.step(1)}
              >
                <HugeiconsIcon icon={ArrowDown02Icon} strokeWidth={2} />
              </Button>
            </Hint>
            <Hint label="Close find (Esc)">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close find"
                onClick={find.close}
              >
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
              </Button>
            </Hint>
          </div>
        </CardContent>
      </Card>
    </search>
  );
}
