import { toast } from "@lunarscribe/components/ui/toast";
import { errorMessage } from "@lunarscribe/utils/error-message";
import { isPdfFileName, isTextFile } from "@lunarscribe/utils/file-kinds";
import { isImageFileName } from "@lunarscribe/utils/images";
import { useEffect, useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";

import { withoutIpcPrefix } from "@/lib/ipc-errors";
import { useBufferStore } from "@/stores/buffer-store";

/** Whether a drag holds only images; names are hidden until the drop, MIME types are not. */
function isImageDrag(transfer: DataTransfer) {
  const files = Array.from(transfer.items).filter(
    (item) => item.kind === "file",
  );

  return (
    files.length > 0 &&
    files.every((item) => item.type.startsWith("image/")) &&
    Array.from(transfer.files).every(
      (file) => file.type.startsWith("image/") || isImageFileName(file.name),
    )
  );
}

/** Copies dropped PDFs into the documents folder and shows the first. */
async function importDroppedPdfs(paths: string[]) {
  try {
    const [first] = await window.lunarscribe.importPdfs(paths);

    if (first) {
      await useBufferStore.getState().openFile(first);
    }
  } catch (error) {
    toast.add({
      type: "error",
      title: "Unable to import PDF",
      description: withoutIpcPrefix(
        errorMessage(error, "The PDF could not be copied."),
      ),
    });
  }
}

/**
 * Opens dropped text files in the markdown editor, whichever editor is shown. Dropped PDFs
 * are copied into the documents folder. Images
 * dropped on the markdown editor pass through, so it embeds them at the drop point. Over
 * a drawing (`isDrawing`), only drops holding a text file are taken, so Excalidraw still
 * receives the images and libraries it opens itself.
 */
export function EditorFileDropZone({
  isDrawing = false,
  children,
}: {
  isDrawing?: boolean;
  children: ReactNode;
}) {
  const [isDragging, setIsDragging] = useState(false);
  const dragDepth = useRef(0);
  const openExternalFiles = useBufferStore((state) => state.openExternalFiles);

  useEffect(() => {
    const resetDrag = () => {
      dragDepth.current = 0;
      setIsDragging(false);
    };

    window.addEventListener("drop", resetDrag);
    window.addEventListener("dragend", resetDrag);
    window.addEventListener("blur", resetDrag);

    return () => {
      window.removeEventListener("drop", resetDrag);
      window.removeEventListener("dragend", resetDrag);
      window.removeEventListener("blur", resetDrag);
    };
  }, []);

  const captureFileDrag = (event: DragEvent<HTMLElement>) => {
    if (
      !event.dataTransfer.types.includes("Files") ||
      (!isDrawing && isImageDrag(event.dataTransfer))
    ) {
      return false;
    }

    // Chromium hides OS file names until the drop, so a drawing lets drags pass until then.
    const hasOpenableFile = Array.from(event.dataTransfer.files).some(
      (file) => isTextFile(file.name) || isPdfFileName(file.name),
    );

    if (isDrawing && !(event.type === "drop" && hasOpenableFile)) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();

    return true;
  };

  return (
    <section
      aria-label={
        isDrawing ? "Drawing and text file drop area" : "Text file drop area"
      }
      className="relative flex min-h-0 flex-1 flex-col"
      onDragEnterCapture={(event) => {
        if (captureFileDrag(event)) {
          dragDepth.current += 1;
          // Chromium hides OS file names until drop, so extension validation happens there.
          setIsDragging(true);
        }
      }}
      onDragOverCapture={(event) => {
        if (captureFileDrag(event)) {
          event.dataTransfer.dropEffect = "copy";
        }
      }}
      onDragLeaveCapture={(event) => {
        if (captureFileDrag(event)) {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          setIsDragging(dragDepth.current > 0);
        }
      }}
      onDropCapture={(event) => {
        if (!captureFileDrag(event)) {
          return;
        }

        dragDepth.current = 0;
        setIsDragging(false);

        const paths: string[] = [];
        const pdfPaths: string[] = [];

        for (const file of event.dataTransfer.files) {
          if (isTextFile(file.name)) {
            paths.push(window.lunarscribe.getPathForFile(file));
          } else if (isPdfFileName(file.name)) {
            pdfPaths.push(window.lunarscribe.getPathForFile(file));
          }
        }

        if (paths.length) {
          void openExternalFiles(paths);
        }

        if (pdfPaths.length) {
          void importDroppedPdfs(pdfPaths);
        }
      }}
    >
      {children}
      {isDragging && (
        <div
          aria-hidden="true"
          className="border-primary pointer-events-none absolute inset-0 z-50 border-2 border-dashed"
        />
      )}
    </section>
  );
}
