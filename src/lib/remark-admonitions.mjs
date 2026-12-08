const variants = new Map([
  ["note", { kind: "note", title: "Note" }],
  ["info", { kind: "note", title: "Note" }],
  ["tip", { kind: "tip", title: "Tip" }],
  ["important", { kind: "important", title: "Important" }],
  ["warning", { kind: "warning", title: "Warning" }],
  ["warn", { kind: "warning", title: "Warning" }],
  ["caution", { kind: "caution", title: "Caution" }],
  ["danger", { kind: "danger", title: "Danger" }],
  ["critical", { kind: "critical", title: "Critical" }],
]);

const markerPattern = /^\s*\[!([a-z]+)\][ \t]*/i;

/* The title is the rest of the marker's line, which may hold code or links;
   anything on the lines below it in the same paragraph is body. */
const splitFirstLine = (nodes) => {
  for (const [index, node] of nodes.entries()) {
    if (node.type === "break") return [nodes.slice(0, index), nodes.slice(index + 1)];
    if (node.type !== "text" || !node.value.includes("\n")) continue;
    const cut = node.value.indexOf("\n");
    const head = node.value.slice(0, cut).trimEnd();
    const tail = node.value.slice(cut + 1);
    return [
      [...nodes.slice(0, index), ...(head ? [{ type: "text", value: head }] : [])],
      [...(tail ? [{ type: "text", value: tail }] : []), ...nodes.slice(index + 1)],
    ];
  }
  return [nodes, []];
};

const transformChildren = (parent) => {
  if (!Array.isArray(parent.children)) return;

  for (const node of parent.children) {
    if (node.type === "blockquote") {
      const marker = node.children?.[0];
      const [first, ...inline] = marker?.type === "paragraph" ? marker.children ?? [] : [];
      const match = first?.type === "text" ? first.value.match(markerPattern) : null;
      const variant = match ? variants.get(match[1].toLowerCase()) : undefined;

      if (variant) {
        const rest = first.value.slice(match[0].length);
        const [titleNodes, bodyNodes] = splitFirstLine([...(rest ? [{ type: "text", value: rest }] : []), ...inline]);
        const hasTitle = titleNodes.some((child) => child.type !== "text" || child.value.trim());
        node.data = {
          ...node.data,
          hName: "aside",
          hProperties: {
            className: ["op-admonition", `op-admonition--${variant.kind}`],
            dataAdmonition: variant.kind,
            role: "note",
          },
        };
        node.children = [
          {
            type: "paragraph",
            /* One span, because the header is a flex row: bare text and a
               code span would each become a flex item with the gap between. */
            children: [{
              type: "admonitionTitle",
              data: { hName: "span" },
              children: hasTitle ? titleNodes : [{ type: "text", value: variant.title }],
            }],
            data: {
              hName: "header",
              hProperties: { className: ["op-admonition__title"] },
            },
          },
          ...(bodyNodes.length ? [{ type: "paragraph", children: bodyNodes }] : []),
          ...node.children.slice(1),
        ];
      }
    }

    transformChildren(node);
  }
};

export default function remarkAdmonitions() {
  return transformChildren;
}
