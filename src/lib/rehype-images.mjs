import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Every image in a body loads well: sized, so nothing moves when it arrives;
 * in a rendition the column can use, so a 1654px screenshot is not sent to a
 * 320px phone; asynchronously decoded; and lazily, except the first, which
 * is the likeliest first-screen image.
 *
 * Dimensions and renditions come from the manifest scripts/sync-content.mjs
 * writes when it copies the content repositories' assets into public/
 * (src/lib/generated/image-manifest.json): the file's width and height and
 * the WebP renditions it produced. An author writes `![alt](/blog-static/x.png)`
 * or a plain <img> in a figure and gets width, height, srcset and sizes; an
 * attribute already written wins. The original stays as src, the fallback
 * and the lightbox's full-size view. An image the manifest does not know
 * (an external URL) is left as written, apart from decoding and loading.
 *
 * Two shapes occur. A Markdown image (`![alt](src)`) arrives as an <img>
 * element. An authored figure (`<figure class="media-figure"><img …>`) arrives
 * as Astro leaves block HTML: an opaque `raw` node holding the tag as text, so
 * it is rewritten as text, with the same decisions, rather than parsed into
 * an element tree whose text is text, not raw HTML.
 */
const IMG_TAG = /<img\b([^>]*?)(\s*\/?)>/gi;
const VIDEO_POSTER = /(<video\b[^>]*?\sposter\s*=\s*)(["'])([^"']+)\2/gi;
const MANIFEST_PATH = fileURLToPath(new URL("./generated/image-manifest.json", import.meta.url));

/* The widths an article image is drawn at, from layout.css: an article keeps
   one column, so even a `wide` figure stops at the reading measure, and below
   it the screen loses a 5vw gutter on each side. */
export const ARTICLE_SIZES = "(min-width: 48rem) 42rem, 90vw";

/** @returns {Record<string, { width: number, height: number, variants: { src: string, width: number }[] }>} */
export const readManifest = () => (existsSync(MANIFEST_PATH) ? JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) : {});

const attribute = (attributes, name) => new RegExp(`\\s${name}=("[^"]*"|'[^']*'|[^\\s>]+)`, "i").exec(attributes)?.[1]?.replace(/^["']|["']$/g, "");

/* Blog recordings already have a sized poster. Reading MP4 metadata
   can fetch a substantial part of the recording before anyone hits play. */
const deferRecording = ({ src, poster, width, height, autoplay, autoPlay, preload }) =>
  preload === "metadata" && src?.startsWith("/blog-static/") && poster && width && height && !autoplay && !autoPlay;

export default function rehypeImages({ manifest = readManifest() } = {}) {
  const srcset = (entry) => entry.variants.map((variant) => `${variant.src} ${variant.width}w`).join(", ");
  /* A video poster has no srcset. Keep the case study's original PNG
     unless the build generated a WebP at its full width. */
  const posterSource = (src) => {
    if (!src.startsWith("/case-studies/") || !src.endsWith(".png")) return src;
    const entry = manifest[src];
    return entry?.variants.find((variant) => variant.width === entry.width)?.src ?? src;
  };
  /** @param {import("hast").Root} tree */
  return (tree) => {
    let seen = 0;
    const decorate = (attributes) => {
      seen += 1;
      let out = attributes;
      if (!/\sdecoding=/i.test(out)) out += ' decoding="async"';
      if (seen > 1 && !/\sloading=/i.test(out)) out += ' loading="lazy"';
      const entry = manifest[attribute(out, "src") ?? ""];
      if (entry) {
        if (!/\swidth=/i.test(out)) out += ` width="${entry.width}"`;
        if (!/\sheight=/i.test(out)) out += ` height="${entry.height}"`;
        if (!/\ssrcset=/i.test(out) && entry.variants.length) out += ` srcset="${srcset(entry)}"`;
        if (!/\ssizes=/i.test(out) && entry.variants.length) out += ` sizes="${ARTICLE_SIZES}"`;
      }
      return out;
    };
    /** @param {import("hast").Parents} parent */
    const walk = (parent) => {
      for (const node of parent.children) {
        if (node.type === "raw") {
          if (/<img\b/i.test(node.value)) {
            node.value = node.value.replace(IMG_TAG, (_tag, attributes, close) => `<img${decorate(attributes)}${close}>`);
          }
          if (/<video\b/i.test(node.value)) {
            node.value = node.value.replace(/<video\b[^>]*>/gi, (tag) => {
              const props = Object.fromEntries(["src", "poster", "width", "height", "preload"].map((key) => [key, attribute(tag, key)]));
              if (/\sautoplay\b/i.test(tag) || !deferRecording(props)) return tag;
              return tag.replace(/(\spreload=)(["']?)metadata\2/i, '$1"none"');
            });
            node.value = node.value.replace(VIDEO_POSTER, (_match, prefix, quote, src) => `${prefix}${quote}${posterSource(src)}${quote}`);
          }
          continue;
        }
        if (node.type !== "element") continue;
        if (node.tagName === "video" && typeof node.properties.poster === "string") {
          node.properties.poster = posterSource(node.properties.poster);
          if (deferRecording(node.properties)) node.properties.preload = "none";
        }
        if (node.tagName === "img") {
          seen += 1;
          node.properties.decoding ??= "async";
          if (seen > 1) node.properties.loading ??= "lazy";
          const entry = manifest[String(node.properties.src ?? "")];
          if (entry) {
            node.properties.width ??= entry.width;
            node.properties.height ??= entry.height;
            if (entry.variants.length) {
              node.properties.srcSet ??= srcset(entry);
              node.properties.sizes ??= ARTICLE_SIZES;
            }
          }
        }
        if ("children" in node) walk(node);
      }
    };
    walk(tree);
  };
}
