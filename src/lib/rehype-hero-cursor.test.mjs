import assert from "node:assert/strict";
import { test } from "node:test";
import rehypeHeroCursor from "./rehype-hero-cursor.mjs";

const element = (tagName, children = [], properties = {}) => ({ type: "element", tagName, properties, children });
const text = (value) => ({ type: "text", value });
const cursor = () => element("span", [], { className: ["hero-cursor"], ariaHidden: "true" });
const heading = (...children) => ({ type: "root", children: [element("h1", children)] });

test("drops the authored full stop before the mark", () => {
  // Given
  const tree = heading(text("A workstation I can rebuild."), cursor());
  // When
  rehypeHeroCursor()(tree);
  // Then
  assert.equal(tree.children[0].children[0].value, "A workstation I can rebuild");
});

test("drops it in authored block HTML that arrives as one raw node", () => {
  // Given
  const tree = { type: "root", children: [{ type: "raw", value: '<section class="hero">\n  <h1>A workstation I can rebuild.<span class="hero-cursor" aria-hidden="true"></span></h1>\n  <p>Ends here.</p>' }] };
  // When
  rehypeHeroCursor()(tree);
  // Then
  assert.equal(tree.children[0].value, '<section class="hero">\n  <h1>A workstation I can rebuild<span class="hero-cursor" aria-hidden="true"></span></h1>\n  <p>Ends here.</p>');
});

test("leaves a heading without a full stop and other punctuation alone", () => {
  // Given
  const plain = heading(text("Engineering notes"), cursor());
  const question = heading(text("Why rebuild?"), cursor());
  // When
  rehypeHeroCursor()(plain);
  rehypeHeroCursor()(question);
  // Then
  assert.equal(plain.children[0].children[0].value, "Engineering notes");
  assert.equal(question.children[0].children[0].value, "Why rebuild?");
});

test("keeps a full stop that is not directly before the mark", () => {
  // Given
  const tree = heading(text("v1.2 notes"), cursor());
  // When
  rehypeHeroCursor()(tree);
  // Then
  assert.equal(tree.children[0].children[0].value, "v1.2 notes");
});
