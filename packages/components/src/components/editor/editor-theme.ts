import type { EditorThemeClasses } from "lexical";

/** Tailwind classes Lexical applies to the nodes it renders. */
export const editorTheme: EditorThemeClasses = {
  // Lexical hides the native caret beside block decorators and uses this cursor.
  blockCursor:
    "pointer-events-none relative block h-0 before:absolute before:top-0 before:left-0 before:h-7 before:w-px before:animate-caret-blink before:bg-foreground",
  paragraph: "leading-(--buffer-line-height)",
  // `editor-quote` in globals.css adds the icon, its padding and the alert quote colors.
  quote:
    "editor-quote mb-3 border-l-3 border-primary bg-muted text-muted-foreground italic",
  heading: {
    h1: "mb-4 text-3xl font-bold tracking-tight text-heading-1 underline underline-offset-8",
    h2: "mb-3 text-2xl font-semibold tracking-tight text-heading-2 underline underline-offset-8",
    h3: "mb-3 text-xl font-semibold text-heading-3 underline underline-offset-8",
    h4: "mb-2 text-lg font-semibold",
    h5: "mb-2 font-semibold",
    h6: "mb-2 text-sm font-semibold",
  },
  list: {
    ul: "editor-list editor-list-bullet mb-3",
    ol: "editor-list editor-list-number mb-3",
    listitem: "my-1",
    checklist: "editor-checklist mb-3 list-none",
    listitemChecked: "editor-checklist-item editor-checklist-checked",
    listitemUnchecked: "editor-checklist-item",
    nested: { listitem: "list-none" },
  },
  link: "text-primary hover:underline underline-offset-4",
  hr: "my-4 border-0 border-t border-primary",
  hrSelected: "outline outline-ring",
  code: "mb-3 block overflow-x-auto rounded-md border border-border bg-muted p-3 font-code text-sm",
  codeHighlight: {
    atrule: "text-syntax-keyword",
    attr: "text-syntax-function",
    "attr-name": "text-syntax-function",
    "attr-value": "text-syntax-string",
    boolean: "text-syntax-number",
    builtin: "text-syntax-function",
    cdata: "text-syntax-comment",
    char: "text-syntax-string",
    "class-name": "text-syntax-type",
    comment: "text-syntax-comment",
    constant: "text-syntax-number",
    deleted: "text-destructive",
    doctype: "text-syntax-comment",
    entity: "text-syntax-number",
    function: "text-syntax-function",
    important: "text-syntax-keyword",
    inserted: "text-syntax-string",
    keyword: "text-syntax-keyword",
    namespace: "text-syntax-type",
    number: "text-syntax-number",
    operator: "text-syntax-operator",
    prolog: "text-syntax-comment",
    property: "text-syntax-function",
    punctuation: "text-syntax-operator",
    regex: "text-syntax-string",
    selector: "text-syntax-keyword",
    string: "text-syntax-string",
    symbol: "text-syntax-number",
    tag: "text-syntax-keyword",
    url: "text-syntax-string",
    variable: "text-syntax-type",
  },
  table: "mb-3 w-full border-collapse text-sm",
  // Only lines between rows: no column lines, and the table's top and bottom edges stay open.
  // `of-type` skips the <colgroup> Lexical puts before the rows.
  tableRow: "first-of-type:*:border-t-0 last-of-type:*:border-b-0",
  tableCell: "min-w-24 border-y border-border px-3 py-2 align-top",
  tableCellHeader: "bg-popover text-left font-semibold text-muted-foreground",
  tableCellSelected: "bg-accent",
  tableSelection: "selection:bg-transparent",
  tableScrollableWrapper: "editor-scrollbar w-full overflow-x-auto",
  text: {
    bold: "font-bold",
    italic: "italic",
    // Lexical wraps highlights in <mark>; globals.css clears its native colors.
    // A solid fill keeps the color vivid; dark text stays readable on it in both themes.
    highlight: "bg-highlight text-neutral-900",
    strikethrough: "line-through",
    underline: "underline underline-offset-4",
    underlineStrikethrough: "underline line-through underline-offset-4",
    code: "rounded bg-muted px-1 py-0.5 font-code text-sm leading-none",
  },
};
