# oponomarov.com — site engine

Single Astro engine that renders **oponomarov.com** from three separate
content repositories. The engine owns all templates, styles, routing, search
(Pagefind), RSS, sitemap, and build/verification logic; the content repos own
nothing but Markdown (plus static assets).

## Architecture

One engine, three content repos pulled in at build time:

| Repo                 | Contributes                                            | Content root inside repo |
| -------------------- | ------------------------------------------------------ | ------------------------ |
| `shmileee/portfolio` | `caseStudies`, `home`, `arc`, `principles` collections | `content/`               |
| `shmileee/blog`      | `posts` collection + static assets                     | `content/`               |
| `shmileee/dotfiles`  | `docs` collection                                      | `docs/content/`          |

`src/content.config.ts` resolves every collection from three env-overridable
repo-root variables (each pointing at a **content-repo checkout root**):

| Env var         | Default               |
| --------------- | --------------------- |
| `PORTFOLIO_DIR` | `./content/portfolio` |
| `BLOG_DIR`      | `./content/blog`      |
| `DOTFILES_DIR`  | `./content/dotfiles`  |

Nothing about the set of pages is written down in the engine. Every route,
count, order and redirect is derived from the content at build time, so adding
or removing a case study, note or manual is a content commit and nothing else:

| Content | Ordering | Also read by the engine |
| --- | --- | --- |
| `content/case-studies/<folder>/index.md` | `order` (integer, optional; unnumbered studies follow alphabetically) — the displayed case number is the position in that order | `aliases` (old slugs and reader ids that redirect here and open the reader), `featured`, `spotlight`, `spotlightProof`, `cardLabel`, `role`, `evidence`, `period` (`2022–2024`, shown in the metadata line and the reader), `sequel`/`prequel` (a folder this study continues in or from; declared on either side, rendered as a card at the end of both bodies, an unknown folder fails the build) |
| `content/arc/*.md` | `number` | `links[].study` names a case-study **folder**; an unknown folder fails the build with the offending reference |
| `content/posts/*.md` | `date`, newest first | `categories` → `/blog/categories/<category>/` (a renamed category keeps its old URL through `categoryAliases` in `src/lib/categories.mjs`, applied once the content carries the rename); `aliases` (old slugs that redirect here; the slug is the file name without its date, so a renamed file lists its old name here — comments are keyed by pathname, so the alias keeps the link, not the thread) |
| `docs/content/*.md` | `index.md` first, then `order`, then title | The adjacent Previous/Next cards follow this sequence |

`summary`, `role`, `evidence`, `spotlightProof` and every `description` are
inline Markdown: backticks and `**strong**` render, everything else is text.

Inline code is one token: a capsule never wraps, so `pre-commit` cannot split
at its hyphen. The build marks a span that would not fit a phone in its
context (about 30 characters in a paragraph, 26 in a list item, fewer in a
heading or a card) and lets only those wrap, at their spaces and slashes. So
a command or path longer than that reads best as a fenced block; in running
text it will wrap like a long URL.
The homepage topic filters are the union of every study's `topics`; the
spotlight section appears only when a study is marked `spotlight`.

Every canonical page also gets its own Open Graph card (`/og/<path>.png`,
1200×630) drawn at build time from the same frontmatter — section, kicker,
title and dek in the site's own faces — so a shared study, note, topic or
manual previews as itself. `src/lib/og.ts` lists the cards; `verify` fails
when a page's `og:image` points nowhere or a card has no page. The unfurled
link leads with the page's own title in `og:title` (LinkedIn shows about 70
characters of it) and carries the name in `og:site_name`; the card's dek is
cut at a sentence or a word, never inside one (`src/lib/og-text.mjs`); and a
redirect page carries its target's title, description, card and `og:url`, so
a link shared before a rename still unfurls into the right preview.

In CI, the deploy workflow (`.github/workflows/deploy.yaml`) checks the three
public repos out tokenlessly into `content/{portfolio,blog,dotfiles}` — the
defaults — builds, and publishes `dist/` to GitHub Pages. Content repos ping
the engine via `repository_dispatch` using the `ci-templates/notify-engine.yaml`
template (per-repo: `portfolio-updated` + `main`, `blog-updated` + `main`,
`dotfiles-updated` + `master`).

## Search and publication checks

The optional post field `updated` is a timestamp for a substantive revision
after publication. It takes precedence over Git history. With full blog
history, a change to at least 30 words and 5% of the body counts as a
revision. Imports, renames, formatting and maintenance commits are excluded.
Source archives without history use explicit dates. RSS keeps the original
publication date. Add topic and case study connections in
`src/lib/related-reading.mjs` to update both HTML and Markdown.

`npm run verify` validates discovery across all public pages, canonical URLs,
the sitemap, robots.txt, social cards, structured data, RSS and Markdown.
The deploy workflow only refreshes Cloudflare after Pages publishes main.
It uses the repository variable `CF_ZONE_ID` and the Actions secret
`CF_CACHE_PURGE_TOKEN` scoped to cache purge on the site zone. Without a
token, existing entries expire normally. It refreshes public page and
discovery URLs, leaving versioned assets and other hosts in cache.

`node scripts/check-live.mjs` checks production without credentials. The
Site availability workflow runs it twice an hour and on manual dispatch.
The job summary includes response times, cache status and retries. GitHub
can delay scheduled runs or pause inactive public repositories after 60 days.

## Local development

Environment is managed with [mise](https://mise.jdx.dev/) (node) and
[direnv](https://direnv.net/) (content roots). In a checkout where nothing is
set up yet — a fresh clone, or a new git worktree — one command does all of it:

```sh
mise run up
```

It finds the three content repos, writes `.envrc.local` with what it found,
installs dependencies, then builds, verifies and serves `dist/`. Run `direnv
allow` afterwards so the other tasks read the same roots.

Each root is resolved from the environment first, then from a checkout inside
`content/` (what CI creates), then from a sibling checkout beside the engine,
searching upwards so a worktree one level below the main clone still finds
them. A candidate counts only when it holds that repo's marker directory
(`content/case-studies`, `content/posts`, `docs/content`), so an override
pointing somewhere wrong fails by name rather than deeper in the build.

Machine-specific paths live in `.envrc.local`, which is git-ignored and can be
written by hand instead:

```sh
cp .envrc.local.example .envrc.local  # edit paths to your checkouts
direnv allow
npm install
mise run dev
```

Content repos checked out inside the engine at `content/{portfolio,blog,dotfiles}`
are git-ignored, and excluded from `astro check` in `tsconfig.json`: any
TypeScript a content repo carries is checked by that repo, not here.

`npm run dev` and `npm run build` automatically run `scripts/sync-content.mjs`
first (`predev`/`prebuild`): it validates the content roots (fails loudly if a
root is missing) and idempotently materializes binary assets into
`public/case-studies/` and `public/blog-static/` (both git-ignored,
regenerated on every build).

| Command            | Port | Purpose                                                 |
| ------------------ | ---- | ------------------------------------------------------- |
| `mise run up`      | 4325 | resolve roots + install + build + verify + serve `dist/` |
| `mise run dev`     | 4321 | sync content + dev server with live reload              |
| `mise run preview` | 4325 | sync + build + verify + serve `dist/`                   |
| `mise run sync`    | —    | validate roots + materialize assets only                |

`astro preview` runs as a daemon and takes the next free port when 4325 is
busy, printing the address it actually bound; `npx astro preview status` and
`npx astro preview stop` manage a running one.

Verification: `npm run check` (astro check — only meaningful with valid
content roots), `npm run build`, `npm run verify` (`scripts/verify-build.mjs`,
content-derived counts + snapshot checks).
