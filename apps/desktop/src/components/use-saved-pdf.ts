import type { PdfSource } from "@lunarscribe/components/pdf/pdf-viewer";
import { useEffect, useState } from "react";

/**
 * The PDF viewer's source for the saved PDF `name`, read again only when that file
 * changes; null while it loads or when no PDF is shown.
 */
export function useSavedPdf(name: string | null) {
  const [read, setRead] = useState<{ name: string; source: PdfSource } | null>(
    null,
  );

  useEffect(() => {
    if (name === null) {
      return;
    }

    let isCurrent = true;
    let modifiedAt: number | null = null;

    const load = async () => {
      try {
        const file = await window.lunarscribe.readPdf(name, modifiedAt);

        if (!isCurrent || file.status === "unchanged") {
          return;
        }

        modifiedAt = file.status === "ready" ? file.modifiedAt : null;
        setRead({
          name,
          source:
            file.status === "ready"
              ? { status: "ready", bytes: file.bytes }
              : { status: "missing" },
        });
      } catch {
        if (isCurrent) {
          setRead({
            name,
            source: {
              status: "unavailable",
              reason: "The PDF file couldn't be read.",
            },
          });
        }
      }
    };

    void load();

    const unsubscribe = window.lunarscribe.onFilesChanged(() => void load());

    return () => {
      isCurrent = false;
      unsubscribe();
      setRead(null);
    };
  }, [name]);

  return read?.name === name ? read.source : null;
}
