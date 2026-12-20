import { $convertToMarkdownString } from "@lexical/markdown";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { type EditorState, HISTORY_MERGE_TAG } from "lexical";
import { useEffect, useEffectEvent } from "react";

import { MARKDOWN_TRANSFORMERS } from "./markdown-transformers";

/** Typing pause before the editor converts its content to markdown. */
const EXPORT_DELAY_MS = 300;

/**
 * Reports the editor content as markdown once typing pauses. Converting a large document
 * takes tens of milliseconds, too slow to run on every keystroke. A pending change is
 * reported at once before anything can read old markdown: a key with Ctrl, Cmd or Alt
 * (save, close and switch shortcuts), a press outside the editor, focus leaving the
 * editor or window, the page hiding, and unmount.
 */
export function MarkdownChangePlugin({
  onChange,
}: {
  onChange: (markdown: string) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const report = useEffectEvent(onChange);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Kept from the last update, so unmount reads it even after the editor is disposed.
    let pendingState: EditorState | null = null;

    const flush = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }

      if (pendingState === null) {
        return;
      }

      const state = pendingState;
      pendingState = null;

      report(
        state.read(() =>
          $convertToMarkdownString(MARKDOWN_TRANSFORMERS, undefined, true),
        ),
      );
    };

    // Same filter as Lexical's OnChangePlugin with `ignoreSelectionChange`.
    const unregisterUpdate = editor.registerUpdateListener(
      ({ editorState, dirtyElements, dirtyLeaves, prevEditorState, tags }) => {
        if (
          (dirtyElements.size === 0 && dirtyLeaves.size === 0) ||
          tags.has(HISTORY_MERGE_TAG) ||
          prevEditorState.isEmpty()
        ) {
          return;
        }

        pendingState = editorState;

        if (timer !== null) {
          clearTimeout(timer);
        }

        timer = setTimeout(flush, EXPORT_DELAY_MS);
      },
    );

    // Runs in the window's capture phase, before the app's shortcut listeners.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        flush();
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      const root = editor.getRootElement();

      if (!(event.target instanceof Node) || !root?.contains(event.target)) {
        flush();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flush();
      }
    };

    let rootElement: HTMLElement | null = null;

    const unregisterRoot = editor.registerRootListener((root) => {
      rootElement?.removeEventListener("focusout", flush);
      rootElement = root;
      rootElement?.addEventListener("focusout", flush);
    });

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", flush);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      unregisterUpdate();
      unregisterRoot();
      rootElement?.removeEventListener("focusout", flush);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", flush);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      flush();
    };
  }, [editor]);

  return null;
}
