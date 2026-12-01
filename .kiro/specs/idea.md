# Project: In a silent way

## What it does
1. Shows a dark-mode map of the player's location.
2. Has a "Demo Mode" button so someone on a laptop can click on the map to pretend they are walking.
3. Lets players claim territory on the map to earn "Music Tokens".
4. Has a music mixer at the bottom with 6 buttons (Drums, Bass, Synth, etc.) that play synced loops when clicked. Players spend Music Tokens to unlock them.
## Milestone 1: Map & Territory Mechanics
- Use Leaflet with dark-mode CartoDB map tiles (no API key needed).
- Spawn 3 red "Ghost Rival" square zones around the player's starting location.
- Include a "Judge Demo Mode (Click to Walk)" toggle at the top-right of the map.
- Clicking points on the map draws a purple trail; clicking "Claim Loop" turns that area into owned purple turf and awards +100 Music Tokens (or +300 Music Tokens if it overlaps a red Ghost Rival zone!).
## Token Economy & Map Zoom Rules
- Allow full-world zoom out (`minZoom={2}`) with `noWrap={true}` and world bounds so the globe never duplicates horizontally.
- Scarce, uncapped token economy (displayed to 1 decimal place):
  - Demo Mode: 1.0 token per 100m (250m = 2.5 tokens), max 250m per click.
  - Real GPS Mode: 2.0 tokens per 100m (250m = 5.0 tokens), with a 1.5x distance bonus for walks over 500m and 2.0x over 1,000m.
  - Stealing a Ghost Rival zone multiplies the loop reward by 2.5x.
  - No maximum cap on total tokens a player can hold.
  ## Milestone 2: Beatbox Studio, Save System & Tutorial
- Separate Real Mode vs. Demo Sandbox:
  - Real Mode persists captured territories, Music Tokens, and unlocked instruments in `localStorage`.
  - Turning Demo Mode ON switches to a temporary sandbox; turning Demo Mode OFF discards all demo tokens, demo territories, and demo unlocks and restores the player's Real Mode save.
- Incredibox-style Music Studio (8 synced 120-BPM Tone.js loops):
  - 2 free starter instruments + 6 unlockable instruments priced for our scarce token economy (e.g., 5.0, 10.0, 18.0, 30.0, 50.0, 80.0 tokens).
  - Clicking unlocked characters toggles their loop on/off smoothly on the next musical bar.
- First-time interactive Tutorial modal explaining Real GPS vs. Demo Mode, stealing Ghost Rival turf, and unlocking Soundman's beats.
## Milestone 3: Multi-Genre Beatbox Themes & JJBA Sound Effects
- Rename "Judge Demo Mode" to "Demo Mode" across the UI and tutorial.
- Add 5 switchable musical themes in the Beatbox Studio (all synced at 120 BPM via Tone.js):
  1. **Stand Cry (Default / Synthwave):** Heavy kicks, sub-bass, and sci-fi Stand synths.
  2. **Jazz (Miles Davis Tribute):** Swung ride cymbal, walking upright bass, Rhodes electric piano chords, and muted trumpet lead.
  3. **Rock:** Driving acoustic rock drums, distorted power-chord bass/guitar riffs, and high-energy lead.
  4. **Western Classical:** Timpani pulse, pizzicato cello bassline, string ensemble chords, and harpsichord/flute arpeggio.
  5. **Carnatic:** Warm Tanpura drone (Sa-Pa-Sa), Mridangam-style rhythmic percussion (Adi Tala feel), Venu bamboo flute melody, and Kanjira accents using Melakarta ragas (like Mayamalavagowla or Kalyani).
- Keep the same 8 unlock slots across themes so unlocking a slot unlocks that instrument tier across all 5 genres!
- Add JJBA / Soundman visual sound-effect popups ("ゴゴゴゴ" / "ドドドド" / "ザワザワ") floating over captured territories and active beat pads.
