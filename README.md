# Lowburn

**Gallery-grade fullscreen playback without cooking your GPU.**

Lowburn is a lightweight fullscreen extension for Spicetify designed for laptops, multi-monitor setups, and always-on ambient displays. It delivers rich album-art-sampled backdrops, centered synced lyrics, a clean clock, and thoughtful customization controls while avoiding heavy full-viewport blur filters and runaway GPU compositing.

## Preview

![Lowburn Fullscreen Preview](assets/preview.png)

## Highlights

- **GPU-Friendly by Design:** Replaces full-viewport live blur passes with fast track-change color extraction and lightweight CSS/ambient backdrops.
- **Kinetic "Edge-of-Low" Motion Modes:** Dial backdrop brightness, motion intensity, and speed from dead-static to bold kinetic glow without melting your graphics card.
- **Clean Layout & Synced Lyrics:** Balanced album art, centered lyrics alignment, crisp clock spacing, and adaptive landscape/portrait support.
- **Power-User Settings (Without the Clutter):** Fine-tune backdrop motion, typography, lyrics/clock alignment, presets, and shortcuts from an in-overlay Settings panel.

## Installation

### Option 1: Spicetify Marketplace (Recommended)
1. Open **Marketplace** in Spotify.
2. Switch to the **Extensions** tab and search for **Lowburn**.
3. Click **Install** and reload Spotify.

### Option 2: Manual Install
1. Download `lowburn.js` from the latest [GitHub Release](https://github.com/LostKeysss/lowburn/releases).
2. Copy `lowburn.js` into your Spicetify `Extensions` directory (run `spicetify config-dir` to find it).
3. Apply the extension:
   ```bash
   spicetify config extensions lowburn.js
   spicetify apply
   ```

## Usage

- Click the **Lowburn** fullscreen button in the player bar (or use the configured hotkey) to enter fullscreen mode.
- Open **Settings** inside fullscreen to switch backdrop presets, adjust motion/brightness, and tune lyrics & clock alignment.
- Press `Esc` to exit fullscreen.

## Known issue: dual-GPU / hybrid laptops

Animated backdrops can wake and heavily load the discrete GPU on hybrid laptops, even when Spotify is on the iGPU-driven screen. Choose a Static backdrop with the backdrop button or the `T` key. A lighter animated mode is planned.

## Support & FAQ

- **Why is my GPU usage so much lower?** Standard fullscreen extensions run continuous full-screen `backdrop-filter: blur(...)` passes every frame. Lowburn samples album art once per track change and uses lightweight gradients/motion budgets instead.
- **Found a bug or have a feature request?** Open an issue in this repository with your OS, Spicetify version, and Spotify version.

## License

MIT — see [LICENSE](LICENSE).

---

*Lowburn is an independent open-source Spicetify extension and is not affiliated with or endorsed by Spotify AB.*
