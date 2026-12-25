import wasmUrl from "@embedpdf/pdfium/pdfium.wasm?url";
import {
  createPdfium,
  type PdfDocument,
} from "@lunarscribe/components/lib/pdf-engine";
import { errorMessage } from "@lunarscribe/utils/error-message";

import type { PdfRequest, PdfResponse } from "./open-pdf";

/** Each worker holds one PDF, so ending the worker frees all of its memory. */
let doc: PdfDocument | null = null;

async function answer(request: PdfRequest) {
  if (request.type === "open") {
    const open = await createPdfium(await (await fetch(wasmUrl)).arrayBuffer());

    doc = await open(request.bytes);
    post({
      type: "opened",
      pages: doc.pages,
      headings: doc.headings,
    });

    return;
  }

  if (!doc) {
    throw new Error("The PDF is closed.");
  }

  const bitmap = await doc.render(request.page, request.scale);

  // Transferred, so the pixels are moved rather than copied.
  post({ type: "rendered", id: request.id, bitmap }, [bitmap.pixels.buffer]);
}

function post(response: PdfResponse, transfer: Transferable[] = []) {
  self.postMessage(response, { transfer });
}

self.addEventListener("message", ({ data }: MessageEvent<PdfRequest>) => {
  answer(data).catch((error) =>
    post({
      type: "failed",
      id: data.type === "render" ? data.id : null,
      message: errorMessage(error, "The PDF could not be read."),
    }),
  );
});
