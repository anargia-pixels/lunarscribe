import type { FileExtension } from "@lunarscribe/utils/file-kinds";
import type { FileSearchMatch } from "@lunarscribe/utils/file-search";
import type { SavedEntries } from "@lunarscribe/utils/saved-paths";
import type {
  SyncResult,
  SyncedFileChange,
} from "@lunarscribe/utils/sync/types";
import { contextBridge, ipcRenderer, webFrame, webUtils } from "electron";

import type { LunarscribeApi, PdfFile } from "../lib/bridge";
import type {
  ExternalFile,
  OpenedExternalFile,
  WatchedFile,
  WatchedFileChange,
} from "../lib/editor-files";
import type { ImageNote, ImageUpload, ResolvedImage } from "../lib/images";
import type { SyncProvider, SyncStatus } from "../lib/sync";
import type { AppInfo, UpdateCheck } from "../lib/updates";

/** File operations and lifecycle events, without Node access in the renderer. */
const api: LunarscribeApi = {
  platform: process.platform,
  getSyncStatus: (): Promise<SyncStatus> => ipcRenderer.invoke("sync:status"),
  connectSync: (provider: SyncProvider): Promise<SyncStatus> =>
    ipcRenderer.invoke("sync:connect", provider),
  disconnectSync: (): Promise<SyncStatus> =>
    ipcRenderer.invoke("sync:disconnect"),
  syncFiles: (name: string | null): Promise<SyncResult> =>
    ipcRenderer.invoke("sync:run", name),
  forceSyncFile: (name: string): Promise<SyncResult> =>
    ipcRenderer.invoke("sync:force", name),
  forcePullFile: (name: string): Promise<SyncedFileChange> =>
    ipcRenderer.invoke("sync:force-pull", name),
  startupSync: () => ipcRenderer.send("sync:startup"),
  cancelSyncSignIn: () => ipcRenderer.send("sync:cancel"),
  protectSyncFiles: (names: string[]) =>
    ipcRenderer.send("sync:protected", names),
  onSyncStatus: (listener: (status: SyncStatus) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: SyncStatus) =>
      listener(status);

    ipcRenderer.on("sync:status", handler);

    return () => ipcRenderer.off("sync:status", handler);
  },
  onSyncResult: (listener: (result: SyncResult) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, result: SyncResult) =>
      listener(result);

    ipcRenderer.on("sync:result", handler);

    return () => ipcRenderer.off("sync:result", handler);
  },
  onSyncedFiles: (listener: (changes: SyncedFileChange[]) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      changes: SyncedFileChange[],
    ) => listener(changes);

    ipcRenderer.on("sync:files", handler);

    return () => ipcRenderer.off("sync:files", handler);
  },
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  resolveImage: (note: ImageNote, target: string): Promise<ResolvedImage> =>
    ipcRenderer.invoke("images:resolve", note, target),
  saveImages: (note: ImageNote, uploads: ImageUpload[]): Promise<string[]> =>
    ipcRenderer.invoke("images:save", note, uploads),
  readPdf: (name: string, knownModifiedAt: number | null): Promise<PdfFile> =>
    ipcRenderer.invoke("pdf:read", name, knownModifiedAt),
  importPdfs: (paths: string[]): Promise<string[]> =>
    ipcRenderer.invoke("pdf:import", paths),
  spelling: {
    suggest: (word: string) =>
      webFrame.isWordMisspelled(word)
        ? webFrame.getWordSuggestions(word)
        : null,
    addToDictionary: (word: string) =>
      ipcRenderer.send("spelling:add-word", word),
  },
  setZoomFactor: (factor: number) => webFrame.setZoomFactor(factor),
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke("app:info"),
  checkForUpdate: (): Promise<UpdateCheck> =>
    ipcRenderer.invoke("updates:check"),
  installUpdate: (): Promise<{ error: string | null }> =>
    ipcRenderer.invoke("updates:install"),
  restartApp: () => ipcRenderer.send("updates:restart"),
  reloadApp: () => ipcRenderer.send("app:reload"),
  readExternalFile: (path: string): Promise<OpenedExternalFile> =>
    ipcRenderer.invoke("external-files:read", path),
  openExternalPdf: (path: string): Promise<ExternalFile> =>
    ipcRenderer.invoke("external-files:open-pdf", path),
  readExternalPdf: (
    path: string,
    knownModifiedAt: number | null,
  ): Promise<PdfFile> =>
    ipcRenderer.invoke("external-files:read-pdf", path, knownModifiedAt),
  saveExternalFile: (path: string, markdown: string): Promise<void> =>
    ipcRenderer.invoke("external-files:save", path, markdown),
  renameExternalFile: (
    path: string,
    sourcePath: string,
    title: string,
  ): Promise<ExternalFile> =>
    ipcRenderer.invoke("external-files:rename", path, sourcePath, title),
  onExternalFilesOpened: (listener: (paths: string[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, paths: string[]) =>
      listener(paths);

    ipcRenderer.on("external-files:opened", handler);
    ipcRenderer.send("external-files:ready");

    return () => {
      ipcRenderer.off("external-files:opened", handler);
      ipcRenderer.send("external-files:paused");
    };
  },
  listFiles: (): Promise<SavedEntries> => ipcRenderer.invoke("files:list"),
  searchFiles: (
    query: string,
    isContentSearch: boolean,
  ): Promise<FileSearchMatch[]> =>
    ipcRenderer.invoke("files:search", query, isContentSearch),
  getFilePath: (name: string): Promise<string> =>
    ipcRenderer.invoke("files:path", name),
  showInFolder: (path: string): Promise<void> =>
    ipcRenderer.invoke("files:reveal", path),
  readFile: (name: string): Promise<string> =>
    ipcRenderer.invoke("files:read", name),
  exportPdf: (title: string, html: string): Promise<string | null> =>
    ipcRenderer.invoke("files:export-pdf", title, html),
  exportDocx: (title: string, bytes: Uint8Array): Promise<string | null> =>
    ipcRenderer.invoke("files:export-docx", title, bytes),
  saveFile: (
    previousName: string | null,
    folder: string,
    title: string,
    extension: FileExtension,
    content: string,
    expectedContent: string | null,
  ): Promise<string> =>
    ipcRenderer.invoke(
      "files:save",
      previousName,
      folder,
      title,
      extension,
      content,
      expectedContent,
    ),
  renameImage: (name: string, title: string): Promise<string> =>
    ipcRenderer.invoke("images:rename", name, title),
  moveFile: (name: string, folder: string): Promise<string> =>
    ipcRenderer.invoke("files:move", name, folder),
  deleteFile: (name: string, permanent = false): Promise<void> =>
    ipcRenderer.invoke("files:delete", name, permanent),
  createFolder: (parent: string, name: string): Promise<string> =>
    ipcRenderer.invoke("folders:create", parent, name),
  renameFolder: (path: string, name: string): Promise<string> =>
    ipcRenderer.invoke("folders:rename", path, name),
  deleteFolder: (path: string, permanent = false): Promise<void> =>
    ipcRenderer.invoke("folders:delete", path, permanent),
  onFilesChanged: (listener: (entries: SavedEntries) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      entries: SavedEntries,
    ) => listener(entries);

    ipcRenderer.on("files:changed", handler);

    return () => ipcRenderer.off("files:changed", handler);
  },
  watchFiles: (files: WatchedFile[]) =>
    ipcRenderer.send("file-watcher:watch", files),
  onWatchedFileChanged: (listener: (change: WatchedFileChange) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      change: WatchedFileChange,
    ) => listener(change);

    ipcRenderer.on("file-watcher:changed", handler);

    return () => ipcRenderer.off("file-watcher:changed", handler);
  },
};

contextBridge.exposeInMainWorld("lunarscribe", api);
