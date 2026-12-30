import { FolderNameDialog } from "@lunarscribe/components/file-dialog/folder-name-dialog";
import { RenameFileDialog } from "@lunarscribe/components/file-dialog/rename-file-dialog";
import { deleteWithUndo } from "@lunarscribe/components/lib/delete-with-undo";
import { runFileAction } from "@lunarscribe/components/lib/file-feedback";
import { FileSearchDialog } from "@lunarscribe/components/search/file-search-dialog";
import { SettingsDialog } from "@lunarscribe/components/settings-dialog/settings-dialog";
import { AppSidebarFooter } from "@lunarscribe/components/sidebar/app-sidebar-footer";
import { AppSidebarHeader } from "@lunarscribe/components/sidebar/app-sidebar-header";
import { SidebarFileItem } from "@lunarscribe/components/sidebar/sidebar-file-item";
import type {
  FileMenuState,
  FileMoveTarget,
} from "@lunarscribe/components/sidebar/sidebar-file-item";
import { SidebarFileList } from "@lunarscribe/components/sidebar/sidebar-file-list";
import {
  SidebarFolderTree,
  SidebarSavedFilesDropZone,
} from "@lunarscribe/components/sidebar/sidebar-folder-tree";
import { SidebarResizeRail } from "@lunarscribe/components/sidebar/sidebar-resize-rail";
import { Input } from "@lunarscribe/components/ui/input";
import {
  Sidebar,
  SidebarContent,
  SidebarMenu,
  useSidebar,
} from "@lunarscribe/components/ui/sidebar";
import { toast } from "@lunarscribe/components/ui/toast";
import {
  BUFFER_EXTENSIONS,
  getFileExtension,
  isTextFile,
  isViewedFileName,
  stemOf,
  toBufferTitle,
  toFileStem,
} from "@lunarscribe/utils/file-kinds";
import {
  isPendingDelete,
  onPendingDeletesChanged,
  pendingDeletes,
  withoutPendingDeletes,
} from "@lunarscribe/utils/pending-deletes";
import { formatTimeAgo } from "@lunarscribe/utils/relative-time";
import {
  allFolders,
  baseNameOf,
  buildSavedTree,
  folderOf,
  joinSavedPath,
} from "@lunarscribe/utils/saved-paths";
import type {
  SavedEntries,
  SavedTreeNode,
} from "@lunarscribe/utils/saved-paths";
import {
  formatForDisplay,
  useAppHotkeys,
  useHotkey,
  useHotkeyHints,
  useHotkeys,
} from "@tanstack/react-hotkeys";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { AboutPane } from "@/components/settings-dialog/about-pane";
import { AppearancePane } from "@/components/settings-dialog/appearance-pane";
import { KeybindsPane } from "@/components/settings-dialog/keybinds-pane";
import { StoragePane } from "@/components/settings-dialog/storage-pane";
import { SyncingPane } from "@/components/settings-dialog/syncing-pane";
import { useTheme } from "@/components/theme-provider";
import { useUpdate } from "@/components/use-update";
import type { FileTarget } from "@/lib/editor-files";
import { fileKey } from "@/lib/editor-files";
import { exportDocx } from "@/lib/export-docx";
import { exportPdf } from "@/lib/export-pdf";
import { QUICK_SWITCH_IDS, toKeybind, YIELD_TO_DRAWING } from "@/lib/keybinds";
import { useActiveBuffer, useBufferStore } from "@/stores/buffer-store";
import { useFileAccessStore } from "@/stores/file-access-store";
import { useSidebarStore } from "@/stores/sidebar-store";
import { useSyncStore } from "@/stores/sync-store";

type FileDialogState =
  | { kind: "rename"; target: FileTarget }
  | { kind: "new-folder"; parent: string }
  | { kind: "rename-folder"; path: string };

/**
 * The saved name a rename of `name` to `title` asks for. Notes and drawings take a
 * snake_case title; images and PDFs keep the title as typed. The extension stays the same.
 */
function renamedFileName(name: string, title: string) {
  const extension = isViewedFileName(name)
    ? name.slice(name.lastIndexOf("."))
    : (getFileExtension(name) ?? name.slice(name.lastIndexOf(".")));

  const stem = toFileStem(
    isViewedFileName(name) ? title : toBufferTitle(title),
  );

  return joinSavedPath(folderOf(name), `${stem}${extension}`);
}

/** Saved files in sidebar order, leaving out those inside collapsed folders. */
function visibleSavedFiles(
  nodes: SavedTreeNode[],
  openFolders: ReadonlySet<string>,
): string[] {
  return nodes.flatMap((node) => {
    if (node.kind === "file") {
      return [node.path];
    }

    return openFolders.has(node.path)
      ? visibleSavedFiles(node.children, openFolders)
      : [];
  });
}

/** The sidebar: saved files, nested in their folders, followed by tracked external files. */
export function AppSidebar() {
  const [entries, setEntries] = useState<SavedEntries>({
    files: [],
    folders: [],
  });

  const [dialog, setDialog] = useState<FileDialogState | null>(null);
  const [menu, setMenu] = useState<FileMenuState | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [isForcingSync, setIsForcingSync] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now);
  const accessedAt = useFileAccessStore((state) => state.accessedAt);

  const hasSync = useSyncStore((state) => state.provider !== null);

  const canForceSync = useSyncStore(
    (state) =>
      state.provider !== null && !state.isBusy && !state.isSignInRequired,
  );

  const openFile = useBufferStore((state) => state.openFile);
  const createBuffer = useBufferStore((state) => state.createBuffer);
  const deleteFile = useBufferStore((state) => state.deleteFile);
  const renameFile = useBufferStore((state) => state.renameFile);
  const renameBuffer = useBufferStore((state) => state.renameBuffer);
  const moveFile = useBufferStore((state) => state.moveFile);
  const renameFolder = useBufferStore((state) => state.renameFolder);
  const deleteFolder = useBufferStore((state) => state.deleteFolder);
  const leaveDeleted = useBufferStore((state) => state.leaveDeleted);
  const forceSyncFile = useBufferStore((state) => state.forceSyncFile);
  const forcePullFile = useBufferStore((state) => state.forcePullFile);

  const removeExternalFile = useBufferStore(
    (state) => state.removeExternalFile,
  );

  const openFolders = useSidebarStore((state) => state.openFolders);
  const setFolderOpen = useSidebarStore((state) => state.setFolderOpen);
  const collapseFolders = useSidebarStore((state) => state.collapseFolders);
  const sidebarWidth = useSidebarStore((state) => state.width);

  const isRenamingActive = useSidebarStore((state) => state.isRenamingActive);
  const setRenamingActive = useSidebarStore((state) => state.setRenamingActive);
  const setSidebarWidth = useSidebarStore((state) => state.setWidth);
  const { toggleTheme } = useTheme();
  const { toggleSidebar } = useSidebar();
  const update = useUpdate();
  const appHotkeys = useAppHotkeys();
  const shownHints = useHotkeyHints();

  const activeBuffer = useActiveBuffer();
  const viewedFile = useBufferStore((state) => state.viewedFile);
  const externalFiles = useBufferStore((state) => state.externalFiles);

  const openExternalFiles = useBufferStore((state) => state.openExternalFiles);

  const { files } = entries;

  const deleting = useSyncExternalStore(
    onPendingDeletesChanged,
    pendingDeletes,
    pendingDeletes,
  );

  // What the sidebar shows; files waiting to be deleted still hold their names.
  const shownEntries = withoutPendingDeletes(entries, deleting);

  // Alphabetical, so files stay put as they are opened.
  const savedTree = buildSavedTree(shownEntries, (first, second) =>
    first.localeCompare(second),
  );

  const externalTargets: FileTarget[] = externalFiles
    .map((file): FileTarget => ({
      kind: "external",
      path: file.path,
      name: file.name,
    }))
    .sort((first, second) => first.name.localeCompare(second.name));

  // The file the title bar names; null while the active buffer has no file yet.
  const activeTarget: FileTarget | null =
    viewedFile !== null
      ? (externalTargets.find(
          (target) => target.kind === "external" && target.path === viewedFile,
        ) ?? { kind: "saved", name: viewedFile })
      : activeBuffer?.externalPath
        ? (externalTargets.find(
            (target) =>
              target.kind === "external" &&
              target.path === activeBuffer.externalPath,
          ) ?? null)
        : activeBuffer?.fileName
          ? { kind: "saved", name: activeBuffer.fileName }
          : null;

  const folderTargets: FileMoveTarget[] = [
    { folder: "", label: "Lunarscribe" },
    ...allFolders(shownEntries).map((folder) => ({ folder, label: folder })),
  ];

  // Keeps the time since each file was accessed current.
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);

    return () => clearInterval(timer);
  }, []);

  // The quick file switch numbers the files a user can see, top to bottom.
  const visibleTargets: FileTarget[] = [
    ...visibleSavedFiles(savedTree, new Set(openFolders)).map(
      (name): FileTarget => ({ kind: "saved", name }),
    ),
    ...externalTargets,
  ];

  const quickSwitches = QUICK_SWITCH_IDS.flatMap((id, index) => {
    const target = visibleTargets[index];

    return target ? [{ id, target }] : [];
  });

  const quickSwitchIds = new Map(
    quickSwitches.map(({ id, target }) => [fileKey(target), id]),
  );

  const shownHintIds = new Set(
    shownHints.map((hint) => hint.options.appHotkeyId),
  );

  useHotkey(appHotkeys["file.search"], () => setIsSearchOpen(true));
  useHotkey(appHotkeys["view.sidebar"], toggleSidebar);
  useHotkey(
    appHotkeys["view.theme"],
    () => toggleTheme({ x: window.innerWidth / 2, y: window.innerHeight / 2 }),
    YIELD_TO_DRAWING,
  );
  useHotkeys(
    quickSwitches.map(({ id, target }) => ({
      hotkey: appHotkeys[id],
      callback: () => void openTarget(target),
    })),
  );

  useEffect(() => {
    void runFileAction(
      async () => {
        setEntries(await window.lunarscribe.listFiles());
      },
      "Unable to list files",
      "The saved file list could not be loaded.",
    );

    return window.lunarscribe.onFilesChanged(setEntries);
  }, []);

  function openTarget(target: FileTarget) {
    return runFileAction(
      () =>
        target.kind === "saved"
          ? openFile(target.name)
          : openExternalFiles([target.path]),
      "Unable to open file",
      "The file could not be opened.",
    );
  }

  function copyPath(target: FileTarget) {
    return runFileAction(
      async () => {
        const path =
          target.kind === "external"
            ? target.path
            : await window.lunarscribe.getFilePath(target.name);

        await navigator.clipboard.writeText(path);
        toast.add({
          type: "success",
          title: "Path copied",
          description: <code>{path}</code>,
        });
      },
      "Unable to copy path",
      "The path could not be copied.",
    );
  }

  function revealTarget(target: FileTarget) {
    return runFileAction(
      async () => {
        const path =
          target.kind === "external"
            ? target.path
            : await window.lunarscribe.getFilePath(target.name);

        await window.lunarscribe.showInFolder(path);
      },
      "Unable to reveal file",
      "The file manager could not be opened.",
    );
  }

  /** Removes the file or folder at `path`, then lists again so it never flashes back. */
  async function commitDelete(remove: () => Promise<void>) {
    await remove();
    setEntries(await window.lunarscribe.listFiles());
  }

  function deleteTarget(target: FileTarget) {
    if (target.kind === "saved") {
      const { name } = target;

      deleteWithUndo({
        path: name,
        onUndo: leaveDeleted(name),
        remove: () => commitDelete(() => deleteFile(name)),
        removePermanently: () => commitDelete(() => deleteFile(name, true)),
      });

      return;
    }

    void runFileAction(
      () => removeExternalFile(target),
      "External file was not removed",
      "Changes could not be saved.",
    );
  }

  function deleteSavedFolder(path: string) {
    deleteWithUndo({
      path,
      onUndo: leaveDeleted(path),
      remove: () => commitDelete(() => deleteFolder(path)),
      removePermanently: () => commitDelete(() => deleteFolder(path, true)),
    });
  }

  async function exportTarget(target: FileTarget, format: "PDF" | "DOCX") {
    setIsExporting(true);

    try {
      await runFileAction(
        async () => {
          const path = await (format === "PDF"
            ? exportPdf(target)
            : exportDocx(target));

          if (path) {
            toast.add({
              type: "success",
              title: `${format} exported`,
              description: <code>{path}</code>,
            });
          }
        },
        `Unable to export ${format}`,
        `The ${format} could not be saved.`,
      );
    } finally {
      setIsExporting(false);
    }
  }

  /** Overwrites the remote copy with the local one, or the local copy with the remote one. */
  async function forceSyncTarget(
    target: FileTarget,
    direction: "push" | "pull",
  ) {
    if (target.kind !== "saved" || isForcingSync) {
      return;
    }

    setIsForcingSync(true);

    try {
      await runFileAction(
        async () => {
          if (direction === "push") {
            await forceSyncFile(target.name);
          } else {
            await forcePullFile(target.name);
          }

          toast.add({
            type: "success",
            title:
              direction === "push"
                ? "Remote copy replaced"
                : "Local copy replaced",
            description: <code>{target.name}</code>,
          });
        },
        direction === "push"
          ? "Unable to force changes to remote"
          : "Unable to force changes from remote",
        direction === "push"
          ? "The remote copy could not be replaced."
          : "The local copy could not be replaced.",
      );
    } finally {
      setIsForcingSync(false);
    }
  }

  function moveTarget(name: string, folder: string) {
    void runFileAction(
      async () => {
        await moveFile(name, folder);

        if (folder) {
          setFolderOpen(folder, true);
        }
      },
      "Unable to move file",
      "The file could not be moved.",
    );
  }

  /** Copies PDFs picked in the file dialog into the documents folder and opens one. */
  function importPdfs(files: FileList) {
    const paths = Array.from(files, (file) =>
      window.lunarscribe.getPathForFile(file),
    );

    return runFileAction(
      async () => {
        const [first] = await window.lunarscribe.importPdfs(paths);

        if (first) {
          await openFile(first);
        }
      },
      "Unable to import PDF",
      "The PDF could not be copied.",
    );
  }

  /** Starts a buffer that saves into `folder`, opening the folder so it shows there. */
  function createIn(kind: "markdown" | "drawing", folder: string) {
    createBuffer(kind, files, folder);

    if (folder) {
      setFolderOpen(folder, true);
    }
  }

  async function createFolder(parent: string, name: string) {
    await window.lunarscribe.createFolder(parent, name);

    if (parent) {
      setFolderOpen(parent, true);
    }
  }

  async function renameFolderTo(path: string, name: string) {
    const renamed = await renameFolder(path, name);

    if (renamed !== path && openFolders.includes(path)) {
      setFolderOpen(path, false);
      setFolderOpen(renamed, true);
    }
  }

  /** The file name a rename saves as, and whether another saved file has it. */
  function checkRename(target: FileTarget, title: string) {
    if (target.kind !== "saved") {
      return null;
    }

    const fileName = renamedFileName(target.name, title);

    // Main keeps a name only when it is exactly the old one. macOS file names ignore
    // case, so there a case-only change, or a folder of that name, takes it too.
    const isSame = (first: string, second: string) =>
      window.lunarscribe.platform === "darwin"
        ? first.toLowerCase() === second.toLowerCase()
        : first === second;

    const isTaken =
      fileName !== target.name &&
      [...files, ...entries.folders].some((name) => isSame(name, fileName));

    return { fileName: baseNameOf(fileName), isTaken };
  }

  function renderFileItem(target: FileTarget) {
    const key = fileKey(target);
    const accessedMs = accessedAt[key];
    const quickSwitchId = quickSwitchIds.get(key);

    // Replaces the access time while the user holds the keybind's modifier.
    const quickSwitchHotkey =
      quickSwitchId === undefined ? null : appHotkeys[quickSwitchId];

    const shortcut =
      quickSwitchHotkey?.hotkey && shownHintIds.has(quickSwitchHotkey.id)
        ? formatForDisplay(quickSwitchHotkey.hotkey)
        : undefined;

    // An image or PDF in the viewer replaces the active buffer on screen.
    const isActive =
      viewedFile !== null
        ? (target.kind === "saved" ? target.name : target.path) === viewedFile
        : target.kind === "saved"
          ? target.name === activeBuffer?.fileName
          : target.path === activeBuffer?.externalPath;

    // Force sync replaces text through open buffers, so images sync with Sync now.
    // PDFs are not synced.
    // Without a sync provider, the menu leaves the force sync items out.
    const canSyncAlone =
      hasSync && target.kind === "saved" && !isViewedFileName(target.name);

    return (
      <SidebarFileItem
        key={key}
        name={target.name}
        label={baseNameOf(target.name)}
        title={target.kind === "external" ? target.path : target.name}
        accessedLabel={
          accessedMs === undefined
            ? undefined
            : formatTimeAgo(accessedMs, nowMs)
        }
        shortcut={shortcut}
        isExternal={target.kind === "external"}
        dragPath={target.kind === "saved" ? target.name : undefined}
        canExport={isTextFile(target.name)}
        isActive={isActive}
        menu={menu?.key === key ? menu : null}
        onMenuChange={(open, anchor) => changeMenu(key, open, anchor)}
        onOpen={() => void openTarget(target)}
        onRename={() => setDialog({ kind: "rename", target })}
        onCopyPath={() => void copyPath(target)}
        onReveal={() => void revealTarget(target)}
        moveTargets={
          target.kind === "saved"
            ? folderTargets.filter(
                ({ folder }) => folder !== folderOf(target.name),
              )
            : undefined
        }
        onMove={
          target.kind === "saved"
            ? (folder) => moveTarget(target.name, folder)
            : undefined
        }
        onExportPdf={() => void exportTarget(target, "PDF")}
        onExportDocx={() => void exportTarget(target, "DOCX")}
        isExporting={isExporting}
        canForceSync={canForceSync && !isForcingSync}
        onForceSync={
          canSyncAlone ? () => void forceSyncTarget(target, "push") : undefined
        }
        onForcePull={
          canSyncAlone ? () => void forceSyncTarget(target, "pull") : undefined
        }
        onDelete={() => deleteTarget(target)}
      />
    );
  }

  function changeMenu(key: string, open: boolean, anchor: HTMLElement | null) {
    setMenu((current) => {
      if (open) {
        return { key, anchor };
      }

      return current?.key === key ? null : current;
    });
  }

  const emptyMessage =
    savedTree.length === 0 && externalTargets.length === 0
      ? "No saved files yet. Start a note, drawing or folder above."
      : null;

  return (
    <>
      {/* Outside the sidebar, so the picked files arrive even if its sheet closes. */}
      <Input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        aria-label="Import PDF"
        onChange={(event) => {
          const { files } = event.currentTarget;

          if (files?.length) {
            void importPdfs(files);
          }

          // So picking the same file again still reports a change.
          event.currentTarget.value = "";
        }}
      />
      <Sidebar side="left">
        <AppSidebarHeader
          version={__APP_VERSION__}
          onNewNote={() => createIn("markdown", "")}
          onNewDrawing={() => createIn("drawing", "")}
          onNewFolder={() => setDialog({ kind: "new-folder", parent: "" })}
          onCollapseFolders={collapseFolders}
          onSearch={() => setIsSearchOpen(true)}
          onImportPdf={() => pdfInputRef.current?.click()}
          keybinds={{
            search: toKeybind(appHotkeys["file.search"].hotkey),
          }}
        />
        <SidebarContent className="overflow-hidden">
          <SidebarFileList emptyMessage={emptyMessage}>
            <SidebarSavedFilesDropZone onMoveFile={moveTarget}>
              <SidebarMenu>
                <SidebarFolderTree
                  nodes={savedTree}
                  openFolders={new Set(openFolders)}
                  onFolderOpenChange={setFolderOpen}
                  menu={menu}
                  onMenuChange={changeMenu}
                  onMoveFile={moveTarget}
                  actions={{
                    onNewNote: (folder) => createIn("markdown", folder),
                    onNewDrawing: (folder) => createIn("drawing", folder),
                    onNewFolder: (parent) =>
                      setDialog({ kind: "new-folder", parent }),
                    onRename: (path) =>
                      setDialog({ kind: "rename-folder", path }),
                    onDelete: deleteSavedFolder,
                  }}
                  renderFile={(file) =>
                    renderFileItem({ kind: "saved", name: file.path })
                  }
                />
                {externalTargets.map(renderFileItem)}
              </SidebarMenu>
            </SidebarSavedFilesDropZone>
          </SidebarFileList>
        </SidebarContent>
        <AppSidebarFooter
          modKeyLabel={window.lunarscribe.platform === "darwin" ? "⌘" : "Ctrl"}
          renderSettings={(trigger) => (
            <SettingsDialog
              appearancePane={<AppearancePane />}
              keybindsPane={<KeybindsPane />}
              syncingPane={<SyncingPane />}
              storagePane={<StoragePane />}
              aboutPane={<AboutPane />}
            >
              {trigger}
            </SettingsDialog>
          )}
          onToggleTheme={toggleTheme}
          update={update}
          keybinds={{ theme: toKeybind(appHotkeys["view.theme"].hotkey) }}
        />
        <SidebarResizeRail
          width={sidebarWidth}
          onWidthChange={setSidebarWidth}
        />
      </Sidebar>
      {/* Outside <Sidebar>, whose narrow-window sheet unmounts its children while closed. */}
      {dialog?.kind === "rename" && (
        <RenameFileDialog
          key={fileKey(dialog.target)}
          name={dialog.target.name}
          initialTitle={stemOf(dialog.target.name)}
          onClose={() => setDialog(null)}
          onRename={(title) => renameFile(dialog.target, title)}
          check={(title) => checkRename(dialog.target, title)}
        />
      )}
      {isRenamingActive &&
        (activeTarget ? (
          <RenameFileDialog
            key={fileKey(activeTarget)}
            name={baseNameOf(activeTarget.name)}
            initialTitle={stemOf(activeTarget.name)}
            onClose={() => setRenamingActive(false)}
            onRename={(title) => renameFile(activeTarget, title)}
            check={(title) => checkRename(activeTarget, title)}
          />
        ) : (
          activeBuffer && (
            <RenameFileDialog
              key={activeBuffer.id}
              name={`${activeBuffer.title}${BUFFER_EXTENSIONS[activeBuffer.kind]}`}
              initialTitle={activeBuffer.title}
              onClose={() => setRenamingActive(false)}
              onRename={async (title) => renameBuffer(activeBuffer.id, title)}
            />
          )
        ))}
      {dialog?.kind === "new-folder" && (
        <FolderNameDialog
          key={`new:${dialog.parent}`}
          title="New folder"
          description={
            dialog.parent
              ? `Create a folder inside “${baseNameOf(dialog.parent)}”.`
              : "Create a folder in lunarscribe."
          }
          confirmLabel="Create"
          onClose={() => setDialog(null)}
          onConfirm={(name) => createFolder(dialog.parent, name)}
        />
      )}
      {dialog?.kind === "rename-folder" && (
        <FolderNameDialog
          key={`rename:${dialog.path}`}
          title="Rename folder"
          description={`Choose a new name for “${baseNameOf(dialog.path)}”.`}
          confirmLabel="Rename"
          initialName={baseNameOf(dialog.path)}
          onClose={() => setDialog(null)}
          onConfirm={(name) => renameFolderTo(dialog.path, name)}
        />
      )}
      <FileSearchDialog
        open={isSearchOpen}
        onOpenChange={setIsSearchOpen}
        searchFiles={async (query, isContentSearch) =>
          (await window.lunarscribe.searchFiles(query, isContentSearch)).filter(
            (match) => !isPendingDelete(match.name),
          )
        }
        onFilesChanged={window.lunarscribe.onFilesChanged}
        onOpenFile={openFile}
        lastOpenedAt={(name) => accessedAt[fileKey({ kind: "saved", name })]}
        externalFiles={externalFiles.map((file) => ({
          key: file.path,
          name: file.name,
          openedAt: accessedAt[fileKey({ kind: "external", ...file })],
        }))}
        onOpenExternalFile={(path) => openExternalFiles([path])}
        scopeDescription="Find up to 10 saved files in lunarscribe and external files by name. Toggle Content to search inside saved files."
        scopeLabel="Up to 10 saved and external files"
      />
    </>
  );
}
