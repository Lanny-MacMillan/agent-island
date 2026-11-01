// Where the name tags go when agents stand close together. Loaded as a plain script by the page
// (global `Tags`) and required by the tests. Tags are laid out in rows, front row first; a tag that
// would overprint its neighbour moves up a row. When the rows are full, a few more rows are added
// before the tags are shortened (their text cut with an ellipsis), and shortened only as far as needed.
(function (root) {
  // [rows, widest a tag may be in px], tried in order until every tag fits.
  const ATTEMPTS = [[3, 150], [3, 110], [3, 80], [3, 60], [4, 60], [4, 44], [5, 44], [5, 32], [5, 24]];
  const MAX_ROWS = 5;
  const GAP = 3; // px kept between two tags in a row

  function layout(items, cap, rows) {
    const order = items.map((_, i) => i).sort((a, b) => items[a].center - items[b].center);
    const edge = Array(rows).fill(-Infinity); // right edge of the last tag in each row
    const out = new Array(items.length);
    let fits = true;
    for (const i of order) {
      const width = Math.min(items[i].width, cap);
      const left = items[i].center - width / 2;
      let row = edge.findIndex((e) => e + GAP <= left);
      if (row < 0) {
        fits = false;
        row = edge.indexOf(Math.min(...edge)); // the row that frees up first
      }
      out[i] = { row, width };
      edge[row] = Math.max(edge[row], left + width);
    }
    return { fits, out };
  }

  // items: [{ center, width }] in px, `width` being the tag's natural width. Returns the row (0 = bottom)
  // and width for each tag, and the cap, so the page can shorten every tag to it.
  function layoutTags(items, attempts = ATTEMPTS) {
    let tried;
    let cap = attempts[attempts.length - 1][1];
    for (const [rows, c] of attempts) {
      tried = layout(items, c, rows);
      cap = c;
      if (tried.fits) break;
    }
    return { rows: tried.out.map((o) => o.row), widths: tried.out.map((o) => o.width), cap, fits: tried.fits };
  }

  const api = { layoutTags, ATTEMPTS, MAX_ROWS, GAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tags = api;
})(typeof window !== 'undefined' ? window : globalThis);
