import {
  PrismTokenizer,
  registerCodeHighlighting,
  type Tokenizer,
} from "@lexical/code-prism";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { mergeRegister } from "@lexical/utils";
import { defineExtension } from "lexical";
import { useEffect } from "react";

import {
  canHighlightRanges,
  registerCodeSyntaxHighlights,
} from "./code-syntax-highlights";

const tokenizer = { ...PrismTokenizer, defaultLanguage: null };

/**
 * Keeps code blocks as one text node per line, without token nodes. Lexical still
 * splits lines and tabs, which code editing needs; the colors come from
 * `registerCodeSyntaxHighlights`.
 */
const plainTokenizer: Tokenizer = {
  ...tokenizer,
  // Without a language the Prism tokenizer only splits lines and tabs.
  $tokenize: (codeNode) => tokenizer.$tokenize(codeNode),
};

/**
 * Highlighting without the Tab indentation that `CodePrismExtension` adds. The editor
 * colors code with CSS highlights where the browser supports them, which keeps the node
 * tree small; elsewhere each token becomes its own node.
 */
export const CodeHighlightExtension = defineExtension({
  name: "lunarscribe/code-highlight",
  register: (editor) =>
    canHighlightRanges()
      ? mergeRegister(
          registerCodeHighlighting(editor, plainTokenizer),
          registerCodeSyntaxHighlights(editor),
        )
      : registerCodeHighlighting(editor, tokenizer),
});

/** Token nodes, for the export preview: PDF and DOCX copy their colors from the DOM. */
export function CodeHighlightPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => registerCodeHighlighting(editor, tokenizer), [editor]);

  return null;
}
