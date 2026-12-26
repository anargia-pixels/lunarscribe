import { OutlineSidebar } from "@lunarscribe/components/sidebar/outline-sidebar";
import { isPdfFileName } from "@lunarscribe/utils/file-kinds";

import { useBufferStore } from "@/stores/buffer-store";
import { useSidebarStore } from "@/stores/sidebar-store";

/** The outline sidebar for the shown markdown buffer or PDF. */
export function AppOutlineSidebar() {
  // Select the kind alone, so typing in the buffer does not re-render the outline.
  const isMarkdown = useBufferStore(
    (state) =>
      state.viewedFile === null &&
      state.buffers.find(({ id }) => id === state.activeId)?.kind ===
        "markdown",
  );

  const isPdf = useBufferStore(
    (state) => state.viewedFile !== null && isPdfFileName(state.viewedFile),
  );

  const open = useSidebarStore((state) => state.outlineOpen);
  const setOpen = useSidebarStore((state) => state.setOutlineOpen);
  const width = useSidebarStore((state) => state.outlineWidth);
  const setWidth = useSidebarStore((state) => state.setOutlineWidth);
  const outline = useSidebarStore((state) => state.outline);

  if (!isMarkdown && !isPdf) {
    return null;
  }

  return (
    <OutlineSidebar
      open={open}
      onOpenChange={setOpen}
      width={width}
      onWidthChange={setWidth}
      headings={outline?.headings ?? []}
      activeKey={outline?.activeKey ?? null}
      onSelect={(key) => outline?.goToHeading(key)}
      emptyText={isPdf ? "This PDF has no table of contents." : undefined}
    />
  );
}
