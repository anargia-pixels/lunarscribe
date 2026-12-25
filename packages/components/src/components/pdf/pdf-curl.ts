/**
 * Draws one page of a book curling over its spine. The leaf is wrapped around a cylinder
 * that rolls from its free edge to the spine, drawn as thin vertical strips.
 */

/** Width of the strips the curl is drawn in, in CSS pixels. */
const STRIP = 3;

/** The curl's largest radius, as a share of the page width. */
const RADIUS = 0.15;

/** A page picture, already on its paper, and where it lies. */
export type CurlSheet = {
  image: HTMLCanvasElement;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type Curl = {
  /** Pages the turn leaves in place, and the page it uncovers. */
  still: CurlSheet[];
  /** The turning page as it lies before the turn: its left edge is the spine. */
  front: CurlSheet;
  /**
   * The other side of the turning page, laid out as it reads once turned: its right edge
   * is the spine.
   */
  back: HTMLCanvasElement;
  /** Uses light shading, as dark shadows vanish on dark paper. */
  isDark: boolean;
};

function drawSheet(context: CanvasRenderingContext2D, sheet: CurlSheet) {
  context.drawImage(sheet.image, sheet.x, sheet.y, sheet.width, sheet.height);
}

/** A horizontal shadow from `from`, fading out by `to`. */
function shadow(
  context: CanvasRenderingContext2D,
  from: number,
  to: number,
  y: number,
  height: number,
  opacity: number,
) {
  if (Math.abs(to - from) < 1) {
    return;
  }

  const gradient = context.createLinearGradient(from, 0, to, 0);

  gradient.addColorStop(0, `rgb(0 0 0 / ${opacity})`);
  gradient.addColorStop(1, "rgb(0 0 0 / 0)");
  context.fillStyle = gradient;
  context.fillRect(Math.min(from, to), y, Math.abs(to - from), height);
}

/**
 * Draws the turn at `progress`, from 0, the page lying flat on its side of the spine, to
 * 1, the page lying flat on the other.
 */
export function drawCurl(
  context: CanvasRenderingContext2D,
  { still, front, back, isDark }: Curl,
  progress: number,
) {
  const { x: spine, y, width, height } = front;
  const lift = Math.sin(Math.PI * progress);
  const radius = width * RADIUS * lift;
  // Placed so the free edge moves evenly from one side of the book to the other.
  const fold = Math.max(0, width * (1 - progress) - (Math.PI * radius) / 2);
  const bend = fold + Math.PI * radius;

  for (const sheet of still) {
    drawSheet(context, sheet);
  }

  /** Draws the strip of the leaf from `start` to `end`, measured from the spine. */
  const strip = (
    image: HTMLCanvasElement,
    isBack: boolean,
    start: number,
    end: number,
    left: number,
    drawnWidth: number,
  ) => {
    const perPixel = image.width / width;
    // The back reads from its far edge towards the spine.
    const source = (isBack ? width - end : start) * perPixel;
    const sourceWidth = (end - start) * perPixel;

    if (sourceWidth > 0.01 && drawnWidth > 0.01) {
      context.drawImage(
        image,
        source,
        0,
        sourceWidth,
        image.height,
        spine + left,
        y,
        // A hair wider, so no seams show between strips.
        drawnWidth + 0.5,
        height,
      );
    }
  };

  // The leaf's shadow on the page it uncovers.
  shadow(
    context,
    spine + Math.min(width, fold + radius),
    spine + Math.min(width, fold + radius * 2.5 + 16 * lift),
    y,
    height,
    0.3 * lift,
  );

  const flat = Math.min(width, fold);

  strip(front.image, false, 0, flat, 0, flat);

  const bent = Math.min(width, bend);

  for (let start = fold; start < bent; start += STRIP) {
    const end = Math.min(bent, start + STRIP);
    const angle = ((start + end) / 2 - fold) / radius;
    const from = fold + radius * Math.sin((start - fold) / radius);
    const to = fold + radius * Math.sin((end - fold) / radius);
    const isBack = angle > Math.PI / 2;
    const left = Math.min(from, to);
    const drawnWidth = Math.abs(to - from);

    strip(isBack ? back : front.image, isBack, start, end, left, drawnWidth);

    // Darkest where the paper stands upright; light catches it in dark pages.
    const tilt = isBack ? 1 + Math.cos(angle) : 1 - Math.cos(angle);

    context.fillStyle = `rgb(${isDark ? "255 255 255" : "0 0 0"} / ${0.22 * tilt})`;
    context.fillRect(spine + left, y, drawnWidth + 0.5, height);
  }

  if (bend < width) {
    // Past the half turn the paper lies flat again, folded back towards the spine.
    const edge = 2 * fold + Math.PI * radius - width;

    strip(back, true, bend, width, edge, width - bend);
    shadow(
      context,
      spine + edge,
      spine + edge - 14 * lift,
      y,
      height,
      0.25 * lift,
    );
  }
}
