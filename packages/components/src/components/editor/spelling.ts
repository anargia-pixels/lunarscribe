import {
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $isTextNode,
  type LexicalEditor,
  type NodeKey,
} from "lexical";

/** The app's spell checker, which offers corrections in the editor's right-click menu. */
export type EditorSpelling = {
  /** Corrections for a misspelled `word`, or null when it is spelled correctly. */
  suggest: (word: string) => string[] | null;
  addToDictionary: (word: string) => void;
};

/** A misspelled word in a text node, from `start`, with its corrections. */
export type Misspelling = {
  key: NodeKey;
  start: number;
  word: string;
  suggestions: string[];
};

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** The word at `offset` in `text`, including a caret right after its last letter. */
function wordAt(text: string, offset: number) {
  for (const position of [offset, offset - 1]) {
    const segment = segmenter.segment(text).containing(position);

    if (segment?.isWordLike) {
      return { start: segment.index, word: segment.segment };
    }
  }

  return null;
}

/** The misspelled word under the pointer at `x`, `y`, or null when there is none. */
export function findMisspelling(
  editor: LexicalEditor,
  spelling: EditorSpelling,
  x: number,
  y: number,
): Misspelling | null {
  const position = document.caretPositionFromPoint(x, y);

  if (position === null) {
    return null;
  }

  const { offsetNode, offset } = position;

  return editor.read(() => {
    const node = $getNearestNodeFromDOMNode(offsetNode);

    // The DOM text matches the node's text, so the DOM offset applies to the node.
    if (
      !$isTextNode(node) ||
      node.getTextContent() !== offsetNode.textContent
    ) {
      return null;
    }

    const found = wordAt(node.getTextContent(), offset);
    const suggestions = found && spelling.suggest(found.word);

    if (!found || !suggestions) {
      return null;
    }

    return { key: node.getKey(), ...found, suggestions };
  });
}

/** Replaces the misspelled word with `replacement` if the text has not changed since. */
export function replaceMisspelling(
  editor: LexicalEditor,
  { key, start, word }: Misspelling,
  replacement: string,
) {
  editor.update(() => {
    const node = $getNodeByKey(key);

    if (
      !$isTextNode(node) ||
      node.getTextContent().slice(start, start + word.length) !== word
    ) {
      return;
    }

    node.spliceText(start, word.length, replacement, true);
  });
}
