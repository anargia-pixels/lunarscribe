"use dom";

import "./dom-page-globals";
import "./editor-dom-page.css";
import type { Outline } from "@lunarscribe/components/editor/plugins/heading-outline-plugin";
import {
  createPdfium,
  type PdfFile,
} from "@lunarscribe/components/lib/pdf-engine";
import {
  type PdfLayout,
  type PdfPageColor,
  type PdfPosition,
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
import { useEffect, useEffectEvent, useState } from "react";

import { useEditorDomPage } from "@/components/use-editor-dom-page";
import type { Theme } from "@/lib/editor-types";

/** A large PDF crosses from the native side in pieces of this size. */
const CHUNK_BYTES = 1024 * 1024;

/** Props of the PDF DOM component. The native side reads files, sent as base64. */
export type PdfDomProps = {
  name: string;
  theme: Theme;
  palette: ColorPalette | null;
  isOutlineOpen: boolean;
  onOutlineOpenChange: (open: boolean) => Promise<void>;
  pageColor: PdfPageColor;
  onPageColorChange: (pageColor: PdfPageColor) => Promise<void>;
  layout: PdfLayout;
  onLayoutChange: (layout: PdfLayout) => Promise<void>;
  initialPosition: PdfPosition | null;
  onPositionChange: (position: PdfPosition) => Promise<void>;
  onOpenUrl: (url: string) => Promise<void>;
  /** The saved PDF's size in bytes, or null when it is missing. */
  readPdfSize: (name: string) => Promise<number | null>;
  readPdfChunk: (
    name: string,
    offset: number,
    length: number,
  ) => Promise<string>;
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

function PdfScreenDom({
  name,
  theme,
  palette,
  isOutlineOpen,
  onOutlineOpenChange,
  pageColor,
  onPageColorChange,
  layout,
  onLayoutChange,
  initialPosition,
  onPositionChange,
  onOpenUrl,
  readPdfSize,
  readPdfChunk,
  readPdfium,
}: PdfDomProps) {
  useEditorDomPage(theme, palette, true);

  const [outline, setOutline] = useState<Outline | null>(null);

  const [source, setSource] = useState<PdfSource | null>(null);

  // Expo sends new functions with every prop update, so the file is read per name only.
  const read = useEffectEvent(async (isCurrent: () => boolean) => {
    const size = await readPdfSize(name);

    if (size === null) {
      return { source: { status: "missing" } as const, file: null };
    }

    const load = await createPdfium((await decode(await readPdfium())).buffer);
    // Written straight into PDFium's memory, so the file is held only once.
    const file = load(size);

    try {
      let offset = 0;

      while (offset < size && isCurrent()) {
        const chunk = await decode(
          await readPdfChunk(
            name,
            offset,
            Math.min(CHUNK_BYTES, size - offset),
          ),
        );

        if (chunk.length === 0) {
          throw new Error("The PDF changed while it was read.");
        }

        file.write(chunk, offset);
        offset += chunk.length;
      }
    } catch (error) {
      file.free();
      throw error;
    }

    return { source: { status: "ready", open: file.open } as const, file };
  });

  useEffect(() => {
    let isCurrent = true;
    let file: PdfFile | null = null;

    read(() => isCurrent).then(
      (result) => {
        if (!isCurrent) {
          result.file?.free();

          return;
        }

        file = result.file;
        setSource(result.source);
      },
      (error) => {
        console.error("Unable to read the PDF.", error);

        if (isCurrent) {
          setSource({
            status: "unavailable",
            reason: "The PDF file couldn't be read.",
          });
        }
      },
    );

    return () => {
      isCurrent = false;
      file?.free();
    };
  }, [name]);

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col">
      <PdfViewer
        name={name}
        source={source}
        pageColor={pageColor}
        onPageColorChange={(next) => void onPageColorChange(next)}
        layout={layout}
        onLayoutChange={(next) => void onLayoutChange(next)}
        initialPosition={initialPosition}
        onPositionChange={(position) => void onPositionChange(position)}
        onOpenUrl={(url) => void onOpenUrl(url)}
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

/**
 * The shared PDF viewer and its table of contents sheet. PDFium runs in this WebView, so
 * the same renderer and interface serve phones and computers.
 */
export default function PdfDom(props: PdfDomProps) {
  // Empty only until the native side sends the props again.
  return props.name === undefined ? null : <PdfScreenDom {...props} />;
}
