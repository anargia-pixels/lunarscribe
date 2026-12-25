import { init, type WrappedPdfiumModule } from "@embedpdf/pdfium";

/** A page's size in PDF points, after its rotation. */
export type PdfPageSize = { width: number; height: number };

/** A table of contents entry; `offset` is how far down its page it points, from 0 to 1. */
export type PdfHeading = {
  text: string;
  level: number;
  page: number;
  offset: number;
};

/** RGBA pixels of one rendered page. */
export type PdfBitmap = {
  width: number;
  height: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
};

/** An open PDF. `close` frees it; no render resolves after that. */
export type PdfDocument = {
  pages: PdfPageSize[];
  headings: PdfHeading[];
  render: (page: number, scale: number) => Promise<PdfBitmap>;
  close: () => void;
};

/** Opens a PDF's bytes, in a worker or on this thread. */
export type OpenPdf = (bytes: Uint8Array<ArrayBuffer>) => Promise<PdfDocument>;

/** Largest page bitmap, so a zoomed or poster-sized page cannot exhaust memory. */
const MAX_PIXELS = 16_000_000;

/** A damaged or hostile PDF can hold endless or looping bookmarks. */
const MAX_HEADINGS = 5000;

const MAX_DEPTH = 32;

// PDFium constants
const PASSWORD_ERROR = 4;

const GOTO_ACTION = 1;

const RENDER_ANNOTATIONS = 0x01;

const RENDER_RGBA = 0x10;

/** The WebAssembly memory, which the module's types leave out. Growing it replaces it. */
function heapOf(lib: WrappedPdfiumModule) {
  // SAFETY: the build exports HEAPU8, the view every Emscripten module keeps of its memory.
  return (lib.pdfium as typeof lib.pdfium & { HEAPU8: Uint8Array }).HEAPU8;
}

function readTitle(lib: WrappedPdfiumModule, bookmark: number) {
  const { malloc, free } = lib.pdfium.wasmExports;
  // The length is in bytes, of UTF-16 with its terminator.
  const size = lib.FPDFBookmark_GetTitle(bookmark, 0, 0);
  const buffer = malloc(size);

  lib.FPDFBookmark_GetTitle(bookmark, buffer, size);

  const title = lib.pdfium.UTF16ToString(buffer);

  free(buffer);

  return title.replaceAll(/\s+/gu, " ").trim();
}

/** How far down its page a destination points; 0, the page top, when it names no spot. */
function readOffset(
  lib: WrappedPdfiumModule,
  doc: number,
  dest: number,
  page: number,
  height: number,
) {
  // A rotated page's y axis does not run down the screen.
  if (lib.EPDF_GetPageRotationByIndex(doc, page) !== 0) {
    return 0;
  }

  const { malloc, free } = lib.pdfium.wasmExports;
  // Three flags, then x, y and zoom, 4 bytes each.
  const out = malloc(24);

  const found = lib.FPDFDest_GetLocationInPage(
    dest,
    out,
    out + 4,
    out + 8,
    out + 12,
    out + 16,
    out + 20,
  );

  const hasY = found && lib.pdfium.getValue(out + 4, "i32") !== 0;
  const y = hasY ? lib.pdfium.getValue(out + 16, "float") : height;

  free(out);

  return Math.min(1, Math.max(0, (height - y) / height));
}

function readHeadings(
  lib: WrappedPdfiumModule,
  doc: number,
  pages: PdfPageSize[],
) {
  const headings: PdfHeading[] = [];
  const seen = new Set<number>();

  const walk = (parent: number, level: number) => {
    let bookmark = lib.FPDFBookmark_GetFirstChild(doc, parent);

    while (
      bookmark !== 0 &&
      !seen.has(bookmark) &&
      headings.length < MAX_HEADINGS
    ) {
      seen.add(bookmark);

      const action = lib.FPDFBookmark_GetAction(bookmark);

      const dest =
        lib.FPDFBookmark_GetDest(doc, bookmark) ||
        (action && lib.FPDFAction_GetType(action) === GOTO_ACTION
          ? lib.FPDFAction_GetDest(doc, action)
          : 0);

      const page = dest ? lib.FPDFDest_GetDestPageIndex(doc, dest) : -1;
      const size = pages[page];

      // Entries that open a web page or another file have nowhere to jump.
      if (size) {
        headings.push({
          text: readTitle(lib, bookmark) || "Untitled",
          level,
          page,
          offset: readOffset(lib, doc, dest, page, size.height),
        });
      }

      if (level < MAX_DEPTH) {
        walk(bookmark, level + 1);
      }

      bookmark = lib.FPDFBookmark_GetNextSibling(doc, bookmark);
    }
  };

  walk(0, 1);

  return headings;
}

function readPages(lib: WrappedPdfiumModule, doc: number) {
  const { malloc, free } = lib.pdfium.wasmExports;
  // FS_SIZEF: two floats. Reading sizes this way loads no page.
  const size = malloc(8);

  const pages = Array.from(
    { length: lib.FPDF_GetPageCount(doc) },
    (_, index): PdfPageSize => {
      const found = lib.FPDF_GetPageSizeByIndexF(doc, index, size);

      // US Letter stands in for a page too damaged to measure.
      return found
        ? {
            width: lib.pdfium.getValue(size, "float"),
            height: lib.pdfium.getValue(size + 4, "float"),
          }
        : { width: 612, height: 792 };
    },
  );

  free(size);

  return pages;
}

function renderPage(
  lib: WrappedPdfiumModule,
  doc: number,
  index: number,
  { width, height }: PdfPageSize,
  scale: number,
): PdfBitmap {
  const fitted = Math.min(scale, Math.sqrt(MAX_PIXELS / (width * height)));
  const columns = Math.max(1, Math.round(width * fitted));
  const rows = Math.max(1, Math.round(height * fitted));
  const page = lib.FPDF_LoadPage(doc, index);

  if (!page) {
    throw new Error(`Page ${index + 1} couldn't be read.`);
  }

  const bitmap = lib.FPDFBitmap_Create(columns, rows, 1);

  try {
    if (!bitmap) {
      throw new Error(`Not enough memory to show page ${index + 1}.`);
    }

    lib.FPDFBitmap_FillRect(bitmap, 0, 0, columns, rows, 0xff_ff_ff_ff);
    lib.FPDF_RenderPageBitmap(
      bitmap,
      page,
      0,
      0,
      columns,
      rows,
      0,
      RENDER_ANNOTATIONS | RENDER_RGBA,
    );

    const start = lib.FPDFBitmap_GetBuffer(bitmap);

    // A copy, since the WebAssembly memory may move on the next call.
    const pixels = new Uint8ClampedArray(columns * rows * 4);

    pixels.set(heapOf(lib).subarray(start, start + pixels.length));

    return { width: columns, height: rows, pixels };
  } finally {
    if (bitmap) {
      lib.FPDFBitmap_Destroy(bitmap);
    }

    lib.FPDF_ClosePage(page);
  }
}

/** Starts PDFium from its WebAssembly binary and returns a function that opens PDFs. */
export async function createPdfium(wasmBinary: ArrayBuffer): Promise<OpenPdf> {
  const lib = await init({ wasmBinary });

  lib.PDFiumExt_Init();

  return async (bytes) => {
    const { malloc, free } = lib.pdfium.wasmExports;
    const data = malloc(bytes.length);

    heapOf(lib).set(bytes, data);

    // PDFium reads from this memory until the document closes.
    const doc = lib.FPDF_LoadMemDocument(data, bytes.length, "");

    if (!doc) {
      const isLocked = lib.FPDF_GetLastError() === PASSWORD_ERROR;

      free(data);

      throw new Error(
        isLocked
          ? "This PDF needs a password, which Lunarscribe can't enter yet."
          : "This file is damaged or isn't a PDF.",
      );
    }

    const pages = readPages(lib, doc);
    let isClosed = false;

    return {
      pages,
      headings: readHeadings(lib, doc, pages),
      render: async (index, scale) => {
        const size = pages[index];

        if (isClosed || !size) {
          throw new Error("The PDF is closed.");
        }

        return renderPage(lib, doc, index, size, scale);
      },
      close: () => {
        if (!isClosed) {
          isClosed = true;
          lib.FPDF_CloseDocument(doc);
          free(data);
        }
      },
    };
  };
}
