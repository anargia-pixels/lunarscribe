import { init, type WrappedPdfiumModule } from "@embedpdf/pdfium";

/** A page's size in PDF points, after its rotation in quarter turns clockwise. */
export type PdfPageSize = { width: number; height: number; rotation: number };

/** A box on a page as fractions of its width and height, from the top left. */
export type PdfRect = { x: number; y: number; width: number; height: number };

/** A line of selectable text, placed on the page before its rotation. */
export type PdfTextRun = PdfRect & { text: string };

/** Where a link leads: a web or mail address, or a spot in this document. */
export type PdfLinkTarget = { url: string } | { page: number; offset: number };

/** A clickable area of a page, placed on the rotated page. */
export type PdfLink = { rect: PdfRect; target: PdfLinkTarget };

/** What a page holds besides its pixels. */
export type PdfPageContent = { runs: PdfTextRun[]; links: PdfLink[] };

/** How a search matches text. */
export type PdfSearchOptions = { matchCase: boolean; wholeWord: boolean };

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

/** A box as it lies once its page turns `turns` quarter turns clockwise. */
export function turnRect(rect: PdfRect, turns: number): PdfRect {
  if (turns === 1) {
    return {
      x: 1 - rect.y - rect.height,
      y: rect.x,
      width: rect.height,
      height: rect.width,
    };
  }

  if (turns === 2) {
    return {
      ...rect,
      x: 1 - rect.x - rect.width,
      y: 1 - rect.y - rect.height,
    };
  }

  if (turns === 3) {
    return {
      x: rect.y,
      y: 1 - rect.x - rect.width,
      width: rect.height,
      height: rect.width,
    };
  }

  return rect;
}

/** A page's size once it turns `turns` quarter turns clockwise. */
export function turnSize(
  { width, height, rotation }: PdfPageSize,
  turns: number,
): PdfPageSize {
  const isSideways = turns % 2 === 1;

  return {
    width: isSideways ? height : width,
    height: isSideways ? width : height,
    rotation: (rotation + turns) % 4,
  };
}

/** An open PDF. `close` frees it; no call resolves after that. */
export type PdfDocument = {
  pages: PdfPageSize[];
  headings: PdfHeading[];
  /** `turns` are quarter turns clockwise, added to the page's own rotation. */
  render: (page: number, scale: number, turns?: number) => Promise<PdfBitmap>;
  content: (page: number) => Promise<PdfPageContent>;
  /** The matches on one page, each as the boxes it covers on the rotated page. */
  search: (
    page: number,
    query: string,
    options: PdfSearchOptions,
  ) => Promise<PdfRect[][]>;
  close: () => void;
};

/** Opens one PDF, in a worker or on this thread; rejects with a `PdfPasswordError` if locked. */
export type OpenPdf = (password?: string) => Promise<PdfDocument>;

/** The PDF needs a password, or the one given is wrong. */
export class PdfPasswordError extends Error {
  override name = "PdfPasswordError";

  constructor() {
    super("This PDF needs a password.");
  }
}

/** A PDF copied into PDFium's memory, so a large file is held only once. */
export type PdfFile = {
  write: (chunk: Uint8Array, offset: number) => void;
  open: (password?: string) => Promise<PdfDocument>;
  free: () => void;
};

/** Makes room for a PDF of `size` bytes, to be filled with `write`. */
export type LoadPdf = (size: number) => PdfFile;

/** Largest page bitmap, so a zoomed or poster-sized page cannot exhaust memory. */
const MAX_PIXELS = 16_000_000;

/** A damaged or hostile PDF can hold endless or looping bookmarks. */
const MAX_HEADINGS = 5000;

const MAX_DEPTH = 32;

// PDFium constants
const PASSWORD_ERROR = 4;

const GOTO_ACTION = 1;

const URI_ACTION = 3;

const MATCH_CASE = 0x01;

const MATCH_WHOLE_WORD = 0x02;

/** A damaged page can report endless text or links. */
const MAX_CHARACTERS = 200_000;

const MAX_LINKS = 2000;

const MAX_MATCHES_PER_PAGE = 1000;

/** The only addresses a PDF, which may come from anywhere, can open. */
const SAFE_URL = /^(?:https?:\/\/|mailto:)/iu;

const RENDER_ANNOTATIONS = 0x01;

const RENDER_RGBA = 0x10;

/** The WebAssembly memory, which the module's types leave out. Growing it replaces it. */
function heapOf(lib: WrappedPdfiumModule) {
  // SAFETY: the build exports HEAPU8, the view every Emscripten module keeps of its memory.
  return (lib.pdfium as typeof lib.pdfium & { HEAPU8: Uint8Array }).HEAPU8;
}

/** Runs `read` with scratch memory of `size` bytes, freed afterwards. */
function withMemory<Result>(
  lib: WrappedPdfiumModule,
  size: number,
  read: (pointer: number) => Result,
) {
  const { malloc, free } = lib.pdfium.wasmExports;
  const pointer = malloc(size);

  if (!pointer) {
    throw new Error("Not enough memory to read this PDF.");
  }

  try {
    return read(pointer);
  } finally {
    free(pointer);
  }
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
      const rotation = lib.EPDF_GetPageRotationByIndex(doc, index);

      return found
        ? {
            width: lib.pdfium.getValue(size, "float"),
            height: lib.pdfium.getValue(size + 4, "float"),
            rotation,
          }
        : { width: 612, height: 792, rotation: 0 };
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
  turns: number,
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
      turns,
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

/** Loads a page and its text for one read, and frees both. */
function withPage<Result>(
  lib: WrappedPdfiumModule,
  doc: number,
  index: number,
  read: (page: number, textPage: number) => Result,
) {
  const page = lib.FPDF_LoadPage(doc, index);

  if (!page) {
    throw new Error(`Page ${index + 1} couldn't be read.`);
  }

  const textPage = lib.FPDFText_LoadPage(page);

  try {
    return read(page, textPage);
  } finally {
    if (textPage) {
      lib.FPDFText_ClosePage(textPage);
    }

    lib.FPDF_ClosePage(page);
  }
}

/**
 * Turns boxes in a page's own points (y running up) into fractions of the page from its
 * top left: before rotation for the text layer, and as shown for everything else.
 */
function pageGeometry(
  lib: WrappedPdfiumModule,
  page: number,
  { rotation }: PdfPageSize,
) {
  // FS_RECTF of the visible box: left, top, right, bottom.
  const box = withMemory(lib, 16, (pointer) => {
    const found = lib.FPDF_GetPageBoundingBox(page, pointer);

    return [0, 4, 8, 12].map((offset) =>
      found ? lib.pdfium.getValue(pointer + offset, "float") : 0,
    );
  });

  const [left = 0, top = 0, right = 0, bottom = 0] = box;
  const width = right - left || 1;
  const height = top - bottom || 1;

  const flat = (
    boxLeft: number,
    boxTop: number,
    boxRight: number,
    boxBottom: number,
  ): PdfRect => ({
    x: (Math.min(boxLeft, boxRight) - left) / width,
    y: (top - Math.max(boxTop, boxBottom)) / height,
    width: Math.abs(boxRight - boxLeft) / width,
    height: Math.abs(boxTop - boxBottom) / height,
  });

  const shown = (rect: PdfRect) => turnRect(rect, rotation);

  return { flat, shown };
}

type Geometry = ReturnType<typeof pageGeometry>;

/** Groups a page's characters into lines, so selecting and copying follow the text. */
function readRuns(
  lib: WrappedPdfiumModule,
  textPage: number,
  geometry: Geometry,
) {
  const runs: PdfTextRun[] = [];

  const count = Math.min(MAX_CHARACTERS, lib.FPDFText_CountChars(textPage));

  let text = "";

  // The line being built, in page points.
  let line: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null = null;

  const finish = () => {
    if (line && text.trim()) {
      runs.push({
        text: text.trimEnd(),
        ...geometry.flat(line.left, line.top, line.right, line.bottom),
      });
    }

    line = null;
    text = "";
  };

  withMemory(lib, 16, (pointer) => {
    const value = (offset: number) =>
      lib.pdfium.getValue(pointer + offset, "float");

    for (let index = 0; index < count; index += 1) {
      const code = lib.FPDFText_GetUnicode(textPage, index);

      if (code === 10 || code === 13) {
        finish();

        continue;
      }

      // PDFium reports a hyphen that breaks a word across lines as 2.
      const character = code === 2 ? "-" : String.fromCodePoint(code);

      if (character.trim() === "") {
        text += line ? " " : "";

        continue;
      }

      if (code < 32 && code !== 2) {
        continue;
      }

      if (!lib.FPDFText_GetLooseCharBox(textPage, index, pointer)) {
        continue;
      }

      // SAFETY: mapping four offsets gives four numbers.
      const [left, top, right, bottom] = [0, 4, 8, 12].map(value) as [
        number,
        number,
        number,
        number,
      ];

      const size = Math.abs(top - bottom);

      // A new line, a jump backwards, or a column gap starts another run.
      const continues =
        line !== null &&
        Math.abs((top + bottom) / 2 - (line.top + line.bottom) / 2) <
          size / 2 &&
        left > line.right - size &&
        left < line.right + size * 1.5;

      if (line && continues) {
        line.left = Math.min(line.left, left);
        line.right = Math.max(line.right, right);
        line.top = Math.max(line.top, top);
        line.bottom = Math.min(line.bottom, bottom);
      } else {
        finish();
        line = { left, top, right, bottom };
      }

      text += character;
    }
  });
  finish();

  return runs;
}

/** Reads the four doubles PDFium writes for a text box: left, top, right, bottom. */
function readBox(
  lib: WrappedPdfiumModule,
  read: (left: number, top: number, right: number, bottom: number) => boolean,
) {
  return withMemory(lib, 32, (pointer) => {
    const found = read(pointer, pointer + 8, pointer + 16, pointer + 24);

    // SAFETY: mapping four offsets gives four numbers.
    return found
      ? ([0, 8, 16, 24].map((offset) =>
          lib.pdfium.getValue(pointer + offset, "double"),
        ) as [number, number, number, number])
      : null;
  });
}

/** The target of a link annotation, or null for actions the viewer never runs. */
function readLinkTarget(
  lib: WrappedPdfiumModule,
  doc: number,
  link: number,
  pages: PdfPageSize[],
): PdfLinkTarget | null {
  const action = lib.FPDFLink_GetAction(link);
  const type = action ? lib.FPDFAction_GetType(action) : 0;

  if (type === URI_ACTION) {
    const size = lib.FPDFAction_GetURIPath(doc, action, 0, 0);

    const url = withMemory(lib, size || 1, (pointer) => {
      lib.FPDFAction_GetURIPath(doc, action, pointer, size);

      return size ? lib.pdfium.UTF8ToString(pointer) : "";
    });

    return SAFE_URL.test(url) ? { url } : null;
  }

  const dest =
    lib.FPDFLink_GetDest(doc, link) ||
    (type === GOTO_ACTION ? lib.FPDFAction_GetDest(doc, action) : 0);

  const page = dest ? lib.FPDFDest_GetDestPageIndex(doc, dest) : -1;
  const size = pages[page];

  return size
    ? { page, offset: readOffset(lib, doc, dest, page, size.height) }
    : null;
}

/** Link annotations, then web addresses written out in the text. */
function readLinks(
  lib: WrappedPdfiumModule,
  doc: number,
  page: number,
  textPage: number,
  pages: PdfPageSize[],
  geometry: Geometry,
) {
  const links: PdfLink[] = [];

  // The position to resume from, the link found, then its FS_RECTF.
  withMemory(lib, 24, (pointer) => {
    lib.pdfium.setValue(pointer, 0, "i32");

    while (
      links.length < MAX_LINKS &&
      lib.FPDFLink_Enumerate(page, pointer, pointer + 4)
    ) {
      const link = lib.pdfium.getValue(pointer + 4, "i32");
      const target = readLinkTarget(lib, doc, link, pages);

      if (target && lib.FPDFLink_GetAnnotRect(link, pointer + 8)) {
        // SAFETY: mapping four offsets gives four numbers.
        const [left, top, right, bottom] = [8, 12, 16, 20].map((offset) =>
          lib.pdfium.getValue(pointer + offset, "float"),
        ) as [number, number, number, number];

        links.push({
          rect: geometry.shown(geometry.flat(left, top, right, bottom)),
          target,
        });
      }
    }
  });

  const written = textPage ? lib.FPDFLink_LoadWebLinks(textPage) : 0;

  if (!written) {
    return links;
  }

  for (
    let index = 0;
    index < lib.FPDFLink_CountWebLinks(written) && links.length < MAX_LINKS;
    index += 1
  ) {
    // Characters, including the terminator.
    const length = lib.FPDFLink_GetURL(written, index, 0, 0);

    const url = withMemory(lib, length * 2 || 2, (pointer) => {
      lib.FPDFLink_GetURL(written, index, pointer, length);

      return length ? lib.pdfium.UTF16ToString(pointer) : "";
    });

    if (!SAFE_URL.test(url)) {
      continue;
    }

    for (
      let part = 0;
      part < lib.FPDFLink_CountRects(written, index);
      part += 1
    ) {
      const box = readBox(lib, (...edges) =>
        lib.FPDFLink_GetRect(written, index, part, ...edges),
      );

      if (!box) {
        continue;
      }

      const rect = geometry.shown(geometry.flat(...box));
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;

      // An annotation over the same text already covers it.
      const isCovered = links.some(
        (link) =>
          x > link.rect.x &&
          x < link.rect.x + link.rect.width &&
          y > link.rect.y &&
          y < link.rect.y + link.rect.height,
      );

      if (!isCovered) {
        links.push({ rect, target: { url } });
      }
    }
  }

  lib.FPDFLink_CloseWebLinks(written);

  return links;
}

function findMatches(
  lib: WrappedPdfiumModule,
  textPage: number,
  geometry: Geometry,
  query: string,
  { matchCase, wholeWord }: PdfSearchOptions,
) {
  const matches: PdfRect[][] = [];
  const bytes = (query.length + 1) * 2;

  withMemory(lib, bytes, (pointer) => {
    lib.pdfium.stringToUTF16(query, pointer, bytes);

    const flags =
      (matchCase ? MATCH_CASE : 0) | (wholeWord ? MATCH_WHOLE_WORD : 0);

    const search = lib.FPDFText_FindStart(textPage, pointer, flags, 0);

    while (
      matches.length < MAX_MATCHES_PER_PAGE &&
      lib.FPDFText_FindNext(search)
    ) {
      const parts = lib.FPDFText_CountRects(
        textPage,
        lib.FPDFText_GetSchResultIndex(search),
        lib.FPDFText_GetSchCount(search),
      );

      const rects: PdfRect[] = [];

      for (let part = 0; part < parts; part += 1) {
        const box = readBox(lib, (...edges) =>
          lib.FPDFText_GetRect(textPage, part, ...edges),
        );

        if (box) {
          rects.push(geometry.shown(geometry.flat(...box)));
        }
      }

      matches.push(rects);
    }

    lib.FPDFText_FindClose(search);
  });

  return matches;
}

/** Opens the PDF held at `data`, which must stay there while the document is open. */
function openDocument(
  lib: WrappedPdfiumModule,
  data: number,
  length: number,
  password: string,
): PdfDocument {
  const doc = lib.FPDF_LoadMemDocument(data, length, password);

  if (!doc) {
    if (lib.FPDF_GetLastError() === PASSWORD_ERROR) {
      throw new PdfPasswordError();
    }

    throw new Error("This file is damaged or isn't a PDF.");
  }

  const pages = readPages(lib, doc);
  let isClosed = false;

  const sizeOf = (index: number) => {
    const size = pages[index];

    if (isClosed || !size) {
      throw new Error("The PDF is closed.");
    }

    return size;
  };

  return {
    pages,
    headings: readHeadings(lib, doc, pages),
    render: async (index, scale, turns = 0) =>
      renderPage(lib, doc, index, turnSize(sizeOf(index), turns), scale, turns),
    content: async (index) => {
      const size = sizeOf(index);

      return withPage(lib, doc, index, (page, textPage) => {
        const geometry = pageGeometry(lib, page, size);

        return {
          runs: textPage ? readRuns(lib, textPage, geometry) : [],
          links: readLinks(lib, doc, page, textPage, pages, geometry),
        };
      });
    },
    search: async (index, query, options) => {
      const size = sizeOf(index);

      return query === ""
        ? []
        : withPage(lib, doc, index, (page, textPage) =>
            textPage
              ? findMatches(
                  lib,
                  textPage,
                  pageGeometry(lib, page, size),
                  query,
                  options,
                )
              : [],
          );
    },
    close: () => {
      if (!isClosed) {
        isClosed = true;
        lib.FPDF_CloseDocument(doc);
      }
    },
  };
}

/** Starts PDFium from its WebAssembly binary and returns a function that loads PDFs. */
export async function createPdfium(wasmBinary: ArrayBuffer): Promise<LoadPdf> {
  const lib = await init({ wasmBinary });

  lib.PDFiumExt_Init();

  return (size) => {
    const { malloc, free } = lib.pdfium.wasmExports;
    // PDFium reads from this memory until the document closes.
    const data = malloc(size || 1);

    if (!data) {
      throw new Error("This PDF is too large to open on this device.");
    }

    let document: PdfDocument | null = null;
    let isFreed = false;

    return {
      write: (chunk, offset) => {
        if (isFreed || offset < 0 || offset + chunk.length > size) {
          throw new Error("The PDF changed while it was read.");
        }

        // Read each time, since allocating can replace the memory.
        heapOf(lib).set(chunk, data + offset);
      },
      open: async (password = "") => {
        if (isFreed) {
          throw new Error("The PDF is closed.");
        }

        document?.close();
        document = openDocument(lib, data, size, password);

        return document;
      },
      free: () => {
        if (!isFreed) {
          isFreed = true;
          document?.close();
          free(data);
        }
      },
    };
  };
}
