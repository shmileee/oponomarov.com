import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getCollection } from "astro:content";
import satori from "satori";
import sharp from "sharp";
import { formatCaseNumber, loadCaseStudies } from "./case-studies";
import { uniqueCategories } from "./categories.mjs";
import { loadDocs } from "./docs";
import { plainText } from "./inline-markdown";
import { ogSlug } from "./og-path";
import { fitText } from "./og-text.mjs";
import { formatDate, slugForPost, sortPosts } from "./posts";
import { aboutTitle, categoryDescription, ownerName, pageDescriptions, sectionNames, siteHost, type SiteSection } from "./site-metadata";
import { topicLabel } from "./topic-labels";

/**
 * Open Graph cards, one per canonical page, rendered at build time by
 * src/pages/og/[...slug].png.ts. A shared note or manual used to post to
 * Slack or LinkedIn with no preview at all, and every portfolio page shared
 * one static image; now each page carries its own card: the site header's
 * mark and name, the section and the kicker the page itself shows, the title
 * in the display face, and the dek.
 *
 * The card is drawn in the site's light palette (previews render on white
 * timelines) from static instances of the site fonts under src/assets/og/:
 * satori needs TTF data, and the page fonts are variable WOFF2 files, so the
 * weights the card uses were instanced once and committed (Inter Display 600
 * and 700, Public Sans 400, IBM Plex Mono 500).
 */
export interface OgCard {
  readonly section: SiteSection;
  readonly title: string;
  readonly description: string;
  readonly kicker?: string;
}

export { ogImagePath, ogSlug } from "./og-path";

let cached: Promise<Map<string, OgCard>> | undefined;

/** Every card the build emits, keyed by the slug in its image path. */
export function ogCards(): Promise<Map<string, OgCard>> {
  cached ??= (async () => {
    const cards = new Map<string, OgCard>();
    const add = (pathname: string, card: OgCard) => {
      const slug = ogSlug(pathname);
      const claimed = cards.get(slug);
      if (claimed) throw new Error(`Open Graph card slug "${slug}" is claimed by both "${claimed.title}" and "${card.title}".`);
      cards.set(slug, card);
    };

    add("/", { section: "portfolio", title: ownerName, description: pageDescriptions.home });
    add("/about/", { section: "portfolio", title: aboutTitle, description: pageDescriptions.about });
    add("/contact/", { section: "contact", title: "Let’s talk.", description: pageDescriptions.contact });
    add("/blog/", { section: "blog", title: "Engineering notes", description: pageDescriptions.blog });

    for (const study of await loadCaseStudies()) {
      add(study.href, {
        section: "portfolio",
        title: study.entry.data.title,
        description: plainText(study.entry.data.description ?? study.entry.data.summary),
        kicker: `Case study ${formatCaseNumber(study.number)}`,
      });
    }

    const posts = sortPosts(await getCollection("posts"));
    for (const post of posts) {
      add(`/blog/posts/${slugForPost(post)}/`, {
        section: "blog",
        title: post.data.title,
        description: plainText(post.data.description),
        kicker: formatDate(post.data.date, "display"),
      });
    }
    for (const category of uniqueCategories(posts.map((post) => post.data.categories))) {
      const filed = posts.filter((post) => post.data.categories.includes(category));
      const label = topicLabel(category);
      add(`/blog/categories/${category}/`, {
        section: "blog",
        title: label,
        description: categoryDescription(label, filed.map((post) => post.data.title)),
        kicker: `Topic · ${filed.length} ${filed.length === 1 ? "note" : "notes"}`,
      });
    }

    for (const page of await loadDocs()) {
      add(page.href, {
        section: "dotfiles",
        title: page.title,
        description: plainText(page.entry.data.description),
        kicker: page.slug ? "Manual" : undefined,
      });
    }
    return cards;
  })();
  return cached;
}

/* OG_FONTS_DIR is defined in astro.config.mjs: the absolute path of src/assets/og/. */
const font = (file: string) => readFileSync(join(import.meta.env.OG_FONTS_DIR, file));
let fonts: { name: string; data: Buffer; weight: 400 | 500 | 600 | 700; style: "normal" }[] | undefined;

/* tokens.css's light palette, flattened to sRGB for the raster. */
const palette = {
  bg: "#fafafa",
  text: "#09090b",
  textBody: "#27272a",
  textMuted: "#52525b",
  border: "#d4d4d8",
  accentSoft: "#1f5ce4",
  progress: "#2563eb",
};

/* What the card can hold under the header: three lines of title at the
   smallest step and four lines of dek at 28px on the 1000px measure (about
   70 characters a line, less what word wrapping loses). The dek is cut at a
   sentence or a word (og-text.mjs), never inside one; a shared card is read
   in a glance and "at a tim…" reads as a typo. */
const TITLE_MAX = 110;
const DESCRIPTION_MAX = 230;

/* The title steps down with its length so a long note title keeps to three
   lines and a short one fills the card: a short one is set like the hero at
   a 1200px viewport (--text-4xl, --leading-display), a long one nearer the
   article heading (--text-3xl). */
const titleStep = (length: number) =>
  length <= 24 ? { size: 90, leading: 0.98, tracking: -0.045 }
  : length <= 48 ? { size: 72, leading: 1.04, tracking: -0.04 }
  : { size: 56, leading: 1.1, tracking: -0.04 };

/* Inter's vertical metrics and space advance, in em (hhea and hmtx of the
   instances under src/assets/og/). */
const inter = { ascent: 1984 / 2048, descent: 494 / 2048, space: 439 / 2048 };

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string)[]): Node => ({
  type,
  props: { style: { display: "flex", ...style }, children: children.length === 1 ? children[0] : children },
});

/* SiteHeader.astro's mark: a prompt ending in the hero's square full stop. */
const brandMark = (height: number): Node => ({
  type: "svg",
  props: {
    width: Math.round((height * 19) / 18.2), height, viewBox: "1 2.9 19 18.2",
    children: [
      { type: "path", props: { d: "M2.1 4 10.1 12 2.1 20", fill: "none", stroke: palette.text, "stroke-width": 3 } },
      { type: "rect", props: { x: 15, y: 16, width: 5, height: 5, fill: palette.progress } },
    ],
  },
});

/** Render one card to a 1200×630 PNG. */
export async function renderOgCard(card: OgCard): Promise<Uint8Array<ArrayBuffer>> {
  fonts ??= [
    { name: "Inter Display", data: font("inter-display-700.ttf"), weight: 700, style: "normal" },
    { name: "Inter Display", data: font("inter-display-600.ttf"), weight: 600, style: "normal" },
    { name: "Public Sans", data: font("public-sans-400.ttf"), weight: 400, style: "normal" },
    { name: "IBM Plex Mono", data: font("plex-mono-500.ttf"), weight: 500, style: "normal" },
  ];
  const title = fitText(card.title, TITLE_MAX);
  const description = fitText(card.description, DESCRIPTION_MAX);
  const { size, leading, tracking } = titleStep(title.length);
  const eyebrow = [sectionNames[card.section], card.kicker].filter(Boolean).join(" · ");
  /* The square stop replaces a title's own full stop, as rehype-hero-cursor
     does, and stays off a title that ends in other punctuation. */
  const words = title.replace(/\.$/, "").split(/\s+/);
  const last = words.pop();
  const stop = !/[?!…]$/.test(title);

  const tree = h("div", {
    flexDirection: "column", width: "1200px", height: "630px",
    background: palette.bg, color: palette.text, fontFamily: "Public Sans",
  },
    /* The site header at 1.75×: a 56px row, a 20px mark, 16px type. */
    h("div", {
      alignItems: "center", justifyContent: "space-between", height: "98px", padding: "0 72px",
      borderBottom: `2px solid ${palette.border}`,
    },
      h("div", { alignItems: "center", gap: "21px", fontFamily: "Inter Display", fontWeight: 600, fontSize: "28px", letterSpacing: "-0.01em" },
        brandMark(35),
        h("div", {}, ownerName),
      ),
      h("div", { fontFamily: "IBM Plex Mono", fontSize: "22px", color: palette.textMuted }, siteHost),
    ),
    h("div", { flexDirection: "column", justifyContent: "space-between", flexGrow: 1, padding: "48px 72px 56px" },
      h("div", { flexDirection: "column", gap: "26px" },
        h("div", {
          fontFamily: "IBM Plex Mono", fontSize: "22px", letterSpacing: "0.16em", textTransform: "uppercase", color: palette.accentSoft,
        }, eyebrow),
        /* One flex item per word, wrapping like text, so the hero's full stop
           can follow the last word rather than the text box. A browser tracks
           after every letter, the last of a word included; satori's word boxes
           end untracked, so the gaps carry it: a space and two trackings
           between words, the hero's 0.05em and one tracking before the stop. */
        h("div", {
          flexWrap: "wrap", columnGap: `${Math.round(size * (inter.space + 2 * tracking))}px`, maxWidth: "1056px",
          fontFamily: "Inter Display", fontWeight: 700, fontSize: `${size}px`, lineHeight: leading, letterSpacing: `${tracking}em`,
        },
          ...words.map((word) => h("div", {}, word)),
          h("div", {},
            h("div", {}, last ?? ""),
            /* satori cannot align a box without text to a baseline, so the
               stop is lifted off the line box by the half-leading and descent. */
            ...(stop ? [h("div", {
              alignSelf: "flex-end", width: `${Math.round(size * 0.15)}px`, height: `${Math.round(size * 0.15)}px`,
              marginLeft: `${Math.round(size * (0.05 + tracking))}px`,
              marginBottom: `${Math.round(size * ((leading - inter.ascent - inter.descent) / 2 + inter.descent))}px`,
              background: palette.progress,
            })] : []),
          ),
        ),
      ),
      h("div", { fontSize: "28px", lineHeight: 1.45, color: palette.textBody, maxWidth: "1000px" }, description),
    ),
  );

  const svg = await satori(tree as never, { width: 1200, height: 630, fonts });
  return new Uint8Array(await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer());
}
