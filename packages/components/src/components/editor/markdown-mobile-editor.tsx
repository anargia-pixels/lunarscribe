import {
  ArrowDown01Icon,
  Redo02Icon,
  Undo02Icon,
  ViewIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { LexicalExtensionComposer } from "@lexical/react/LexicalExtensionComposer";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { OutlineMenu } from "@lunarscribe/components/sidebar/outline-sidebar";
import { Button } from "@lunarscribe/components/ui/button";
import { Separator } from "@lunarscribe/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@lunarscribe/components/ui/sheet";
import { SidebarProvider } from "@lunarscribe/components/ui/sidebar";
import { Toggle } from "@lunarscribe/components/ui/toggle";
import {
  $getRoot,
  FORMAT_TEXT_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
} from "lexical";
import {
  type MouseEvent,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { createMarkdownExtension } from "./markdown-config";
import { EditorContextMenuPlugin } from "./plugins/editor-context-menu-plugin";
import {
  HeadingOutlinePlugin,
  type Outline,
} from "./plugins/heading-outline-plugin";
import {
  type EditorImages,
  EditorImagesContext,
} from "./plugins/image-context";
import { MarkdownChangePlugin } from "./plugins/markdown-change-plugin";
import { MarkdownShortcutPlugin } from "./plugins/markdown-shortcut-plugin";
import { MathPlugin } from "./plugins/math-plugin";
import { MermaidPlugin } from "./plugins/mermaid-plugin";
import { TableCellMenuPlugin } from "./plugins/table-cell-menu-plugin";
import {
  INSERTIONS,
  InsertMenu,
  TEXT_FORMATS,
  TextFormatMenu,
  useToolbarState,
} from "./toolbar-plugin";
import { useEditable, useViewOnly } from "./use-editable";

/** Keeps the editor focused, and the keyboard open, when a toolbar button is tapped. */
function keepEditorFocus(event: MouseEvent) {
  event.preventDefault();
}

function ToolbarSeparator() {
  return (
    <Separator
      orientation="vertical"
      className="mx-1 h-6 data-vertical:self-center"
    />
  );
}

/** Its own component, so switching re-renders only the toggle before the paint. */
function ViewOnlyToggle() {
  const [editor] = useLexicalComposerContext();
  const [isViewOnly, setViewOnly] = useViewOnly(editor);

  return (
    <Toggle
      size="lg"
      aria-label="View only"
      pressed={isViewOnly}
      onPressedChange={setViewOnly}
    >
      <HugeiconsIcon icon={ViewIcon} strokeWidth={2} />
    </Toggle>
  );
}

/**
 * Reports each switch of view only, and turns view only on each time the page is
 * shown again with text in it, so a tap to scroll does not raise the keyboard. An
 * empty buffer stays open for writing.
 */
function ViewOnlyPlugin({
  isShown,
  onViewOnlyChange,
}: {
  isShown: boolean;
  onViewOnlyChange: (viewOnly: boolean) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const report = useEffectEvent(onViewOnlyChange);
  const wasShown = useRef(isShown);

  useEffect(
    () => editor.registerEditableListener((isEditable) => report(!isEditable)),
    [editor],
  );

  useEffect(() => {
    const isReshown = isShown && !wasShown.current;

    wasShown.current = isShown;

    if (
      isReshown &&
      !editor.read(() => $getRoot().getTextContent().trim() === "")
    ) {
      editor.setEditable(false);
    }
  }, [editor, isShown]);

  return null;
}

/**
 * Touch toolbar docked under the document, so it sits just above the keyboard. One
 * row of large buttons, without the desktop hover hints and highlight. View only and
 * history stay outside the scrolling row, so they are always visible. As the row
 * narrows, the insertions and then the inline marks fold into menus.
 */
function MobileToolbarPlugin() {
  const [editor] = useLexicalComposerContext();
  const { activeFormats, canUndo, canRedo } = useToolbarState(editor);
  const isEditable = useEditable(editor);
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    const focus = () => setIsFocused(true);
    const blur = () => setIsFocused(false);

    return editor.registerRootListener((root, previousRoot) => {
      previousRoot?.removeEventListener("focus", focus);
      previousRoot?.removeEventListener("blur", blur);
      root?.addEventListener("focus", focus);
      root?.addEventListener("blur", blur);
    });
  }, [editor]);

  return (
    <div className="bg-background flex shrink-0 items-center border-t">
      <div className="flex shrink-0 items-center gap-0.5 py-1.5 pl-2">
        {/* Turning view only on drops focus, which closes the keyboard. */}
        <ViewOnlyToggle />
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Undo"
          disabled={!isEditable || !canUndo}
          onMouseDown={keepEditorFocus}
          onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}
        >
          <HugeiconsIcon icon={Undo02Icon} strokeWidth={2} />
        </Button>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Redo"
          disabled={!isEditable || !canRedo}
          onMouseDown={keepEditorFocus}
          onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}
        >
          <HugeiconsIcon icon={Redo02Icon} strokeWidth={2} />
        </Button>
        <ToolbarSeparator />
      </div>
      <div className="editor-scrollbar @container min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
        <div className="flex w-max items-center gap-0.5 py-1.5 pr-2 pl-0.5">
          <div className="hidden @2xl:contents">
            {TEXT_FORMATS.map(({ format, label, icon: Icon }) => (
              <Toggle
                key={format}
                size="lg"
                aria-label={label}
                disabled={!isEditable}
                pressed={activeFormats.includes(format)}
                onMouseDown={keepEditorFocus}
                onPressedChange={() =>
                  editor.dispatchCommand(FORMAT_TEXT_COMMAND, format)
                }
              >
                <HugeiconsIcon icon={Icon} strokeWidth={2} />
              </Toggle>
            ))}
          </div>
          <TextFormatMenu
            activeFormats={activeFormats}
            button={
              <Button
                variant="ghost"
                size="lg"
                className="@2xl:hidden"
                disabled={!isEditable}
                onMouseDown={keepEditorFocus}
              />
            }
          />
          <ToolbarSeparator />
          <div className="hidden @3xl:contents">
            {INSERTIONS.map(({ label, icon: Icon, apply }) => (
              <Button
                key={label}
                variant="ghost"
                size="icon-lg"
                aria-label={label}
                disabled={!isEditable}
                onMouseDown={keepEditorFocus}
                onClick={() => apply(editor)}
              >
                <HugeiconsIcon icon={Icon} strokeWidth={2} />
              </Button>
            ))}
          </div>
          <InsertMenu
            button={
              <Button
                variant="ghost"
                size="lg"
                className="@3xl:hidden"
                disabled={!isEditable}
                onMouseDown={keepEditorFocus}
              />
            }
          />
        </div>
      </div>
      {isFocused && (
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Hide keyboard"
          className="mx-1 shrink-0"
          onClick={() => editor.blur()}
        >
          <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} />
        </Button>
      )}
    </div>
  );
}

/** Keeps the caret visible when the keyboard opens and the page shrinks. */
function ScrollCaretIntoViewPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const viewport = window.visualViewport;

    if (!viewport) {
      return;
    }

    const reveal = () => {
      const root = editor.getRootElement();
      const anchor = window.getSelection()?.focusNode;

      const element =
        anchor instanceof Element ? anchor : anchor?.parentElement;

      if (root && element && root.contains(element)) {
        element.scrollIntoView({ block: "nearest" });
      }
    };

    viewport.addEventListener("resize", reveal);

    return () => viewport.removeEventListener("resize", reveal);
  }, [editor]);

  return null;
}

/** The outline in a sheet from the right, beside its trigger; picking a heading closes it and jumps there. */
function OutlineSheetPlugin({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [outline, setOutline] = useState<Outline | null>(null);

  return (
    <>
      <HeadingOutlinePlugin onChange={setOutline} />
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle>Outline</SheetTitle>
          </SheetHeader>
          {/* The outline menu is a sidebar menu, which reads a sidebar provider. */}
          <SidebarProvider
            keyboardShortcut={null}
            data-nested-sidebar
            className="min-h-0 flex-1 overflow-y-auto"
          >
            <div className="w-full px-2">
              <OutlineMenu
                headings={outline?.headings ?? []}
                activeKey={outline?.activeKey ?? null}
                onSelect={(key) => {
                  onOpenChange(false);
                  outline?.goToHeading(key);
                }}
              />
            </div>
          </SidebarProvider>
        </SheetContent>
      </Sheet>
    </>
  );
}

/**
 * Touch-first variant of the WYSIWYG markdown editor for phones and tablets. It uses
 * the platform's own caret, selection handles and scrolling, which the desktop
 * editor replaces, and docks a touch toolbar under the document. Loads `markdown`
 * once on mount (remount via `key` to load a different buffer) and reports markdown
 * once typing pauses, or at once when the page hides or the editor loses focus. The app owns whether the outline sheet is open. `images`
 * resolves embedded image files; pass a stable object. `viewOnly` sets the mode it
 * opens in. With `onViewOnlyChange`, which reports each switch, the editor also turns
 * view only on when `isShown` turns true and the buffer has text.
 */
export function MarkdownMobileEditor({
  markdown,
  onChange,
  isOutlineOpen,
  onOutlineOpenChange,
  images,
  viewOnly = false,
  onViewOnlyChange,
  isShown = true,
}: {
  markdown: string;
  onChange: (markdown: string) => void;
  isOutlineOpen: boolean;
  onOutlineOpenChange: (open: boolean) => void;
  images?: EditorImages;
  viewOnly?: boolean;
  onViewOnlyChange?: (viewOnly: boolean) => void;
  isShown?: boolean;
}) {
  const [extension] = useState(() =>
    createMarkdownExtension(markdown, !viewOnly),
  );

  return (
    // Outside the composer: it renders node decorators, such as images, beside its
    // children, so a provider among the children never reaches them.
    <EditorImagesContext.Provider value={images ?? null}>
      <LexicalExtensionComposer extension={extension} contentEditable={null}>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
          <div className="relative mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 pt-5">
            <EditorContextMenuPlugin>
              <RichTextPlugin
                contentEditable={
                  <ContentEditable
                    data-markdown-editor
                    aria-label="Document"
                    aria-placeholder="Start writing…"
                    placeholder={
                      <div className="font-buffer text-muted-foreground pointer-events-none absolute top-0 left-0 select-none">
                        Start writing…
                      </div>
                    }
                    className="font-buffer w-full min-w-0 flex-1 pb-24 outline-none select-text"
                  />
                }
                ErrorBoundary={LexicalErrorBoundary}
              />
              <TableCellMenuPlugin />
            </EditorContextMenuPlugin>
          </div>
        </div>
        <MobileToolbarPlugin />
        <ScrollCaretIntoViewPlugin />
        <HistoryPlugin />
        <MathPlugin />
        <MermaidPlugin />
        <MarkdownShortcutPlugin />
        <MarkdownChangePlugin onChange={onChange} />
        {onViewOnlyChange && (
          <ViewOnlyPlugin
            isShown={isShown}
            onViewOnlyChange={onViewOnlyChange}
          />
        )}
        <OutlineSheetPlugin
          open={isOutlineOpen}
          onOpenChange={onOutlineOpenChange}
        />
      </LexicalExtensionComposer>
    </EditorImagesContext.Provider>
  );
}
