import { $isHeadingNode } from "@lexical/rich-text";
import {
  $getNodeByKey,
  $getRoot,
  $isRootNode,
  type LexicalEditor,
  type NodeKey,
  SKIP_SCROLL_INTO_VIEW_TAG,
} from "lexical";

/** A heading a `#slug` link can point to; `level` is 1 for `h1` through 6 for `h6`. */
export type HeadingAnchor = {
  key: NodeKey;
  slug: string;
  text: string;
  level: number;
};

/** GitHub's heading slug: lowercase, punctuation dropped, each space a hyphen. */
export function slugifyHeading(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
    .replaceAll(/\s/gu, "-");
}

/** Every heading's slug in document order; repeats get `-1`, `-2`, ... like GitHub. */
export function $getHeadingAnchors(): HeadingAnchor[] {
  const counts = new Map<string, number>();

  return $getRoot()
    .getChildren()
    .filter($isHeadingNode)
    .map((heading) => {
      const text = heading.getTextContent();
      const base = slugifyHeading(text);
      const count = counts.get(base) ?? 0;

      counts.set(base, count + 1);

      return {
        key: heading.getKey(),
        slug: count ? `${base}-${count}` : base,
        text,
        level: Number(heading.getTag().slice(1)),
      };
    });
}

/** Whether a node changed by an update sits inside a heading. */
function $isInHeading(key: NodeKey) {
  const node = $getNodeByKey(key);

  return (
    node !== null &&
    !$isRootNode(node) &&
    $isHeadingNode(node.getTopLevelElement())
  );
}

/**
 * Whether an update can change the headings: blocks were added, removed or replaced,
 * or a changed node sits in a heading. Typing in a paragraph returns false. Call it
 * while reading the updated editor state with the update's dirty nodes.
 */
export function $isHeadingUpdate(
  dirtyElements: Map<NodeKey, boolean>,
  dirtyLeaves: Set<NodeKey>,
) {
  // `true` means the root changed itself: its list of blocks. `false` only means a
  // block inside it changed.
  if (dirtyElements.get("root") === true) {
    return true;
  }

  for (const key of dirtyLeaves) {
    if ($isInHeading(key)) {
      return true;
    }
  }

  for (const key of dirtyElements.keys()) {
    if ($isInHeading(key)) {
      return true;
    }
  }

  return false;
}

/** A heading this close to the top of its scroller counts as in place. */
const ALIGN_TOLERANCE_PX = 4;

/** Instant corrections after the smooth scroll, before giving up. */
const MAX_CORRECTIONS = 5;

/** Time without scroll events after which a scroll counts as finished. */
const SCROLL_IDLE_MS = 120;

/** Input that means the reader took over the scroll. */
const TAKEOVER_EVENTS = ["wheel", "pointerdown", "touchstart", "keydown"];

/** Stops each editor's running heading scroll when a new one starts. */
const cancelScroll = new WeakMap<LexicalEditor, () => void>();

/**
 * Scrolls a heading to the top of its scroller, then corrects the position until it
 * holds. Off-screen blocks use a placeholder height (`content-visibility: auto`), so
 * the first scroll misses by the height they gain as they render.
 */
function scrollToHeading(editor: LexicalEditor, key: NodeKey) {
  cancelScroll.get(editor)?.();

  const element = editor.getElementByKey(key);

  if (!element) {
    return;
  }

  const page = document.scrollingElement ?? document.documentElement;

  const scroller =
    element.closest<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? page;

  // The page scroller sends its scroll events to `window`.
  const scrollEvents = scroller === page ? window : scroller;

  let corrections = 0;
  let idleTimer = 0;
  let frame = 0;

  // Distance from the heading to where `scrollIntoView` puts it.
  const offset = () => {
    const top = scroller === page ? 0 : scroller.getBoundingClientRect().top;
    const margin = Number.parseFloat(getComputedStyle(element).scrollMarginTop);

    return element.getBoundingClientRect().top - top - (margin || 0);
  };

  const stop = () => {
    clearTimeout(idleTimer);
    cancelAnimationFrame(frame);
    scrollEvents.removeEventListener("scroll", onScroll);

    for (const type of TAKEOVER_EVENTS) {
      window.removeEventListener(type, stop, true);
    }

    if (cancelScroll.get(editor) === stop) {
      cancelScroll.delete(editor);
    }
  };

  // Runs once the scroll comes to rest. Each correction renders more blocks, so the
  // next check waits a frame for their real heights.
  const settle = () => {
    const distance = offset();
    const maxScroll = scroller.scrollHeight - scroller.clientHeight;

    // Near the end of the buffer the heading cannot reach the top.
    const canMove =
      distance < 0
        ? scroller.scrollTop > 0
        : scroller.scrollTop < maxScroll - 1;

    if (
      !element.isConnected ||
      Math.abs(distance) <= ALIGN_TOLERANCE_PX ||
      !canMove ||
      corrections >= MAX_CORRECTIONS
    ) {
      stop();

      return;
    }

    corrections += 1;
    scroller.scrollBy({ top: distance, behavior: "instant" });
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(settle);
    });
  };

  function onScroll() {
    clearTimeout(idleTimer);
    idleTimer = window.setTimeout(settle, SCROLL_IDLE_MS);
  }

  cancelScroll.set(editor, stop);
  scrollEvents.addEventListener("scroll", onScroll, { passive: true });

  for (const type of TAKEOVER_EVENTS) {
    window.addEventListener(type, stop, { capture: true, passive: true });
  }

  element.scrollIntoView({ block: "start", behavior: "smooth" });
  // A heading already in place sends no scroll events.
  idleTimer = window.setTimeout(settle, SCROLL_IDLE_MS);
}

/**
 * Moves the caret to the start of a heading and scrolls the heading to the top. With
 * `focus`, the editor takes focus without the browser scrolling to the old caret.
 */
export function goToHeading(
  editor: LexicalEditor,
  key: NodeKey,
  focus = false,
) {
  if (focus) {
    editor.getRootElement()?.focus({ preventScroll: true });
  }

  editor.update(
    // A caret inside a collapsed section expands it before the scroll.
    () => $getNodeByKey(key)?.selectStart(),
    {
      // Lexical's own scroll to the caret would fight the smooth scroll.
      tag: SKIP_SCROLL_INTO_VIEW_TAG,
      onUpdate: () => requestAnimationFrame(() => scrollToHeading(editor, key)),
    },
  );
}
