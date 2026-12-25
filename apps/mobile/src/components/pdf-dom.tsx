"use dom";

import "./editor-dom-page.css";
import type { Outline } from "@lunarscribe/components/editor/plugins/heading-outline-plugin";
import {
  createPdfium,
  type OpenPdf,
} from "@lunarscribe/components/lib/pdf-engine";
import {
  PdfViewer,
  type PdfSource,
} from "@lunarscribe/components/pdf/pdf-viewer";
import { OutlineMenu } from "@lunarscribe/components/sidebar/outline-sidebar";
import type { ColorPalette } from "@lunarscribe/components/themes/color-themes";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@lunarscribe/components/ui/sheet";
import { SidebarProvider } from "@lunarscribe/components/ui/sidebar";
import type { DOMProps } from "expo/dom";
import { useCallback, useEffect, useEffectEvent, useState } from "react";

import { useEditorDomPage } from "@/components/use-editor-dom-page";
import type { Theme } from "@/lib/editor-types";

/** Props of the PDF DOM component. The native side reads files, sent as base64. */
export type PdfDomProps = {
  name: string;
  theme: Theme;
  palette: ColorPalette | null;
  isOutlineOpen: boolean;
  onOutlineOpenChange: (open: boolean) => Promise<void>;
  /** The saved PDF's bytes, or null when it is missing. */
  readPdf: (name: string) => Promise<string | null>;
  /** PDFium's WebAssembly binary. */
  readPdfium: () => Promise<string>;
  dom?: DOMProps;
};

/** Decodes with the page's native base64 decoder, far faster than a loop over `atob`. */
async function decode(base64: string) {
  const response = await fetch(
    `data:application/octet-stream;base64,${base64}`,
  );

  return new Uint8Array(await response.arrayBuffer());
}

/**
 * The shared PDF viewer and its table of contents sheet. PDFium runs in this WebView, so
 * the same renderer and interface serve phones and computers.
 */
export default function PdfDom({
  name,
  theme,
  palette,
  isOutlineOpen,
  onOutlineOpenChange,
  readPdf,
  readPdfium,
}: PdfDomProps) {
  useEditorDomPage(theme, palette, true);

  const [outline, setOutline] = useState<Outline | null>(null);

  const [loaded, setLoaded] = useState<{
    source: PdfSource;
    renderer: OpenPdf | null;
  } | null>(null);

  // Expo sends new functions with every prop update, so the file is read per name only.
  const read = useEffectEvent(async () => {
    const [wasm, pdf] = await Promise.all([readPdfium(), readPdf(name)]);
    const renderer = await createPdfium((await decode(wasm)).buffer);

    const source: PdfSource =
      pdf === null
        ? { status: "missing" }
        : { status: "ready", bytes: await decode(pdf) };

    return { source, renderer };
  });

  useEffect(() => {
    let isCurrent = true;

    read().then(
      (result) => isCurrent && setLoaded(result),
      (error) => {
        console.error("Unable to read the PDF.", error);

        if (isCurrent) {
          setLoaded({
            source: {
              status: "unavailable",
              reason: "The PDF file couldn't be read.",
            },
            renderer: null,
          });
        }
      },
    );

    return () => {
      isCurrent = false;
    };
  }, [name]);

  const renderer = loaded?.renderer;

  // Stable, as the viewer reopens the file whenever it changes.
  const openPdf = useCallback<OpenPdf>(
    async (bytes) => {
      if (!renderer) {
        throw new Error("The PDF renderer is not ready.");
      }

      return renderer(bytes);
    },
    [renderer],
  );

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col">
      <PdfViewer
        name={name}
        source={loaded?.source ?? null}
        openPdf={openPdf}
        onOutlineChange={setOutline}
      />
      <Sheet
        open={isOutlineOpen}
        onOpenChange={(open) => void onOutlineOpenChange(open)}
      >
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
                emptyText="This PDF has no table of contents."
                onSelect={(key) => {
                  void onOutlineOpenChange(false);
                  outline?.goToHeading(key);
                }}
              />
            </div>
          </SidebarProvider>
        </SheetContent>
      </Sheet>
    </div>
  );
}
