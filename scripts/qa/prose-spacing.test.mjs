import test from "node:test";
import assert from "node:assert/strict";
import { proseSpacingIssues } from "./prose-spacing.mjs";

test("catches both sides of links, including nested markup and Unicode", () => {
  const html = '<p>The<a href="/"><strong>case study</strong></a>explains</p><ul><li>до<em>слова</em></li></ul>';
  assert.equal(proseSpacingIssues(html).length, 3);
});

test("catches a repeated period after a linked title", () => {
  assert.equal(proseSpacingIssues('<p>Moved to <a href="/">Let’s talk.</a>.</p>').length, 1);
});

test("allows punctuation, explicit breaks, nonbreaking spaces and technical suffixes", () => {
  assert.deepEqual(proseSpacingIssues(`
    <p>Read&nbsp;<a href="/">this</a>, then <strong>that</strong>.</p>
    <p>Two <code>Application</code>s<br>run on <em>Linux</em>-based hosts.</p>
    <pre><code><span>one</span><span>two</span></code></pre>
    <p class="page-source-actions"><a>View source</a><a>Edit this page</a></p>
    <h2>Section<a class="heading-anchor" href="#section"></a></h2>
  `), []);
});
