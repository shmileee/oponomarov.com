import { readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const origin = "https://oponomarov.com";
const roots = new Set(["/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt", "/blog/feed.xml", "/blog/feed.css", "/pagefind/pagefind-entry.json"]);

// The build supplies paths only. Neither an untrusted URL nor an API endpoint
// can come from the posts, the previous release or the workflow dispatcher.
export function allowed(path) {
  return typeof path === "string" && (roots.has(path) || path === "/" ||
    /^\/og\/[A-Za-z0-9_-]+\.png$/.test(path) ||
    /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\/|\.md)$/.test(path) && !path.startsWith("/_astro/"));
}

export function publicPaths(dist) {
  const paths = new Set(roots);
  for (const name of readdirSync(dist, { recursive: true })) {
    const path = "/" + name.split(sep).join("/");
    // A title or description edit also changes its social preview at a stable URL.
    if (path.endsWith(".md") || (path.startsWith("/og/") && path.endsWith(".png"))) paths.add(path);
    if (!path.endsWith("/index.html")) continue;
    const html = readFileSync(join(dist, name), "utf8");
    // Include a redirect if its predecessor was recently a cached article.
    if (!html.includes('<meta http-equiv="refresh"') || /^\/(blog|case-studies|dotfiles)\//.test(path)) {
      paths.add(path.slice(0, -"index.html".length));
    }
  }
  for (const path of paths) {
    if (!allowed(path)) throw new Error("Unexpected cache path: " + path);
  }
  return [...paths].sort();
}

export async function refresh(paths, zone, token, request = fetch) {
  if (!Array.isArray(paths) || !paths.length || !paths.every(allowed)) throw new Error("Invalid URL list");
  if (!/^[a-f0-9]{32}$/.test(zone) || !token) throw new Error("Missing Cloudflare purge credentials");
  const urls = [...new Set(paths)].map((path) => origin + path);
  for (let i = 0; i < urls.length; i += 25) {
    const files = urls.slice(i, i + 25);
    for (let retry = 0; ; retry++) {
      const response = await request(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ files }),
      });
      if ((response.status === 429 || response.status >= 500) && retry < 2) {
        await sleep(5000 * (retry + 1));
        continue;
      }
      if (!response.ok || !(await response.json()).success) throw new Error("Cloudflare purge rejected, HTTP " + response.status);
      break;
    }
    if (i + 25 < urls.length) await sleep(1200);
  }
  console.log("Cloudflare accepted targeted refresh for " + urls.length + " URLs.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "list") {
    console.log(JSON.stringify(publicPaths(join(import.meta.dirname, "../dist"))));
  } else if (process.argv[2] === "refresh") {
    const { CACHE_PATHS, CF_ZONE_ID, CF_CACHE_PURGE_TOKEN } = process.env;
    if (CF_CACHE_PURGE_TOKEN) await refresh(JSON.parse(CACHE_PATHS), CF_ZONE_ID, CF_CACHE_PURGE_TOKEN);
    else console.log("::notice::No cache token configured. Serving cached pages until their normal expiration.");
  } else throw new Error("Expected list or refresh");
}
