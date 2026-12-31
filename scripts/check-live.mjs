import { appendFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { performance } from "node:perf_hooks";

const origin = "https://oponomarov.com";
const agent = "oponomarov.com availability check/1.0 (+https://oponomarov.com/)";
const rows = [];
const failures = [];
const assert = (condition, message) => { if (!condition) throw new Error(message); };

async function check(path, validate) {
  const url = new URL(path, origin);
  assert(url.origin === origin && url.pathname === path, "Unexpected path");
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const start = performance.now();
      const response = await fetch(url, {
        headers: { "User-Agent": agent }, redirect: "manual", signal: AbortSignal.timeout(12000),
      });
      const ms = Math.round(performance.now() - start);
      assert(response.status === 200, "HTTP " + response.status);
      const text = await response.text();
      validate(text);
      const cache = response.headers.get("cf-cache-status") ?? "–";
      rows.push(`| ${path} | 200 | ${ms} | ${cache} | ${attempt} |`);
      console.log(path, 200, ms + " ms", cache);
      return text;
    } catch (error) {
      console.warn(path, attempt, error.message);
      if (attempt < 3) await sleep(5000 * attempt);
      else {
        failures.push(path);
        rows.push(`| ${path} | Failed | – | – | 3 |`);
        console.error(`::error::${path} failed after three attempts: ${error.message}`);
      }
    }
  }
  return "";
}

function page(path) {
  return check(path, (text) => {
    assert(text.includes('<main') && text.includes('<h1'), "Missing page content");
    assert(text.includes(`rel="canonical" href="${origin}${path}"`), "Wrong canonical URL");
    assert(!/name="robots" content="[^"]*noindex/i.test(text), "Page marked noindex");
  });
}

const home = await page("/");
await page("/blog/");
await check("/robots.txt", (s) => assert(/Allow:\s*\//i.test(s) && s.includes(origin + "/sitemap.xml"), "Robots policy or sitemap missing"));
const map = await check("/sitemap.xml", (s) => assert(s.includes("<urlset") && s.includes("<loc>" + origin + "/</loc>"), "Missing site map"));
const feed = await check("/blog/feed.xml", (s) => assert(s.includes("<item>") && s.includes("<rss"), "Empty feed"));
const llms = await check("/llms.txt", (s) => assert(s.includes("[Original page](" + origin + "/"), "Source links missing"));
const post = feed.match(/<item>[^]*?<link>https:\/\/oponomarov\.com(\/blog\/posts\/[\w-]+\/)<\/link>/)?.[1];
if (post) {
  await page(post);
  await check(post.slice(0, -1) + ".md", (s) => assert(s.includes("Canonical: " + origin + post), "Wrong source URL"));
  if (!map.includes("<loc>" + origin + post + "</loc>") || !llms.includes("[Original page](" + origin + post + ")")) {
    // Separate resources can legitimately be cached for different portions of ten minutes.
    console.warn("::warning::Latest post differs across discovery files. Check the next run after cache refresh.");
  }
} else failures.push("Latest article link in RSS");
const sheet = home.match(/rel="stylesheet" href="(\/_astro\/[\w.-]+\.css)"/)?.[1];
if (sheet) await check(sheet, (s) => assert(s.includes("@font-face") && s.includes("@layer"), "Stylesheet missing"));
else failures.push("Home stylesheet link");
const summary = [
  "## oponomarov.com", "", "Measured from the runner. Time includes the connection and response headers.", "",
  "| Path | HTTP | Time (ms) | Cloudflare | Attempt |", "|---|---:|---:|---|---:|", ...rows, "",
  failures.length ? "Failed checks: " + failures.join(", ") : "All checks passed.", "",
].join("\n");
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (failures.length) {
  console.error("Failed checks", failures);
  process.exitCode = 1;
}
