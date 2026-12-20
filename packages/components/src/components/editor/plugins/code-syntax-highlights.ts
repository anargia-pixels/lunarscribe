import { $isCodeNode, CodeNode } from "@lexical/code";
import {
  isCodeLanguageLoaded,
  PrismTokenizer,
  type Tokenizer,
} from "@lexical/code-prism";
import { mergeRegister } from "@lexical/utils";
import { $getNodeByKey, type LexicalEditor, type NodeKey } from "lexical";

import { editorTheme } from "../editor-theme";

import "./code-syntax-highlights.css";

type PrismToken = Exclude<ReturnType<Tokenizer["tokenize"]>[number], string>;

type TokenSpan = { type: string; start: number; end: number };

type TextSegment = { node: Text; start: number; end: number };

/** Highlight name per Prism token type: `text-syntax-keyword` becomes `code-syntax-keyword`. */
const HIGHLIGHT_NAMES = new Map(
  Object.entries(editorTheme.codeHighlight ?? {}).map(([type, className]) => [
    type,
    `code-${String(className).replace(/^text-/, "")}`,
  ]),
);

/** Whether the browser can color text ranges without wrapping them in elements. */
export function canHighlightRanges() {
  return (
    typeof CSS !== "undefined" &&
    "highlights" in CSS &&
    typeof Highlight !== "undefined"
  );
}

/** Prism returns plain text as strings and tokens as objects. */
function isPlainText(token: string | PrismToken): token is string {
  return String(token) === token;
}

/** Highlights every editor shares, created on first use and removed with the last editor. */
const shared = { highlights: new Map<string, Highlight>(), users: 0 };

function acquireHighlights() {
  if (shared.users === 0) {
    for (const name of new Set(HIGHLIGHT_NAMES.values())) {
      const highlight = new Highlight();
      // Below the find highlights, so a match stays readable inside code.
      highlight.priority = -1;
      shared.highlights.set(name, highlight);
      CSS.highlights.set(name, highlight);
    }
  }

  shared.users += 1;
}

function releaseHighlights() {
  shared.users -= 1;

  if (shared.users === 0) {
    for (const name of shared.highlights.keys()) {
      CSS.highlights.delete(name);
    }

    shared.highlights.clear();
  }
}

/**
 * Flattens Prism tokens into typed spans of the code text. Mirrors how Lexical maps
 * tokens to highlight nodes: the innermost type wins, and a string inside a token's
 * content array takes that token's type.
 */
function collectSpans(
  tokens: (string | PrismToken)[],
  type: string | undefined,
  start: number,
  spans: TokenSpan[],
) {
  let offset = start;

  for (const token of tokens) {
    if (isPlainText(token)) {
      if (type !== undefined && token.length > 0) {
        spans.push({ type, start: offset, end: offset + token.length });
      }

      offset += token.length;
      continue;
    }

    const { content, alias } = token;

    if (Array.isArray(content)) {
      offset = collectSpans(
        content,
        token.type === "unchanged" ? undefined : token.type,
        offset,
        spans,
      );
    } else if (isPlainText(content)) {
      const tokenType =
        token.type === "prefix" && !Array.isArray(alias) ? alias : token.type;

      spans.push({
        type: tokenType,
        start: offset,
        end: offset + content.length,
      });
      offset += content.length;
    } else {
      offset = collectSpans([content], token.type, offset, spans);
    }
  }

  return offset;
}

/**
 * The code block's text as Prism reads it, with the text nodes that hold it. Line
 * breaks render as `<br>`, so each one adds a newline between segments.
 */
function readCodeText(element: HTMLElement) {
  const segments: TextSegment[] = [];
  let text = "";

  const walker = document.createTreeWalker(
    element,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
  );

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text) {
      segments.push({
        node,
        start: text.length,
        end: text.length + node.data.length,
      });
      text += node.data;
    } else if (node instanceof HTMLBRElement) {
      text += "\n";
    }
  }

  return { text, segments };
}

/**
 * The text node and offset where a span starts or ends. A position on a line break
 * moves to the nearest text inside the span: forward for a start, back for an end.
 */
function pointAt(segments: TextSegment[], position: number, isEnd: boolean) {
  // The first segment ending after the position, or for an end, the first ending at or after it.
  let low = 0;
  let high = segments.length;

  while (low < high) {
    const middle = (low + high) >> 1;
    const segment = segments[middle];

    if (segment && (isEnd ? segment.end < position : segment.end <= position)) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  const found = segments[low];

  const segment =
    isEnd && (found === undefined || found.start >= position)
      ? segments[low - 1]
      : found;

  if (!segment) {
    return null;
  }

  const offset = Math.min(
    Math.max(position - segment.start, 0),
    segment.node.data.length,
  );

  return { node: segment.node, offset };
}

/** The Prism grammar name for a code block, or null when it has none loaded. */
function grammarFor(language: string | null | undefined) {
  if (!language) {
    return null;
  }

  // Lexical highlights `diff-js` as a diff; its inner language is left plain here.
  const grammar = /^diff-/i.test(language) ? "diff" : language;

  return isCodeLanguageLoaded(grammar) ? grammar : null;
}

/**
 * Colors code blocks through the CSS Custom Highlight API instead of one Lexical node
 * per token. Only blocks near the scroll viewport are tokenized, once per change, so a
 * long buffer with many code blocks keeps a small node tree and fast typing.
 */
export function registerCodeSyntaxHighlights(editor: LexicalEditor) {
  acquireHighlights();

  const ranges = new Map<NodeKey, { highlight: Highlight; range: Range }[]>();
  const observed = new Map<NodeKey, HTMLElement>();
  const keysByElement = new WeakMap<Element, NodeKey>();
  const dirty = new Set<NodeKey>();
  const nearViewport = new Set<NodeKey>();
  let observer: IntersectionObserver | null = null;
  let frame = 0;

  const clearRanges = (key: NodeKey) => {
    for (const { highlight, range } of ranges.get(key) ?? []) {
      highlight.delete(range);
    }

    ranges.delete(key);
  };

  const highlightBlock = (key: NodeKey) => {
    clearRanges(key);

    const element = editor.getElementByKey(key);

    const language = editor.read(() => {
      const node = $getNodeByKey(key);

      return $isCodeNode(node) && node.getIsSyntaxHighlightSupported()
        ? node.getLanguage()
        : null;
    });

    const grammar = grammarFor(language);

    if (!element || grammar === null) {
      return;
    }

    const { text, segments } = readCodeText(element);
    const spans: TokenSpan[] = [];

    collectSpans(PrismTokenizer.tokenize(text, grammar), undefined, 0, spans);

    const blockRanges: { highlight: Highlight; range: Range }[] = [];

    for (const span of spans) {
      const name = HIGHLIGHT_NAMES.get(span.type);
      const highlight = name && shared.highlights.get(name);
      const start = pointAt(segments, span.start, false);
      const end = pointAt(segments, span.end, true);

      if (!highlight || !start || !end) {
        continue;
      }

      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      highlight.add(range);
      blockRanges.push({ highlight, range });
    }

    ranges.set(key, blockRanges);
  };

  const flush = () => {
    frame = 0;

    for (const key of dirty) {
      if (nearViewport.has(key)) {
        dirty.delete(key);
        highlightBlock(key);
      }
    }
  };

  const schedule = () => {
    if (frame === 0) {
      frame = requestAnimationFrame(flush);
    }
  };

  const observe = (key: NodeKey) => {
    const element = editor.getElementByKey(key);
    const previous = observed.get(key);

    if (previous === element) {
      return;
    }

    if (previous) {
      observer?.unobserve(previous);
    }

    if (element) {
      observed.set(key, element);
      keysByElement.set(element, key);
      observer?.observe(element);
    } else {
      observed.delete(key);
    }
  };

  const forget = (key: NodeKey) => {
    const element = observed.get(key);

    if (element) {
      observer?.unobserve(element);
    }

    observed.delete(key);
    dirty.delete(key);
    nearViewport.delete(key);
    clearRanges(key);
  };

  return mergeRegister(
    editor.registerRootListener((root) => {
      observer?.disconnect();
      observer = null;

      if (!root) {
        return;
      }

      observer = new IntersectionObserver(
        (entries) => {
          for (const { target, isIntersecting } of entries) {
            const key = keysByElement.get(target);

            if (key === undefined) {
              continue;
            }

            if (isIntersecting) {
              nearViewport.add(key);
            } else {
              nearViewport.delete(key);
            }
          }

          schedule();
        },
        {
          root: root.closest('[data-slot="scroll-area-viewport"]'),
          rootMargin: "50% 0px",
        },
      );

      for (const element of observed.values()) {
        observer.observe(element);
      }
    }),
    editor.registerMutationListener(CodeNode, (mutations) => {
      for (const [key, mutation] of mutations) {
        if (mutation === "destroyed") {
          forget(key);
        } else {
          observe(key);
          dirty.add(key);
        }
      }

      schedule();
    }),
    // Typing in a block changes its children, not always the block node itself.
    editor.registerUpdateListener(
      ({ dirtyElements, dirtyLeaves, editorState, prevEditorState }) => {
        // The first load marks every node dirty; the mutation listener saw its blocks.
        if (observed.size === 0 || prevEditorState.isEmpty()) {
          return;
        }

        editorState.read(() => {
          for (const key of [...dirtyLeaves, ...dirtyElements.keys()]) {
            const parent = $getNodeByKey(key)?.getParent();

            if ($isCodeNode(parent) && observed.has(parent.getKey())) {
              dirty.add(parent.getKey());
            }
          }
        });

        if (dirty.size > 0) {
          schedule();
        }
      },
    ),
    () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();

      for (const key of ranges.keys()) {
        clearRanges(key);
      }

      releaseHighlights();
    },
  );
}
