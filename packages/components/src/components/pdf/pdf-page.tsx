import { Button } from "@lunarscribe/components/ui/button";
import { errorMessage } from "@lunarscribe/utils/error-message";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import type {
  PdfDocument,
  PdfLink,
  PdfLinkTarget,
  PdfPageContent,
  PdfPageSize,
  PdfRect,
} from "../../lib/pdf-engine";

import "./pdf-viewer.css";
import { PAGE_COLORS, type PdfPageColor } from "./pdf-view";

/** Waits this long before rendering, so pages scrolled straight past are skipped. */
const RENDER_DELAY_MS = 40;

const MAX_PIXEL_RATIO = 3;

/** Text is laid out at this many pixels per point, above any minimum font size, then scaled. */
const TEXT_SCALE = 4;

type BoxStyle = CSSProperties &
  Record<"--box-x" | "--box-y" | "--box-width" | "--box-height", string>;

const BOX_CLASS =
  "absolute top-(--box-y) left-(--box-x) h-(--box-height) w-(--box-width)";

/** Places the text layer, laid out unrotated, over a page shown `width` by `height`. */
function textTransform(
  rotation: number,
  width: number,
  height: number,
  scale: number,
) {
  const turned =
    rotation === 1
      ? `translate(${width}px, 0) rotate(90deg) `
      : rotation === 2
        ? `translate(${width}px, ${height}px) rotate(180deg) `
        : rotation === 3
          ? `translate(0, ${height}px) rotate(270deg) `
          : "";

  return `${turned}scale(${scale / TEXT_SCALE})`;
}

/** Selectable text over the bitmap, stretched so each line spans what is drawn. */
function TextLayer({
  content,
  size,
  scale,
}: {
  content: PdfPageContent;
  size: PdfPageSize;
  scale: number;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const isTurned = size.rotation % 2 === 1;
  const width = (isTurned ? size.height : size.width) * TEXT_SCALE;
  const height = (isTurned ? size.width : size.height) * TEXT_SCALE;

  useEffect(() => {
    const layer = layerRef.current;

    if (!layer) {
      return;
    }

    const lines = content.runs.map((run) => {
      const span = document.createElement("span");

      span.textContent = run.text;
      span.style.left = `${run.x * width}px`;
      span.style.top = `${run.y * height}px`;
      span.style.fontSize = `${run.height * height}px`;

      return { span, width: run.width * width };
    });

    // A break after each line keeps the lines apart in copied text.
    layer.replaceChildren(
      ...lines.flatMap((line) => [line.span, document.createElement("br")]),
    );

    // Every width is read before any is written, so the page lays out once.
    const measured = lines.map(({ span }) => span.offsetWidth);

    for (const [index, line] of lines.entries()) {
      const natural = measured[index];

      if (natural) {
        line.span.style.transform = `scaleX(${line.width / natural})`;
      }
    }

    return () => layer.replaceChildren();
  }, [content, width, height]);

  const layerStyle: CSSProperties &
    Record<"--text-width" | "--text-height" | "--text-transform", string> = {
    "--text-width": `${width}px`,
    "--text-height": `${height}px`,
    "--text-transform": textTransform(
      size.rotation,
      size.width * scale,
      size.height * scale,
      scale,
    ),
  };

  return (
    <div
      ref={layerRef}
      data-pdf-text
      className="h-(--text-height) w-(--text-width) transform-(--text-transform)"
      style={layerStyle}
    />
  );
}

/** A search match, drawn over the page. */
function Mark({ rect, isActive }: { rect: PdfRect; isActive: boolean }) {
  const style: BoxStyle = {
    "--box-x": `${rect.x * 100}%`,
    "--box-y": `${rect.y * 100}%`,
    "--box-width": `${rect.width * 100}%`,
    "--box-height": `${rect.height * 100}%`,
  };

  return (
    <div
      className={`${BOX_CLASS} pointer-events-none ${isActive ? "bg-primary/40 outline-primary outline-2" : "bg-highlight/40"}`}
      style={style}
    />
  );
}

function LinkButton({
  link: { rect, target },
  onFollow,
}: {
  link: PdfLink;
  onFollow: (target: PdfLinkTarget) => void;
}) {
  const label = "url" in target ? target.url : `Go to page ${target.page + 1}`;

  const style: BoxStyle = {
    "--box-x": `${rect.x * 100}%`,
    "--box-y": `${rect.y * 100}%`,
    "--box-width": `${rect.width * 100}%`,
    "--box-height": `${rect.height * 100}%`,
  };

  return (
    <Button
      variant="hotspot"
      size="fill"
      className={`${BOX_CLASS} min-w-0`}
      style={style}
      aria-label={label}
      title={label}
      onClick={() => onFollow(target)}
    />
  );
}

/**
 * One page: a sheet that renders its bitmap, text and links while it is near the
 * viewport, and marks the search matches on it.
 */
export function PdfPage({
  doc,
  index,
  size,
  scale,
  left,
  top,
  isHidden = false,
  pageColor,
  matches,
  activeMatch,
  onFollow,
}: {
  doc: PdfDocument;
  index: number;
  size: PdfPageSize;
  /** CSS pixels per point. */
  scale: number;
  /** The middle of the content unless given. */
  left?: number;
  top: number;
  /** Renders without showing, ready for a page turn. */
  isHidden?: boolean;
  pageColor: PdfPageColor;
  matches: PdfRect[][];
  activeMatch: PdfRect[] | null;
  onFollow: (target: PdfLinkTarget) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [content, setContent] = useState<PdfPageContent | null>(null);
  const pixelScale = scale * Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);

  useEffect(() => {
    let isCurrent = true;

    // The old bitmap stays on screen, stretched, until the new one replaces it.
    const timer = setTimeout(async () => {
      try {
        const bitmap = await doc.render(index, pixelScale);
        const canvas = canvasRef.current;

        if (!isCurrent || !canvas) {
          return;
        }

        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas
          .getContext("2d")
          ?.putImageData(
            new ImageData(bitmap.pixels, bitmap.width, bitmap.height),
            0,
            0,
          );
        setProblem(null);
      } catch (error) {
        if (isCurrent) {
          setProblem(errorMessage(error, "This page could not be shown."));
        }
      }
    }, RENDER_DELAY_MS);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [doc, index, pixelScale]);

  useEffect(() => {
    let isCurrent = true;

    const timer = setTimeout(async () => {
      try {
        const read = await doc.content(index);

        if (isCurrent) {
          setContent(read);
        }
      } catch (error) {
        // The page still shows; only its text and links are missing.
        console.error("Unable to read a PDF page's text.", error);
      }
    }, RENDER_DELAY_MS);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [doc, index]);

  const pageStyle: CSSProperties &
    Record<
      | "--page-left"
      | "--page-top"
      | "--page-width"
      | "--page-height"
      | "--page-paper",
      string
    > = {
    "--page-left": left === undefined ? "50%" : `${left}px`,
    "--page-top": `${top}px`,
    "--page-width": `${size.width * scale}px`,
    "--page-height": `${size.height * scale}px`,
    "--page-paper": PAGE_COLORS[pageColor].paper,
  };

  return (
    <figure
      aria-label={`Page ${index + 1}`}
      data-page={index}
      className={`absolute top-(--page-top) left-(--page-left) isolate h-(--page-height) w-(--page-width) overflow-hidden bg-(--page-paper) shadow-sm ${left === undefined ? "-translate-x-1/2" : ""} ${isHidden ? "invisible" : ""}`}
      style={pageStyle}
    >
      <canvas
        ref={canvasRef}
        // Inverting then turning the hue back keeps colors close to their own. Sepia
        // multiplies the page into its cream paper.
        className={`size-full ${pageColor === "dark" ? "hue-rotate-180 invert" : ""} ${pageColor === "sepia" ? "mix-blend-multiply" : ""}`}
      />
      {content && <TextLayer content={content} size={size} scale={scale} />}
      {matches.map((rects) =>
        rects.map((rect) => (
          <Mark
            key={`${rect.x}:${rect.y}:${rect.width}`}
            rect={rect}
            isActive={rects === activeMatch}
          />
        )),
      )}
      {content?.links.map((link) => (
        <LinkButton
          key={`${link.rect.x}:${link.rect.y}:${link.rect.width}`}
          link={link}
          onFollow={onFollow}
        />
      ))}
      {problem && (
        <p
          className={`absolute inset-0 p-4 text-center text-xs ${pageColor === "dark" ? "text-white" : "text-black"}`}
        >
          {problem}
        </p>
      )}
    </figure>
  );
}
