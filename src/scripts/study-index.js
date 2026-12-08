/* Homepage case-study index: topic filtering, the see-more toggle, and the
   reader bootstrap. Loaded only by src/pages/index.astro and bundled with
   the page (Vite minifies and hashes it; the reader below is a separate
   chunk fetched on demand, so a visit that opens no study never loads it).

   The module runs once per tab; the client router swaps the document under
   it. Every navigation onto the homepage (including the first) re-runs the
   setup against the fresh DOM, and the previous run's listeners are dropped
   through an AbortController before the swap. */

function setupStudyIndex(signal) {
  const grid = document.querySelector("[data-case-grid]");
  const toggle = document.querySelector("[data-grid-toggle]");
  const status = document.querySelector("[data-filter-status]");
  const filters = [...document.querySelectorAll("[data-topic-filter]")];
  if (!grid || !status || filters.length === 0) return;

  const cards = [...grid.querySelectorAll("[data-case-card]")];
  const requested = new URLSearchParams(window.location.search).get("topic");
  let activeTopic = filters.some((filter) => filter.dataset.topicFilter === requested) ? requested : "all";
  let expanded = false;

  const render = () => {
    let visibleCount = 0;
    let revealed = 0;
    for (const card of cards) {
      const topics = (card.dataset.topics || "").split("|");
      const matches = activeTopic === "all" || topics.includes(activeTopic);
      const collapsed = card.dataset.initiallyHidden === "true";
      const visible = matches && (activeTopic !== "all" || expanded || !collapsed || !toggle);
      if (visible && card.hidden) card.style.setProperty("--stagger", String(Math.min(revealed++, 8)));
      card.hidden = !visible;
      if (visible) visibleCount += 1;
    }

    for (const filter of filters) {
      filter.setAttribute("aria-pressed", String(filter.dataset.topicFilter === activeTopic));
    }
    if (toggle) {
      toggle.hidden = activeTopic !== "all";
      toggle.textContent = expanded ? "see less ↑" : "see more →";
    }
    const total = cards.length;
    /* The pressed chip's label, not its filter key: "on AI", not "on ai". */
    const activeLabel = filters.find((filter) => filter.dataset.topicFilter === activeTopic)?.textContent?.trim() ?? activeTopic;
    status.textContent = visibleCount === total
      ? `All ${total} case studies`
      : `Showing ${visibleCount} of ${total} case ${total === 1 ? "study" : "studies"}${activeTopic === "all" ? "" : ` on ${activeLabel}`}`;
  };

  /* The client router keeps its own entry in history.state, so it is passed
     through untouched, as reader.js does. A filtered link carries #index so
     it opens on the list rather than the top of the page. */
  const syncUrl = () => {
    const url = new URL(window.location.href);
    if (activeTopic === "all") {
      url.searchParams.delete("topic");
    } else {
      url.searchParams.set("topic", activeTopic);
      if (!url.hash) url.hash = "index";
    }
    history.replaceState(history.state, "", url);
  };

  for (const filter of filters) {
    filter.addEventListener("click", () => {
      activeTopic = filter.dataset.topicFilter || "all";
      grid.dataset.animate = "";
      /* Every match re-enters, so a filter that only removes cards still
         shows that the list changed. The style read (not layout) makes the
         hidden state count as the "before" for @starting-style. */
      for (const card of cards) card.hidden = true;
      void getComputedStyle(cards[0]).display;
      render();
      syncUrl();
    }, { signal });
  }
  toggle?.addEventListener("click", () => {
    expanded = !expanded;
    grid.dataset.animate = "";
    render();
    if (!expanded) document.querySelector("#index")?.scrollIntoView({ block: "start" });
  }, { signal });
  render();
}

/* From 48rem the steps show and the summary is hidden, but a closed
   <details> still reads as "collapsed" to a screen reader. Going back to a
   phone width restores whatever the reader had chosen there. */
function syncArcFold(signal) {
  const fold = document.querySelector("[data-arc-fold]");
  if (!fold || !CSS.supports("selector(::details-content)")) return;
  const wide = window.matchMedia("(width >= 48rem)");
  let foldedOpen = fold.open;
  const sync = () => {
    if (wide.matches) {
      foldedOpen = fold.open;
      fold.open = true;
    } else {
      fold.open = foldedOpen;
    }
  };
  sync();
  wide.addEventListener("change", sync, { signal });
}

const { setupReader } = await import("./reader.js");

let controller;
let boundBody;
const init = () => {
  /* astro:page-load also fires for the initial load, after this module has
     already run: the same body is not set up twice. A router swap installs a
     new body element, which is what marks a new page. */
  if (boundBody === document.body) return;
  controller?.abort();
  boundBody = document.body;
  if (!document.querySelector("[data-case-grid]")) return;
  controller = new AbortController();
  setupStudyIndex(controller.signal);
  syncArcFold(controller.signal);
  setupReader({ signal: controller.signal });
};

init();
document.addEventListener("astro:page-load", init);
document.addEventListener("astro:before-swap", () => controller?.abort());
