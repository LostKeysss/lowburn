<!-- SPDX-License-Identifier: MIT -->
# Lowburn v1.4.1

Gallery-grade fullscreen playback with album-sampled backdrops.

Lowburn is a fullscreen extension for Spicetify. New installs use the Static Cover backdrop. Saved choices from v1.4.0 and the previous Static Cover update are kept and migrated.

## What's new in v1.4.1

- Animated backdrop layers are sized to the viewport instead of extending past it.
- will-change is applied only while a backdrop animation is running, and cleared when motion is idle or paused.
- Backdrop animation is capped at 24 frames per second and at 2 concurrent animated layers.
- Animation pauses when playback pauses, the window is hidden, minimized, or blurred, or Minimal Mode is active.
- Low-motion lyrics mode jumps to the active line without smooth scrolling. The system reduced-motion setting also turns this on.
- Updates remove previous Lowburn files only after the new extension and its license are installed, verified and registered. A previous file is removed only when both its path and SHA-256 match a known version. Modified or unknown files are left in place and recorded as skipped. If a modified previous extension is still registered, the update unregisters it so it does not load alongside Lowburn, and records "kept, unregistered".

## Installation

Run install.sh or install.ps1 from this folder. The installer copies lowburn.js and the license (as lowburn.LICENSE.txt) into the Extensions directory, registers Lowburn, and applies it. Spicetify CLI is required.

The latest install or uninstall log is written to lowburn/install.log inside the configuration directory.

## Uninstallation

Run install.sh --uninstall or install.ps1 -Uninstall. This unregisters Lowburn and removes its known, unmodified files. Saved preferences and other extensions are kept.

Add --dry-run or -DryRun to preview an installation or uninstallation.

## License

MIT. See LICENSE.
