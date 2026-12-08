import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkAdmonitions from "./remark-admonitions.mjs";

const render = async (markdown) => {
  const processor = await createMarkdownProcessor({ syntaxHighlight: false, remarkPlugins: [remarkAdmonitions] });
  return (await processor.render(markdown)).code.replace(/\n/g, "");
};

test("a bare marker takes the kind's own title", async () => {
  assert.equal(
    await render("> [!NOTE]\n>\n> Body."),
    '<aside class="op-admonition op-admonition--note" data-admonition="note" role="note"><header class="op-admonition__title"><span>Note</span></header><p>Body.</p></aside>',
  );
});

test("text after the marker is the title", async () => {
  assert.match(await render("> [!TIP] Plain title\n>\n> Body."), /<header class="op-admonition__title"><span>Plain title<\/span><\/header><p>Body\.<\/p>/);
});

test("a title may carry a code span", async () => {
  assert.match(
    await render("> [!WARNING] Match `index.docker.io`\n>\n> Body."),
    /data-admonition="warning".*<span>Match <code>index\.docker\.io<\/code><\/span><\/header><p>Body\.<\/p>/,
  );
});

test("body text on the line right below the marker stays body", async () => {
  assert.match(await render("> [!NOTE]\n> Body on the next line."), /<span>Note<\/span><\/header><p>Body on the next line\.<\/p>/);
  assert.match(await render("> [!NOTE] Title\n> Body with `code`."), /<span>Title<\/span><\/header><p>Body with <code>code<\/code>\.<\/p>/);
});

test("an unknown kind stays a quote", async () => {
  assert.equal(await render("> [!BOGUS] x\n>\n> Body."), "<blockquote><p>[!BOGUS] x</p><p>Body.</p></blockquote>");
});
