# Lowburn v1.4.1

Gallery-grade fullscreen playback with album-sampled backdrops.

Lowburn is a fullscreen extension for Spicetify. New installs use the Static Cover backdrop. Saved choices from v1.4.0 and the previous Static Cover update are kept and migrated.

## What's new in v1.4.1

- Animated backdrop layers are sized to the viewport instead of extending past it.
- will-change is applied only while a backdrop animation is running, and cleared when motion is idle or paused.
- Backdrop animation is capped at 24 frames per second and at 2 concurrent animated layers.
- Animation pauses when playback pauses, the window is hidden, minimized, or blurred, or Minimal Mode is active.
- Low-motion lyrics mode jumps to the active line without smooth scrolling. The system reduced-motion setting also turns this on.
- The installer retires the older lowgpu-fullscreen.js file by moving it out of the Extensions folder, and disables that extension name if it is still listed.

## Installation

1. Copy lowburn.js into your Spicetify Extensions directory.
2. Run install.sh or install.ps1, or enable it manually:

   spicetify config extensions lowgpu-fullscreen.js-
   spicetify config extensions lowburn.js
   spicetify apply

## Known issue: dual-GPU / hybrid laptops

Static backdrops are the lightest choice. Animated backdrops can still load a discrete GPU on some hybrid laptops. Choose a Static backdrop with the backdrop button or the T key.

## License

MIT. See LICENSE.
