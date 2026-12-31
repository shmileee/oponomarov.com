export const initGlobalSearch = () => {
  const open = document.querySelector("[data-global-search-open]");
  const dialog = document.querySelector("[data-global-search-dialog]");
  const close = dialog?.querySelector("[data-global-search-close]");
  const input = dialog?.querySelector("[data-global-search-input]");
  const results = dialog?.querySelector("[data-global-search-results]");
  const hint = dialog?.querySelector("[data-global-search-hint]");
  const scopeButtons = [...(dialog?.querySelectorAll("[data-search-product]") || [])];
  if (!open || !dialog || !input || !results || !hint || open.dataset.bound === "true") return;

  open.dataset.bound = "true";
  let activeProduct = "";
  let requestId = 0;
  let pagefindPromise;
  /* Index of the highlighted result, or -1 for none. The arrow keys move
     it, Enter opens it, and typing resets it. */
  let activeIndex = -1;

  const hintKey = open.querySelector("[data-global-search-hint-key]");
  if (hintKey && !/Mac|iPhone|iPad|iPod/.test(navigator.platform)) hintKey.textContent = "Ctrl";

  const options = () => [...results.querySelectorAll("[role='option']")];
  const setActive = (index) => {
    const items = options();
    activeIndex = items.length ? Math.max(-1, Math.min(index, items.length - 1)) : -1;
    items.forEach((item, candidate) => {
      item.setAttribute("aria-selected", String(candidate === activeIndex));
      item.toggleAttribute("data-active", candidate === activeIndex);
    });
    const active = items[activeIndex];
    if (active) {
      input.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  };

  const escapeHtml = (value) => value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[character] || character);

  const safeExcerpt = (value) => value
    .replace(/<(?!\/?mark\b)[^>]*>/gi, "")
    .replace(/<mark(?:\s[^>]*)?>/gi, "<mark>");

  const getPagefind = () => {
    if (!pagefindPromise) {
      const pagefindPath = "/pagefind/pagefind.js";
      pagefindPromise = import(/* @vite-ignore */ pagefindPath).then(async (pagefind) => {
        await pagefind.init?.();
        /* Loads the filter index once, so every search (filtered or not)
           reports how many results each section holds. */
        await pagefind.filters?.().catch(() => undefined);
        return pagefind;
      });
    }
    return pagefindPromise;
  };

  /* The count beside each scope: how many of this query's results each
     section holds, whatever scope is pressed. Hidden with no query. */
  const setCounts = (counts) => {
    scopeButtons.forEach((button) => {
      const badge = button.querySelector("[data-search-count]");
      if (!badge) return;
      const product = button.dataset.searchProduct;
      const count = counts ? (product ? counts.byProduct[product] ?? 0 : counts.total) : undefined;
      badge.hidden = count === undefined;
      badge.textContent = count === undefined ? "" : String(count);
    });
  };

  const render = async () => {
    const query = input.value.trim();
    const currentRequest = ++requestId;
    if (!query) {
      results.innerHTML = "";
      input.setAttribute("aria-expanded", "false");
      setActive(-1);
      setCounts(undefined);
      hint.textContent = "Search case studies, engineering notes, and Dotfiles documentation.";
      return;
    }

    hint.textContent = "Searching…";
    try {
      const pagefind = await getPagefind();
      const response = await pagefind.search(query, activeProduct ? { filters: { product: activeProduct } } : undefined);
      const matches = await Promise.all(response.results.map((result) => result.data()));
      if (currentRequest !== requestId) return;
      const byProduct = Object.keys(response.totalFilters?.product ?? {}).length ? response.totalFilters.product : response.filters?.product ?? {};
      setCounts({ total: response.unfilteredResultCount ?? response.results.length, byProduct });

      const where = activeProduct ? ` in ${activeProduct}` : " across all sections";
      hint.textContent = matches.length
        ? `${matches.length} result${matches.length === 1 ? "" : "s"}${where}`
        : `No results${where}.`;
      const items = matches.map((item, index) => {
        const product = item.meta?.product || "Site";
        const type = item.meta?.type || "Page";
        const title = item.meta?.title || "Untitled";
        const bestSection = item.sub_results?.[0];
        const url = bestSection?.url || item.url;
        const excerpt = safeExcerpt(bestSection?.excerpt || item.excerpt || "Open this page");
        /* "Notes · Note" says nothing twice: the type is shown only when it
           adds to the product name (Portfolio · Case study, Notes · Topic). */
        const kind = type.toLowerCase() === product.toLowerCase().replace(/s$/, "") ? "" : `<i>${escapeHtml(type)}</i>`;
        const option = document.createElement("li");
        option.id = `global-search-option-${index}`;
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", "false");

        /* Assign the URL at runtime so crawlers never see a placeholder
           link in the inline script on every page. */
        const link = document.createElement("a");
        link.href = url;
        link.tabIndex = -1;
        link.innerHTML = `<span class="global-search-result-meta"><small data-product="${escapeHtml(product)}">${escapeHtml(product)}</small>${kind}</span><strong>${escapeHtml(title)}</strong><p>${excerpt}</p><b aria-hidden="true">↗</b>`;
        option.append(link);
        return option;
      });
      results.replaceChildren(...items);
      input.setAttribute("aria-expanded", String(matches.length > 0));
      setActive(-1);
    } catch (error) {
      if (currentRequest !== requestId) return;
      results.innerHTML = "";
      input.setAttribute("aria-expanded", "false");
      setActive(-1);
      setCounts(undefined);
      const reason = error instanceof Error ? error.message : String(error);
      hint.textContent = `Search is unavailable. ${reason}`;
    }
  };

  const setProduct = (product) => {
    activeProduct = product;
    scopeButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.searchProduct === product)));
    void render();
  };

  const show = () => {
    if (!dialog.open) dialog.showModal();
    input.value = "";
    setProduct("");
    /* Synchronous, inside the tap's own handler: iOS Safari raises the
       keyboard only for a focus made while it is handling the tap. */
    input.focus();
    void getPagefind().catch(() => undefined);
  };
  const hide = () => dialog.open && dialog.close();

  open.addEventListener("click", show);
  open.addEventListener("pointerenter", () => void getPagefind().catch(() => undefined), { once: true });
  open.addEventListener("focus", () => void getPagefind().catch(() => undefined), { once: true });
  close?.addEventListener("click", hide);
  input.addEventListener("input", () => void render());
  /* The keyboard model of a combobox: the arrows walk the results while
     the focus stays in the field, Enter opens the highlighted result (or
     the first one), and Escape closes. A search input consumes Escape to
     clear itself, so with a query typed the first Escape used to empty the
     field and only a second one reached the dialog; the field advertises
     "esc" as the way out, so it closes on the first. */
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      hide();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive(activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive(activeIndex - 1);
    } else if (event.key === "Home" && options().length && activeIndex >= 0) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End" && options().length && activeIndex >= 0) {
      event.preventDefault();
      setActive(options().length - 1);
    } else if (event.key === "Enter") {
      const target = options()[activeIndex] ?? options()[0];
      const link = target?.querySelector("a");
      if (!link) return;
      event.preventDefault();
      /* A click, not location.assign: the client router takes over link
         clicks only, so assigning the address reloaded the whole page. */
      link.click();
    }
  });
  results.addEventListener("pointermove", (event) => {
    const option = event.target.closest?.("[role='option']");
    if (option) setActive(options().indexOf(option));
  });
  scopeButtons.forEach((button) => button.addEventListener("click", () => setProduct(button.dataset.searchProduct || "")));
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) hide();
  });
  dialog.addEventListener("close", () => open.focus());
};
