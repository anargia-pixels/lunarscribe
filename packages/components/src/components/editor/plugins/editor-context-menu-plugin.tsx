import {
  BookCheckIcon,
  ClipboardPasteIcon,
  Copy01Icon,
  HighlighterIcon,
  InputCursorTextIcon,
  Link01Icon,
  ParagraphIcon,
  PlusSignIcon,
  Redo02Icon,
  ScissorIcon,
  Table01Icon,
  TextFontIcon,
  TextSelectionIcon,
  Undo02Icon,
  Unlink01Icon,
  ViewIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@lunarscribe/components/ui/context-menu";
import { tryCatch } from "@lunarscribe/utils/try-catch";
import {
  $getSelection,
  $isRangeSelection,
  $selectAll,
  COPY_COMMAND,
  CUT_COMMAND,
  FORMAT_TEXT_COMMAND,
  IS_APPLE,
  type LexicalEditor,
  type NodeKey,
  PASTE_COMMAND,
  REDO_COMMAND,
  UNDO_COMMAND,
} from "lexical";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { $getSelectedLink, $removeLink } from "../link-form";
import {
  type EditorSpelling,
  findMisspelling,
  type Misspelling,
  replaceMisspelling,
} from "../spelling";
import {
  BLOCK_TYPES,
  INSERTS,
  TEXT_FORMATS,
  useToolbarState,
} from "../toolbar-plugin";
import { useEditable, useViewOnly } from "../use-editable";
import { OPEN_LINK_FORM_COMMAND } from "./link-editor-plugin";
import {
  applyAction,
  getCellKey,
  TableMenuItems,
} from "./table-cell-menu-plugin";

type SelectionState = {
  isLink: boolean;
  isCollapsed: boolean;
  isHighlighted: boolean;
};

const MODIFIER = IS_APPLE ? "⌘" : "Ctrl+";

/** Pastes the clipboard through Lexical, as the paste shortcut would. */
async function paste(editor: LexicalEditor, plainText: boolean) {
  const clipboardData = new DataTransfer();

  if (plainText) {
    const { data } = await tryCatch(navigator.clipboard.readText());

    clipboardData.setData("text/plain", data ?? "");
  } else {
    const { data: items } = await tryCatch(navigator.clipboard.read());

    for (const item of items ?? []) {
      for (const type of item.types.filter((t) => t.startsWith("text/"))) {
        clipboardData.setData(type, await (await item.getType(type)).text());
      }
    }
  }

  editor.dispatchCommand(
    PASTE_COMMAND,
    new ClipboardEvent("paste", { clipboardData }),
  );
}

/**
 * The editor's right-click menu, modeled on Obsidian's: spelling corrections when
 * `spelling` is given and a misspelled word is clicked, then links, format,
 * paragraph, insert and table submenus, then history and clipboard actions.
 */
export function EditorContextMenuPlugin({
  spelling,
  children,
}: {
  spelling?: EditorSpelling;
  children: ReactNode;
}) {
  const [editor] = useLexicalComposerContext();
  const { activeFormats, canUndo, canRedo } = useToolbarState(editor);
  const isEditable = useEditable(editor);
  const [isViewOnly, setViewOnly] = useViewOnly(editor);
  const [cellKey, setCellKey] = useState<NodeKey | null>(null);
  const [misspelling, setMisspelling] = useState<Misspelling | null>(null);

  const [selection, setSelection] = useState<SelectionState>({
    isLink: false,
    isCollapsed: true,
    isHighlighted: false,
  });

  // Clipboard and link actions need the editor focused, so they run once the
  // menu has closed. The link form keeps focus instead of the editor.
  const afterCloseRef = useRef<(() => void) | null>(null);
  const keepFocusRef = useRef(false);

  useEffect(() => {
    const readSelection = () => {
      const current = $getSelection();
      const isLink = $getSelectedLink() !== null;
      const isCollapsed = !$isRangeSelection(current) || current.isCollapsed();

      const isHighlighted =
        $isRangeSelection(current) && current.hasFormat("highlight");

      setSelection((previous) =>
        previous.isLink === isLink &&
        previous.isCollapsed === isCollapsed &&
        previous.isHighlighted === isHighlighted
          ? previous
          : { isLink, isCollapsed, isHighlighted },
      );
    };

    editor.read(readSelection);

    return editor.registerUpdateListener(({ editorState }) =>
      editorState.read(readSelection),
    );
  }, [editor]);

  const afterClose = (action: () => void, keepFocus = false) => {
    afterCloseRef.current = action;
    keepFocusRef.current = keepFocus;
  };

  const withFocus = (action: () => void) =>
    afterClose(() => editor.focus(action));

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) {
          afterCloseRef.current = null;
          keepFocusRef.current = false;
        }
      }}
      onOpenChangeComplete={(open) => {
        const action = afterCloseRef.current;

        afterCloseRef.current = null;

        if (!open) {
          action?.();
        }
      }}
    >
      <ContextMenuTrigger
        // A grid stretches the content editable to full height. Do not use flex: in Chrome, a click outside a flex parent can focus the editor.
        className="relative grid flex-1 grid-cols-1"
        onContextMenu={(event) => {
          setCellKey(getCellKey(editor, event.target));
          setMisspelling(
            spelling
              ? findMisspelling(editor, spelling, event.clientX, event.clientY)
              : null,
          );
        }}
        onTouchStart={(event) => {
          // Long presses keep native text selection outside tables.
          if (getCellKey(editor, event.target) === null) {
            event.preventBaseUIHandler();
          }
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-64"
        finalFocus={() =>
          keepFocusRef.current ? false : (editor.getRootElement() ?? false)
        }
      >
        {spelling && misspelling && (
          <>
            {misspelling.suggestions.length === 0 && (
              <ContextMenuItem disabled>No suggestions</ContextMenuItem>
            )}
            {misspelling.suggestions.slice(0, 5).map((suggestion) => (
              <ContextMenuItem
                key={suggestion}
                disabled={!isEditable}
                onClick={() =>
                  withFocus(() =>
                    replaceMisspelling(editor, misspelling, suggestion),
                  )
                }
              >
                {suggestion}
              </ContextMenuItem>
            ))}
            <ContextMenuItem
              onClick={() => spelling.addToDictionary(misspelling.word)}
            >
              <HugeiconsIcon icon={BookCheckIcon} strokeWidth={2} />
              Add to dictionary
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuItem
          disabled={!isEditable}
          onClick={() =>
            afterClose(
              () => editor.dispatchCommand(OPEN_LINK_FORM_COMMAND, undefined),
              true,
            )
          }
        >
          <HugeiconsIcon icon={Link01Icon} strokeWidth={2} />
          {selection.isLink ? "Edit link" : "Add link"}
        </ContextMenuItem>
        {selection.isLink && (
          <ContextMenuItem
            disabled={!isEditable}
            onClick={() => editor.update($removeLink)}
          >
            <HugeiconsIcon icon={Unlink01Icon} strokeWidth={2} />
            Remove link
          </ContextMenuItem>
        )}
        <ContextMenuCheckboxItem
          disabled={!isEditable}
          checked={selection.isHighlighted}
          onCheckedChange={() =>
            editor.dispatchCommand(FORMAT_TEXT_COMMAND, "highlight")
          }
        >
          <HugeiconsIcon icon={HighlighterIcon} strokeWidth={2} />
          Highlight
        </ContextMenuCheckboxItem>
        <ContextMenuSeparator />
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled={!isEditable}>
            <HugeiconsIcon icon={TextFontIcon} strokeWidth={2} />
            Format
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {TEXT_FORMATS.map(({ format, label, icon: Icon, shortcut }) => (
              <ContextMenuCheckboxItem
                key={format}
                checked={activeFormats.includes(format)}
                onCheckedChange={() =>
                  editor.dispatchCommand(FORMAT_TEXT_COMMAND, format)
                }
              >
                <HugeiconsIcon icon={Icon} strokeWidth={2} />
                {label}
                {shortcut && (
                  <ContextMenuShortcut>
                    {MODIFIER}
                    {shortcut}
                  </ContextMenuShortcut>
                )}
              </ContextMenuCheckboxItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled={!isEditable}>
            <HugeiconsIcon icon={ParagraphIcon} strokeWidth={2} />
            Paragraph
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {BLOCK_TYPES.map(({ label, icon: Icon, apply }) => (
              <ContextMenuItem key={label} onClick={() => apply(editor)}>
                <HugeiconsIcon icon={Icon} strokeWidth={2} />
                {label}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled={!isEditable}>
            <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
            Insert
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {INSERTS.map(({ label, icon: Icon, apply }) => (
              <ContextMenuItem key={label} onClick={() => apply(editor)}>
                <HugeiconsIcon icon={Icon} strokeWidth={2} />
                {label}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        {cellKey !== null && (
          <ContextMenuSub>
            <ContextMenuSubTrigger disabled={!isEditable}>
              <HugeiconsIcon icon={Table01Icon} strokeWidth={2} />
              Table
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              <TableMenuItems
                item={ContextMenuItem}
                onAction={(action) => applyAction(editor, cellKey, action)}
              />
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        <ContextMenuSeparator />
        <ContextMenuCheckboxItem
          checked={isViewOnly}
          onCheckedChange={setViewOnly}
        >
          <HugeiconsIcon icon={ViewIcon} strokeWidth={2} />
          View only
        </ContextMenuCheckboxItem>
        <ContextMenuItem
          disabled={!isEditable || !canUndo}
          onClick={() => editor.dispatchCommand(UNDO_COMMAND, undefined)}
        >
          <HugeiconsIcon icon={Undo02Icon} strokeWidth={2} />
          Undo
          <ContextMenuShortcut>{MODIFIER}Z</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!isEditable || !canRedo}
          onClick={() => editor.dispatchCommand(REDO_COMMAND, undefined)}
        >
          <HugeiconsIcon icon={Redo02Icon} strokeWidth={2} />
          Redo
          <ContextMenuShortcut>
            {IS_APPLE ? "⇧⌘Z" : `${MODIFIER}Y`}
          </ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={!isEditable || selection.isCollapsed}
          onClick={() =>
            withFocus(() => editor.dispatchCommand(CUT_COMMAND, null))
          }
        >
          <HugeiconsIcon icon={ScissorIcon} strokeWidth={2} />
          Cut
          <ContextMenuShortcut>{MODIFIER}X</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={selection.isCollapsed}
          onClick={() =>
            withFocus(() => editor.dispatchCommand(COPY_COMMAND, null))
          }
        >
          <HugeiconsIcon icon={Copy01Icon} strokeWidth={2} />
          Copy
          <ContextMenuShortcut>{MODIFIER}C</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!isEditable}
          onClick={() => withFocus(() => paste(editor, false))}
        >
          <HugeiconsIcon icon={ClipboardPasteIcon} strokeWidth={2} />
          Paste
          <ContextMenuShortcut>{MODIFIER}V</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!isEditable}
          onClick={() => withFocus(() => paste(editor, true))}
        >
          <HugeiconsIcon icon={InputCursorTextIcon} strokeWidth={2} />
          Paste as plain
          <ContextMenuShortcut>
            {IS_APPLE ? "⇧⌘V" : `${MODIFIER}Shift+V`}
          </ContextMenuShortcut>
        </ContextMenuItem>
        {/* Lexical draws no selection in a read-only editor. */}
        <ContextMenuItem
          disabled={!isEditable}
          onClick={() => withFocus(() => editor.update(() => $selectAll()))}
        >
          <HugeiconsIcon icon={TextSelectionIcon} strokeWidth={2} />
          Select all
          <ContextMenuShortcut>{MODIFIER}A</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
