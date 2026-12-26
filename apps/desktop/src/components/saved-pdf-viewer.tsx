import type { Outline } from "@lunarscribe/components/editor/plugins/heading-outline-plugin";
import { PdfViewer } from "@lunarscribe/components/pdf/pdf-viewer";

import { useSavedPdf } from "@/components/use-saved-pdf";
import { fileKey } from "@/lib/editor-files";
import { useAppearanceStore } from "@/stores/appearance-store";
import { useFileAccessStore } from "@/stores/file-access-store";

/** Electron opens new windows in the browser, so links never replace the app. */
function openUrl(url: string) {
  window.open(url, "_blank", "noopener");
}

/** The viewer for a PDF, saved or external, with its reading position, layout and colors. */
export function SavedPdfViewer({
  name,
  onOutlineChange,
}: {
  name: string;
  onOutlineChange: (outline: Outline | null) => void;
}) {
  const source = useSavedPdf(name);

  const key = fileKey(
    name.startsWith("/")
      ? { kind: "external", path: name, name }
      : { kind: "saved", name },
  );

  const position = useFileAccessStore((state) => state.pdfPositions[key]);
  const setPosition = useFileAccessStore((state) => state.setPdfPosition);
  const pageColor = useAppearanceStore((state) => state.pdfPageColor);
  const setPageColor = useAppearanceStore((state) => state.setPdfPageColor);

  const layout = useAppearanceStore((state) => state.pdfLayout);
  const setLayout = useAppearanceStore((state) => state.setPdfLayout);

  return (
    <PdfViewer
      name={name}
      source={source}
      pageColor={pageColor}
      onPageColorChange={setPageColor}
      layout={layout}
      onLayoutChange={setLayout}
      initialPosition={position ?? null}
      onPositionChange={(next) => setPosition(key, next)}
      onOpenUrl={openUrl}
      onOutlineChange={onOutlineChange}
    />
  );
}
