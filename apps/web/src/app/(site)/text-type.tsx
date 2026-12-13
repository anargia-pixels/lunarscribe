import { gsap } from "gsap";
import { useEffect, useRef, useState } from "react";

/*
 * Adapted from React Bits' TextType (https://reactbits.dev), MIT, trimmed to
 * typing one sentence once.
 */

/** Seconds per cursor fade. */
const CURSOR_BLINK_SECONDS = 0.5;

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Types `text` one character at a time over `durationMs`, behind a blinking cursor. */
export function TextType({
  text,
  durationMs,
}: {
  text: string;
  durationMs: number;
}) {
  const [typedLength, setTypedLength] = useState(0);
  const cursorRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (prefersReducedMotion()) {
      return;
    }

    const tween = gsap.fromTo(
      cursorRef.current,
      { opacity: 1 },
      {
        opacity: 0,
        duration: CURSOR_BLINK_SECONDS,
        repeat: -1,
        yoyo: true,
        ease: "power2.inOut",
      },
    );

    return () => {
      tween.kill();
    };
  }, []);

  useEffect(() => {
    if (typedLength >= text.length) {
      return;
    }

    // Reduced motion shows the whole sentence at once, behind a steady cursor.
    const isInstant = prefersReducedMotion();

    const timeout = setTimeout(
      () => setTypedLength((length) => (isInstant ? text.length : length + 1)),
      isInstant ? 0 : durationMs / text.length,
    );

    return () => clearTimeout(timeout);
  }, [typedLength, text, durationMs]);

  return (
    <span className="inline-block whitespace-pre-wrap">
      <span>{text.slice(0, typedLength)}</span>
      <span ref={cursorRef} className="ml-1 inline-block">
        _
      </span>
    </span>
  );
}
