import {
  type PdfBitmap,
  type PdfDocument,
  type PdfHeading,
  type PdfPageContent,
  type PdfPageSize,
  PdfPasswordError,
  type PdfRect,
  type PdfSearchOptions,
} from "@lunarscribe/components/lib/pdf-engine";

/** A call on the open document. */
export type PdfQuestion =
  | { type: "render"; page: number; scale: number; turns?: number }
  | { type: "content"; page: number }
  | {
      type: "search";
      page: number;
      query: string;
      options: PdfSearchOptions;
    };

export type PdfRequest =
  | { type: "open"; bytes: Uint8Array<ArrayBuffer>; password?: string }
  | (PdfQuestion & { id: number });

export type PdfAnswer =
  | { type: "rendered"; bitmap: PdfBitmap }
  | { type: "content"; content: PdfPageContent }
  | { type: "found"; matches: PdfRect[][] };

export type PdfResponse =
  | { type: "opened"; pages: PdfPageSize[]; headings: PdfHeading[] }
  | { type: "locked" }
  | (PdfAnswer & { id: number })
  /** A null `id` means the PDF itself failed to open. */
  | { type: "failed"; id: number | null; message: string };

type Waiting = {
  resolve: (answer: PdfAnswer) => void;
  reject: (error: Error) => void;
};

/** Opens a PDF in its own worker, so parsing and rendering never block the window. */
export function openPdf(
  bytes: Uint8Array<ArrayBuffer>,
  password?: string,
): Promise<PdfDocument> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pdf-worker.ts", import.meta.url), {
      type: "module",
    });

    const waiting = new Map<number, Waiting>();
    let lastId = 0;
    let isClosed = false;

    const send = (request: PdfRequest) => worker.postMessage(request);

    const close = () => {
      isClosed = true;
      worker.terminate();

      for (const call of waiting.values()) {
        call.reject(new Error("The PDF is closed."));
      }

      waiting.clear();
    };

    const ask = (question: PdfQuestion) =>
      new Promise<PdfAnswer>((done, fail) => {
        if (isClosed) {
          fail(new Error("The PDF is closed."));

          return;
        }

        lastId += 1;
        waiting.set(lastId, { resolve: done, reject: fail });
        send({ ...question, id: lastId });
      });

    const document = (
      pages: PdfPageSize[],
      headings: PdfHeading[],
    ): PdfDocument => ({
      pages,
      headings,
      render: async (page, scale, turns) => {
        const answer = await ask({ type: "render", page, scale, turns });

        if (answer.type !== "rendered") {
          throw new Error("The PDF renderer answered out of turn.");
        }

        return answer.bitmap;
      },
      content: async (page) => {
        const answer = await ask({ type: "content", page });

        if (answer.type !== "content") {
          throw new Error("The PDF renderer answered out of turn.");
        }

        return answer.content;
      },
      search: async (page, query, options) => {
        const answer = await ask({ type: "search", page, query, options });

        if (answer.type !== "found") {
          throw new Error("The PDF renderer answered out of turn.");
        }

        return answer.matches;
      },
      close,
    });

    worker.addEventListener("error", () => {
      close();
      reject(new Error("The PDF renderer could not start."));
    });

    worker.addEventListener(
      "message",
      ({ data }: MessageEvent<PdfResponse>) => {
        if (data.type === "opened") {
          resolve(document(data.pages, data.headings));
        } else if (data.type === "locked") {
          close();
          reject(new PdfPasswordError());
        } else if (data.type !== "failed") {
          waiting.get(data.id)?.resolve(data);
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

    send({ type: "open", bytes, password });
  });
}
