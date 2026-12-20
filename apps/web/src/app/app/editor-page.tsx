import type {
  DrawingEditor,
  DrawingEditorProps,
} from "@lunarscribe/components/editor/drawing-editor";
import { ImageViewer } from "@lunarscribe/components/editor/image-viewer";
import { MarkdownEditor } from "@lunarscribe/components/editor/markdown-editor";
import { Hint } from "@lunarscribe/components/hint/hint";
import { THEME_CSS_HOOKS } from "@lunarscribe/components/lib/theme-css";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@lunarscribe/components/ui/alert";
import { Button } from "@lunarscribe/components/ui/button";
import { SidebarTrigger } from "@lunarscribe/components/ui/sidebar";
import { TooltipProvider } from "@lunarscribe/components/ui/tooltip";
import { BUFFER_EXTENSIONS, isTextFile } from "@lunarscribe/utils/file-kinds";
import { folderOf } from "@lunarscribe/utils/saved-paths";
import { useEffect, useState } from "react";

import { useEditorImages, useSavedImageSource } from "@/lib/editor-images";
import { MOD_KEY_LABEL } from "@/lib/platform";
import { useAppearanceStore } from "@/stores/appearance-store";
import {
  bufferFileKey,
  useActiveBuffer,
  useBufferStore,
} from "@/stores/buffer-store";
import { useFileAccessStore } from "@/stores/file-access-store";
import { useSyncStore } from "@/stores/sync-store";

import { EditorFileDropZone } from "./editor-file-drop-zone";

/** Loads the drawing canvas only when a drawing buffer opens. */
function LazyDrawingEditor(props: DrawingEditorProps) {
  const [Canvas, setCanvas] = useState<typeof DrawingEditor | null>(null);
  const [hasLoadFailed, setHasLoadFailed] = useState(false);

  useEffect(() => {
    let isCancelled = false;

    void import("@lunarscribe/components/editor/drawing-editor").then(
      ({ DrawingEditor: canvas }) => {
        if (!isCancelled) {
          setCanvas(() => canvas);
        }
      },
      (error) => {
        if (!isCancelled) {
          console.error("Unable to load drawing editor.", error);
          setHasLoadFailed(true);
        }
      },
    );

    return () => {
      isCancelled = true;
    };
  }, []);

  if (hasLoadFailed) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Unable to load drawing editor</AlertTitle>
        <AlertDescription>
          Save your open buffers, then reload Lunarscribe to try again.
        </AlertDescription>
      </Alert>
    );
  }

  return Canvas === null ? null : <Canvas {...props} />;
}

/** Sync state shown after a saved file's path. */
function syncMessage(isSyncing: boolean, hasSyncedSuccessfully: boolean) {
  if (isSyncing) {
    return "- Sync in progress";
  }

  return hasSyncedSuccessfully ? "- Sync successful" : null;
}

/** Editor page for the active buffer. */
export default function EditorPage() {
  const buffer = useActiveBuffer();
  const setContent = useBufferStore((state) => state.setContent);
  const setScrollTop = useFileAccessStore((state) => state.setScrollTop);
  const theme = useAppearanceStore((state) => state.theme);

  const showEditorToolbar = useAppearanceStore(
    (state) => state.showEditorToolbar,
  );

  const spellCheck = useAppearanceStore((state) => state.spellCheck);

  const clearFileError = useBufferStore((state) => state.clearFileError);
  const fileError = useBufferStore((state) => state.fileError);
  const externalFiles = useBufferStore((state) => state.externalFiles);

  const hasSyncedSuccessfully = useSyncStore(
    (state) => state.hasSyncedSuccessfully,
  );

  const isSyncing = useSyncStore((state) => state.isBusy);

  const viewedImage = useBufferStore((state) => state.viewedImage);
  const viewedImageSource = useSavedImageSource(viewedImage);

  const images = useEditorImages(
    buffer?.fileName ? folderOf(buffer.fileName) : (buffer?.folder ?? ""),
    Boolean(buffer?.externalId),
  );

  useEffect(() => {
    const preventFileNavigation = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) {
        event.preventDefault();
      }
    };

    // An installed app receives files opened from the OS through the launch queue.
    window.launchQueue?.setConsumer(({ files }) => {
      const handles = files.filter(
        (handle): handle is FileSystemFileHandle =>
          handle instanceof FileSystemFileHandle && isTextFile(handle.name),
      );

      if (handles.length) {
        void useBufferStore.getState().openExternalHandles(handles, []);
      }
    });

    window.addEventListener("dragover", preventFileNavigation);
    window.addEventListener("drop", preventFileNavigation);

    return () => {
      window.removeEventListener("dragover", preventFileNavigation);
      window.removeEventListener("drop", preventFileNavigation);
    };
  }, []);

  if (!buffer) {
    return null;
  }

  // Unsaved buffers have no file to remember a scroll position for.
  const scrollKey = bufferFileKey(buffer);

  const fileName =
    buffer.fileName ?? `${buffer.title}${BUFFER_EXTENSIONS[buffer.kind]}`;

  // Browsers expose no paths, so external files show only their name.
  const filePath =
    viewedImage !== null
      ? `lunarscribe / ${viewedImage}`
      : buffer.externalId
        ? (externalFiles.find((file) => file.id === buffer.externalId)?.name ??
          fileName)
        : `lunarscribe / ${fileName}`;

  // Editors read the content once on mount; the key remounts them for a new one.
  const content =
    useBufferStore.getState().buffers.find(({ id }) => id === buffer.id)
      ?.content ?? "";

  return (
    <div className="flex h-dvh flex-col" {...THEME_CSS_HOOKS.editorArea}>
      {/* Hover waits 800ms; moving to a neighbour within 300ms opens it instantly. */}
      <TooltipProvider delay={800} timeout={300}>
        <header
          className="relative flex h-10 shrink-0 items-center justify-center px-12 text-xs select-none"
          {...THEME_CSS_HOOKS.editorHeader}
        >
          {/* Pinned to the window, so it stays put as the sidebar opens and closes. */}
          <Hint
            label="Toggle sidebar"
            side="bottom"
            shortcut={[MOD_KEY_LABEL, "⇧", "B"]}
          >
            <SidebarTrigger className="fixed top-1.5 left-3 z-20" />
          </Hint>
          <span
            aria-label="File path"
            title={filePath}
            className="max-w-3xl min-w-0 truncate text-center"
          >
            {filePath}
          </span>
          <output className="text-muted-foreground ml-1 shrink-0">
            {viewedImage === null && buffer.fileName && !buffer.externalId
              ? syncMessage(isSyncing, hasSyncedSuccessfully)
              : null}
          </output>
        </header>
      </TooltipProvider>
      {fileError && (
        <Alert variant="destructive">
          <AlertDescription className="whitespace-pre-wrap">
            {fileError}
            <Button variant="ghost" onClick={clearFileError}>
              Dismiss
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {viewedImage !== null ? (
        <ImageViewer name={viewedImage} source={viewedImageSource} />
      ) : buffer.kind === "drawing" ? (
        <EditorFileDropZone isDrawing>
          <LazyDrawingEditor
            key={`${buffer.id}:${buffer.syncRevision}`}
            scene={content}
            theme={theme}
            onChange={(scene) => setContent(buffer.id, scene)}
          />
        </EditorFileDropZone>
      ) : (
        <EditorFileDropZone>
          <MarkdownEditor
            key={`${buffer.id}:${buffer.syncRevision}`}
            markdown={content}
            onChange={(markdown) => setContent(buffer.id, markdown)}
            showToolbar={showEditorToolbar}
            spellCheck={spellCheck}
            readScrollTop={() =>
              scrollKey === null
                ? undefined
                : useFileAccessStore.getState().scrollTops[scrollKey]
            }
            onScrollTopSave={(scrollTop) => {
              if (scrollKey !== null) {
                setScrollTop(scrollKey, scrollTop);
              }
            }}
            images={images}
          />
        </EditorFileDropZone>
      )}
    </div>
  );
}
