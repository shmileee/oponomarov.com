import { test } from "node:test";
import assert from "node:assert/strict";
import rehypeHeadingAnchors from "./rehype-heading-anchors.mjs";

test("the edited ECR heading keeps its published section link only in that article", () => {
  const title = "Granting read access across the organization";
  const article = "2024-12-12-setting-up-pull-through-cache-repositories-in-aws-ecr.md";
  for (const [path, id] of [
    [article, "letting-the-organisation-read"],
    ["another-article.md", "granting-read-access-across-the-organization"],
  ]) {
    const heading = { type: "element", tagName: "h2", properties: {}, children: [{ type: "text", value: title }] };
    rehypeHeadingAnchors()({ type: "root", children: [heading] }, { path, history: [path], data: {} });
    assert.equal(heading.properties.id, id);
    const anchor = heading.children.at(-1);
    assert.equal(anchor.properties.href, "#" + id);
    assert.equal(anchor.properties.ariaLabel, "Link to “" + title + "”");
  }
});
