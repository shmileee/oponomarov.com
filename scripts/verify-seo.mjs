import { ok, strictEqual as equal } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";

// verify-build checks the output against the source collections. This check
// compares what crawlers can actually discover across the published formats.
const origin = "https://oponomarov.com";
const dist = join(import.meta.dirname, "../dist");
const read = (file) => readFileSync(join(dist, file), "utf8");
const once = (values, label) => {
  equal(values.length, 1, `${label}: expected exactly one, found ${values.length}`);
  return values[0];
};
const add = (map, key, value, label) => {
  ok(key?.trim(), `${value}: empty ${label}`);
  ok(!map.has(key), `${value}: duplicate ${label} also used by ${map.get(key)}`);
  map.set(key, value);
};

// Astro emits escaped text in both HTML attributes and RSS. Decode once so
// comparisons with the original strings in JSON-LD survive quotes and "&".
const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text) => text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (_, key) =>
  entities[key.toLowerCase()] ?? String.fromCodePoint(key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1))));
const elements = (text, tag) => Array.from(text.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "gi")), (m) => m[1]);
const field = (text, tag, label) => decode(once(elements(text, tag), `${label} <${tag}>`).trim());
const attributes = (text) => Object.fromEntries(Array.from(text.matchAll(/([\w:-]+)=("([^"]*)"|'([^']*)')/g),
  ([, key, , double, single]) => [key.toLowerCase(), decode(double ?? single)]));
const tags = (head, name) => Array.from(head.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi")), (m) => attributes(m[0]));

const sitemap = read("sitemap.xml");
ok(/<urlset\s+xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9"/.test(sitemap) && sitemap.trimEnd().endsWith("</urlset>"), "Invalid sitemap root");
const dates = new Map();
for (const entry of elements(sitemap, "url")) {
  const url = field(entry, "loc", "sitemap.xml");
  const parsed = new URL(url);
  equal(url, origin + parsed.pathname, `Off-site or noncanonical sitemap URL: ${url}`);
  ok(url.endsWith("/") && !dates.has(url), `Duplicate or non-directory sitemap URL: ${url}`);
  const mods = elements(entry, "lastmod");
  if (mods.length) {
    const day = once(mods, `${url} lastmod`);
    ok(/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day), `${url}: invalid lastmod ${day}`);
  }
  dates.set(url, mods[0]);
}
equal(elements(sitemap, "loc").length, dates.size, "Unexpected sitemap locations outside URL entries");
ok(dates.has(origin + "/"), "Homepage missing from sitemap");

// Public search, training and user-triggered agents are intentionally welcome.
const robots = read("robots.txt").replace(/#.*$/gm, "");
const agents = [];
let hasRules = false;
let publicAccess = false;
const sitemaps = [];
for (const [, field, value] of robots.matchAll(/^[ \t]*([\w-]+)[ \t]*:[ \t]*(.*?)[ \t]*$/gm)) {
  const key = field.toLowerCase();
  if (key === "sitemap") sitemaps.push(value);
  if (key === "user-agent") {
    if (hasRules) agents.length = 0;
    agents.push(value.toLowerCase());
    hasRules = false;
  }
  if (key !== "allow" && key !== "disallow") continue;
  hasRules = true;
  if (key === "allow" && value === "/" && agents.includes("*")) publicAccess = true;
  if (key === "disallow" && value) {
    const search = agents.find((a) => ["*", "googlebot", "bingbot", "oai-searchbot", "gptbot", "chatgpt-user", "claude-searchbot", "claudebot", "claude-user", "perplexitybot", "google-extended"].includes(a));
    if (search) {
      const blocked = [...dates.keys()].find((url) => new URL(url).pathname.startsWith(value.replace(/\*$/, "")));
      ok(!blocked, `robots.txt blocks ${search} on ${blocked}`);
    }
  }
}
ok(sitemaps.includes(origin + "/sitemap.xml"), "robots.txt must advertise the sitemap");
ok(publicAccess, "Missing default robots.txt Allow: /");

const titles = new Map();
const descriptions = new Map();
const pages = new Map();
const posts = new Map();
const markdown = new Map();
const latest = new Map();
let redirects = 0;
for (const file of readdirSync(dist, { recursive: true }).filter((name) => name.endsWith(".html"))) {
  const path = "/" + file.split(sep).join("/").replace(/index\.html$/, "");
  const url = origin + path;
  const head = once(elements(read(file), "head"), `${file} <head>`);
  const metas = tags(head, "meta");
  const meta = (key) => once(metas.filter((m) => (m.name ?? m.property) === key), `${path} ${key}`).content;
  const canonical = tags(head, "link").filter((link) => link.rel === "canonical");
  const refresh = metas.filter((m) => m["http-equiv"]?.toLowerCase() === "refresh");
  const hidden = /\b(noindex|none)\b/i.test(meta("robots"));
  if (path === "/404.html" || refresh.length) {
    ok(hidden && !dates.has(url), `${path}: error or redirect page is indexable`);
    if (path === "/404.html") equal(canonical.length, 0, "404 should not name a canonical");
    else {
      const target = once(canonical, `${path} canonical`).href;
      ok(dates.has(target), `${path}: redirect target missing from sitemap: ${target}`);
      const dest = once(refresh, `${path} refresh`).content.match(/^0;\s*url=(.+)$/i)?.[1];
      ok(dest && new URL(dest, url).href === target, `${path}: redirect and canonical disagree`);
      redirects++;
    }
    continue;
  }
  ok(!hidden && dates.has(url), `${path}: missing from sitemap or marked noindex`);
  ok(!metas.some((m) => /^(robots|googlebot|bingbot)$/i.test(m.name) && /\b(noindex|nofollow|none)\b/i.test(m.content)), `${path}: restrictive search directives`);
  equal(once(canonical, `${path} canonical`).href, url, `${path}: wrong canonical`);
  const description = meta("description");
  add(titles, field(head, "title", path), path, "document title");
  add(descriptions, description?.trim(), path, "description");
  equal(meta("og:url"), url, `${path}: og:url`);
  equal(meta("og:description"), description, `${path}: og:description`);
  equal(meta("twitter:description"), description, `${path}: Twitter description`);
  equal(meta("twitter:title"), meta("og:title"), `${path}: social titles disagree`);

  const block = once([...head.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)], `${path} JSON-LD`);
  const data = JSON.parse(block[1]);
  equal(data["@context"], "https://schema.org", `${path}: schema context`);
  const graph = data["@graph"];
  const node = (type) => once(graph.filter((n) => n["@type"] === type), `${path} ${type}`);
  const person = node("Person");
  const site = node("WebSite");
  equal(person["@id"], origin + "/#person", `${path}: author identity`);
  equal(person.url, origin + "/about/", `${path}: author profile`);
  equal(site["@id"], origin + "/#website", `${path}: site identity`);
  equal(site.author?.["@id"], person["@id"], `${path}: site author`);
  const page = once(graph.filter((n) => n.isPartOf?.["@id"] === site["@id"]), `${path} page linked to WebSite`);
  equal(page.url, url, `${path}: JSON-LD URL`);
  if (path === "/about/") {
    equal(page["@type"], "AboutPage", "Author biography type");
    equal(page.mainEntity?.["@id"], person["@id"], "Author biography identity");
  }
  equal(page.description, description, `${path}: JSON-LD description`);
  equal(page.headline ?? page.name, meta("og:title"), `${path}: JSON-LD title`);
  equal(page.image, meta("og:image"), `${path}: JSON-LD image`);
  if (path !== "/") {
    const trail = node("BreadcrumbList").itemListElement;
    equal(trail[0]?.item, origin + "/", `${path}: breadcrumb root`);
    equal(trail.at(-1)?.item, url, `${path}: breadcrumb destination`);
    trail.forEach((crumb, i) => ok(crumb.position === i + 1 && dates.has(crumb.item), `${path}: invalid breadcrumb ${i + 1}`));
  }
  const article = path.startsWith("/blog/posts/") ? "BlogPosting"
    : path.startsWith("/case-studies/") ? "Article"
    : path.startsWith("/dotfiles/") && path !== "/dotfiles/" ? "TechArticle" : null;
  if (article) {
    equal(page["@type"], article, `${path}: article type`);
    equal(page.author?.["@id"], person["@id"], `${path}: article author`);
    equal(page.publisher?.["@id"], person["@id"], `${path}: article publisher`);
    equal(page.mainEntityOfPage, url, `${path}: article source`);
  }
  if (article === "BlogPosting") {
    posts.set(url, page);
    equal(page.datePublished, meta("article:published_time"), `${path}: publication date`);
    const updated = metas.filter((m) => m.property === "article:modified_time");
    const day = new Date(page.datePublished).toISOString().slice(0, 10);
    if (updated.length || page.dateModified !== undefined) {
      equal(once(updated, `${path} modified time`).content, page.dateModified, `${path}: inconsistent modification date`);
      ok(Date.parse(page.dateModified) > Date.parse(page.datePublished), `${path}: invalid modification date`);
    }
    // Archive pages show publication dates. Editing one post does not
    // change the dates attributed to its topic or the blog index.
    const lastmod = page.dateModified ? new Date(page.dateModified).toISOString().slice(0, 10) : day;
    equal(dates.get(url), lastmod, `${path}: incorrect post lastmod`);
    const topics = metas.filter((m) => m.property === "article:tag").map((m) => m.content);
    equal(page.keywords ?? "", topics.join(", "), `${path}: topic tags disagree with JSON-LD`);
    for (const section of ["/blog/", ...topics.map((slug) => `/blog/categories/${slug}/`)]) {
      if (day > (latest.get(section) ?? "")) latest.set(section, day);
    }
  }
  if (article || path === "/dotfiles/") markdown.set(url, url.slice(0, -1) + ".md");
  pages.set(url, page);
}
for (const url of dates.keys()) ok(pages.has(url), `Sitemap references a missing page: ${url}`);
for (const [section, day] of latest) equal(dates.get(origin + section), day, `${section}: lastmod differs from newest note`);

const feed = read("blog/feed.xml");
const channel = once(elements(feed, "channel"), "RSS channel");
equal(field(channel.split("<item>")[0], "link", "RSS channel"), origin + "/blog/", "RSS channel URL");
const self = once(tags(channel, "atom:link").filter((link) => link.rel === "self"), "RSS self link");
equal(self.href, origin + "/blog/feed.xml", "RSS self URL");
const entries = new Set();
let previous = Infinity;
for (const item of elements(channel, "item")) {
  const link = field(item, "link", "RSS item");
  const post = posts.get(link);
  ok(post && !entries.has(link), `Unknown or duplicate RSS entry: ${link}`);
  entries.add(link);
  equal(field(item, "guid", link), link, `${link}: RSS permalink`);
  equal(field(item, "title", link), post.headline, `${link}: RSS title`);
  equal(field(item, "description", link), post.description, `${link}: RSS summary`);
  const published = Date.parse(field(item, "pubDate", link));
  ok(published <= previous && published === Math.floor(Date.parse(post.datePublished) / 1000) * 1000, `${link}: inconsistent RSS publication date or ordering`);
  previous = published;
}
equal(entries.size, posts.size, "RSS does not cover every canonical post");

const llms = read("llms.txt");
const full = read("llms-full.txt");
const hasEncodings = [...pages.values()].some((page) => page.encoding || page.articleSection);
const pairs = [...llms.matchAll(/^[-*] \[.+?\]\((\S+\.md)\).*?\[Original page\]\((\S+)\)\s*$/gm)];
equal(pairs.length, markdown.size, "Wrong number of Markdown sources in llms.txt");
for (const [, copy, source] of pairs) {
  equal(markdown.get(source), copy, `llms.txt: duplicate or mismatched source for ${copy}`);
  markdown.delete(source);
  if (hasEncodings) {
    const page = pages.get(source);
    if (page.headline) ok(page.articleSection?.trim() && page.isAccessibleForFree === true, `${source}: incomplete article metadata`);
    const encoding = page.encoding;
    equal(encoding?.["@type"], "MediaObject", `${source}: missing Markdown encoding`);
    equal(encoding.encodingFormat, "text/markdown", `${source}: wrong encoding format`);
    equal(encoding.contentUrl, copy, `${source}: JSON-LD points to another Markdown file`);
  }
  const text = read(new URL(copy).pathname);
  ok(text.includes(`\nCanonical: ${source}\n`), `${copy}: missing attribution`);
  ok(full.includes(text), `llms-full.txt: incomplete or stale copy of ${source}`);
}
console.log(`SEO verified for ${pages.size} canonical pages, ${redirects} redirects, ${entries.size} RSS entries and ${pairs.length} Markdown originals.`);
