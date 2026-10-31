// Where the island window goes. Pure, so it can be tested without a screen.

// Sizes are zoom factors (1, 5/6, 2/3 keep every art pixel a whole number of screen pixels on a
// retina display).
const SIZES = { large: 1, medium: 5 / 6, small: 2 / 3 };
// The strip is the same height on every monitor: the scene art is drawn for this size, and a tall
// or very large display would otherwise stretch it.
const DOCK_HEIGHT = 170;
// Collapsed: the island shrinks to a small "Show Island" pill instead of vanishing.
const PILL = { width: 230, height: 34 };

// The chosen monitor, or the primary one when none is chosen or it has been unplugged.
function pickDisplay(displays, primary, id) {
  return displays.find((d) => d.id === id) || primary;
}

// The window bounds, page zoom and stacking for a work area. The strip always spans the screen;
// smaller sizes shrink it (zoom) so it is shorter and holds more art.
function dockLayout(workArea, { size = 'large', collapsed = false, onTop = true } = {}) {
  if (collapsed) {
    return {
      zoom: 1,
      alwaysOnTop: true,
      bounds: {
        x: workArea.x + workArea.width - PILL.width - 12,
        y: workArea.y + workArea.height - PILL.height - 8,
        width: PILL.width,
        height: PILL.height,
      },
    };
  }
  const zoom = SIZES[size] || 1;
  const height = Math.round(DOCK_HEIGHT * zoom);
  return {
    zoom,
    // Behind-windows mode: ordinary stacking, so any app window you click covers the island.
    alwaysOnTop: onTop,
    bounds: { x: workArea.x, y: workArea.y + workArea.height - height, width: workArea.width, height },
  };
}

module.exports = { SIZES, DOCK_HEIGHT, PILL, pickDisplay, dockLayout };
