<!-- prettier-ignore-start -->
# Lunarscribe glossary

Lunarscribe is a desktop markdown writing app. This glossary covers writing in
the editor, the app's interface, and the words used for the codebase.

## Language

### Product

**Lunarscribe**:
The product and the name of the Electron desktop app.
_Avoid_: desktop (as the app's name), the editor app

**Desktop app**:
The Electron build of Lunarscribe in `apps/desktop`, where writing happens.
_Avoid_: client, native app

**Web app**:
The TanStack Start app in `apps/web`, served at lunarscribe.doctorthe113.com: the
landing and legal pages, and the browser editor at `/app`.
_Avoid_: website, frontend

**Mobile app**:
The Expo React Native app in `apps/mobile`.
_Avoid_: native app, phone app

**OTA update**:
A signed set of JS bundle and asset files for one runtime. The mobile app downloads it
on launch and uses it on the next cold start.
_Avoid_: hot update, patch, live update

**Runtime**:
The native code contract of an APK: a fingerprint of its native dependencies and
configuration. An OTA update applies only to an APK with the same runtime.
_Avoid_: native version, binary version

**Update server**:
The Cloudflare Worker in `apps/update-server`, at updates.lunarscribe.doctorthe113.com.
It tells the mobile app which OTA update to use and serves its files from R2.
_Avoid_: OTA backend, CDN

### Storage

Use these exact names in code, UI copy, docs, and conversation. The
_Strictly avoid_ lists prohibit aliases for the corresponding concept.
Keep Electron API identifiers in their exact form when referring to an API.

**App data folder**:
The shared per-user folder returned by `app.getPath("appData")`.
On Linux, it is `$XDG_CONFIG_HOME` when set, or `~/.config/` otherwise.
On macOS, it is `~/Library/Application Support/`. Here, `~` means the
current user's home directory. By default, Electron appends the app's
name to this base to create the user data folder.
_Strictly avoid_: user data folder, application folder, application data base folder,
binary folder, app path, install folder (as names for this base folder)

**User data folder**:
The folder for Lunarscribe's settings, persistent app state, sync state,
and saved user credentials. Credentials include OAuth access and refresh
tokens. Store credentials as JSON with owner-only file permissions. Code must
get this folder with `app.getPath("userData")`. Build paths to files and
subfolders from this returned path. Do not hardcode the folder or construct it
from a home directory, environment variable, or application name. Its default path is
`<app data folder>/<app-name>/`, where `<app-name>` is
Electron's application name. App updates preserve this folder. Saved
markdown and drawings use `lunarscribe/` inside the system Documents folder.
_Strictly avoid_: app data folder, application folder, application data base folder, `appData`,
binary folder, app path, install folder, Documents folder, app folder
(as names for Lunarscribe's user data folder). Hardcoded paths and manual
construction of the user data folder path are prohibited.

**Application folder**:
The folder for the installed Lunarscribe executable and all libraries,
resources, and supporting files required to run it. The installer stores
its filesystem path in `APPLICATION_FOLDER`. The default is `~/.local/lunarscribe.app/` on
Linux and `~/Applications/Lunarscribe.app/` on macOS. On Linux,
`LUNARSCRIBE_INSTALL_DIR` sets the application folder. On macOS, it sets the parent
folder, and the installer appends `Lunarscribe.app`. The Linux executable
is at `<application folder>/lunarscribe`. The installer replaces the application
folder during an app update. Settings and saved credentials belong in the user
data folder. Electron's `app.getAppPath()` returns the
loaded application code location and is a separate API.
_Strictly avoid_: app folder, binary folder, app path, install folder, app data folder,
user data folder, application data base folder, application data folder,
app data path, user data path, executable path, `appData`, `userData`,
Documents folder, `app.getPath("appData")`, `app.getPath("userData")`,
`app.getAppPath()` (as names for the installed application folder)

### Writing

**Buffer**:
One open piece of writing: a title and its markdown, held in memory by the
desktop app. A buffer is never written to disk.
_Avoid_: file, document, note, tab

**Active buffer**:
The buffer currently loaded into the markdown editor.
_Avoid_: current file, open document

**Buffer title**:
The name of a buffer, edited in the header input.
_Avoid_: file name, document name

**Markdown**:
The text form of a buffer and its source of truth; the editor loads it and
writes it back on every change.
_Avoid_: content, body, source

**Frontmatter**:
The block of YAML metadata at the top of a buffer's markdown, between `---`
fences. The markdown editor loads only the body, and the frontmatter panel
edits the block as one row per key and value pair.
_Avoid_: metadata, header, yaml header, properties

**Markdown editor**:
The WYSIWYG Lexical editor that renders markdown as rich text while you type.
_Avoid_: text editor, rich text editor, textarea

**Frontmatter panel**:
The section above the markdown editor that lists and edits the active buffer's
frontmatter. Its add button is on every buffer and writes nothing until a row
is named.
_Avoid_: properties panel, frontmatter editor, metadata panel

**Markdown shortcut**:
Markdown syntax typed at the start of a block or around text (`## `, `> `,
`**bold**`) that the editor converts to formatting on the spot.
_Avoid_: autoformat, markdown syntax

**Image embed**:
An image block in the markdown editor, written `![[photo.png]]` or `![alt](photo.png)`
on its own line, as in Obsidian. A local image file sits next to the markdown file that
embeds it; a dropped or pasted image is copied there.
_Avoid_: attachment, inline image, picture

**Image viewer**:
The read-only view that shows a saved image in place of the markdown editor when it is
selected in the sidebar.
_Avoid_: image preview, lightbox, image editor

**PDF viewer**:
The read-only view that shows a PDF in place of the markdown editor, with zoom, a page
number, find, selectable text and links. It reopens a PDF at its reading position. The
outline sidebar lists the PDF's table of contents. Import PDF copies a PDF into the saved
files. A PDF that is dropped on the desktop app, or opened from the system, opens in place
as an external file; the mobile app copies it in. PDFs are not synced.
_Avoid_: PDF reader, PDF preview, PDF editor

**Page layout**:
The PDF viewer setting for how pages are placed. _Scrolling_ puts every page in one
column. _Single page_ shows one page at a time. _Two pages_ shows facing pages like an
open book. The last two turn pages with a page curl.
_Avoid_: view mode, reading mode, book mode

**Page curl**:
The 3D animation of a page that turns.
_Avoid_: flip animation, page flip

**Page color**:
The PDF viewer setting for paper and ink. _Original_ shows the PDF as made. _Sepia_
shows warm cream paper. _Dark_ shows pages light on dark by inverting their colors. It is
separate from the app's theme and applies to every PDF.
_Avoid_: dark mode, night mode, warm mode, invert mode

**Reading position**:
The spot of a PDF the reader last saw, remembered on each device.
_Avoid_: bookmark, last page

**Inline format**:
A style applied to a run of text: bold, italic, strikethrough, or inline code.
_Avoid_: text style, mark

**Block type**:
The kind of a whole block: paragraph, heading, quote, alert quote, code block,
bulleted list, or numbered list.
_Avoid_: block format, paragraph style

**Alert quote**:
A quote that flags a note, a warning or a caution (for destructive or
irreversible actions), written as GitHub's alerts: `> [!NOTE]`, `> [!WARNING]`
or `> [!CAUTION]` on the quote's first line. It shows its own icon and colors.
_Avoid_: callout, admonition, destructive quote

### Interface

**Header**:
The bar across the top of the sidebar inset holding the sidebar trigger, the
buffer title input, and the theme toggle.
_Avoid_: titlebar, navbar, top bar

**Toolbar**:
The row of formatting controls below the header: view only and history, inline
formats, and block types. View only and history never fold or scroll away. The
Appearances pane can hide it, since the editor context menu holds the same actions.
_Avoid_: titlebar, header buttons, menu bar

**View only**:
The editor mode that blocks every edit to the open buffer, so a document can be read
or scrolled on a touch screen without accidental changes. It turns on and off from
the toolbar or the editor context menu, and resets when the buffer opens again.
_Avoid_: read mode, read-only mode, lock, preview

**Editor context menu**:
The menu a right click on the markdown editor opens, modeled on Obsidian's: link
actions, then Format, Paragraph, Insert, and (inside a table) Table submenus,
then view only, history, and clipboard actions.
_Avoid_: right-click menu, popup menu, editor menu

**Mobile view**:
The layout for narrow screens, below the mobile breakpoint of 768px (Tailwind's
`md`, or `@3xl` in container queries). Below the compact breakpoint of 672px
(`@2xl`) it folds further. These are the only two breakpoints, all Tailwind
defaults. Below 768px the sidebar becomes a sheet and the toolbar folds its
insertions into a menu; below 672px it folds its inline formats too.
_Avoid_: phone layout, small screen, responsive mode

**Sidebar**:
The collapsible panel on the left of the window, currently empty.
_Avoid_: drawer, nav, side panel

**Outline sidebar**:
The collapsible panel on the right of the window listing the active buffer's
headings, or the shown PDF's table of contents, as a branched menu: sub-headings branch off a line under their heading,
the lines to the caret's section are highlighted, a chevron folds a heading's
branch, and headings are colored like the editor's. Clicking a heading moves the
caret to it, or scrolls the PDF to that spot. It shows only for markdown
buffers and PDFs, and Ctrl+Alt+B (⌘+Alt+B on macOS), its rail, or the outline trigger on
the right of the header opens and collapses it. The mobile app shows the same list
in a sheet from the left, opened from its editor header.
_Avoid_: outline panel, table of contents, TOC, right sidebar

**Sidebar inset**:
The main area beside the sidebar; it holds the header, toolbar, and markdown
editor.
_Avoid_: main content, body, page area

**Sidebar trigger**:
The header button that opens and collapses the sidebar.
_Avoid_: hamburger, menu button

**Separator**:
The shadcn `Separator` component, a thin divider placed between controls.
A separator is distinct from the sidebar border.
_Avoid_: divider, border, rule

**Sidebar border**:
The edge line where the sidebar meets the sidebar inset.
_Avoid_: separator, divider

**Settings window**:
The dialog that holds Lunarscribe's settings, filling 80% of the app window.
It pairs the settings sidebar with the open section, under a bar naming that
section. Each section lists its settings in titled groups of rows: a setting's
name and what it does on the left, its control on the right.
Also: settings dialog.
_Avoid_: preferences, settings modal, options

**Settings sidebar**:
The panel on the left of the settings window listing its sections in labelled
groups, with About at the bottom. It never collapses.
_Avoid_: settings menu, settings nav, preferences sidebar

**Keybind**:
A key combination that runs an app action, such as Ctrl+S (⌘+S on macOS) to save.
The Keybinds section of the settings window lists every keybind of the desktop app,
records new keys for one, and resets it to its default.
_Avoid_: key binding, hotkey (except in TanStack Hotkeys API names)

**Quick file switch**:
Holding Ctrl (⌘ on macOS) numbers the first nine files the sidebar shows, top to bottom,
leaving out files in collapsed folders. Ctrl+1 to Ctrl+9 opens that file. Its nine
keybinds share one modifier, which the Keybinds section sets as "Open file by number".
_Avoid_: file jump, tab switch

**Theme**:
The color scheme: light (a warm paper palette) or dark (Catppuccin Mocha).
_Avoid_: mode, skin, color mode

**Color theme**:
A named set of colors applied on top of a theme, so the same theme can look
like Modern Minimal or Catppuccin. The settings window picks one per theme
under Appearances; "Reset to defaults" clears both, leaving the colors in
`globals.css`. The colors tweakcn ships are the catalog.
_Avoid_: mode, dark mode, skin, color mode, theme preset, palette

**Imported color theme**:
A color theme the user adds under Appearances from T3 Skins, from a VS Code theme
extension on Open VSX, or from a theme file. It is converted into the same colors as
the built-in catalog when it is imported, may cover only the light or the dark theme,
and a T3 skin's may bring its own styles, such as a background behind the editor.
_Avoid_: skin (except as T3 Skins' own name for its files), custom theme, user theme

**Dark mode toggle**:
The sidebar footer button that flips between light and dark themes in one click. It is
the only way the theme changes in Lunarscribe. It never changes the color
theme.
_Avoid_: mode toggle, theme toggle, dark switch, theme dropdown, theme picker

### Codebase

**Shadcn component**:
A generated shadcn (Base UI) primitive in `packages/components/src/components/ui`.
_Avoid_: UI kit, primitive, native element

**Shared component**:
A hand-written, non-shadcn component in `packages/components` used by more
than one app; it takes props and callbacks and holds no app state.
_Avoid_: common component, widget

**Shared lib**:
A framework-free helper in `packages/utils`, such as `cn`, `tryCatch`, or the
self-hosted fonts.
_Avoid_: helper package, lib, common

**Catalog**:
The dependency version list in the root `package.json`; workspaces reference
it with `catalog:`.
_Avoid_: version map, shared versions

<!-- prettier-ignore-end -->
