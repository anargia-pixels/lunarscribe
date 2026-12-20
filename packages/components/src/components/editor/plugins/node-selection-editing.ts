import {
  $getSelection,
  $isNodeSelection,
  type LexicalEditor,
  type NodeKey,
} from "lexical";

type Registry = {
  listeners: Map<NodeKey, () => void>;
  unregister: () => void;
};

const registries = new WeakMap<LexicalEditor, Registry>();

/**
 * Calls `onSelect` when the focused, editable editor selects only the node `nodeKey`,
 * such as a math or diagram block to edit. Every node shares one update listener per
 * editor, so a buffer with hundreds of blocks reads the selection once per update.
 * Returns a function that removes the listener.
 */
export function registerNodeSelected(
  editor: LexicalEditor,
  nodeKey: NodeKey,
  onSelect: () => void,
) {
  let registry = registries.get(editor);

  if (!registry) {
    const listeners = new Map<NodeKey, () => void>();

    const unregister = editor.registerUpdateListener(({ editorState }) => {
      const key = editorState.read(() => {
        const selection = $getSelection();

        if (!$isNodeSelection(selection)) {
          return null;
        }

        const [node, ...rest] = selection.getNodes();

        return node && rest.length === 0 ? node.getKey() : null;
      });

      // Native textarea selection can clear Lexical's selection; blur closes editing.
      if (
        key !== null &&
        editor.isEditable() &&
        editor.getRootElement()?.contains(document.activeElement)
      ) {
        listeners.get(key)?.();
      }
    });

    registry = { listeners, unregister };
    registries.set(editor, registry);
  }

  const { listeners } = registry;
  listeners.set(nodeKey, onSelect);

  return () => {
    if (listeners.get(nodeKey) === onSelect) {
      listeners.delete(nodeKey);
    }

    if (listeners.size === 0) {
      registries.get(editor)?.unregister();
      registries.delete(editor);
    }
  };
}
