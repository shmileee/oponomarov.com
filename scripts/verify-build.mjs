import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, extname, join, normalize, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { categoryAliases, categoryRedirects, readPostCategories, uniqueCategories } from "../src/lib/categories.mjs";
import { legacyRedirects } from "../src/lib/legacy-redirects.mjs";

/* Every expectation below is derived from the content roots, never typed in:
   a new case study, note, topic or manual changes the expected counts and
   names with it, and a build that drops one still fails. */
const readFrontmatter = (path) => {
  const block = readFileSync(path, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  if (block === undefined) throw new Error(`${path} has no leading --- frontmatter block`);
  const data = yaml.load(block);
  return data && typeof data === "object" ? data : {};
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");

const portfolioRoot = resolve(root, process.env.PORTFOLIO_DIR ?? "./content/portfolio");
const blogRoot = resolve(root, process.env.BLOG_DIR ?? "./content/blog");
const dotfilesRoot = resolve(root, process.env.DOTFILES_DIR ?? "./content/dotfiles");
for (const [envName, directory] of [
  ["PORTFOLIO_DIR", portfolioRoot],
  ["BLOG_DIR", blogRoot],
  ["DOTFILES_DIR", dotfilesRoot],
]) {
  if (!existsSync(directory)) throw new Error(`Missing content root ${directory} (sync content/ or set ${envName})`);
}
const required = [
  "dist/index.html",
  "dist/404.html",
  "dist/robots.txt",
  "dist/sitemap.xml",
  "dist/assets/fonts/inter-display-latin.woff2",
  "dist/favicon.svg",
  "dist/favicon-32x32.png",
  "dist/apple-touch-icon.png",
  "dist/apple-touch-icon-precomposed.png",
  "dist/site.webmanifest",
  "dist/pagefind/pagefind.js",
  "dist/about/index.html",
  "dist/contact/index.html",
  "dist/blog/index.html",
  "dist/blog/feed.css",
  "dist/blog/feed.xml",
  "dist/dotfiles/index.html",
  "dist/llms.txt",
  "dist/llms-full.txt",
  "dist/favicon.ico",
];

const missing = required.filter((path) => !existsSync(join(root, path)));
if (missing.length > 0) throw new Error(`Missing build artifacts:\n${missing.join("\n")}`);

const filesBelow = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const path = join(directory, entry.name);
  return entry.isDirectory() ? filesBelow(path) : [path];
});

const brokenLinks = [];
const outputFiles = filesBelow(dist);
// Stop accidental publication of local configuration and key material even
// if the request would normally be intercepted by an edge rule.
const unsafeOutput = outputFiles.map((file) => relative(dist, file)).filter((file) =>
  /(^|\/)(?:\.git|\.ssh|\.aws|\.kube|\.config\/gcloud)(?:\/|$)/i.test(file)
  || /^(?:\.env(?:\..*)?|\.s3cfg|\.git-credentials|id_(?:rsa|ed25519)|google-key\.json|env\.backup|sendgrid\.env|ftpsync\.settings)$/i.test(basename(file))
  || /\.(?:p12|pfx|key|sql(?:\.gz)?)$/i.test(file)
);
if (unsafeOutput.length) throw new Error(`Potential private files in the public build: ${unsafeOutput.join(", ")}`);
const htmlFiles = outputFiles.filter((path) => path.endsWith(".html"));
// Cloudflare gives only versioned assets a long browser lifetime. Ensure
// the shared stylesheet and feed reference the same set of real files.
// Vite appends eight characters. Expressive Code uses five.
const versionedAsset = /^\/_astro\/(?:[^/]+\.[\w-]{8}\.(?:css|js|woff2)|ec\.[\w-]{5}\.(?:css|js))$/;
for (const name of readdirSync(join(dist, "_astro"))) {
  if (/\.(?:css|js|woff2)$/.test(name) && !versionedAsset.test(`/_astro/${name}`)) {
    throw new Error(`Unversioned file in the long-lived cache directory: ${name}`);
  }
}
const fontUrls = (file) => {
  const css = readFileSync(file, "utf8");
  const urls = [...css.matchAll(/url\(\s*["']?([^)"']+\.woff2)["']?\s*\)/g)].map((match) => match[1]);
  if (!urls.length || urls.some((url) => !versionedAsset.test(url) || !existsSync(join(dist, url)))) {
    throw new Error(`Missing or unversioned font in ${relative(dist, file)}`);
  }
  return new Set(urls);
};
const homepage = readFileSync(join(dist, "index.html"), "utf8");
const sharedSheet = homepage.match(/<link rel="stylesheet" href="(\/_astro\/[^"]+\.css)" fetchpriority="high"/)?.[1];
if (!sharedSheet) throw new Error("Missing high-priority shared stylesheet");
const pageFonts = fontUrls(join(dist, sharedSheet));
for (const font of fontUrls(join(dist, "blog/feed.css"))) {
  if (!pageFonts.has(font)) throw new Error(`Feed loads a separate copy of ${font}`);
}
for (const htmlPath of htmlFiles) {
  const html = readFileSync(htmlPath, "utf8");
  if (html.includes('href="${escapeHtml(url)}"')) throw new Error(`Search exposes a template URL in ${relative(dist, htmlPath)}`);
  const documentMarkup = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  if (!documentMarkup.includes('http-equiv="refresh"')) {
    const preloads = [...documentMarkup.matchAll(/<link rel="preload" href="([^"]+)" as="font"[^>]*>/g)];
    const sheetAt = documentMarkup.indexOf(`rel="stylesheet" href="${sharedSheet}"`);
    if (sheetAt < 0 || !preloads.length || preloads.some((match) =>
      !pageFonts.has(match[1]) || !match[0].includes('crossorigin="anonymous"') || match.index < sheetAt
    )) throw new Error(`Check stylesheet priority and font preloads in ${relative(dist, htmlPath)}`);
  }
  /* A video's poster is an asset reference like any other: a missing one
     leaves the frame blank until play, which is why it is checked here. */
  for (const match of documentMarkup.matchAll(/(?:href|src|poster)="([^"]+)"/g)) {
    const raw = match[1].replaceAll("&amp;", "&");
    if (/^(?:[a-z]+:|\/\/|#|data:)/i.test(raw)) continue;
    const clean = raw.split(/[?#]/)[0];
    if (!clean) continue;
    const candidate = clean.startsWith("/") ? join(dist, clean) : resolve(dirname(htmlPath), clean);
    const candidates = extname(candidate) ? [candidate] : [candidate, join(candidate, "index.html")];
    if (!candidates.some(existsSync)) brokenLinks.push(`${relative(dist, htmlPath)} → ${normalize(raw)}`);
  }
}

if (brokenLinks.length > 0) throw new Error(`Broken internal references:\n${brokenLinks.join("\n")}`);

for (const htmlPath of htmlFiles) {
  const html = readFileSync(htmlPath, "utf8");
  const route = relative(dist, htmlPath);
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  /* A hub page is "Oleksandr Ponomarov - <Section>"; every other page puts
     its own title first and ends with the section and the name. */
  if (!title || !(title.startsWith("Oleksandr Ponomarov - ") || title.endsWith(" - Oleksandr Ponomarov"))) throw new Error(`${route} has an inconsistent document title: ${title || "missing"}`);
  if (title.includes("·")) throw new Error(`${route} still uses the legacy title separator`);
  for (const metadata of [
    'href="/favicon.svg"',
    'href="/favicon-32x32.png"',
    'href="/apple-touch-icon.png"',
    'href="/site.webmanifest"',
    'name="theme-color"',
  ]) {
    if (!html.includes(metadata)) throw new Error(`${route} is missing shared identity metadata ${metadata}`);
  }
  if (/rel="icon"[^>]+href="data:/i.test(html)) throw new Error(`${route} still embeds an inconsistent data-URI favicon`);
}

const routeDirectories = (directory) => readdirSync(directory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(directory, entry.name, "index.html")))
  .map((entry) => entry.name);

const caseStudies = routeDirectories(join(dist, "case-studies"));
const isRedirectRoute = (name) => readFileSync(join(dist, "case-studies", name, "index.html"), "utf8").includes('http-equiv="refresh"');
const canonicalCaseStudies = caseStudies.filter((name) => !isRedirectRoute(name));
const workRedirects = routeDirectories(join(dist, "work"));
const postRoutes = routeDirectories(join(dist, "blog/posts"));
const isPostRedirect = (name) => readFileSync(join(dist, "blog/posts", name, "index.html"), "utf8").includes('http-equiv="refresh"');
/* A post's canonical route plus one redirect per alias it declares, the same
   split the case studies get below. */
const postPages = postRoutes.filter((name) => !isPostRedirect(name));
const postRedirects = postRoutes.filter(isPostRedirect).sort();
const categoryRoutes = routeDirectories(join(dist, "blog/categories"));
const isCategoryRedirect = (name) => readFileSync(join(dist, "blog/categories", name, "index.html"), "utf8").includes('http-equiv="refresh"');
const categoryPages = categoryRoutes.filter((name) => !isCategoryRedirect(name));
const builtCategoryRedirects = categoryRoutes.filter(isCategoryRedirect).sort();

const formatSet = (values) => (values.length > 0 ? values.join(", ") : "(none)");
const caseStudySources = filesBelow(join(portfolioRoot, "content/case-studies")).filter((path) => basename(path) === "index.md");
const caseStudyFrontmatter = caseStudySources.map((path) => ({ folder: basename(dirname(path)), data: readFrontmatter(path) }));
const expectedCaseStudies = caseStudyFrontmatter.map(({ folder }) => folder).sort();
/* Every alias a study declares becomes a redirect page under /case-studies/;
   every study also keeps its /work/ compatibility page. */
const expectedAliases = caseStudyFrontmatter.flatMap(({ folder, data }) => (Array.isArray(data.aliases) ? data.aliases : []).filter((alias) => alias !== folder)).sort();
const postsSourceDir = join(blogRoot, "content/posts");
const postSources = readdirSync(postsSourceDir).filter((name) => name.endsWith(".md")).sort();
const expectedPosts = postSources.length;
const postSlug = (name) => name.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/\.md$/, "");
const expectedPostAliases = postSources
  .flatMap((name) => {
    const { aliases } = readFrontmatter(join(postsSourceDir, name));
    return (Array.isArray(aliases) ? aliases : []).filter((alias) => alias !== postSlug(name));
  })
  .sort();
const expectedCategories = uniqueCategories(readPostCategories(postsSourceDir));

if (canonicalCaseStudies.sort().join("\n") !== expectedCaseStudies.join("\n")) throw new Error(`Canonical case-study routes diverge from the folders under ${relative(root, join(portfolioRoot, "content/case-studies"))}.\nExpected: ${formatSet(expectedCaseStudies)}\nActual:   ${formatSet(canonicalCaseStudies)}`);
const aliasRedirects = caseStudies.filter((name) => expectedAliases.includes(name)).sort();
if (aliasRedirects.join("\n") !== expectedAliases.join("\n")) throw new Error(`Case-study alias redirects diverge from the aliases declared in frontmatter.\nExpected: ${formatSet(expectedAliases)}\nActual:   ${formatSet(aliasRedirects)}`);
const unexpectedRoutes = caseStudies.filter((name) => !expectedCaseStudies.includes(name) && !expectedAliases.includes(name));
if (unexpectedRoutes.length > 0) throw new Error(`Case-study routes exist that no folder or alias declares: ${formatSet(unexpectedRoutes)}`);
if (workRedirects.sort().join("\n") !== expectedCaseStudies.join("\n")) throw new Error(`/work compatibility redirects diverge from the case-study folders.\nExpected: ${formatSet(expectedCaseStudies)}\nActual:   ${formatSet(workRedirects)}`);
if (postPages.length !== expectedPosts) throw new Error(`Expected ${expectedPosts} blog routes (*.md posts under ${relative(root, postsSourceDir)}), found ${postPages.length}`);
if (postRedirects.join("\n") !== expectedPostAliases.join("\n")) throw new Error(`Post alias redirects diverge from the aliases declared in frontmatter.\nExpected: ${formatSet(expectedPostAliases)}\nActual:   ${formatSet(postRedirects)}`);
const builtCategories = [...categoryPages].sort();
if (builtCategories.join("\n") !== expectedCategories.join("\n")) throw new Error(`Built blog category pages diverge from post frontmatter categories.\nExpected: ${formatSet(expectedCategories)}\nActual:   ${formatSet(builtCategories)}`);
/* Every renamed category (categories.mjs) whose rename the content carries
   is a redirect page, and nothing else under /blog/categories/ redirects. */
const expectedCategoryRedirects = categoryRedirects(expectedCategories, categoryAliases).map(([from]) => from).sort();
if (builtCategoryRedirects.join("\n") !== expectedCategoryRedirects.join("\n")) throw new Error(`Category redirects diverge from categoryAliases.\nExpected: ${formatSet(expectedCategoryRedirects)}\nActual:   ${formatSet(builtCategoryRedirects)}`);

const docsSourceDir = join(dotfilesRoot, "docs/content");
const markdownSources = [
  ...caseStudySources,
  ...[postsSourceDir, docsSourceDir].flatMap((directory) => readdirSync(directory).filter((name) => name.endsWith(".md")).map((name) => join(directory, name))),
];
const admonitionKindOf = { note: "note", info: "note", tip: "tip", important: "important", warning: "warning", warn: "warning", caution: "caution", danger: "danger", critical: "critical" };
const authoredAdmonitions = markdownSources
  .flatMap((path) => readFileSync(path, "utf8").match(/^> \[!(note|info|tip|important|warning|warn|caution|danger|critical)\]/gim) ?? [])
  .map((marker) => admonitionKindOf[marker.slice(4, -1).toLowerCase()]);
const expectedAdmonitions = authoredAdmonitions.length;
const expectedAdmonitionKinds = [...new Set(authoredAdmonitions)].sort();
/* Every titled code fence in the content becomes one titled frame: as many
   frames per title as fences carry it (two notes may both show a
   `versions.tf`), never fewer and never more. */
const expectedCodeTitles = new Map();
for (const title of markdownSources.flatMap((path) => [...readFileSync(path, "utf8").matchAll(/^```[^\n]*?\btitle="([^"]+)"/gm)].map((match) => match[1]))) {
  expectedCodeTitles.set(title, (expectedCodeTitles.get(title) ?? 0) + 1);
}
const expectedDocSlugs = readdirSync(docsSourceDir)
  .filter((name) => name.endsWith(".md"))
  .map((name) => name.replace(/\.md$/, ""))
  .sort();
for (const slug of expectedDocSlugs) {
  const target = slug === "index" ? join(dist, "dotfiles/index.html") : join(dist, "dotfiles", slug, "index.html");
  if (!existsSync(target)) throw new Error(`Dotfiles manual ${slug}.md did not produce ${relative(root, target)}`);
}
const expectedDocRoutes = expectedDocSlugs.filter((slug) => slug !== "index");
/* A retired manual's address is a redirect page under /dotfiles/
   (legacy-redirects.mjs), checked with the other legacy redirects below. */
const isDocRedirect = (name) => readFileSync(join(dist, "dotfiles", name, "index.html"), "utf8").includes('http-equiv="refresh"');
const builtDocRoutes = routeDirectories(join(dist, "dotfiles")).filter((name) => !isDocRedirect(name)).sort();
if (builtDocRoutes.join("\n") !== expectedDocRoutes.join("\n")) throw new Error(`Built Dotfiles routes diverge from ${relative(root, docsSourceDir)}.\nExpected: ${formatSet(expectedDocRoutes)}\nActual:   ${formatSet(builtDocRoutes)}`);

const readRoutes = (base, names) => names.map((name) => readFileSync(join(base, name, "index.html"), "utf8")).join("\n");
const portfolioHtml = readRoutes(join(dist, "case-studies"), canonicalCaseStudies);
const portfolioHomeHtml = readFileSync(join(dist, "index.html"), "utf8");
const blogHtml = readRoutes(join(dist, "blog/posts"), postPages);
const blogHomeHtml = readFileSync(join(dist, "blog/index.html"), "utf8");
const contactHtml = readFileSync(join(dist, "contact/index.html"), "utf8");
const docsHomeHtml = readFileSync(join(dist, "dotfiles/index.html"), "utf8");
const docsHtml = expectedDocSlugs
  .map((slug) => readFileSync(join(dist, "dotfiles", slug === "index" ? "index.html" : `${slug}/index.html`), "utf8"))
  .join("\n");

const allArticleHtml = portfolioHtml + blogHtml + docsHtml;
/* A rendered title is the path split at its last slash into a directory span
   and a name span (expressive-code-frame-title.mjs), the whole path repeated
   in the tooltip; a bare file name is a name span alone. */
const renderedTitle = (filename) => {
  const cut = filename.lastIndexOf("/");
  const parts = cut <= 0 || cut === filename.length - 1
    ? `<span class="title-name">${filename}</span>`
    : `<span class="title-dir">${filename.slice(0, cut)}</span><span class="title-name">${filename.slice(cut)}</span>`;
  return `<span class="title" title="${filename}">${parts}</span>`;
};
for (const [filename, expected] of expectedCodeTitles) {
  const occurrences = allArticleHtml.split(renderedTitle(filename)).length - 1;
  if (occurrences !== expected) throw new Error(`Expected ${expected} code frame(s) titled ${filename} (${expected} titled fence(s) in the content), found ${occurrences}`);
}
/* And no frame carries a title the content did not write: EC's frames plugin
   can lift a title out of a block's first line (astro.config.mjs turns that
   off), which retitled a transcript and swallowed its first line. */
const renderedTitles = [...allArticleHtml.matchAll(/<span class="title" title="([^"]*)"/g)].map((match) => match[1]);
const expectedTitleCount = [...expectedCodeTitles.values()].reduce((sum, count) => sum + count, 0);
if (renderedTitles.length !== expectedTitleCount) {
  const unexpected = renderedTitles.filter((title) => !expectedCodeTitles.has(title));
  throw new Error(`Rendered ${renderedTitles.length} code frame titles for ${expectedTitleCount} titled fences; titles no fence declares: ${formatSet(unexpected)}`);
}
if (portfolioHtml.includes('class="code-exhibit"')) throw new Error("A legacy portfolio code wrapper would create a nested code frame");
/* The index and reader are bundled from src/scripts: the homepage loads one
   hashed module and the reader arrives as a chunk of its own. */
if (!/<script type="module" src="\/_astro\/[^"]+\.js"><\/script>/.test(portfolioHomeHtml)) throw new Error("The portfolio home page does not load a bundled module (the case-study index and reader)");
/* The homepage lists every study, numbered in the published order, and the
   reader manifest carries the same set. */
const homeCards = [...portfolioHomeHtml.matchAll(/data-case-card[^>]*data-open-study="([^"]+)"/g)].map((match) => match[1]).sort();
if (homeCards.join("\n") !== expectedCaseStudies.join("\n")) throw new Error(`Homepage case cards diverge from the case-study folders.\nExpected: ${formatSet(expectedCaseStudies)}\nActual:   ${formatSet(homeCards)}`);
const manifest = JSON.parse(portfolioHomeHtml.match(/<script[^>]*data-reader-manifest[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? "[]");
if (manifest.map((entry) => entry.id).sort().join("\n") !== expectedCaseStudies.join("\n")) throw new Error("The reader manifest does not list every case study by folder");
for (const entry of manifest) {
  if (!Number.isInteger(entry.number) || entry.number < 1 || entry.number > manifest.length) throw new Error(`Reader manifest entry ${entry.id} has no valid case number`);
}
/* Every study's summary, role and evidence render as inline Markdown: a
   backtick never reaches the page as a literal character. */
for (const name of canonicalCaseStudies) {
  const html = readFileSync(join(dist, "case-studies", name, "index.html"), "utf8");
  const header = html.match(/<header class="article-header">([\s\S]*?)<\/header>/)?.[1] ?? "";
  if (header.includes("`")) throw new Error(`Case study ${name} renders a literal backtick in its header; frontmatter strings must pass through renderInline`);
}
if (portfolioHomeHtml.match(/<main[\s\S]*<\/main>/)?.[0].includes("`")) throw new Error("The homepage renders a literal backtick; frontmatter strings must pass through renderInline");
const readerChunk = readdirSync(join(dist, "_astro")).find((name) => /^reader\.[\w-]+\.js$/.test(name));
if (!readerChunk) throw new Error("The portfolio reader chunk (dist/_astro/reader.*.js) was not built");
const readerScript = readFileSync(join(dist, "_astro", readerChunk), "utf8");
if (!readerScript.includes("oponomarov:content-updated")) throw new Error("The portfolio reader is missing its dynamic-enhancement event");
/* Every article route carries a table of contents, case studies included: the
   rule is a property of ArticleShell, not of whichever routes remembered to
   pass headings. Counted per route rather than over the joined HTML, so one
   study keeping its TOC cannot cover for the rest losing theirs. The Dotfiles
   landing page is the one deliberate exemption and is asserted separately. */
for (const name of canonicalCaseStudies) {
  const html = readFileSync(join(dist, "case-studies", name, "index.html"), "utf8");
  if (!html.includes("toc__list")) throw new Error(`Case study ${name} renders no table of contents`);
}
for (const slug of expectedDocRoutes) {
  const html = readFileSync(join(dist, "dotfiles", slug, "index.html"), "utf8");
  if (!html.includes("toc__list")) throw new Error(`Dotfiles manual ${slug} renders no table of contents`);
}
if (docsHomeHtml.includes("toc__list")) throw new Error("The Dotfiles landing page is a hub, not an article, and must not render a table of contents");
/* Inline code, the layer architecture and the single stylesheet set are design
   invariants; scripts/verify-design.mjs owns them against the real output. */
if (/\{%|\{\{\s*['"]\//.test(blogHtml)) throw new Error("Unconverted Jekyll syntax remains in blog output");
if (!blogHtml.includes("comments-region") || !blogHtml.includes("toc__list")) throw new Error("Blog article interactions are missing");
/* Interactions the content authors opt into must reach the page intact. */
const docsSource = readdirSync(docsSourceDir).filter((name) => name.endsWith(".md")).map((name) => readFileSync(join(docsSourceDir, name), "utf8")).join("\n");
if (docsSource.includes("data-shortcut-filter") && !docsHtml.includes("data-shortcut-status")) throw new Error("A Dotfiles manual authors a shortcut filter but the built page carries no result-count region");
if (docsSource.includes("context-help-source") && !docsHtml.includes("context-help")) throw new Error("A Dotfiles manual authors quick context but the built page carries none");
/* Every manual's title reaches its page as the h1. */
for (const slug of expectedDocSlugs) {
  const { title } = readFrontmatter(join(docsSourceDir, `${slug}.md`));
  const target = slug === "index" ? join(dist, "dotfiles/index.html") : join(dist, "dotfiles", slug, "index.html");
  const html = readFileSync(target, "utf8");
  const heading = html.match(/<h1\b[^>]*>([^<]*)<\/h1>/)?.[1];
  if (slug !== "index" && typeof title === "string" && heading !== title.replace(/&/g, "&amp;")) throw new Error(`Dotfiles manual ${slug}.md does not render its title "${title}" as the page heading (found ${heading ?? "no h1"})`);
}
const admonitionHtml = allArticleHtml;
const admonitionCount = admonitionHtml.split('class="op-admonition ').length - 1;
if (admonitionCount !== expectedAdmonitions) throw new Error(`Expected ${expectedAdmonitions} native Astro admonitions (the [!KIND] quotes in the content), found ${admonitionCount}`);
for (const variant of expectedAdmonitionKinds) {
  if (!admonitionHtml.includes(`data-admonition="${variant}"`)) throw new Error(`Built content is missing the ${variant} admonition variant the content authors`);
}
if (admonitionHtml.includes('class="admonition ') || /(?:ℹ️|⚠️|💡)/u.test(admonitionHtml)) throw new Error("Legacy HTML or emoji callouts remain in built content");

// A line break next to an inline Astro link can disappear during compilation.
// Check the emitted prose, including the space after each closing anchor.
const aboutHtml = readFileSync(join(dist, "about/index.html"), "utf8");
const aboutArticle = aboutHtml.match(/<article\b[^>]*data-article-body[^>]*>([\s\S]*?)<\/article>/)?.[1];
if (!aboutArticle) throw new Error("About page is missing its article body");
for (const [, paragraph] of aboutArticle.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)) {
  if (/[\p{L}\p{N}]<a\b|<\/a>[\p{L}\p{N}]/u.test(paragraph)) {
    throw new Error("Missing space next to an About page link in " + paragraph.replace(/<[^>]*>/g, ""));
  }
}

for (const [section, html] of [
  ["portfolio", portfolioHomeHtml],
  ["blog", blogHomeHtml],
  ["dotfiles", docsHomeHtml],
  ["about", aboutHtml],
  ["contact", contactHtml],
]) {
  if (!html.includes('aria-label="Site sections"')) throw new Error(`${section} does not use the shared product shell`);
  if (!html.includes("data-global-search-open") || !html.includes("data-global-search-dialog")) throw new Error(`${section} is missing global search`);
  if (!html.includes("data-pagefind-body")) throw new Error(`${section} is missing its search-index boundary`);
  for (const href of ['href="/"', 'href="/blog/"', 'href="/dotfiles/"', 'href="/about/"']) {
    if (!html.includes(href)) throw new Error(`${section} is missing shared path navigation ${href}`);
  }
  if (!html.includes('href="/contact/"')) throw new Error(`${section} is missing the shared Contact destination`);
  if (!html.includes('href="https://cv.oponomarov.com/"')) throw new Error(`${section} is missing the shared CV destination`);
  if (!html.includes("data-back-to-top")) throw new Error(`${section} is missing the shared back-to-top control`);
  if (!html.includes('aria-label="Contact"') || !html.includes('aria-label="GitHub profile"') || !html.includes('aria-label="LinkedIn profile"')) throw new Error(`${section} is missing the shared contact or social-profile controls`);
}

if ((portfolioHomeHtml + portfolioHtml + blogHomeHtml + blogHtml + docsHtml + contactHtml).includes("op-section-nav")) throw new Error("A redundant secondary navigation bar remains in canonical output");
const docsSidebarCount = docsHtml.split('aria-label="Dotfiles documentation"').length - 1;
if (docsSidebarCount !== 0) throw new Error(`Expected no redundant Dotfiles sidebars, found ${docsSidebarCount}`);
if (docsHtml.includes('class="eyebrow">Dotfiles')) throw new Error("A redundant Dotfiles breadcrumb remains above a manual title");
if (portfolioHomeHtml.includes("Platform &amp; Site Reliability Engineer</p>")) throw new Error("Portfolio still repeats the role above its hero title");
if (docsHomeHtml.includes("Personal workstation · documented publicly")) throw new Error("Dotfiles still contains the redundant hero eyebrow");
if ((portfolioHomeHtml + portfolioHtml + blogHtml + docsHtml).includes('href="/#contact"')) throw new Error("A legacy Contact anchor still bypasses the dedicated Contact page");
for (const destination of [
  'href="mailto:contact@oponomarov.com"',
  'href="https://www.linkedin.com/in/aleksandr-ponomarov"',
  'href="https://github.com/shmileee"',
]) {
  if (!contactHtml.includes(destination)) throw new Error(`Contact page is missing ${destination}`);
}
if (contactHtml.indexOf('id="email"') > contactHtml.indexOf('id="opportunities-title"')) throw new Error("Contact page shows the opportunity statement before the ways to get in touch");
for (const [section, html] of [["portfolio", portfolioHomeHtml], ["blog", blogHtml], ["contact", contactHtml]]) {
  if (!html.includes("<!--email_off-->") || !html.includes("<!--/email_off-->")) throw new Error(`${section} lost the markers that keep Cloudflare from hiding addresses`);
}
if (docsHtml.includes("View shmileee/dotfiles on GitHub")) throw new Error("Dotfiles still duplicates the GitHub link in its shared shell");
if (blogHomeHtml.includes("<span>#")) throw new Error("Notes topic labels still use hashtag prefixes");

const codeCssHref = blogHtml.match(/href="(\/_astro\/ec\.[^"]+\.css)"/)?.[1];
if (!codeCssHref) throw new Error("Expressive Code stylesheet is not linked");
const codeCssPath = join(dist, codeCssHref);
if (!existsSync(codeCssPath)) throw new Error(`Expressive Code stylesheet is missing: ${codeCssHref}`);
const codeCss = readFileSync(codeCssPath, "utf8");
if (!codeCss.includes("data-theme='light'") || !codeCss.includes("var(--1")) throw new Error("Shared light/dark syntax themes are incomplete");

/* The sitemap is the QA harness's route list, so it must name every
   canonical page: each study, post, topic and manual, plus the four hubs. */
const sitemap = readFileSync(join(dist, "sitemap.xml"), "utf8");
const sitemapPaths = [...sitemap.matchAll(/<loc>https:\/\/oponomarov\.com([^<]*)<\/loc>/g)].map((match) => match[1]);
const expectedSitemapPaths = [
  "/", "/blog/", "/dotfiles/", "/about/", "/contact/",
  ...expectedCaseStudies.map((folder) => `/case-studies/${folder}/`),
  ...postPages.map((slug) => `/blog/posts/${slug}/`),
  ...expectedCategories.map((category) => `/blog/categories/${category}/`),
  ...expectedDocRoutes.map((slug) => `/dotfiles/${slug}/`),
];
const missingFromSitemap = expectedSitemapPaths.filter((path) => !sitemapPaths.includes(path));
if (missingFromSitemap.length > 0) throw new Error(`Sitemap is missing canonical routes: ${formatSet(missingFromSitemap)}`);
const strayInSitemap = sitemapPaths.filter((path) => !expectedSitemapPaths.includes(path));
if (strayInSitemap.length > 0) throw new Error(`Sitemap lists routes that are not canonical pages: ${formatSet(strayInSitemap)}`);
if (new Set(sitemapPaths).size !== sitemapPaths.length) throw new Error("Duplicate URLs in sitemap");
for (const path of sitemapPaths) {
  const html = readFileSync(join(dist, path, "index.html"), "utf8");
  if (!html.includes(`<link rel="canonical" href="https://oponomarov.com${path}"`)) throw new Error(`Incorrect canonical for ${path}`);
  if (!html.includes('name="robots" content="max-image-preview:large"') || /<meta name="robots"[^>]*noindex/i.test(html)) throw new Error(`Check search visibility for ${path}`);
  if (!/<link rel="alternate" type="application\/rss\+xml"[^>]*href="\/blog\/feed\.xml"/.test(html)) throw new Error(`Missing RSS discovery on ${path}`);
}
const latestNoteLinks = new Set([...portfolioHomeHtml.matchAll(/<a [^>]*href="\/blog\/posts\/([^/"]+)\/"/g)].map((match) => match[1]));
if (latestNoteLinks.size < Math.min(3, expectedPosts)) throw new Error("Homepage is missing direct links to recent posts");

/* One Open Graph card per canonical page, at the path src/lib/og-path.ts
   derives from the page path, and every page (redirects and 404 included)
   points its og:image at a card that exists. */
const ogSlug = (path) => path.replace(/^\/|\/$/g, "").replace(/\//g, "-") || "home";
const expectedCards = expectedSitemapPaths.map((path) => `${ogSlug(path)}.png`).sort();
const builtCards = readdirSync(join(dist, "og")).sort();
const missingCards = expectedCards.filter((name) => !builtCards.includes(name));
if (missingCards.length > 0) throw new Error(`Open Graph cards missing for canonical pages: ${formatSet(missingCards)}`);
const strayCards = builtCards.filter((name) => !expectedCards.includes(name));
if (strayCards.length > 0) throw new Error(`Open Graph cards without a canonical page: ${formatSet(strayCards)}`);
for (const htmlPath of htmlFiles) {
  const html = readFileSync(htmlPath, "utf8");
  const route = relative(dist, htmlPath);
  const image = html.match(/<meta property="og:image" content="https:\/\/oponomarov\.com(\/og\/[^"]+\.png)"/)?.[1];
  if (!image) throw new Error(`${route} has no og:image under /og/`);
  if (!existsSync(join(dist, image))) throw new Error(`${route} points og:image at a card that was not built: ${image}`);
  if (!html.includes(`<meta name="twitter:image" content="https://oponomarov.com${image}"`)) throw new Error(`${route} twitter:image disagrees with og:image`);
  const canonicalHref = html.match(/<link rel="canonical" href="https:\/\/oponomarov\.com([^"]*)"/)?.[1];
  if (canonicalHref && sitemapPaths.includes(canonicalHref) && image !== `/og/${ogSlug(canonicalHref)}.png`) {
    throw new Error(`${route} carries the card of another page: ${image} for ${canonicalHref}`);
  }
  /* The unfurled card leads with the page's own title: LinkedIn shows about
     70 characters of og:title, so the browser-tab suffix would cost the
     words that matter. The site name travels in og:site_name instead, and
     an article page (a study, a note, a manual) never repeats it in og:title. */
  const ogTitle = html.match(/<meta property="og:title" content="([^"]*)"/)?.[1] ?? "";
  if (!html.includes('<meta property="og:site_name" content="Oleksandr Ponomarov"')) throw new Error(`${route} has no og:site_name`);
  if (!ogTitle) throw new Error(`${route} has no og:title`);
  const isHub = ["index.html", "blog/index.html", "dotfiles/index.html", "contact/index.html", "404.html"].includes(route);
  if (!isHub && ogTitle.includes(" - Oleksandr Ponomarov")) throw new Error(`${route} og:title still carries the document-title suffix: ${ogTitle}`);
  if (canonicalHref && !html.includes(`<meta property="og:url" content="https://oponomarov.com${canonicalHref}"`)) throw new Error(`${route} names a canonical but no matching og:url`);
}
/* Every legacy address (legacy-redirects.mjs) is a redirect page whose
   refresh and canonical both name its target, and the target is a page the
   sitemap lists. */
for (const [from, target] of Object.entries(legacyRedirects)) {
  const page = join(dist, from, "index.html");
  if (!existsSync(page)) throw new Error(`Legacy redirect ${from} was not built`);
  const html = readFileSync(page, "utf8");
  if (!html.includes(`http-equiv="refresh" content="0; url=${target}"`)) throw new Error(`Legacy redirect ${from} does not refresh to ${target}`);
  if (!html.includes(`<link rel="canonical" href="https://oponomarov.com${target}"`)) throw new Error(`Legacy redirect ${from} does not name ${target} as canonical`);
  if (!sitemapPaths.includes(target)) throw new Error(`Legacy redirect ${from} points at ${target}, which the sitemap does not list`);
}

/* Machine-readable copies. Every study, note and manual has a Markdown copy
   that its page links as an alternate and /llms.txt lists; every canonical
   page carries one JSON-LD graph naming the author; and no redirect or 404
   claims to be an article. */
const articlePaths = [
  ...expectedCaseStudies.map((folder) => `/case-studies/${folder}/`),
  ...postPages.map((slug) => `/blog/posts/${slug}/`),
  ...expectedDocSlugs.map((slug) => (slug === "index" ? "/dotfiles/" : `/dotfiles/${slug}/`)),
];
const llmsIndex = readFileSync(join(dist, "llms.txt"), "utf8");
const llmsFull = readFileSync(join(dist, "llms-full.txt"), "utf8");
for (const path of articlePaths) {
  const markdownPath = `${path.replace(/\/$/, "")}.md`;
  const markdownFile = join(dist, markdownPath);
  if (!existsSync(markdownFile)) throw new Error(`${path} has no Markdown copy at ${markdownPath}`);
  const markdown = readFileSync(markdownFile, "utf8");
  if (!markdown.startsWith("# ") || !markdown.includes(`Canonical: https://oponomarov.com${path}\n`)) throw new Error(`${markdownPath} does not open with its title and name its canonical page`);
  const html = readFileSync(join(dist, path, "index.html"), "utf8");
  if (!html.includes(`<link rel="alternate" type="text/markdown" title="This page as Markdown" href="${markdownPath}"`)) throw new Error(`${path} does not link its Markdown copy`);
  if (!llmsIndex.includes(`(https://oponomarov.com${markdownPath})`)) throw new Error(`/llms.txt does not list ${markdownPath}`);
  if (!llmsIndex.split("\n").some((line) => line.includes(`(https://oponomarov.com${markdownPath})`) && line.includes(`(https://oponomarov.com${path})`))) throw new Error(`/llms.txt does not pair ${markdownPath} with its source page`);
  if (!llmsFull.includes(`Canonical: https://oponomarov.com${path}\n`)) throw new Error(`/llms-full.txt does not carry ${path}`);
}
const strayMarkdown = filesBelow(dist).filter((file) => file.endsWith(".md")).map((file) => `/${relative(dist, file)}`).filter((file) => !articlePaths.some((path) => `${path.replace(/\/$/, "")}.md` === file));
if (strayMarkdown.length > 0) throw new Error(`Markdown copies without an article: ${formatSet(strayMarkdown)}`);
for (const htmlPath of htmlFiles) {
  const html = readFileSync(htmlPath, "utf8");
  const route = relative(dist, htmlPath);
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  const canonicalHref = html.match(/<link rel="canonical" href="https:\/\/oponomarov\.com([^"]*)"/)?.[1];
  const isCanonicalPage = canonicalHref !== undefined && `${canonicalHref}index.html` === `/${route}`;
  if (!isCanonicalPage) {
    if (blocks.length > 0) throw new Error(`${route} is not a canonical page but carries structured data`);
    continue;
  }
  if (blocks.length !== 1) throw new Error(`${route} carries ${blocks.length} JSON-LD blocks, expected one`);
  const graph = JSON.parse(blocks[0])["@graph"] ?? [];
  const person = graph.find((node) => node["@type"] === "Person");
  if (!person || person.name !== "Oleksandr Ponomarov" || !person.sameAs?.includes("https://github.com/shmileee")) throw new Error(`${route} structured data does not name its author`);
  const page = graph.find((node) => typeof node["@id"] === "string" && /#(article|webpage)$/.test(node["@id"]));
  if (!page || page.url !== `https://oponomarov.com${canonicalHref}`) throw new Error(`${route} structured data does not describe the page at its canonical address`);
  if (articlePaths.includes(canonicalHref) && canonicalHref !== "/dotfiles/" && page["@id"] !== `https://oponomarov.com${canonicalHref}#article`) throw new Error(`${route} is an article but its structured data does not say so`);
}

for (const name of builtCards) {
  const header = readFileSync(join(dist, "og", name)).subarray(0, 24);
  if (header.toString("latin1", 1, 4) !== "PNG") throw new Error(`og/${name} is not a PNG`);
  if (header.readUInt32BE(16) !== 1200 || header.readUInt32BE(20) !== 630) throw new Error(`og/${name} is not 1200×630`);
}

console.log(`Verified one Astro build: ${canonicalCaseStudies.length} case studies, ${aliasRedirects.length + workRedirects.length + postRedirects.length + builtCategoryRedirects.length} compatibility redirects, ${postPages.length} posts, ${categoryPages.length} categories, ${expectedDocSlugs.length} Dotfiles manuals, one shared Contact page, ${builtCards.length} Open Graph cards, RSS, global cross-product search, interactions, shared syntax themes, and all internal links/assets.`);
