import { toast } from "@lunarscribe/components/ui/toast";
import { resolveRelativeImagePath } from "@lunarscribe/utils/images";
import { baseNameOf, folderOf } from "@lunarscribe/utils/saved-paths";

import { useBufferStore } from "@/stores/buffer-store";

/** The buffer a link was clicked in; its file's folder anchors relative links. */
export type LinkSource = {
  fileName: string | null;
  folder: string;
  externalPath: string | null;
};

/** The file a link is opening, and the heading to jump to once its editor mounts. */
let pending: LinkedSection | null = null;

type LinkedSection = {
  fileName: string | null;
  externalPath: string | null;
  section: string;
};

/** The `#section` of the link that opened `buffer`, read once when its editor mounts. */
export function takeLinkedSection(buffer: LinkSource) {
  if (
    pending === null ||
    pending.fileName !== buffer.fileName ||
    pending.externalPath !== buffer.externalPath
  ) {
    return null;
  }

  const { section } = pending;

  pending = null;

  return section;
}

/** `path` and, for a name without an extension, the markdown file it means. */
function withMarkdownExtension(path: string) {
  return baseNameOf(path).includes(".") ? [path] : [path, `${path}.md`];
}

/** The saved file `path` points to from `folder`, else from the top level. */
async function findSavedFile(folder: string, path: string) {
  const { files } = await window.lunarscribe.listFiles();
  const saved = new Set(files);

  for (const base of [folder, ""]) {
    for (const candidate of withMarkdownExtension(path)) {
      const name = resolveRelativeImagePath(base, candidate);

      if (name !== null && saved.has(name)) {
        return name;
      }
    }
  }

  return null;
}

/**
 * Opens the file a relative link in `source` points to, jumping to `section` once its
 * editor mounts. Links in an external file resolve next to it on disk.
 */
export async function openFileLink(
  source: LinkSource,
  path: string,
  section: string | null,
) {
  const { openFile, openExternalFiles } = useBufferStore.getState();

  if (source.externalPath !== null) {
    const url = new URL(path, `file://${encodeURI(source.externalPath)}`);
    const linked = decodeURIComponent(url.pathname);

    pending =
      section === null
        ? null
        : { fileName: null, externalPath: linked, section };
    await openExternalFiles([linked]);

    return;
  }

  const folder =
    source.fileName === null ? source.folder : folderOf(source.fileName);

  const name = await findSavedFile(folder, path);

  if (name === null) {
    toast.add({
      type: "error",
      title: "File not found",
      description: `Lunarscribe couldn't find “${path}”.`,
    });

    return;
  }

  pending =
    section === null ? null : { fileName: name, externalPath: null, section };
  await openFile(name);
}
