// The list owns the full set of results. The DOM only contains the current page.
export function createPager(nav, size, onPage) {
  const previous = nav.querySelector("[data-previous]");
  const next = nav.querySelector("[data-next]");
  const label = nav.querySelector("span");
  let start = 0;

  previous.addEventListener("click", () => onPage(start - size));
  next.addEventListener("click", () => onPage(start + size));

  return {
    get start() { return start; },
    slice(items, index = start) {
      const pageCount = Math.ceil(items.length / size);
      const page = Math.max(0, Math.min(Math.floor(index / size), pageCount - 1));
      start = page * size;
      nav.hidden = pageCount < 2;
      previous.disabled = !page;
      next.disabled = page + 1 >= pageCount;
      label.textContent = nav.hidden ? "" : (page + 1) + " / " + pageCount;
      return items.slice(start, start + size);
    },
  };
}
