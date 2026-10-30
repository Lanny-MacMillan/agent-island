// Loads scene images from the Modern Interiors pack. When the pack isn't installed (it is never
// committed) init() resolves false and scenes draw their fallback shapes instead.
const Artwork = (() => {
  let base = null;
  const cache = new Map();

  async function init() {
    base = await window.island.getArtBase();
    return base !== null;
  }

  // The loaded image, or null while it is still loading or unavailable.
  function get(relativePath) {
    if (base === null) return null;
    let entry = cache.get(relativePath);
    if (!entry) {
      entry = { image: null };
      cache.set(relativePath, entry);
      const img = new Image();
      img.onload = () => {
        entry.image = img;
      };
      img.onerror = () => console.error(`[artwork] could not load ${relativePath}`);
      img.src = `${base}/${relativePath.split('/').map(encodeURIComponent).join('/')}`;
    }
    return entry.image;
  }

  return { init, get };
})();
