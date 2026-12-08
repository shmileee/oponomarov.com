/**
 * The hero mark is drawn as a square full stop (primitives.css), so a heading
 * written with its own full stop before the mark would end in two. Authored
 * block HTML reaches rehype as one opaque `raw` node (see rehype-images.mjs),
 * so that shape is rewritten as text.
 */
const RAW_STOP = /\.(\s*<span\b[^>]*\bclass="[^"]*\bhero-cursor\b)/g;

export default function rehypeHeroCursor() {
  /** @param {import("hast").Root} tree */
  return (tree) => {
    /** @param {import("hast").Parents} parent */
    const walk = (parent) => {
      parent.children.forEach((node, index) => {
        if (node.type === "raw") {
          node.value = node.value.replace(RAW_STOP, "$1");
          return;
        }
        if (node.type !== "element") return;
        const previous = parent.children[index - 1];
        const classes = node.properties?.className;
        if (Array.isArray(classes) && classes.includes("hero-cursor") && previous?.type === "text") {
          previous.value = previous.value.replace(/\.\s*$/, "");
        }
        walk(node);
      });
    };
    walk(tree);
  };
}
