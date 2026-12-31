import { parse } from "parse5";

const prose = new Set("p li h1 h2 h3 h4 h5 h6 th td dt dd figcaption caption blockquote summary".split(" "));
const inline = new Set("a span code kbd strong b em i u s del small time mark abbr cite var".split(" "));
// These rows lay out independent labels and actions with grid/flex gaps.
const rows = new Set(["article-row", "article-meta", "contact-meta", "page-source-actions", "toc__summary"]);

/** Astro can trim a newline on either side of an inline element. Inspect
 * emitted text nodes, including nested formatting and decoded entities. */
export function proseSpacingIssues(html) {
  const issues = [];
  let previous;
  function walk(node, inProse = false, inCode = false) {
    const tag = node.nodeName;
    if (tag === "#comment") return;
    if (tag === "#text") {
      if (!inProse || !node.value) return;
      const left = previous?.text ?? "";
      const right = node.value;
      // Technical nouns can take a plural suffix outside their code span.
      const plural = previous?.code && /^s\b/u.test(right);
      if (!plural && /[\p{L}\p{N}]$/u.test(left) && /^[\p{L}\p{N}]/u.test(right)) {
        issues.push(`Missing space: ${left.slice(-32)}|${right.slice(0, 32)}`);
      }
      if (/[.!?…]$/u.test(left) && /^\.(?:\s|$)/u.test(right)) {
        issues.push(`Duplicate punctuation: ${left.slice(-32)}.`);
      }
      previous = { text: right, code: inCode };
      return;
    }
    const boundary = !inline.has(tag);
    if (boundary) previous = undefined;
    if (["head", "pre", "script", "style", "svg", "template"].includes(tag)) return;
    const classes = node.attrs?.find(({ name }) => name === "class")?.value.split(/\s+/) ?? [];
    const check = (prose.has(tag) && !classes.some((name) => rows.has(name))) ||
      classes.includes("case-card-summary") || (!boundary && inProse);
    for (const child of node.childNodes ?? []) walk(child, check, inCode || tag === "code");
    if (boundary) previous = undefined;
  }
  walk(parse(html));
  return issues;
}
