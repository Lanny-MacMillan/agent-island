# Scenes

A scene is one JSON file in this folder. `Cmd+Shift+]` cycles through every scene that loads and
validates (see `src/scene.js`). Preview one offscreen with
`npx electron scripts/snapshot.js <outDir> <scene>`.

## Fields

| Key | Meaning |
|---|---|
| `shirts` | Agent shirt colors, assigned in order. |
| `background` | `wall` and `floor` CSS colors; optional `stars` (count) for a twinkling sky. |
| `desks` | Desk x positions as fractions of the strip width. Agents at desks use these slots. |
| `stations` | Named x positions (fractions). `rest` is required: where finished agents relax. |
| `toolStations` | Tool name to station name (or `"desk"`). Unlisted tools mean desk work. |
| `rest` | `station`, `dx` (offset of the rest furniture), `seats` (x offsets per seat), `sitDrop` (px seated agents sink). |
| `furniture` | List of items, see below. |

## Furniture

```json
{ "id": "copier", "layer": "back", "at": { "station": "copier", "dx": -9 },
  "shapes": [ { "c": "#b8bcc4", "r": [0, -12, 18, 12] },
              { "c": "#6bbf59", "r": [14, -11, 2, 1], "blink": { "c2": "#2f5d2b", "ms": 300 } } ] }
```

- `at` is one of `{ "station": name }`, `{ "desk": "each" }` (one copy per desk),
  `{ "fromRight": px }` or `{ "x": fraction }`, each with an optional `dx` pixel offset.
- A shape is a rectangle `r = [x, y, w, h]`. `x` is relative to the anchor and `y` is relative to
  the floor line (negative is up).
- `blink` alternates the shape between `c` and `c2` every `ms` milliseconds; `c2: "none"` hides it.
- `layer` is `back` (behind agents, the default) or `front` (in front, e.g. a couch seat that hides legs).

## Extending a scene

```json
{ "extends": "office", "title": "Space Station",
  "recolor": { "#8a5a34": "#6c7a96" },
  "furnitureAdd": [ ... ] }
```

Top-level keys replace the base's wholesale (so give a full `background`). `furnitureAdd` appends
to the base's furniture and `recolor` swaps shape colors across the result.
