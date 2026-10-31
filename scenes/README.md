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

## Sprites

An item can carry a `sprite` (one object or an array) in addition to its `shapes`. Sprites use
images from the art pack, so `shapes` stays as the fallback drawn when the pack isn't installed.

```json
{ "id": "copier", "at": { "station": "copier", "dx": -9 },
  "shapes": [ ... ],
  "sprite": { "img": "1_Interiors/16x16/.../Conference_Hall_Singles_Shadowless_41.png", "at": [1, 0] } }
```

- `img` is relative to `assets/modern-interiors/`.
- `at` is `[dx, dy]` from the item's anchor. The image's bottom edge sits on the floor line, plus `dy`.
- `top` draws the image that many pixels from the top of the strip instead (wall decor).
- `clip` is `[sx, sy, sw, sh]`, the part of the image to draw. Draw an item twice, once on the
  `back` layer and once on the `front` layer with a `clip`, to put agents inside it (armchairs).

## Backgrounds, poses, standing spots

- `background.wallArt` is `{ "img", "top": [col,row], "bottom": [col,row] }`: two stacked 16px tiles
  from a sheet, repeated across a 32px wall. `background.floorArt` is `{ "img", "tile": [col,row] }`
  and fills everything below. Both need to load, otherwise the plain `wall`/`floor` colors are used.
- `poses` maps a station to `[animation, facing]` for the character art (`idle`, `walk`, `sit`,
  `phone`, `read`; facings `right`, `up`, `left`, `down`).
- `stand` shifts where agents stand at a station (px), so they don't hide small furniture.

## Emote bubbles

`emotes` picks 16x16 bubbles from a sheet to show above an agent's head: `{ "img", "ms", "sleepAfterSec",
"kinds": { "think": [col,row], ... } }`. Each kind is the `[col, row]` of its first frame and the next
column is its second frame. `toolEmotes` maps a tool name to a kind (unlisted tools show `think`).
The kinds `attention` (waiting on the user) and `sleep` (resting for `sleepAfterSec`, default 180) are used
automatically. Without the art installed, only the drawn `!` bubble for `attention` appears.

## Extending a scene

```json
{ "extends": "office", "title": "Space Station",
  "recolor": { "#8a5a34": "#6c7a96" },
  "furnitureAdd": [ ... ] }
```

Top-level keys replace the base's wholesale (so give a full `background`). `furnitureAdd` appends
to the base's furniture and `recolor` swaps shape colors across the result. `itemPatch` swaps parts
of one inherited item by its `id`, for example `{ "shelf": { "sprite": { ... } } }`, so a theme can
re-skin a station without repeating the whole furniture list.

`characters` styles the agents: `{ "accessoryStyles": ["09_Zombie", ...], "accessoryChance": 0.9 }`
picks which accessories from the character parts agents wear and how often (see `halloween.json`).

## Station labels

`labels` maps a station name (or `"desk"`) to `[title, what happens here]`. The title is drawn as a name
plate at the floor edge under that station; both parts appear in the tray's Station Guide. The user can
turn the plates off from the menu. Labels are optional per scene.
