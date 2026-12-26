import wasmUrl from "@embedpdf/pdfium/pdfium.wasm?url";
import {
  createPdfium,
  type PdfDocument,
  PdfPasswordError,
} from "@lunarscribe/components/lib/pdf-engine";
import { errorMessage } from "@lunarscribe/utils/error-message";

import type { PdfRequest, PdfResponse } from "./open-pdf";

/** Each worker holds one PDF, so ending the worker frees all of its memory. */
let doc: PdfDocument | null = null;

async function open(bytes: Uint8Array, password: string | undefined) {
  const load = await createPdfium(await (await fetch(wasmUrl)).arrayBuffer());
  const file = load(bytes.length);

  file.write(bytes, 0);
  doc = await file.open(password);
  post({ type: "opened", pages: doc.pages, headings: doc.headings });
}

async function answer(request: PdfRequest) {
  if (request.type === "open") {
    await open(request.bytes, request.password);

    return;
  }

  if (!doc) {
    throw new Error("The PDF is closed.");
  }

  const { id, page } = request;

  if (request.type === "render") {
    const bitmap = await doc.render(page, request.scale, request.turns);

    // Transferred, so the pixels are moved rather than copied.
    post({ type: "rendered", id, bitmap }, [bitmap.pixels.buffer]);
  } else if (request.type === "content") {
    post({ type: "content", id, content: await doc.content(page) });
  } else {
    post({
      type: "found",
      id,
      matches: await doc.search(page, request.query, request.options),
    });
  }
}

function post(response: PdfResponse, transfer: Transferable[] = []) {
  self.postMessage(response, { transfer });
}

self.addEventListener("message", ({ data }: MessageEvent<PdfRequest>) => {
  answer(data).catch((error) =>
    post(
      error instanceof PdfPasswordError
        ? { type: "locked" }
        : {
            type: "failed",
            id: data.type === "open" ? null : data.id,
            message: errorMessage(error, "The PDF could not be read."),
          },
    ),
  );
});
