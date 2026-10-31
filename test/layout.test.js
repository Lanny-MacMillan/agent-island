const test = require('node:test');
const assert = require('node:assert/strict');
const { SIZES, DOCK_HEIGHT, PILL, pickDisplay, dockLayout } = require('../src/layout');

const laptop = { x: 0, y: 25, width: 1512, height: 957 };
const centre = { x: -3440, y: 0, width: 3440, height: 1440 };

test('the large strip spans the work area at the bottom, 170px tall', () => {
  const { zoom, bounds, alwaysOnTop } = dockLayout(laptop, { size: 'large' });
  assert.equal(zoom, 1);
  assert.deepEqual(bounds, { x: 0, y: 25 + 957 - 170, width: 1512, height: 170 });
  assert.equal(alwaysOnTop, true);
});

test('smaller sizes stay full width and get shorter', () => {
  const heights = ['large', 'medium', 'small'].map((size) => dockLayout(laptop, { size }).bounds.height);
  assert.deepEqual(heights, [170, 142, 113]);
  for (const size of Object.keys(SIZES)) {
    const { bounds, zoom } = dockLayout(laptop, { size });
    assert.equal(bounds.width, laptop.width);
    assert.equal(bounds.y + bounds.height, laptop.y + laptop.height, 'sits on the bottom edge');
    assert.equal(zoom, SIZES[size]);
  }
});

test('the strip height does not depend on the screen height', () => {
  assert.equal(dockLayout(laptop).bounds.height, dockLayout(centre).bounds.height);
});

test('a strip on a monitor left of the primary keeps that monitor offset', () => {
  const { bounds } = dockLayout(centre);
  assert.equal(bounds.x, -3440);
  assert.equal(bounds.width, 3440);
  assert.equal(bounds.y, 1440 - DOCK_HEIGHT);
});

test('the zoom steps keep a whole number of pixels per art pixel on a retina screen', () => {
  for (const zoom of Object.values(SIZES)) {
    const perArtPixel = 3 * zoom * 2; // art scale x zoom x device pixel ratio
    assert.ok(Math.abs(perArtPixel - Math.round(perArtPixel)) < 1e-9, `zoom ${zoom} gives ${perArtPixel}`);
  }
});

test('behind-windows mode only changes stacking', () => {
  const on = dockLayout(laptop, { onTop: true });
  const off = dockLayout(laptop, { onTop: false });
  assert.equal(on.alwaysOnTop, true);
  assert.equal(off.alwaysOnTop, false);
  assert.deepEqual(on.bounds, off.bounds);
});

test('an unknown size falls back to full size', () => {
  assert.equal(dockLayout(laptop, { size: 'huge' }).zoom, 1);
});

test('collapsed is a small pill at the bottom-right, always on top, at normal zoom', () => {
  const { bounds, zoom, alwaysOnTop } = dockLayout(laptop, { size: 'small', collapsed: true, onTop: false });
  assert.equal(zoom, 1);
  assert.equal(alwaysOnTop, true, 'the pill must stay reachable even in behind-windows mode');
  assert.equal(bounds.width, PILL.width);
  assert.equal(bounds.height, PILL.height);
  assert.equal(bounds.x + bounds.width, laptop.x + laptop.width - 12);
  assert.equal(bounds.y + bounds.height, laptop.y + laptop.height - 8);
});

test('the pill stays inside the work area', () => {
  for (const area of [laptop, centre]) {
    const { bounds } = dockLayout(area, { collapsed: true });
    assert.ok(bounds.x >= area.x && bounds.x + bounds.width <= area.x + area.width);
    assert.ok(bounds.y >= area.y && bounds.y + bounds.height <= area.y + area.height);
  }
});

test('pickDisplay uses the chosen monitor, else the primary', () => {
  const displays = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const primary = displays[0];
  assert.equal(pickDisplay(displays, primary, 3), displays[2]);
  assert.equal(pickDisplay(displays, primary, null), primary);
  assert.equal(pickDisplay(displays, primary, 99), primary, 'an unplugged monitor falls back');
});
