# Art assets

The art comes from **Modern Interiors** by LimeZu (https://limezu.itch.io/moderninteriors), the paid
full version. It is **not in this repo** and must never be committed: the license forbids
redistributing it, and `assets/` is in `.gitignore` for that reason.

## Setup on a new machine
1. Buy and download the full Modern Interiors pack.
2. Unzip it so this exists: `assets/modern-interiors/` (containing `1_Interiors`, `2_Characters`, ...).
3. Do **not** use LimeZu's free version: its license is non-commercial only.

## License summary (from `assets/modern-interiors/LICENSE.txt`)
- Allowed: use and edit the art in commercial or non-commercial projects.
- Not allowed: reselling or distributing the art to others, including edited copies.
- Required: credit (limezu.itch.io).

What that means here:
- The shipped app may contain the art it uses. Never publish it as loose files, a separate pack, or in a public repo.
- Paid features are part of the paid app build, not separately sold art files.
- Credit must appear in the app's About text, on the itch.io page, and in `CREDITS.md`.

## Parts we use
- `2_Characters/Character_Generator`: layered 16x32 character sheets (bodies, eyes, outfits, hairstyles, accessories).
- `1_Interiors/16x16`: furniture and room tiles, by theme.
- `4_User_Interface_Elements`: emote and icon bubbles.
- `3_Animated_objects`: animated props.

## Packaged builds
`npm run dist:mac` copies only the images the scenes use (and the 16x16 character layers) into the app. CI fails if any art or built app is tracked in git, now or in history. See `docs/PACKAGING.md`.
