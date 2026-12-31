import { test } from "node:test";
import assert from "node:assert/strict";
import { allowed, refresh } from "../cache-release.mjs";

test("only fixed-domain page, preview, and discovery paths may be submitted", async () => {
  for (const path of ["/", "/blog/posts/hello/", "/dotfiles.md", "/og/blog-posts-x.png", "/pagefind/pagefind-entry.json"]) assert.ok(allowed(path));
  for (const path of ["/_astro/some/", "//elsewhere/", "/../", "https://other.invalid/", "/x?a=2", "/x#y", "/%2e%2e/", "/x.png", "/og/x/y.png", "/og/../x.png", "/og/x.svg", "/og/x.png?y", "/x.js", "*", {}]) assert.ok(!allowed(path));
  await assert.rejects(refresh(["/blog/", "//other.invalid/"], "0".repeat(32), "fixture"), /Invalid URL/);
});

test("refresh is deduplicated and cannot request a zone purge", async () => {
  let calls = 0;
  await refresh(["/", "/", "/blog/"], "0".repeat(32), "fixture", async (url, opts) => {
    calls++;
    assert.equal(url, "https://api.cloudflare.com/client/v4/zones/" + "0".repeat(32) + "/purge_cache");
    assert.equal(opts.redirect, "error");
    assert.deepEqual(JSON.parse(opts.body), { files: ["https://oponomarov.com/", "https://oponomarov.com/blog/"] });
    return Response.json({ success: true });
  });
  assert.equal(calls, 1);
  await assert.rejects(refresh(["/"], "0".repeat(32), "fixture", async () => Response.json({ success: false })), /rejected/);
});
