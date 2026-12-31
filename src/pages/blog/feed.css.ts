import type { APIRoute } from "astro";
import feedCss from "../../assets/feed.css?inline";

/* Preserve the feed's public stylesheet URL while Vite resolves the same
   versioned fonts as the HTML pages. */
export const GET: APIRoute = () => new Response(feedCss, {
  headers: { "Content-Type": "text/css; charset=utf-8" },
});
