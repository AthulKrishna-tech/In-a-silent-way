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
## Milestone 4: Moving AI Bots, D-Pad Demo Controls & Beat Previews
- **Music Themes (Tone.js-Native):** Keep **Stand Synth**, **Jazz**, **Rock**, and **Lo-Fi Chill** (removing Classical/Carnatic while keeping the Eastern pluck lead inside Lo-Fi Chill).
- **Beat Preview & Demo Unlock All:**
  - Every locked beatboxer has a **"Preview (5s)"** button in both Real and Demo modes so players can audition any loop before buying.
  - Demo Mode includes an **"Unlock All Beats"** button to test full 8-track mixes immediately.
- **Moving AI Rival Bots:**
  - Spawn 3 moving AI rival runners near the player that patrol/walk loops slightly slower than the player's movement speed, dynamically claiming territory and creating live turf wars.
- **Demo Mode Movement Controls:**
  - Replace map click-to-teleport in Demo Mode with an on-screen D-pad + keyboard (`WASD` / Arrow keys) movement controller at realistic running speed (~15–20m per step/tick) so racing against the AI bots feels fair and fun.
## Milestone 5: Unified Turf Boolean Math, 5 Rivals, Speed Controls & Dark Synth
- **Unified Territory & Steal Subtraction:** Merge new player loops with existing player territory (`@turf/union`) into one continuous turf layer, and subtract stolen overlap (`@turf/difference`) from rival bot polygons so rival territory visibly shrinks when stolen.
- **5 Phantom Rivals + 15s Respawn Elimination:** Increase AI rival bots from 3 to 5 (using single-word Stand names). If a rival's territory is completely wiped out/captured, eliminate that bot for **15 seconds** with a visible respawn timer before respawning it nearby.
- **Demo Mode Speed Toggle:** Add a walking/running speed selector in Demo Mode (e.g., `1x Walk`, `1.5x Jog`, `2x Sprint`).
- **Dark Synth / Kiroween Theme:** Add a 5th theme in the Beatbox Studio with eerie minor-key synth leads, heavy sub-bass, and dark/phonk-style percussion.
- **Per-Note Speed Multiplier:** Let players adjust the rate/speed of individual beatboxer slots (e.g., `0.5x`, `1x`, `2x` note rate/subdivision) on the mixer.
## Economy, Units & Theme Unlocks
- **Clean Distance Units:** Support **Metric** (`m` / `km` / `km/h`) and **US Imperial** (`yd` / `mi` / `mph`) only (removing novelty Pumpkin/Reindeer units), ensuring unit/UI buttons blur focus on click so `WASD`/Arrow controls never lock up.
- **Per-Theme Individual Unlocks:** Each theme (**Stand Synth**, **Jazz**, **Rock**, **Lo-Fi Chill**, **Dark Synth**) tracks its own locked/unlocked instruments (`themeId:instrumentId`) separately so unlocking a pad in Jazz does not unlock it in Rock or Dark Synth.
- **Expanded 10-Pad Studio with High-Tier Premium Tones:** Expand each theme to **10 pads** (2 free starters + 6 standard pads costing `5.0` to `80.0` tokens + **2 high-tier Master/Encore premium tones** costing `150.0` and `300.0` tokens) to reward long 5 km+ runs without breaking the economy.
- **Demo Mode Balance:** Keep Demo Mode unlocking individual pads per theme with scaled costs so players earn their loops instead of unlocking everything instantly.