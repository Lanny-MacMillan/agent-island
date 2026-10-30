const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const GENERATOR_DIR = path.join(
  __dirname, '..', 'assets', 'modern-interiors', '2_Characters', 'Character_Generator'
);

// File names for each character layer, or null when the (gitignored) art pack isn't installed.
function characterParts() {
  if (!fs.existsSync(GENERATOR_DIR)) return null;
  const list = (category) =>
    fs.readdirSync(path.join(GENERATOR_DIR, category, '16x16')).filter((f) => f.endsWith('.png')).sort();
  return {
    base: pathToFileURL(GENERATOR_DIR).href,
    bodies: list('Bodies'),
    eyes: list('Eyes'),
    outfits: list('Outfits'),
    hairstyles: list('Hairstyles'),
    accessories: list('Accessories'),
  };
}

const ART_DIR = path.join(__dirname, '..', 'assets', 'modern-interiors');

// Root URL that scene sprite paths are relative to, or null when the art pack isn't installed.
function artBase() {
  return fs.existsSync(ART_DIR) ? pathToFileURL(ART_DIR).href : null;
}

module.exports = { characterParts, artBase };
