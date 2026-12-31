import assert from "node:assert/strict";
import { test } from "node:test";
import rehypeImages, { ARTICLE_SIZES } from "./rehype-images.mjs";

const element = (tagName, children = [], properties = {}) => ({ type: "element", tagName, properties, children });
const raw = (value) => ({ type: "raw", value });
const root = (...children) => ({ type: "root", children });
const manifest = {
  "/blog-static/shot.png": { width: 1654, height: 676, variants: [{ src: "/blog-static/shot.640.webp", width: 640 }, { src: "/blog-static/shot.960.webp", width: 960 }, { src: "/blog-static/shot.1654.webp", width: 1654 }] },
};
const transform = (tree) => rehypeImages({ manifest })(tree);

test("a Markdown image gets its dimensions, renditions and sizes from the manifest; the first is not lazy", () => {
  // Given
  const first = element("img", [], { src: "/blog-static/shot.png", alt: "A shot" });
  const second = element("img", [], { src: "/blog-static/shot.png", alt: "Again", width: 800 });
  const unknown = element("img", [], { src: "https://elsewhere.example/x.png", alt: "Away" });
  const tree = root(element("p", [first]), element("p", [second]), element("p", [unknown]));
  // When
  transform(tree);
  // Then
  assert.equal(first.properties.width, 1654);
  assert.equal(first.properties.height, 676);
  assert.equal(first.properties.srcSet, "/blog-static/shot.640.webp 640w, /blog-static/shot.960.webp 960w, /blog-static/shot.1654.webp 1654w");
  assert.equal(first.properties.sizes, ARTICLE_SIZES);
  assert.equal(first.properties.decoding, "async");
  assert.equal(first.properties.loading, undefined, "the first image is the likeliest first-screen image");
  assert.equal(second.properties.width, 800, "an attribute the author wrote wins");
  assert.equal(second.properties.height, 676);
  assert.equal(second.properties.loading, "lazy");
  assert.equal(unknown.properties.width, undefined);
  assert.equal(unknown.properties.srcSet, undefined);
  assert.equal(unknown.properties.loading, "lazy");
});

test("an authored figure in raw HTML is rewritten the same way", () => {
  // Given
  const node = raw('<figure class="media-exhibit"><div class="media-exhibit-frame"><img src="/blog-static/shot.png" alt="Shot" loading="eager"></div></figure>');
  const tree = root(raw('<p><img src="/blog-static/shot.png" alt="First" width="1654" height="676"></p>'), node);
  // When
  transform(tree);
  // Then
  assert.equal(
    node.value,
    `<figure class="media-exhibit"><div class="media-exhibit-frame"><img src="/blog-static/shot.png" alt="Shot" loading="eager" decoding="async" width="1654" height="676" srcset="/blog-static/shot.640.webp 640w, /blog-static/shot.960.webp 960w, /blog-static/shot.1654.webp 1654w" sizes="${ARTICLE_SIZES}"></div></figure>`,
  );
  assert.match(tree.children[0].value, /width="1654" height="676" decoding="async" srcset=/, "written dimensions are kept, renditions still added");
  assert.doesNotMatch(tree.children[0].value, /loading=/, "the first image stays eager");
});

test("case-study video posters use the full-width rendition without changing the original image", () => {
  const png = "/case-studies/example/demo-poster.png";
  const webp = "/case-studies/example/demo-poster.880.webp";
  const variants = [{ width: 640, src: "/case-studies/example/demo-poster.640.webp" }, { width: 880, src: webp }];
  const poster = { width: 880, height: 588, variants };
  const video = raw(`<figure><video src="/case-studies/example/demo.mp4" poster="${png}" controls preload="none"></video></figure>`);
  const parsed = element("video", [], { poster: png });
  const image = element("img", [], { src: png });

  rehypeImages({ manifest: { [png]: poster } })(root(video, parsed, image));

  assert.equal(video.value, `<figure><video src="/case-studies/example/demo.mp4" poster="${webp}" controls preload="none"></video></figure>`);
  assert.equal(parsed.properties.poster, webp);
  assert.equal(image.properties.src, png);
  assert.equal(image.properties.loading, undefined, "a poster does not count as the first image");
});

test("other posters and case-study posters without a full-width rendition keep their original URL", () => {
  const png = "/case-studies/example/demo-poster.png";
  const poster = { width: 880, height: 588, variants: [{ width: 640, src: "/case-studies/example/demo-poster.640.webp" }] };
  const urls = [png, "/case-studies/example/missing.png", "https://example.org/demo.png", "/blog-static/shot.png"];
  const markup = urls.map((url) => `<video poster='${url}'></video>`).join("");
  const videos = raw(markup);

  rehypeImages({ manifest: { ...manifest, [png]: poster } })(root(videos));

  assert.equal(videos.value, markup);
});

test("sized blog recordings with a poster wait for play, without altering autoplay or unsized videos", () => {
  const attrs = 'src="/blog-static/demo.mp4" poster="/blog-static/demo.webp" width="800" height="600"';
  const player = `<video ${attrs} controls preload="metadata"></video>`;
  const other = `<video ${attrs} autoplay preload="metadata"></video><video src="/blog-static/demo.mp4" preload="metadata"></video>`;
  const videos = raw(player + other);
  const parsed = element("video", [], { src: "/blog-static/demo.mp4", poster: "/blog-static/demo.webp", width: 800, height: 600, preload: "metadata" });
  transform(root(videos, parsed));
  assert.equal(videos.value, player.replace('preload="metadata"', 'preload="none"') + other);
  assert.equal(parsed.properties.preload, "none");
});
