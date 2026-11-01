const test = require('node:test');
const assert = require('node:assert/strict');
const { layoutTags, MAX_ROWS, GAP } = require('../src/tags');

const tag = (center, width = 60) => ({ center, width });
// Two tags in the same row overprint when their boxes (centre +- width/2) overlap.
function overprints(items, placed) {
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (placed.rows[i] !== placed.rows[j]) continue;
      const gap = Math.abs(items[i].center - items[j].center) - (placed.widths[i] + placed.widths[j]) / 2;
      if (gap < 0) return true;
    }
  }
  return false;
}

test('tags that are far apart all stay on the bottom row at full width', () => {
  const items = [tag(100), tag(400), tag(900)];
  const placed = layoutTags(items);
  assert.deepEqual(placed.rows, [0, 0, 0]);
  assert.deepEqual(placed.widths, [60, 60, 60]);
  assert.equal(placed.fits, true);
});

test('no tags is fine', () => {
  assert.deepEqual(layoutTags([]).rows, []);
});

test('two tags that would overlap go on different rows', () => {
  const items = [tag(100), tag(120)];
  const placed = layoutTags(items);
  assert.notEqual(placed.rows[0], placed.rows[1]);
  assert.equal(overprints(items, placed), false);
});

test('a tag is never wider than the cap, and a short one is left alone', () => {
  const placed = layoutTags([tag(500, 400), tag(900, 20)]);
  assert.equal(placed.widths[0], 150);
  assert.equal(placed.widths[1], 20);
});

test('a dense cluster uses the rows first and keeps its full width while it fits', () => {
  const items = [tag(300), tag(320), tag(340)];
  const placed = layoutTags(items);
  assert.deepEqual([...placed.rows].sort(), [0, 1, 2]);
  assert.deepEqual(placed.widths, [60, 60, 60]);
});

test('past the rows, tags shorten instead of overprinting', () => {
  const items = Array.from({ length: 12 }, (_, i) => tag(300 + i * 20, 140));
  const placed = layoutTags(items);
  assert.ok(placed.cap < 150, `cap ${placed.cap}`);
  assert.ok(placed.fits, 'everything fits once shortened');
  assert.equal(overprints(items, placed), false);
  assert.ok(Math.max(...placed.rows) < MAX_ROWS);
});

test('a crowd gets more rows before its names are cut down to a few letters', () => {
  const items = Array.from({ length: 12 }, (_, i) => tag(300 + i * 13, 60));
  const placed = layoutTags(items);
  assert.equal(placed.fits, true);
  assert.equal(overprints(items, placed), false);
  assert.ok(placed.cap >= 32, `cap ${placed.cap}`);
  assert.ok(Math.max(...placed.rows) >= 3, 'used a fourth row');
});

test('a hopeless pile still returns a row for every tag, within the rows allowed', () => {
  const items = Array.from({ length: 40 }, (_, i) => tag(300 + i, 60));
  const placed = layoutTags(items);
  assert.equal(placed.rows.length, 40);
  assert.ok(Math.max(...placed.rows) < MAX_ROWS);
  assert.equal(placed.fits, false);
});

test('twelve agents standing 20px apart with long titles never overprint', () => {
  for (const spacing of [12, 20, 39, 60]) {
    const items = Array.from({ length: 12 }, (_, i) => tag(200 + i * spacing, 120 + (i % 3) * 40));
    const placed = layoutTags(items);
    if (placed.fits) assert.equal(overprints(items, placed), false, `spacing ${spacing}`);
  }
});

test('the order of the input does not change who overlaps', () => {
  const items = [tag(300), tag(310), tag(320), tag(700)];
  const shuffled = [items[2], items[3], items[0], items[1]];
  const a = layoutTags(items);
  const b = layoutTags(shuffled);
  assert.equal(overprints(items, a), false);
  assert.equal(overprints(shuffled, b), false);
  assert.equal(a.cap, b.cap);
});

test('tags that only just touch keep GAP px apart', () => {
  const items = [tag(100, 60), tag(100 + 60 + GAP, 60)];
  assert.deepEqual(layoutTags(items).rows, [0, 0]);
  const closer = [tag(100, 60), tag(100 + 60 + GAP - 1, 60)];
  assert.notEqual(layoutTags(closer).rows[0], layoutTags(closer).rows[1]);
});
