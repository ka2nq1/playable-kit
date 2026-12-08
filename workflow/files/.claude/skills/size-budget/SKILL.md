---
name: size-budget
description: Find what makes the playable's export heavy and how to bring it under budget (≤ 4.6 MB HTML). Use when the user says /size-budget, "скільки важить", "не влазимо в ліміт", or after adding big assets.
---

# Size budget

Only when asked — exporting is a build.

1. `npm run export`, then the size of the produced HTML (find it in the export output) in MB.
   Budget: ≤ 4.6 MB, hard limit 5 MB.
2. What goes in, largest first (one call):
   `find src -type f \( -name '*.glb' -o -name '*.gltf' -o -name '*.png' -o -name '*.jpg' -o -name '*.webp' -o -name '*.mp3' -o -name '*.ogg' -o -name '*.wav' -o -name '*.ttf' -o -name '*.otf' -o -name '*.woff*' -o -name '*.json' \) -exec ls -l {} + | sort -k5 -nr | head -25`
   Inlined assets grow by about a third (base64): count that in.
3. Unused weight: assets no code references (`grep -rl <name> src` per suspicious file), fonts with
   weights nobody selects, animations a GLB carries but the game never plays.
4. Report a table: file · size · what to do · expected saving. Typical moves: textures → webp and
   smaller, GLB rotation keys reduced / int16, unused clips dropped, audio mono at lower bitrate,
   one font weight. Don't change anything until the user picks.
