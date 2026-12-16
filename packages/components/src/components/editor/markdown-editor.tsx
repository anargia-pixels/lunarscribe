import { $convertToMarkdownString } from "@lexical/markdown";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { LexicalExtensionComposer } from "@lexical/react/LexicalExtensionComposer";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { ScrollArea } from "@lunarscribe/components/ui/scroll-area";
import type { EditorState } from "lexical";
import {
  type ComponentProps,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import {
  type FrontmatterEntry,
  parseFrontmatter,
  stringifyFrontmatter,
} from "./frontmatter";
import { FrontmatterPanel } from "./frontmatter-panel";
import { createMarkdownExtension } from "./markdown-config";
import { CaretPlugin } from "./plugins/caret-plugin";
import { EditorContextMenuPlugin } from "./plugins/editor-context-menu-plugin";
import { FindPlugin } from "./plugins/find-plugin";
import { HeadingCollapsePlugin } from "./plugins/heading-collapse-plugin";
import {
  HeadingOutlinePlugin,
  type Outline,
} from "./plugins/heading-outline-plugin";
import {
  type EditorImages,
  EditorImagesContext,
} from "./plugins/image-context";
import { ImagePlugin } from "./plugins/image-plugin";
import { LinkEditorPlugin } from "./plugins/link-editor-plugin";
import { LinkOpenPlugin, type OpenFileLink } from "./plugins/link-open-plugin";
import { MarkdownShortcutPlugin } from "./plugins/markdown-shortcut-plugin";
import { MARKDOWN_TRANSFORMERS } from "./plugins/markdown-transformers";
import { MathPlugin } from "./plugins/math-plugin";
import { MermaidPlugin } from "./plugins/mermaid-plugin";
import { TableCellMenuPlugin } from "./plugins/table-cell-menu-plugin";
import type { EditorSpelling } from "./spelling";
import { ToolbarPlugin } from "./toolbar-plugin";
import { useEditable } from "./use-editable";

export type { EditorImages, ImageSource } from "./plugins/image-context";

export type { EditorSpelling } from "./spelling";

export type { FileLink, OpenFileLink } from "./plugins/link-open-plugin";

/** The frontmatter panel, read-only while the editor is in view only. */
function FrontmatterPlugin(props: ComponentProps<typeof FrontmatterPanel>) {
  const [editor] = useLexicalComposerContext();
  const isEditable = useEditable(editor);

  // A disabled fieldset disables every control inside it.
  return (
    <fieldset disabled={!isEditable} className="contents">
      <FrontmatterPanel {...props} />
    </fieldset>
  );
}

/**
 * WYSIWYG markdown editor. Loads `markdown` once on mount (remount via `key` to
 * load a different buffer) and reports markdown on every content change.
 * Frontmatter is parsed out of the markdown into the frontmatter panel and
 * joined back onto the body of every reported markdown string. The right-click
 * menu holds every toolbar action, so `showToolbar` can hide the toolbar.
 * `onOutlineChange` receives the headings for an outline sidebar.
 * `readScrollTop` gives the scroll position to restore on mount, and `onScrollTopSave`
 * receives the position on unmount, so a remounted buffer opens where it was left. `images` resolves
 * embedded image files and saves dropped or pasted ones; pass a stable object.
 * `onOpenFileLink` opens the file a relative link points to, and `readInitialSection`
 * names the heading to jump to on mount, such as the `#section` of that link.
 */
export function MarkdownEditor({
  markdown,
  onChange,
  showToolbar = true,
  spellCheck = true,
  spelling,
  onOutlineChange,
  readScrollTop,
  onScrollTopSave,
  images,
  onOpenFileLink,
  readInitialSection,
}: {
  markdown: string;
  onChange: (markdown: string) => void;
  showToolbar?: boolean;
  /** Whether misspelled words get the browser's squiggly underline. */
  spellCheck?: boolean;
  /** Offers corrections for misspelled words in the right-click menu while `spellCheck` is on. */
  spelling?: EditorSpelling;
  onOutlineChange?: (outline: Outline | null) => void;
  /** Read when the editor mounts, after any previous editor saved its position. */
  readScrollTop?: () => number | undefined;
  onScrollTopSave?: (scrollTop: number) => void;
  images?: EditorImages;
  onOpenFileLink?: OpenFileLink;
  readInitialSection?: () => string | null;
}) {
  const [extension] = useState(() => createMarkdownExtension(markdown));
  const [parsed] = useState(() => parseFrontmatter(markdown));
  const [entries, setEntries] = useState(parsed.entries);
  // The panel edits frontmatter while Lexical owns the body, so the body keeps
  // its latest text here to compose the markdown both edits report.
  const bodyRef = useRef(parsed.body);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  const readInitialScrollTop = useEffectEvent(() => readScrollTop?.() ?? 0);

  const saveScrollTop = useEffectEvent((scrollTop: number) =>
    onScrollTopSave?.(scrollTop),
  );

  // Tracks the position while scrolling, since the viewport is already detached and
  // reads 0 by the time the unmount cleanup runs.
  useEffect(() => {
    const viewport = scrollAreaRef.current?.querySelector<HTMLElement>(
      "[data-slot=scroll-area-viewport]",
    );

    if (!viewport) {
      return;
    }

    let scrollTop = readInitialScrollTop();

    // Waits a frame so Lexical has rendered the content the position points into.
    const frame = requestAnimationFrame(() => {
      viewport.scrollTop = scrollTop;
    });

    const onScroll = () => {
      scrollTop = viewport.scrollTop;
    };

    viewport.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", onScroll);
      saveScrollTop(scrollTop);
    };
  }, []);

  const handleFrontmatterChange = (nextEntries: FrontmatterEntry[]) => {
    setEntries(nextEntries);
    onChange(stringifyFrontmatter(nextEntries) + bodyRef.current);
  };

  const handleChange = (editorState: EditorState) =>
    editorState.read(() => {
      const body = $convertToMarkdownString(
        MARKDOWN_TRANSFORMERS,
        undefined,
        true,
      );

      bodyRef.current = body;
      onChange(stringifyFrontmatter(entries) + body);
    });

  return (
    // Outside the composer: it renders node decorators, such as images, beside its
    // children, so a provider among the children never reaches them.
    <EditorImagesContext.Provider value={images ?? null}>
      <LexicalExtensionComposer extension={extension} contentEditable={null}>
        {showToolbar && <ToolbarPlugin />}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <FindPlugin />
          <ScrollArea ref={scrollAreaRef} className="min-h-0 flex-1">
            <div
              className="relative mx-auto flex min-h-full w-full max-w-4xl flex-col px-8 pt-10"
              data-editor-surface
            >
              <FrontmatterPlugin
                entries={entries}
                onChange={handleFrontmatterChange}
              />
              <EditorContextMenuPlugin
                spelling={spellCheck ? spelling : undefined}
              >
                <RichTextPlugin
                  contentEditable={
                    <ContentEditable
                      data-markdown-editor
                      spellCheck={spellCheck}
                      aria-label="Document"
                      aria-placeholder="Start writing…"
                      placeholder={
                        <div className="font-buffer text-muted-foreground pointer-events-none absolute top-0 left-0 leading-(--buffer-line-height) select-none">
                          Start writing…
                        </div>
                      }
                      className="font-buffer w-full min-w-0 cursor-text pb-48 leading-(--buffer-line-height) outline-none select-text"
                    />
                  }
                  ErrorBoundary={LexicalErrorBoundary}
                />
                <CaretPlugin />
                <HeadingCollapsePlugin />
                <LinkEditorPlugin />
                <LinkOpenPlugin
                  onOpenFileLink={onOpenFileLink}
                  readInitialSection={readInitialSection}
                />
                <TableCellMenuPlugin />
              </EditorContextMenuPlugin>
            </div>
          </ScrollArea>
        </div>
        <HistoryPlugin />
        <MathPlugin />
        <MermaidPlugin />
        <ImagePlugin />
        <MarkdownShortcutPlugin />
        <OnChangePlugin ignoreSelectionChange onChange={handleChange} />
        {onOutlineChange && <HeadingOutlinePlugin onChange={onOutlineChange} />}
      </LexicalExtensionComposer>
    </EditorImagesContext.Provider>
  );
}
