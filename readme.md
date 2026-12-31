# Lunarscribe

Lunarscribe is a desktop markdown writing app for Linux and Apple Silicon Macs. The
markdown editor shows formatted text as you type. The app has a formatting toolbar, local
file storage, Excalidraw drawings, and PDF and DOCX export.

![The markdown editor with formatted lists, checkboxes, links, and code blocks](docs/screenshots/editor.webp)

![An Excalidraw drawing open in Lunarscribe](docs/screenshots/drawing.webp)

## Features

- **Markdown editor:** Markdown shortcuts apply headings, quotes, bulleted lists, numbered
  lists, checkbox lists, code blocks, links, and horizontal rules. Code blocks show syntax
  highlighting.
- **Alert quotes:** GitHub's `> [!NOTE]`, `> [!WARNING]` and `> [!CAUTION]` quotes show
  with their own icon and color. Type `[!NOTE] ` at the start of a quote, or pick one from
  the toolbar's block menu.
- **Checkbox lists:** Completed items move below incomplete items. An animation shows the
  change in item order.
- **Inline formats:** The editor supports bold, italic, underline, strikethrough,
  superscript, subscript, and inline code. The toolbar shows the inline formats of the
  selected text. It also has undo and redo controls.
- **Highlighter:** Type `==text==` or pick Highlight in the right-click menu to highlight
  text, as in Obsidian. Settings → Appearance → Editor sets the highlighter color.
- **Tables:** The toolbar has a control to insert tables. The editor also loads markdown
  tables. Each cell has an action menu to insert or delete rows and columns, or delete the
  table. In a cell, the right-click menu has the same actions under Table. Wide tables
  have horizontal scroll controls inside the editor.
- **Links:** Type `[text](url)` or use the toolbar's link control to add a link with its
  own text. With the caret in a link, a bar under it shows the URL and can edit or remove
  the link. Ctrl+click (⌘+click on macOS) opens a link. A link to `#heading-name` jumps to
  that heading in the same note, for tables of contents and glossaries; the link form
  suggests one for every heading. On desktop, a relative link such as
  `journal/monday#later` opens that saved file and jumps to the heading. A name without an
  extension means its markdown file.
- **Collapsible headings:** A chevron beside every heading collapses everything under it
  until the next heading of the same or a higher level.
- **Outline:** The outline lists a markdown note's headings as a branched menu:
  sub-headings branch off a line under their heading, colored like the editor's headings.
  The lines to the section you are reading or editing are highlighted, and a chevron folds
  a heading's branch. Tap or click a heading to jump to it. On desktop it is a resizable
  panel on the right; on Android it opens from the editor header as a panel from the left.
- **Right-click menu:** A right-click in the editor opens a menu like Obsidian's, with
  link actions, Highlight, Format, Paragraph, Insert, and Table submenus, undo and redo,
  and clipboard actions. Settings → Appearance can hide the toolbar, since the menu holds
  all of its actions.
- **Math:** KaTeX shows LaTeX equations as inline math or math blocks. The toolbar has
  controls to insert both types. The editor also converts `$...$`, `$$...$$`, and pasted
  markdown equations to math. You can edit the LaTeX source of a selected equation.
- **Images:** Type `![[photo.png]]` or `![alt](photo.png)` on its own line to embed an
  image, as in Obsidian. Drop or paste an image into the markdown editor to copy it next
  to the note and embed it at the drop point. `![alt](https://…)` embeds a remote image;
  only `http` and `https` links load. `|300` after the name or alt text sets the width.
  Images keep their aspect ratio and fill at most 80% of the editor's width. A missing
  image shows a message in its place. The editor shows PNG, JPEG, GIF, WebP, AVIF, SVG,
  BMP, and ICO files. Images appear in the sidebar with notes: select one to view it, and
  rename, move, or drag it onto a folder like a note. Renaming or moving an image updates
  the notes that embed it. Images sync with notes and drawings.
- **PDFs:** Choose **+ → Import PDF** to copy a PDF into your files. You can also drop a
  PDF on the desktop app, or open it with Lunarscribe from your system. The desktop app
  opens it in place; the mobile app copies it in. The outline lists the PDF's table of
  contents; select an entry to jump there. You can search the text, select and copy it,
  and follow links. The layout menu offers **Scrolling**, **Single page**, and **Two
  pages**; the last two turn pages with a 3D curl. A PDF reopens where you left it. The
  color menu offers original, sepia, and dark pages, and a locked PDF asks for its
  password, which is never saved. PDFium renders the pages on your device. PDFs do not
  sync yet.
- **Drawings:** The app has an Excalidraw canvas to create and edit drawings. Lunarscribe
  saves drawing scenes as local `.draw` files.
- **Frontmatter:** A buffer's markdown can start with frontmatter, a block of YAML
  metadata between `---` fences. The frontmatter panel above the editor lists the block as
  one row per key and value pair, with an editor for each value's type: text, number,
  checkbox, or a list of text. The panel adds, renames, and removes rows. Removing the
  last row removes the block from the file. Frontmatter never appears as writing and is
  left out of exports.
- **Local storage:** Lunarscribe automatically saves changes two seconds after the last
  edit. The save shortcut saves the active buffer immediately. When the app starts, it
  opens the last selected saved file.
- **Syncing:** Settings → General → Syncing connects GitHub, Google Drive, or Dropbox.
  Saved markdown and drawings sync every five minutes while the app is open. The save
  shortcut also pushes the active saved file. Successful sync shows a message beside the
  file path for three seconds. Conflicts and sync failures show toasts. Google Drive and
  Dropbox use browser sign-in and renew access automatically. Refer to
  [Syncing saved writing](docs/features/001-syncing.md) for setup and conflict behavior.
- **External files:** The app opens `.md`, `.markdown`, `.txt`, and `.pdf` files. You can
  drag files into the app or give their paths to the desktop app. Packaged apps support
  file associations and `lunarscribe://open?path=...` links. Lunarscribe saves changes to
  the original text file. When another program, such as an AI agent, changes an open file,
  the editor reloads it. If you have unsaved edits, a message asks whether to keep your
  edits or load the file, and autosave waits until you choose.
- **Sidebar:** The sidebar lists saved notes and drawings in alphabetical order, grouped
  into folders that expand and collapse, followed by external files, which have an arrow
  before their names. Drag a file onto a folder to move it there, or use **Move to** in
  its menu. The app keeps the sidebar visibility and open folders between app starts. File
  actions are Rename, Copy path, Reveal in file manager, Delete for saved files, and
  Remove for external entries. **Force changes to remote** replaces a saved file's remote
  copy with the local copy, and **Force changes from remote** replaces the local copy with
  the remote one. Delete hides the file at once and offers Undo for 10 seconds, then moves
  it to the system trash. If the trash is not available, the message offers a permanent
  delete. Arrow keys, Home, and End move through the list; Right and Left open and close
  folders.
- **Section links:** Ctrl+click (⌘+click on macOS) a `#heading` link to jump to that
  heading. Back, from a mouse button or touchpad swipe, returns to where you were reading.
- **Search:** Find shows matching text in the active buffer. It has controls for case
  matching, whole-word matching, and the next and previous matches. The fff search finds
  saved files by name or text, and external files by name. Closer name matches come first,
  and among them the most recently opened files. Results show highlighted matches and line
  previews. When no file name matches, Enter searches inside the files.
- **Keybinds:** Settings → Keybinds lists every keybind. Select one and press new keys to
  change it, or reset it. Hold Ctrl (⌘ on macOS) to see a number beside the first nine
  files in the sidebar, and press Ctrl+1 to Ctrl+9 to open one.
- **PDF and DOCX export:** The sidebar has actions to export text files. For an open
  buffer, exports use the current edits. Exports use the selected theme and fonts. They
  keep formatted text, tables, code, and equations.
- **Appearance:** The default themes are a warm paper light theme and Catppuccin Mocha
  dark theme. Each theme can have a separate color theme. Import more from T3 Skins or VS
  Code themes on Open VSX, or from a theme file or `.vsix`. The interface, buffer writing,
  and code can use different fonts. Available fonts are Poppins, Roboto Mono, Pixelify
  Sans, and installed system fonts. Line spacing is Compact, Standard or Comfortable, and
  spell check can be turned off. The app keeps appearance settings between app starts.
- **Reading position:** Each saved and external file reopens where you last scrolled, also
  after a restart. Deleting a file, or removing an external file from the sidebar, forgets
  its position.
- **Storage:** Settings → Storage lists the settings and app state Lunarscribe keeps
  between app starts and how much space each part takes. Each part can be cleared on its
  own, or **Clear all** resets them together; clearing reloads the app, and saved files
  and sync sign-ins stay.
- **Offline use:** The app includes its fonts, KaTeX fonts, and Excalidraw fonts. These
  fonts support writing, equations, and drawings without a network connection.

## Install

Run this command to install or update Lunarscribe:

```sh
curl -fsSL https://lunarscribe.doctorthe113.com/install | bash
```

The installer downloads the latest release and checks its SHA-256 checksum. It requires
Bash, curl, and jq. Linux also requires `unzip` and `sha256sum`.

- **Linux x86_64:** The app installs to `~/.local/lunarscribe.app/`. Its desktop entry is
  `~/.local/share/applications/lunarscribe.desktop`. Select Lunarscribe in your
  application menu to start the app.
- **macOS Apple Silicon:** The app installs to `~/Applications/Lunarscribe.app`. Open this
  app to start it. The release uses an ad-hoc signature and has no Apple notarization.
  macOS can require approval in System Settings → Privacy & Security before the first
  start.

Repeat the command to update the app. On Linux, the installer replaces the application
folder. If you set `XDG_DATA_HOME`, the desktop entry uses that directory's
`applications/` folder.

To change the install location, export `LUNARSCRIBE_INSTALL_DIR` before the command. On
Linux, this path is the application folder. On macOS, this path is the parent of the
application folder. To install a specific version, export `LUNARSCRIBE_VERSION`, such as
`v0.0.13`.

You can also download the Linux ZIP or macOS DMG from
[GitHub Releases](https://github.com/anargia-pixels/lunarscribe/releases).

## Run from source

Use Linux x86_64 or an Apple Silicon Mac with Bun 1.5.0. The root `package.json` specifies
this Bun version. The app does not support Windows yet.

```sh
git clone https://github.com/anargia-pixels/lunarscribe.git
cd lunarscribe
bun install
env -u ELECTRON_RUN_AS_NODE bun run dev:desktop
```

The desktop development command installs the Electron runtime before it starts the app.
The `env -u ELECTRON_RUN_AS_NODE` command removes this environment variable for the app
process. If this variable is set, Electron can run as Node.js instead of the desktop app.

## Use Lunarscribe

1. Select the **+** button at the top of the sidebar, then **New note**. This creates a
   buffer for writing.
2. Type markdown shortcuts or use the toolbar to apply formats. For example, type `## `
   for a heading or `> ` for a quote.
3. Press `Ctrl+S` on Linux or `Cmd+S` on macOS to save the active buffer immediately. The
   app also automatically saves changes after two seconds without edits.
4. Select a saved entry in the sidebar to open it.

To create a drawing or a folder, select the **+** button, then **New drawing** or **New
folder**. The search bar beside it opens the file search.

To edit an external text file, drag it into the markdown editor. The file appears under
External files. The app saves edits to the original path.

To rename a file:

1. Open the file's action menu with a right-click or the ellipsis button.
2. Select Rename. For the open file, you can select its name in the title bar instead.
3. Enter the new name in the dialog. The dialog shows the final file name.
4. Confirm the new name.

To export a text file:

1. Open the file's action menu with a right-click or the ellipsis button.
2. Select Export as PDF or Export as DOCX.
3. Select the destination in the save dialog.
4. Save the export.

To change color themes and fonts, open Settings → Appearance. To change between the light
and dark themes, use the dark mode toggle at the bottom of the sidebar.

### Markdown extensions

Lunarscribe uses the syntax below for inline formats and math. Other markdown readers can
show different results for this syntax.

| Syntax                    | Format        |
| ------------------------- | ------------- |
| `**bold**`                | Bold          |
| `*italic*`                | Italic        |
| `__underline__`           | Underline     |
| `~~strike~~`              | Strikethrough |
| `^superscript^`           | Superscript   |
| `~subscript~`             | Subscript     |
| `$x^2$`                   | Inline math   |
| `$$x^2$$` on its own line | Math block    |

To insert a math block with multiple lines:

1. Type `$$` on a separate line.
2. Press Enter.
3. Enter the LaTeX source.

To insert a horizontal rule, type `---` on a separate line and press Enter.

### Keyboard shortcuts

| Action                | Linux        | macOS          |
| --------------------- | ------------ | -------------- |
| Save active buffer    | `Ctrl+S`     | `Cmd+S`        |
| Find in active buffer | `Ctrl+F`     | `Cmd+F`        |
| Search saved files    | `Ctrl+E`     | `Ctrl+E`       |
| Toggle outline        | `Ctrl+Alt+B` | `Cmd+Option+B` |
| Bold                  | `Ctrl+B`     | `Cmd+B`        |
| Italic                | `Ctrl+I`     | `Cmd+I`        |
| Underline             | `Ctrl+U`     | `Cmd+U`        |
| Undo                  | `Ctrl+Z`     | `Cmd+Z`        |
| Redo                  | `Ctrl+Y`     | `Cmd+Shift+Z`  |

In Find, press Enter to select the next match. Press Shift+Enter to select the previous
match. Press Escape to close Find.

In file search, use the arrow keys to select a result. Press Enter to open the selected
file. Select Content to search for text inside saved files.

File search shows a maximum of ten results from the Lunarscribe documents folder and your
external files. It finds external files by name only, marked with an arrow.

### Where writing is saved

Lunarscribe saves new markdown buffers as `.md` files and drawings as `.draw` files. These
files are in the `lunarscribe/` folder inside the system Documents folder. The usual path
is `~/Documents/lunarscribe/`.

For a new empty buffer, the save shortcut creates an empty file. An automatic save creates
the file after you add writing or drawing data.

External text files stay at their original paths. Remove saves pending edits and removes
the external entry from the sidebar. The file stays on disk. Delete removes a saved file
from the Lunarscribe documents folder once the 10 second Undo time ends.

Refer to [File saving, renaming, and removal](docs/001-file-saving.md) for save behavior
and file operation details.

## Development

The project uses Bun and Turborepo to manage its workspaces. It uses React, TypeScript,
Electron, Lexical, Tailwind CSS, and shadcn components.

| Location              | Purpose                                                      |
| --------------------- | ------------------------------------------------------------ |
| `apps/desktop`        | Electron desktop app, app state, themes, and file operations |
| `apps/web`            | TanStack Start generator boilerplate                         |
| `packages/components` | Shared UI, markdown editor, and drawing editor               |
| `packages/utils`      | Shared libs and bundled fonts                                |
| `tools/oxlint`        | Custom lint rules                                            |

Run the repository checks from the project root:

```sh
bun run format
bun run lint
bun run check-types
```

To build release packages, run the command for the target operating system:

```sh
bun run package:linux
bun run package:macos:arm64
```

Run the macOS command on an Apple Silicon Mac. Packages are in `apps/desktop/dist/`. A
version tag, such as `v0.0.13`, starts the GitHub Actions release workflow. The workflow
builds both packages and publishes them with their checksums. To build an existing release
again, run the Release workflow manually and enter its tag. The workflow replaces that
release's packages. A push to `main` does not start a release.

The root `package.json` catalog specifies dependency versions. Workspaces use `catalog:`
references. Refer to [AGENTS.md](AGENTS.md) for repository conventions. Refer to
[GLOSSARY.md](GLOSSARY.md) for product and codebase terms.

## License

Lunarscribe is licensed under the [GNU Affero General Public License v3.0](LICENSE) or
later. You may use, change, and redistribute it for any purpose, including commercial
ones. If you run a modified version as a network service, you must offer its complete
source code to the people who use it. Lunarscribe comes with no warranty of any kind.
