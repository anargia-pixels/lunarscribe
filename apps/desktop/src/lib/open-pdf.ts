import type {
  OpenPdf,
  PdfBitmap,
  PdfHeading,
  PdfPageSize,
} from "@lunarscribe/components/lib/pdf-engine";

export type PdfRequest =
  | { type: "open"; bytes: Uint8Array<ArrayBuffer> }
  | { type: "render"; id: number; page: number; scale: number };

export type PdfResponse =
  | { type: "opened"; pages: PdfPageSize[]; headings: PdfHeading[] }
  | { type: "rendered"; id: number; bitmap: PdfBitmap }
  /** A null `id` means the PDF itself failed to open. */
  | { type: "failed"; id: number | null; message: string };

type Waiting = {
  resolve: (bitmap: PdfBitmap) => void;
  reject: (error: Error) => void;
};

/** Opens a PDF in its own worker, so parsing and rendering never block the window. */
export const openPdf: OpenPdf = (bytes) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pdf-worker.ts", import.meta.url), {
      type: "module",
    });

    const waiting = new Map<number, Waiting>();
    let lastId = 0;

    const send = (request: PdfRequest) => worker.postMessage(request);

    const close = () => {
      worker.terminate();

      for (const render of waiting.values()) {
        render.reject(new Error("The PDF is closed."));
      }

      waiting.clear();
    };

    worker.addEventListener("error", () => {
      close();
      reject(new Error("The PDF renderer could not start."));
    });

    worker.addEventListener(
      "message",
      ({ data }: MessageEvent<PdfResponse>) => {
        if (data.type === "opened") {
          resolve({
            pages: data.pages,
            headings: data.headings,
            render: (page, scale) =>
              new Promise((done, fail) => {
                lastId += 1;
                waiting.set(lastId, { resolve: done, reject: fail });
                send({ type: "render", id: lastId, page, scale });
              }),
            close,
          });
        } else if (data.type === "rendered") {
          waiting.get(data.id)?.resolve(data.bitmap);
          waiting.delete(data.id);
        } else if (data.id === null) {
          close();
          reject(new Error(data.message));
        } else {
          waiting.get(data.id)?.reject(new Error(data.message));
          waiting.delete(data.id);
        }
      },
    );

    send({ type: "open", bytes });
  });
