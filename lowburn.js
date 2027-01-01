// SPDX-License-Identifier: MIT
// Spicetify Low-GPU Fullscreen v1.4.2
// Gallery-grade fullscreen player with single-shot 256x256 dithered cover-art & 7 track-adaptive backdrops.
// Zero live GPU filters, viewport-sized backdrop layers, capped animation, 100% offline.
(function LowGPUFullscreenInit() {
  "use strict";

  var VERSION = "1.4.2";
  var SAMPLE_SIZE = 256;
  var BOX_RADIUS = 20;
  var TICK_MS = 500;
  var CLOCK_MS = 15000;
  var QUEUE_REFRESH_MS = 4000;
  var FADE_MS = 280;
  var CACHE_MAX = 96;
  var STORAGE_KEY = "spicetify_lowgpu_v1_settings";

  var LAYOUT_ORDER = ["classic", "centered", "split"];
  var LAYOUT_LABELS = { classic: "Classic", centered: "Centered", split: "Split" };
  var THEME_ORDER = ["swirl", "aurora", "pulse", "orbit", "static-cover", "quad", "oled"];
  var ANIMATED_THEMES = ["swirl", "aurora", "pulse", "orbit"];
  var THEME_SHORT = {
    swirl: "Swirl",
    aurora: "Aurora",
    pulse: "Pulse",
    orbit: "Orbit",
    "static-cover": "Static",
    quad: "Quad",
    oled: "OLED"
  };
  var THEME_FULL = {
    swirl: "Swirl Cover",
    aurora: "Aurora Drift",
    pulse: "Color Pulse",
    orbit: "Vinyl Orbit",
    "static-cover": "Static Cover",
    quad: "4-Quadrant Gradient",
    oled: "True Black OLED"
  };
  var SPEED_ORDER = ["chill", "medium", "lively"];
  var SPEED_LABELS = { chill: "Chill", medium: "Medium", lively: "Lively" };
  var DOCK_ORDER = ["show", "auto", "hidden"];
  var CLOCK_PLACE_ORDER = ["center", "left", "right"];
  var CLOCK_SPACING_ORDER = ["compact", "balanced", "spacious"];
  var CLOCK_SCALE_ORDER = ["small", "medium", "large"];
  var BUTTON_SIZE_ORDER = ["compact", "standard", "large"];
  var LYRICS_MOTION_ORDER = ["full", "low"];
  var PREFS_SCHEMA = 141;
  var ANIM_FPS_CAP = 24;
  var ANIM_FRAME_MS = 1000 / ANIM_FPS_CAP;
  var ANIM_CONCURRENCY_CAP = 2;
  var LEGACY_PREF_KEYS = [
    "spicetify_lowgpu_glow",
    "spicetify_lowgpu_minimal",
    "spicetify_lowgpu_clock",
    "spicetify_lowgpu_transitions",
    "spicetify_lowgpu_surface"
  ];
  var BUTTON_SCALE = { compact: "1", standard: "1.18", large: "1.36" };
  var PREFS_GROUPS = ["backdrop", "layout", "controls"];
  var CONTROL_KEYS = ["clock", "showAlbum", "showLike", "showShuffle", "showSkip", "showRepeat", "showSeek", "showVolume", "showCopy", "showDevice"];

  var DEFAULTS = {
    layout: "classic",        // classic (left-anchored split) | centered | split
    theme: "static-cover",    // swirl | aurora | pulse | orbit | static-cover | quad | oled
    textSize: "large",        // compact | large | xl
    intensity: 75,            // 0..100
    clock: true,              // top-center unobstructed clock
    clockFormat: "12h",       // 12h | 24h
    lyricsDefault: false,
    queueDefault: false,
    minimalDefault: false,    // persisted Settings default; transient M toggle does not overwrite this
    autoHideSec: 5,           // 0 (off) | 3 | 5 | 10
    transitions: true,
    animSpeed: "medium",      // chill | medium | lively
    dockMode: "show",         // show | auto | hidden  (S and Esc always work)
    showAlbum: true,
    showLike: true,
    showShuffle: true,
    showSkip: true,
    showRepeat: true,
    showSeek: true,
    showVolume: true,
    showCopy: true,
    showDevice: true,
    lyricsX: 18,              // -60..100 px (v1.4.0 default nudged slightly right)
    lyricsY: -16,             // -60..60 px (v1.4.0 default nudged slightly up)
    lyricsScale: 100,         // 85..125 %
    clockPlace: "center",     // center | left | right (all below the top 48px strip)
    clockSpacing: "balanced", // compact | balanced | spacious
    clockScale: "medium",     // small | medium | large
    buttonSize: "standard",   // compact (v1.3.0 size) | standard (default, scaled up) | large
    motionEnergy: 110,        // 50..160 %
    brightness: 95,           // 30..130 %
    colorBoldness: 130,       // 70..160 %
    scrim: 28,                // 0..70 %
    lyricsMotion: "full"      // full | low  (low-motion lyrics: instant scroll, no lyric transitions)
  };

  var NUM_RANGES = {
    lyricsX: [-60, 100],
    lyricsY: [-60, 60],
    lyricsScale: [85, 125],
    motionEnergy: [50, 160],
    brightness: [30, 130],
    colorBoldness: [70, 160],
    scrim: [0, 70]
  };

  function clampNum(key, v) {
    var r = NUM_RANGES[key];
    return Math.max(r[0], Math.min(r[1], Math.round(v)));
  }

  var FALLBACK_PALETTE = {
    tl: [96, 68, 44],
    tr: [42, 78, 64],
    bl: [62, 48, 36],
    br: [58, 46, 38],
    baseTop: [28, 28, 28],
    baseBot: [16, 16, 16],
    accent: [212, 168, 106],
    accent2: [226, 150, 120],
    accent3: [196, 176, 112],
    swirlDataUrl: "",
    fallback: true,
    sampleMs: 0
  };

  // ------------------------------------------------------------------ Settings
  function cloneDefaults() {
    return Object.assign({}, DEFAULTS);
  }

  function readLegacySplitPrefs() {
    var found = false;
    var legacy = {};
    try {
      LEGACY_PREF_KEYS.forEach(function (k) {
        var v = localStorage.getItem(k);
        if (v !== null) { found = true; legacy[k] = v; }
      });
    } catch (_e) { return null; }
    if (!found) return null;
    return legacy;
  }

  function clearLegacySplitPrefs() {
    try {
      LEGACY_PREF_KEYS.forEach(function (k) {
        if (localStorage.getItem(k) !== null) localStorage.removeItem(k);
      });
    } catch (_e) { /* storage unavailable */ }
  }

  function loadSettings() {
    var out = cloneDefaults();
    var hadSaved = false;
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        var legacy = readLegacySplitPrefs();
        if (legacy) {
          hadSaved = true;
          if (legacy.spicetify_lowgpu_clock === "1" || legacy.spicetify_lowgpu_clock === "0") {
            out.clock = legacy.spicetify_lowgpu_clock === "1";
          }
          if (legacy.spicetify_lowgpu_minimal === "1" || legacy.spicetify_lowgpu_minimal === "0") {
            out.minimalDefault = legacy.spicetify_lowgpu_minimal === "1";
          }
          if (legacy.spicetify_lowgpu_transitions === "1" || legacy.spicetify_lowgpu_transitions === "0") {
            out.transitions = legacy.spicetify_lowgpu_transitions === "1";
          }
          out.prefsSchema = PREFS_SCHEMA;
          out.migratedFrom = "legacy-split";
        }
        return out;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return out;
      hadSaved = true;
      if (LAYOUT_ORDER.indexOf(parsed.layout) >= 0) out.layout = parsed.layout;
      if (THEME_ORDER.indexOf(parsed.theme) >= 0) out.theme = parsed.theme;
      else if (parsed.theme === "dynamic") out.theme = "swirl";
      if (["compact", "large", "xl"].indexOf(parsed.textSize) >= 0) out.textSize = parsed.textSize;
      if (typeof parsed.intensity === "number" && isFinite(parsed.intensity)) {
        out.intensity = Math.max(0, Math.min(100, Math.round(parsed.intensity)));
      }
      if (typeof parsed.clock === "boolean") out.clock = parsed.clock;
      if (parsed.clockFormat === "12h" || parsed.clockFormat === "24h") out.clockFormat = parsed.clockFormat;
      if (typeof parsed.lyricsDefault === "boolean") out.lyricsDefault = parsed.lyricsDefault;
      if (typeof parsed.queueDefault === "boolean") out.queueDefault = parsed.queueDefault;
      if (typeof parsed.minimalDefault === "boolean") out.minimalDefault = parsed.minimalDefault;
      else if (typeof parsed.minimal === "boolean") out.minimalDefault = parsed.minimal;
      if ([0, 3, 5, 10].indexOf(parsed.autoHideSec) >= 0) out.autoHideSec = parsed.autoHideSec;
      if (typeof parsed.transitions === "boolean") out.transitions = parsed.transitions;
      if (SPEED_ORDER.indexOf(parsed.animSpeed) >= 0) out.animSpeed = parsed.animSpeed;
      if (DOCK_ORDER.indexOf(parsed.dockMode) >= 0) out.dockMode = parsed.dockMode;
      ["showAlbum", "showLike", "showShuffle", "showSkip", "showRepeat", "showSeek", "showVolume", "showCopy", "showDevice"].forEach(function (k) {
        if (typeof parsed[k] === "boolean") out[k] = parsed[k];
      });
      // v1.4.0 additions: absent in v1.3.0 saves, so they fall back to the new defaults (migration keeps every v1.3.0 choice)
      Object.keys(NUM_RANGES).forEach(function (k) {
        if (typeof parsed[k] === "number" && isFinite(parsed[k])) out[k] = clampNum(k, parsed[k]);
      });
      if (CLOCK_PLACE_ORDER.indexOf(parsed.clockPlace) >= 0) out.clockPlace = parsed.clockPlace;
      if (CLOCK_SPACING_ORDER.indexOf(parsed.clockSpacing) >= 0) out.clockSpacing = parsed.clockSpacing;
      if (CLOCK_SCALE_ORDER.indexOf(parsed.clockScale) >= 0) out.clockScale = parsed.clockScale;
      if (BUTTON_SIZE_ORDER.indexOf(parsed.buttonSize) >= 0) out.buttonSize = parsed.buttonSize;
      if (LYRICS_MOTION_ORDER.indexOf(parsed.lyricsMotion) >= 0) out.lyricsMotion = parsed.lyricsMotion;
      else if (parsed.lowMotionLyrics === true) out.lyricsMotion = "low";
      else if (parsed.lyricsLowMotion === true) out.lyricsMotion = "low";
      // Saved 1.4.0 and PR #1 themes stay as chosen. A missing theme keeps the new-install default (Static Cover).
      out.prefsSchema = PREFS_SCHEMA;
      if (typeof parsed.prefsSchema !== "number" || parsed.prefsSchema < PREFS_SCHEMA) {
        out.migratedFrom = parsed.theme === "dynamic" ? "legacy-dynamic" : "saved-prefs";
      } else if (typeof parsed.migratedFrom === "string") {
        out.migratedFrom = parsed.migratedFrom;
      }
    } catch (_e) { /* keep defaults */ }
    if (!hadSaved) {
      out.theme = "static-cover";
    }
    return out;
  }

  function saveSettings() {
    try {
      settings.prefsSchema = PREFS_SCHEMA;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      clearLegacySplitPrefs();
    } catch (_e) { /* storage unavailable */ }
  }

  var settings = loadSettings();
  // Persist migration so an update rewrites saved prefs once and drops orphaned legacy keys.
  try {
    var _savedRaw = localStorage.getItem(STORAGE_KEY);
    var _legacyLeft = readLegacySplitPrefs();
    if (_savedRaw || _legacyLeft || settings.migratedFrom) {
      if (_savedRaw || _legacyLeft) saveSettings();
    }
  } catch (_e) { /* storage unavailable */ }

  // ------------------------------------------------------------------ State
  var state = {
    open: false,
    lyricsOpen: settings.lyricsDefault,
    queueOpen: settings.queueDefault,
    minimalActive: !!settings.minimalDefault,
    settingsOpen: false,
    settingsTab: "preferences",
    prefsGroup: "backdrop",
    bgPickerOpen: false,
    toastTimer: null,
    confirmReset: false,
    idleHidden: false,
    seeking: false,
    seekPreviewMs: 0,
    osFullscreen: false,
    trackUri: "",
    artUri: "",
    title: "Nothing Playing",
    artist: "",
    album: "",
    deviceName: "",
    lyricsStatus: "empty",
    durationMs: 0,
    progressMs: 0,
    isPlaying: false,
    isLiked: false,
    shuffle: false,
    repeat: 0, // 0 off, 1 context, 2 track
    volume: 0.72,
    muted: false,
    lyrics: null, // { synced: bool, lines: [{ timeMs, text }] } | null
    activeLyricIdx: -1,
    queue: [],
    palette: FALLBACK_PALETTE
  };

  var stats = {
    samples: 0,
    cacheHits: 0,
    lastCacheHit: false,
    lastSampleMs: 0,
    lastTrackUri: "",
    lastPalette: FALLBACK_PALETTE
  };

  var paletteCache = new Map();
  var lastArt = { key: "", url: "" };
  var rebakeTimer = null;
  function scheduleRebake() {
    if (rebakeTimer) clearTimeout(rebakeTimer);
    rebakeTimer = setTimeout(function () {
      rebakeTimer = null;
      if (lastArt.url) sampleTrackArt(lastArt.key, lastArt.url);
      else applyPalette(state.palette);
    }, 220);
  }
  var tickTimer = null;
  var clockTimer = null;
  var idleTimer = null;
  var queueTimer = null;
  var copyFeedbackTimer = null;
  var sampleCanvas = null;
  var sampleCtx = null;
  var bakeCanvas = null;
  var bakeCtx = null;
  var dom = {};

  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (_e) {
      return false;
    }
  }

  // ------------------------------------------------------------------ Color & Single-Shot Cover Bake
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    var r, g, b;
    if (s === 0) {
      r = g = b = l;
    } else {
      function hue2rgb(p, q, t) {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      }
      var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      var p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }

  function clampColor(rgb, minL, maxL, maxS) {
    var hsl = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    var s = Math.min(hsl[1], maxS);
    var l = Math.max(minL, Math.min(maxL, hsl[2]));
    return hslToRgb(hsl[0], s, l);
  }

  function sampleQuadrant(data, size, x0, y0, x1, y1) {
    var rSum = 0, gSum = 0, bSum = 0, wSum = 0;
    for (var y = y0; y < y1; y++) {
      for (var x = x0; x < x1; x++) {
        var idx = (y * size + x) * 4;
        if (data[idx + 3] < 128) continue;
        var r = data[idx], g = data[idx + 1], b = data[idx + 2];
        var max = Math.max(r, g, b), min = Math.min(r, g, b);
        var sat = max === 0 ? 0 : (max - min) / max;
        var lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
        if (lum < 0.05) continue;
        var w = 0.35 + sat * 1.65;
        rSum += r * w;
        gSum += g * w;
        bSum += b * w;
        wSum += w;
      }
    }
    if (wSum <= 0) return [40, 48, 58];
    return [rSum / wSum, gSum / wSum, bSum / wSum];
  }

  // 4x4 Bayer ordered dither matrix normalized to [-0.5, +0.5] LSB to eliminate 8-bit gradient banding
  var BAYER4 = [
     0,  8,  2, 10,
    12,  4, 14,  6,
     3, 11,  1,  9,
    15,  7, 13,  5
  ];

  // Fast 3-pass separable Float32 CPU box convolution on 256x256 RGB (single-shot once per track)
  // Zero truncation banding, zero concentric vignette seam, vivid chroma boost + ordered dithering.
  function convolveBox3Pass(src, width, height, radius, satBoost) {
    var pixels = width * height;
    var bufA = new Float32Array(pixels * 3);
    var bufB = new Float32Array(pixels * 3);
    var invDiv = 1 / (radius * 2 + 1);

    for (var p = 0; p < pixels; p++) {
      var si = p * 4;
      var di = p * 3;
      bufA[di] = src[si];
      bufA[di + 1] = src[si + 1];
      bufA[di + 2] = src[si + 2];
    }

    for (var pass = 0; pass < 3; pass++) {
      // Horizontal pass: bufA -> bufB
      for (var y = 0; y < height; y++) {
        var rowOff = y * width;
        var rAcc = 0, gAcc = 0, bAcc = 0;
        for (var k = -radius; k <= radius; k++) {
          var cx = k < 0 ? 0 : (k >= width ? width - 1 : k);
          var ci = (rowOff + cx) * 3;
          rAcc += bufA[ci];
          gAcc += bufA[ci + 1];
          bAcc += bufA[ci + 2];
        }
        for (var x = 0; x < width; x++) {
          var oi = (rowOff + x) * 3;
          bufB[oi] = rAcc * invDiv;
          bufB[oi + 1] = gAcc * invDiv;
          bufB[oi + 2] = bAcc * invDiv;

          var lx = x - radius;
          if (lx < 0) lx = 0;
          var rx = x + radius + 1;
          if (rx >= width) rx = width - 1;
          var li = (rowOff + lx) * 3;
          var ri = (rowOff + rx) * 3;
          rAcc += bufA[ri] - bufA[li];
          gAcc += bufA[ri + 1] - bufA[li + 1];
          bAcc += bufA[ri + 2] - bufA[li + 2];
        }
      }

      // Vertical pass: bufB -> bufA
      for (var vx = 0; vx < width; vx++) {
        var vrAcc = 0, vgAcc = 0, vbAcc = 0;
        for (var vk = -radius; vk <= radius; vk++) {
          var cy = vk < 0 ? 0 : (vk >= height ? height - 1 : vk);
          var vci = (cy * width + vx) * 3;
          vrAcc += bufB[vci];
          vgAcc += bufB[vci + 1];
          vbAcc += bufB[vci + 2];
        }
        for (var vy = 0; vy < height; vy++) {
          var voi = (vy * width + vx) * 3;
          bufA[voi] = vrAcc * invDiv;
          bufA[voi + 1] = vgAcc * invDiv;
          bufA[voi + 2] = vbAcc * invDiv;

          var ty = vy - radius;
          if (ty < 0) ty = 0;
          var by = vy + radius + 1;
          if (by >= height) by = height - 1;
          var ti = (ty * width + vx) * 3;
          var bi = (by * width + vx) * 3;
          vrAcc += bufB[bi] - bufB[ti];
          vgAcc += bufB[bi + 1] - bufB[ti + 1];
          vbAcc += bufB[bi + 2] - bufB[ti + 2];
        }
      }
    }

    // Vivid chroma boost (~1.22x), raised luminance ceiling, NO radial vignette, + 4x4 Bayer dithering
    var out = new Uint8ClampedArray(pixels * 4);
    // v1.4.0: chroma boost driven by Color Boldness (default 130% -> ~1.50x)
    satBoost = typeof satBoost === "number" ? satBoost : 1.22;
    for (var py = 0; py < height; py++) {
      var bRow = (py & 3) * 4;
      for (var px = 0; px < width; px++) {
        var pIdx = py * width + px;
        var fi = pIdx * 3;
        var oi4 = pIdx * 4;
        var r = bufA[fi], g = bufA[fi + 1], b = bufA[fi + 2];
        var lum = r * 0.299 + g * 0.587 + b * 0.114;
        // Boost chroma around luminance so dark/rich covers stay lush and vivid
        r = lum + (r - lum) * satBoost;
        g = lum + (g - lum) * satBoost;
        b = lum + (b - lum) * satBoost;
        if (r < 0) r = 0; else if (r > 255) r = 255;
        if (g < 0) g = 0; else if (g > 255) g = 255;
        if (b < 0) b = 0; else if (b > 255) b = 255;
        var lumNorm = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
        var scale = lumNorm > 0.68 ? (0.68 / lumNorm) : 1.04;
        var dither = ((BAYER4[bRow + (px & 3)] + 0.5) / 16 - 0.5) * 1.15;
        var rr = Math.round(r * scale + dither);
        var gg = Math.round(g * scale + dither);
        var bb = Math.round(b * scale + dither);
        out[oi4] = rr < 6 ? 6 : (rr > 255 ? 255 : rr);
        out[oi4 + 1] = gg < 8 ? 8 : (gg > 255 ? 255 : gg);
        out[oi4 + 2] = bb < 12 ? 12 : (bb > 255 ? 255 : bb);
        out[oi4 + 3] = 255;
      }
    }
    return out;
  }

  function extractPaletteAndBakeCover(imgEl) {
    var t0 = performance.now();
    try {
      if (!sampleCanvas) {
        sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = SAMPLE_SIZE;
        sampleCanvas.height = SAMPLE_SIZE;
        sampleCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
      }
      if (!bakeCanvas) {
        bakeCanvas = document.createElement("canvas");
        bakeCanvas.width = SAMPLE_SIZE;
        bakeCanvas.height = SAMPLE_SIZE;
        bakeCtx = bakeCanvas.getContext("2d");
      }
      sampleCtx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
      sampleCtx.drawImage(imgEl, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
      var imgData = sampleCtx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
      var data = imgData.data;
      var half = SAMPLE_SIZE >> 1;

      var qTL = sampleQuadrant(data, SAMPLE_SIZE, 0, 0, half, half);
      var qTR = sampleQuadrant(data, SAMPLE_SIZE, half, 0, SAMPLE_SIZE, half);
      var qBL = sampleQuadrant(data, SAMPLE_SIZE, 0, half, half, SAMPLE_SIZE);
      var qBR = sampleQuadrant(data, SAMPLE_SIZE, half, half, SAMPLE_SIZE, SAMPLE_SIZE);

      var bold = settings.colorBoldness / 100;
      var satCap = Math.min(0.98, 0.62 + 0.22 * bold);
      function vivid(q, minL, maxL) {
        var h = rgbToHsl(q[0], q[1], q[2]);
        var boosted = hslToRgb(h[0], Math.min(1, h[1] * (0.72 + 0.36 * bold)), h[2]);
        return clampColor(boosted, minL, maxL + 0.06, satCap);
      }
      var tl = vivid(qTL, 0.28, 0.54);
      var tr = vivid(qTR, 0.26, 0.52);
      var bl = vivid(qBL, 0.24, 0.50);
      var br = vivid(qBR, 0.24, 0.50);

      var avgR = (qTL[0] + qTR[0] + qBL[0] + qBR[0]) / 4;
      var avgG = (qTL[1] + qTR[1] + qBL[1] + qBR[1]) / 4;
      var avgB = (qTL[2] + qTR[2] + qBL[2] + qBR[2]) / 4;
      var baseTop = clampColor([avgR, avgG, avgB], 0.12, 0.18, 0.42);
      var baseBot = clampColor([avgR, avgG, avgB], 0.06, 0.11, 0.34);

      var quads = [qTL, qTR, qBL, qBR];
      var best = quads[0], bestS = -1;
      for (var i = 0; i < quads.length; i++) {
        var hsl = rgbToHsl(quads[i][0], quads[i][1], quads[i][2]);
        if (hsl[1] > bestS) { bestS = hsl[1]; best = quads[i]; }
      }
      var accent = bestS < 0.08 ? [226, 232, 240] : vivid(best, 0.52, 0.70);
      // Richer multi-stop track-derived accent highlights (hue-shifted neighbours of the dominant accent)
      var ah = rgbToHsl(accent[0], accent[1], accent[2]);
      var accentSat = Math.min(0.96, Math.max(ah[1], 0.35) * (0.78 + 0.30 * bold));
      var accent2 = bestS < 0.08 ? [203, 213, 225] : hslToRgb((ah[0] + 0.09) % 1, accentSat, Math.min(0.72, Math.max(0.56, ah[2] + 0.04)));
      var accent3 = bestS < 0.08 ? [226, 232, 240] : hslToRgb((ah[0] + 0.92) % 1, accentSat, Math.min(0.68, Math.max(0.50, ah[2])));

      // Single-shot 256x256 3-pass Float32 dithered cover bitmap exported once per track
      var smoothed = convolveBox3Pass(data, SAMPLE_SIZE, SAMPLE_SIZE, BOX_RADIUS, Math.min(1.9, 1.15 * bold));
      var outImg = bakeCtx.createImageData(SAMPLE_SIZE, SAMPLE_SIZE);
      outImg.data.set(smoothed);
      bakeCtx.putImageData(outImg, 0, 0);
      var swirlDataUrl = "";
      try {
        swirlDataUrl = bakeCanvas.toDataURL("image/png");
      } catch (_de) {
        swirlDataUrl = "";
      }

      var elapsed = Math.max(0.05, +(performance.now() - t0).toFixed(2));
      return {
        tl: tl, tr: tr, bl: bl, br: br,
        baseTop: baseTop, baseBot: baseBot,
        accent: accent, accent2: accent2, accent3: accent3, boldness: settings.colorBoldness, swirlDataUrl: swirlDataUrl,
        bakeSize: SAMPLE_SIZE,
        fallback: false, sampleMs: elapsed
      };
    } catch (_e) {
      return Object.assign({}, FALLBACK_PALETTE, { sampleMs: 0 });
    }
  }

  function rgbaStr(rgb, a) {
    return "rgba(" + Math.round(rgb[0]) + "," + Math.round(rgb[1]) + "," + Math.round(rgb[2]) + "," + a.toFixed(3) + ")";
  }

  function rgbStr(rgb) {
    return "rgb(" + Math.round(rgb[0]) + "," + Math.round(rgb[1]) + "," + Math.round(rgb[2]) + ")";
  }

  function buildQuadGradientCSS(pal) {
    var scale = settings.intensity / 100;
    var aTL = 0.64 * scale;
    var aTR = 0.56 * scale;
    var aBL = 0.60 * scale;
    var aBR = 0.52 * scale;
    return [
      "radial-gradient(circle at 18% 18%, " + rgbaStr(pal.tl, aTL) + " 0%, transparent 58%)",
      "radial-gradient(circle at 82% 28%, " + rgbaStr(pal.tr, aTR) + " 0%, transparent 60%)",
      "radial-gradient(circle at 22% 84%, " + rgbaStr(pal.bl, aBL) + " 0%, transparent 62%)",
      "radial-gradient(circle at 80% 82%, " + rgbaStr(pal.br, aBR) + " 0%, transparent 58%)",
      "linear-gradient(155deg, " + rgbStr(pal.baseTop) + " 0%, " + rgbStr(pal.baseBot) + " 100%)"
    ].join(", ");
  }

  var windowBlurred = false;
  var animDriverTimer = null;
  var animLastStep = 0;
  var animDriverStarts = 0;

  function windowIsInactive() {
    if (document.hidden) return true;
    try {
      if (document.visibilityState && document.visibilityState !== "visible") return true;
    } catch (_e) {}
    if (windowBlurred) return true;
    return false;
  }

  function isBackdropAnimPaused() {
    if (ANIMATED_THEMES.indexOf(settings.theme) < 0) return true;
    if (!state.open || !state.isPlaying || windowIsInactive()) return true;
    if (state.minimalActive || !settings.transitions || prefersReducedMotion()) return true;
    return false;
  }

  function lyricsLowMotion() {
    return settings.lyricsMotion === "low" || prefersReducedMotion() || !settings.transitions;
  }

  function backdropAnimNodes() {
    return [dom.swirlA, dom.swirlB, dom.fxA, dom.fxB, dom.fxC].filter(function (n) { return !!n; });
  }

  function listBackdropAnimations() {
    var out = [];
    backdropAnimNodes().forEach(function (n) {
      if (n.hidden || typeof n.getAnimations !== "function") return;
      var anims = n.getAnimations();
      for (var i = 0; i < anims.length; i++) out.push(anims[i]);
    });
    return out;
  }

  function stopBackdropDriver() {
    if (animDriverTimer !== null) {
      clearTimeout(animDriverTimer);
      animDriverTimer = null;
    }
    animLastStep = 0;
  }

  function stepBackdropAnimations() {
    animDriverTimer = null;
    if (isBackdropAnimPaused()) {
      syncSwirlPlayState();
      return;
    }
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    var dt = animLastStep ? Math.min(250, Math.max(0, now - animLastStep)) : ANIM_FRAME_MS;
    animLastStep = now;
    var anims = listBackdropAnimations();
    var live = 0;
    for (var i = 0; i < anims.length; i++) {
      var anim = anims[i];
      try {
        if (anim.playState !== "paused") anim.pause();
        if (live < ANIM_CONCURRENCY_CAP) {
          var t = typeof anim.currentTime === "number" ? anim.currentTime : 0;
          anim.currentTime = t + dt;
          live += 1;
        }
      } catch (_e) {}
    }
    animDriverTimer = setTimeout(stepBackdropAnimations, ANIM_FRAME_MS);
  }

  function holdBackdropAnimations() {
    listBackdropAnimations().forEach(function (anim) {
      try { if (anim.playState !== "paused") anim.pause(); } catch (_e) {}
    });
  }

  function startBackdropDriver() {
    holdBackdropAnimations();
    if (animDriverTimer !== null) return;
    animLastStep = 0;
    animDriverStarts += 1;
    animDriverTimer = setTimeout(stepBackdropAnimations, ANIM_FRAME_MS);
  }

  function syncSwirlPlayState() {
    if (!dom.root) return;
    var paused = isBackdropAnimPaused();
    dom.root.classList.toggle("lgf-swirl-paused", paused);
    dom.root.classList.toggle("lgf-motion-live", !paused);
    if (paused) {
      stopBackdropDriver();
      listBackdropAnimations().forEach(function (anim) {
        try { anim.pause(); } catch (_e) {}
      });
    } else {
      startBackdropDriver();
    }
  }

  function applyPalette(pal) {
    state.palette = pal || FALLBACK_PALETTE;
    stats.lastPalette = state.palette;
    if (!dom.root || !dom.backdrop) return;

    var theme = settings.theme;
    var p = state.palette;
    var a2 = p.accent2 || p.accent;
    var a3 = p.accent3 || p.accent;
    var accent = theme === "oled" ? "rgb(242,240,234)" : rgbStr(p.accent);
    dom.root.style.setProperty("--lgf-accent", accent);
    dom.root.setAttribute("data-theme", theme);

    var hasCover = !!p.swirlDataUrl;
    var bright = settings.brightness / 100;
    // Brightness is applied as layer opacity + a solid black dim veil (no CSS filter)
    var opScale = Math.min(1, (0.40 + 0.60 * (settings.intensity / 100)) * Math.min(1.12, bright));
    var dim = bright < 1 ? (1 - bright) * 0.92 : 0;
    if (dom.dim) {
      dom.dim.style.opacity = dim.toFixed(3);
      dom.dim.hidden = theme === "oled" || dim <= 0.001;
    }
    if (dom.lift) {
      var lift = bright > 1 ? (bright - 1) * 0.55 : 0;
      dom.lift.style.opacity = lift.toFixed(3);
      dom.lift.hidden = theme === "oled" || lift <= 0.001;
      dom.lift.style.background = "radial-gradient(ellipse at 50% 45%, " + rgbaStr(a2, 0.30) + " 0%, " + rgbaStr(p.accent, 0.12) + " 55%, transparent 100%)";
    }
    var scrimK = settings.scrim / 28;
    dom.scrim.style.background = "radial-gradient(ellipse at 32% 46%, rgba(0,0,0," + (0.10 * scrimK).toFixed(3) + ") 0%, rgba(0,0,0," + Math.min(0.95, 0.38 * scrimK).toFixed(3) + ") 66%, rgba(0,0,0," + Math.min(0.97, 0.62 * scrimK).toFixed(3) + ") 100%)";

    // Reset all animated/effect layers first
    dom.swirlA.hidden = true;
    dom.swirlB.hidden = true;
    dom.fxA.hidden = true;
    dom.fxB.hidden = true;
    dom.fxC.hidden = true;
    dom.swirlA.style.opacity = "";
    dom.swirlB.style.opacity = "";

    if (theme === "oled") {
      dom.backdrop.style.background = "#000000";
      dom.scrim.hidden = true;
    } else if (theme === "quad") {
      dom.backdrop.style.background = buildQuadGradientCSS(p);
      dom.scrim.hidden = false;
    } else if (theme === "aurora") {
      // Aurora Drift: 3 oversized high-chroma ribbons with diagonal shear/drift + rhythmic opacity wave
      dom.backdrop.style.background = "linear-gradient(160deg, " + rgbStr(p.baseTop) + " 0%, " + rgbStr(p.baseBot) + " 100%)";
      dom.fxA.style.background = [
        "radial-gradient(ellipse 70% 34% at 22% 32%, " + rgbaStr(p.tl, Math.min(1, 0.92 * opScale)) + " 0%, transparent 70%)",
        "radial-gradient(ellipse 56% 28% at 70% 42%, " + rgbaStr(p.accent, Math.min(1, 0.80 * opScale)) + " 0%, transparent 68%)",
        "radial-gradient(ellipse 40% 20% at 46% 30%, " + rgbaStr(a2, Math.min(1, 0.62 * opScale)) + " 0%, transparent 66%)"
      ].join(", ");
      dom.fxB.style.background = [
        "radial-gradient(ellipse 66% 34% at 78% 64%, " + rgbaStr(p.tr, Math.min(1, 0.88 * opScale)) + " 0%, transparent 70%)",
        "radial-gradient(ellipse 54% 30% at 28% 72%, " + rgbaStr(p.bl, Math.min(1, 0.80 * opScale)) + " 0%, transparent 68%)",
        "radial-gradient(ellipse 38% 18% at 58% 70%, " + rgbaStr(a3, Math.min(1, 0.58 * opScale)) + " 0%, transparent 66%)"
      ].join(", ");
      dom.fxC.style.background = [
        "radial-gradient(ellipse 74% 26% at 52% 22%, " + rgbaStr(p.br, Math.min(1, 0.78 * opScale)) + " 0%, transparent 70%)",
        "radial-gradient(ellipse 50% 28% at 42% 80%, " + rgbaStr(a2, Math.min(1, 0.62 * opScale)) + " 0%, transparent 68%)"
      ].join(", ");
      dom.fxA.style.opacity = "";
      dom.fxB.style.opacity = "";
      dom.fxC.style.opacity = "";
      dom.fxA.hidden = false;
      dom.fxB.hidden = false;
      dom.fxC.hidden = false;
      dom.scrim.hidden = false;
    } else if (theme === "pulse") {
      // Color Pulse: 3 multi-zone radial blooms swelling and shifting phase
      dom.backdrop.style.background = "linear-gradient(155deg, " + rgbStr(p.baseTop) + " 0%, " + rgbStr(p.baseBot) + " 100%)";
      dom.fxA.style.background = [
        "radial-gradient(circle at 26% 40%, " + rgbaStr(p.tl, Math.min(1, 0.94 * opScale)) + " 0%, transparent 60%)",
        "radial-gradient(circle at 76% 70%, " + rgbaStr(p.bl, Math.min(1, 0.84 * opScale)) + " 0%, transparent 62%)"
      ].join(", ");
      dom.fxB.style.background = [
        "radial-gradient(circle at 74% 28%, " + rgbaStr(p.accent, Math.min(1, 0.92 * opScale)) + " 0%, transparent 58%)",
        "radial-gradient(circle at 24% 80%, " + rgbaStr(p.tr, Math.min(1, 0.80 * opScale)) + " 0%, transparent 60%)"
      ].join(", ");
      dom.fxC.style.background = [
        "radial-gradient(circle at 52% 52%, " + rgbaStr(a2, Math.min(1, 0.70 * opScale)) + " 0%, transparent 46%)",
        "radial-gradient(circle at 86% 50%, " + rgbaStr(a3, Math.min(1, 0.56 * opScale)) + " 0%, transparent 40%)",
        "radial-gradient(circle at 12% 56%, " + rgbaStr(p.br, Math.min(1, 0.60 * opScale)) + " 0%, transparent 42%)"
      ].join(", ");
      dom.fxA.style.opacity = "";
      dom.fxB.style.opacity = "";
      dom.fxC.style.opacity = "";
      dom.fxA.hidden = false;
      dom.fxB.hidden = false;
      dom.fxC.hidden = false;
      dom.scrim.hidden = false;
    } else if (theme === "orbit") {
      // Vinyl Orbit: orbital dual-bloom sweep + subtle record-groove shimmer layer
      dom.backdrop.style.background = "linear-gradient(155deg, " + rgbStr(p.baseTop) + " 0%, " + rgbStr(p.baseBot) + " 100%)";
      dom.fxA.style.background = [
        "radial-gradient(circle at 20% 22%, " + rgbaStr(p.tl, Math.min(1, 0.94 * opScale)) + " 0%, transparent 46%)",
        "radial-gradient(circle at 80% 78%, " + rgbaStr(p.br, Math.min(1, 0.88 * opScale)) + " 0%, transparent 46%)",
        "radial-gradient(circle at 50% 50%, " + rgbaStr(a3, Math.min(1, 0.34 * opScale)) + " 0%, transparent 30%)"
      ].join(", ");
      dom.fxB.style.background = [
        "radial-gradient(circle at 80% 22%, " + rgbaStr(p.tr, Math.min(1, 0.90 * opScale)) + " 0%, transparent 46%)",
        "radial-gradient(circle at 20% 78%, " + rgbaStr(p.bl, Math.min(1, 0.86 * opScale)) + " 0%, transparent 46%)",
        "radial-gradient(circle at 50% 16%, " + rgbaStr(p.accent, Math.min(1, 0.66 * opScale)) + " 0%, transparent 40%)"
      ].join(", ");
      dom.fxC.style.background = [
        "repeating-radial-gradient(circle at 50% 50%, " + rgbaStr(a2, Math.min(0.5, 0.20 * opScale)) + " 0px, transparent 3px, transparent 22px, " + rgbaStr(p.accent, Math.min(0.5, 0.16 * opScale)) + " 24px, transparent 27px)",
        "radial-gradient(circle at 50% 50%, transparent 0%, transparent 62%, rgba(0,0,0,0.0) 100%)"
      ].join(", ");
      dom.fxA.style.opacity = "";
      dom.fxB.style.opacity = "";
      dom.fxC.style.opacity = "";
      dom.fxA.hidden = false;
      dom.fxB.hidden = false;
      dom.fxC.hidden = false;
      dom.scrim.hidden = false;
    } else if (theme === "static-cover" && hasCover) {
      dom.backdrop.style.background = buildQuadGradientCSS(p);
      var staticUrl = 'url("' + p.swirlDataUrl + '")';
      if (dom.swirlA.style.backgroundImage !== staticUrl) {
        dom.swirlA.style.backgroundImage = staticUrl;
      }
      dom.swirlA.style.opacity = opScale.toFixed(3);
      dom.swirlA.hidden = false;
      dom.scrim.hidden = false;
    } else if (hasCover) {
      // Swirl Cover: counter-rotating baked vortex (2 layers) + drifting accent bloom (fx-a)
      dom.backdrop.style.background = buildQuadGradientCSS(p);
      var swirlUrl = 'url("' + p.swirlDataUrl + '")';
      if (dom.swirlA.style.backgroundImage !== swirlUrl) {
        dom.swirlA.style.backgroundImage = swirlUrl;
        dom.swirlB.style.backgroundImage = swirlUrl;
      }
      dom.swirlA.style.opacity = Math.min(1, opScale * 1.04).toFixed(3);
      dom.swirlB.style.opacity = Math.min(1, opScale * 0.62).toFixed(3);
      dom.swirlA.hidden = false;
      dom.swirlB.hidden = false;
      dom.fxA.style.background = [
        "radial-gradient(circle at 30% 36%, " + rgbaStr(p.accent, Math.min(1, 0.62 * opScale)) + " 0%, transparent 48%)",
        "radial-gradient(circle at 72% 66%, " + rgbaStr(a2, Math.min(1, 0.54 * opScale)) + " 0%, transparent 46%)",
        "radial-gradient(circle at 60% 20%, " + rgbaStr(a3, Math.min(1, 0.40 * opScale)) + " 0%, transparent 40%)"
      ].join(", ");
      dom.fxA.style.opacity = "";
      dom.fxA.hidden = false;
      dom.scrim.hidden = false;
    } else {
      dom.backdrop.style.background = buildQuadGradientCSS(p);
      dom.scrim.hidden = false;
    }

    syncSwirlPlayState();
  }

  function sampleTrackArt(cacheKey, artUrl) {
    if (!artUrl) {
      stats.lastCacheHit = false;
      applyPalette(FALLBACK_PALETTE);
      return;
    }
    lastArt = { key: cacheKey, url: artUrl };
    cacheKey = cacheKey + "|b" + settings.colorBoldness;
    if (paletteCache.has(cacheKey)) {
      var cached = paletteCache.get(cacheKey);
      paletteCache.delete(cacheKey);
      paletteCache.set(cacheKey, cached);
      stats.cacheHits += 1;
      stats.lastCacheHit = true;
      stats.lastSampleMs = 0;
      applyPalette(cached);
      return;
    }
    stats.lastCacheHit = false;
    var img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = function () {
      var pal = extractPaletteAndBakeCover(img);
      stats.samples += 1;
      stats.lastSampleMs = pal.sampleMs;
      if (paletteCache.size >= CACHE_MAX) {
        var oldestKey = paletteCache.keys().next().value;
        paletteCache.delete(oldestKey);
      }
      paletteCache.set(cacheKey, pal);
      var wantBold = cacheKey.slice(cacheKey.lastIndexOf("|b") + 2);
      var baseKey = cacheKey.slice(0, cacheKey.lastIndexOf("|b"));
      if ((state.artUri === baseKey || !state.artUri) && String(settings.colorBoldness) === wantBold) {
        applyPalette(pal);
      }
    };
    img.onerror = function () {
      applyPalette(FALLBACK_PALETTE);
    };
    img.src = artUrl;
  }

  // ------------------------------------------------------------------ Inline SVG Icons
  function svgIcon(paths, size) {
    var s = size || 18;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + "</svg>";
  }
  function svgFill(paths, size) {
    var s = size || 20;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + paths + "</svg>";
  }

  var ICONS = {
    heart: svgIcon('<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>', 20),
    heartFill: svgFill('<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>', 20),
    shuffle: svgIcon('<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/>', 19),
    prev: svgFill('<path d="M6 6h2v12H6V6zm3.5 6l8.5 6V6l-8.5 6z"/>', 24),
    next: svgFill('<path d="M16 6h2v12h-2V6zM6 18l8.5-6L6 6v12z"/>', 24),
    play: svgFill('<polygon points="7 4 20 12 7 20 7 4"/>', 24),
    pause: svgFill('<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>', 24),
    repeat: svgIcon('<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>', 19),
    lyrics: svgIcon('<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>', 16),
    queue: svgIcon('<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>', 16),
    minimal: svgIcon('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="3"/>', 16),
    layout: svgIcon('<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="10" y1="3" x2="10" y2="21"/>', 16),
    backdrop: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18c2.5 0 4.5-2 4.5-4.5S14.5 12 12 12s-4.5-2-4.5-4.5S9.5 3 12 3z"/>', 16),
    settings: svgIcon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>', 16),
    close: svgIcon('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>', 17),
    vol: svgIcon('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>', 18),
    volMute: svgIcon('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>', 18),
    copy: svgIcon('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', 15),
    device: svgIcon('<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>', 14),
    expand: svgIcon('<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>', 16),
    shrink: svgIcon('<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>', 16)
  };

  // ------------------------------------------------------------------ CSS (Zero Live GPU Filters)
  var CSS = [
    /* v1.4.0 kinetic choreography: compositor-only transform + opacity; travel scales with --lgf-energy */
    "@keyframes lgfSwirlA{",
    "0%{transform:translate3d(0%,0%,0) rotate(0deg) scale(1.74);}",
    "25%{transform:translate3d(calc(5% * var(--lgf-energy)),calc(-4% * var(--lgf-energy)),0) rotate(-90deg) scale(1.82);}",
    "50%{transform:translate3d(calc(-9% * var(--lgf-energy)),calc(7% * var(--lgf-energy)),0) rotate(-180deg) scale(1.90);}",
    "75%{transform:translate3d(calc(-4% * var(--lgf-energy)),calc(-6% * var(--lgf-energy)),0) rotate(-270deg) scale(1.80);}",
    "100%{transform:translate3d(0%,0%,0) rotate(-360deg) scale(1.74);}",
    "}",
    "@keyframes lgfSwirlB{",
    "0%{transform:translate3d(0%,0%,0) rotate(0deg) scale(1.86);}",
    "25%{transform:translate3d(calc(-6% * var(--lgf-energy)),calc(5% * var(--lgf-energy)),0) rotate(90deg) scale(1.76);}",
    "50%{transform:translate3d(calc(9% * var(--lgf-energy)),calc(-7% * var(--lgf-energy)),0) rotate(180deg) scale(1.72);}",
    "75%{transform:translate3d(calc(5% * var(--lgf-energy)),calc(6% * var(--lgf-energy)),0) rotate(270deg) scale(1.78);}",
    "100%{transform:translate3d(0%,0%,0) rotate(360deg) scale(1.86);}",
    "}",
    "@keyframes lgfSwirlBloom{",
    "0%{transform:translate3d(calc(-12% * var(--lgf-energy)),calc(6% * var(--lgf-energy)),0) scale(0.96);opacity:0.55;}",
    "50%{transform:translate3d(calc(13% * var(--lgf-energy)),calc(-8% * var(--lgf-energy)),0) scale(1.22);opacity:1;}",
    "100%{transform:translate3d(calc(-12% * var(--lgf-energy)),calc(6% * var(--lgf-energy)),0) scale(0.96);opacity:0.55;}",
    "}",
    "@keyframes lgfAuroraA{",
    "0%{transform:translate3d(calc(-18% * var(--lgf-energy)),calc(-9% * var(--lgf-energy)),0) skewX(-16deg) skewY(3deg) scale(1.08);opacity:0.62;}",
    "50%{transform:translate3d(calc(19% * var(--lgf-energy)),calc(10% * var(--lgf-energy)),0) skewX(-2deg) skewY(-3deg) scale(1.32);opacity:1;}",
    "100%{transform:translate3d(calc(-18% * var(--lgf-energy)),calc(-9% * var(--lgf-energy)),0) skewX(-16deg) skewY(3deg) scale(1.08);opacity:0.62;}",
    "}",
    "@keyframes lgfAuroraB{",
    "0%{transform:translate3d(calc(18% * var(--lgf-energy)),calc(9% * var(--lgf-energy)),0) skewX(12deg) skewY(-4deg) scale(1.26);opacity:1;}",
    "50%{transform:translate3d(calc(-19% * var(--lgf-energy)),calc(-10% * var(--lgf-energy)),0) skewX(18deg) skewY(3deg) scale(1.06);opacity:0.58;}",
    "100%{transform:translate3d(calc(18% * var(--lgf-energy)),calc(9% * var(--lgf-energy)),0) skewX(12deg) skewY(-4deg) scale(1.26);opacity:1;}",
    "}",
    "@keyframes lgfAuroraC{",
    "0%{transform:translate3d(calc(-10% * var(--lgf-energy)),calc(15% * var(--lgf-energy)),0) skewX(-10deg) scale(1.08);opacity:0.50;}",
    "50%{transform:translate3d(calc(12% * var(--lgf-energy)),calc(-15% * var(--lgf-energy)),0) skewX(10deg) scale(1.32);opacity:0.96;}",
    "100%{transform:translate3d(calc(-10% * var(--lgf-energy)),calc(15% * var(--lgf-energy)),0) skewX(-10deg) scale(1.08);opacity:0.50;}",
    "}",
    "@keyframes lgfPulseA{",
    "0%{opacity:0.22;transform:translate3d(0,0,0) scale(calc(1 - 0.10 * var(--lgf-energy)));}",
    "50%{opacity:1;transform:translate3d(calc(4% * var(--lgf-energy)),calc(-3% * var(--lgf-energy)),0) scale(calc(1 + 0.24 * var(--lgf-energy)));}",
    "100%{opacity:0.22;transform:translate3d(0,0,0) scale(calc(1 - 0.10 * var(--lgf-energy)));}",
    "}",
    "@keyframes lgfPulseB{",
    "0%{opacity:1;transform:translate3d(0,0,0) scale(calc(1 + 0.20 * var(--lgf-energy)));}",
    "50%{opacity:0.16;transform:translate3d(calc(-4% * var(--lgf-energy)),calc(3% * var(--lgf-energy)),0) scale(calc(1 - 0.12 * var(--lgf-energy)));}",
    "100%{opacity:1;transform:translate3d(0,0,0) scale(calc(1 + 0.20 * var(--lgf-energy)));}",
    "}",
    "@keyframes lgfPulseC{",
    "0%{opacity:0.35;transform:translate3d(calc(3% * var(--lgf-energy)),calc(3% * var(--lgf-energy)),0) scale(calc(1 - 0.06 * var(--lgf-energy)));}",
    "33%{opacity:0.95;transform:translate3d(calc(-3% * var(--lgf-energy)),calc(2% * var(--lgf-energy)),0) scale(calc(1 + 0.18 * var(--lgf-energy)));}",
    "66%{opacity:0.55;transform:translate3d(calc(2% * var(--lgf-energy)),calc(-4% * var(--lgf-energy)),0) scale(calc(1 + 0.08 * var(--lgf-energy)));}",
    "100%{opacity:0.35;transform:translate3d(calc(3% * var(--lgf-energy)),calc(3% * var(--lgf-energy)),0) scale(calc(1 - 0.06 * var(--lgf-energy)));}",
    "}",
    "@keyframes lgfOrbitA{",
    "0%{transform:rotate(0deg) scale(1.72);}",
    "50%{transform:rotate(180deg) scale(calc(1.72 + 0.08 * var(--lgf-energy)));}",
    "100%{transform:rotate(360deg) scale(1.72);}",
    "}",
    "@keyframes lgfOrbitB{",
    "0%{transform:rotate(360deg) scale(1.68);}",
    "50%{transform:rotate(180deg) scale(calc(1.68 - 0.06 * var(--lgf-energy)));}",
    "100%{transform:rotate(0deg) scale(1.68);}",
    "}",
    "@keyframes lgfOrbitGroove{",
    "0%{transform:rotate(0deg) scale(1.62);opacity:0.45;}",
    "50%{transform:rotate(-180deg) scale(1.68);opacity:0.85;}",
    "100%{transform:rotate(-360deg) scale(1.62);opacity:0.45;}",
    "}",
    "#lgf-root{position:fixed;inset:0;z-index:2147483000;overflow:hidden;overflow:clip;background:#1c1c1c;color:#f2f0ea;",
    "font-family:'Segoe UI Variable Display','Segoe UI',system-ui,-apple-system,sans-serif;",
    "-webkit-font-smoothing:antialiased;user-select:none;cursor:default;--lgf-accent:#d4a86a;--lgf-text-scale:1;",
    "--lgf-energy:1.1;--lgf-lyrics-x:18px;--lgf-lyrics-y:-16px;--lgf-lyrics-scale:1;--lgf-clock-scale:1;}",
    "#lgf-root[data-text-size='compact']{--lgf-text-scale:0.82;}",
    "#lgf-root[data-text-size='large']{--lgf-text-scale:1;}",
    "#lgf-root[data-text-size='xl']{--lgf-text-scale:1.22;}",
    "#lgf-root[hidden]{display:none!important;}",
    "#lgf-root [hidden]{display:none!important;}",
    "#lgf-root.lgf-idle,#lgf-root.lgf-idle *{cursor:none!important;}",
    "#lgf-root *{box-sizing:border-box;}",
    /* Escape the host window-drag strip: nothing inside the overlay may act as a drag handle */
    "#lgf-root,#lgf-root *,#lgf-root button,#lgf-root input,#lgf-root select,#lgf-root label,#lgf-root summary,#lgf-root .lgf-utils,#lgf-root .lgf-bg-pop,#lgf-root .lgf-modal-scrim,#lgf-root .lgf-modal{",
    "-webkit-app-region:no-drag!important;app-region:no-drag!important;}",
    /* Layered compositor-only backdrop */
    "#lgf-root .lgf-backdrop-wrap{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:1;}",
    "#lgf-root .lgf-backdrop{position:absolute;inset:0;background:#1c1c1c;}",
    "#lgf-root.lgf-anim .lgf-backdrop{transition:opacity " + FADE_MS + "ms ease-out;}",
    "#lgf-root .lgf-swirl-layer{position:absolute;inset:0;width:100%;height:100%;background-size:cover;background-position:center;background-repeat:no-repeat;will-change:auto;}",
    "#lgf-root .lgf-swirl-layer[hidden]{display:none!important;}",
    "#lgf-root .lgf-fx-layer{position:absolute;inset:0;width:100%;height:100%;will-change:auto;}",
    "#lgf-root.lgf-motion-live .lgf-swirl-layer{will-change:transform;}",
    "#lgf-root.lgf-motion-live .lgf-fx-layer{will-change:transform,opacity;}",
    "#lgf-root .lgf-fx-layer[hidden]{display:none!important;}",
    /* Animation Speed: Chill / Medium (default) / Lively — compositor-only transform + opacity */
    "#lgf-root[data-speed='chill'][data-theme='swirl'] .lgf-swirl-a{animation:lgfSwirlA calc(42s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='swirl'] .lgf-swirl-b{animation:lgfSwirlB calc(50s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='aurora'] .lgf-fx-a{animation:lgfAuroraA calc(36s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='aurora'] .lgf-fx-b{animation:lgfAuroraB calc(44s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='aurora'] .lgf-fx-c{animation:lgfAuroraC calc(52s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='pulse'] .lgf-fx-a{animation:lgfPulseA calc(20s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='pulse'] .lgf-fx-b{animation:lgfPulseB calc(26s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='orbit'] .lgf-fx-a{animation:lgfOrbitA calc(38s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='orbit'] .lgf-fx-b{animation:lgfOrbitB calc(52s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='swirl'] .lgf-swirl-a{animation:lgfSwirlA calc(20s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='swirl'] .lgf-swirl-b{animation:lgfSwirlB calc(24s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='aurora'] .lgf-fx-a{animation:lgfAuroraA calc(16s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='aurora'] .lgf-fx-b{animation:lgfAuroraB calc(22s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='aurora'] .lgf-fx-c{animation:lgfAuroraC calc(27s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='pulse'] .lgf-fx-a{animation:lgfPulseA calc(9s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='pulse'] .lgf-fx-b{animation:lgfPulseB calc(12s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='orbit'] .lgf-fx-a{animation:lgfOrbitA calc(18s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='orbit'] .lgf-fx-b{animation:lgfOrbitB calc(25s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='swirl'] .lgf-swirl-a{animation:lgfSwirlA calc(11s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='swirl'] .lgf-swirl-b{animation:lgfSwirlB calc(13s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='aurora'] .lgf-fx-a{animation:lgfAuroraA calc(9s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='aurora'] .lgf-fx-b{animation:lgfAuroraB calc(12s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='aurora'] .lgf-fx-c{animation:lgfAuroraC calc(15s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='pulse'] .lgf-fx-a{animation:lgfPulseA calc(5s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='pulse'] .lgf-fx-b{animation:lgfPulseB calc(6.5s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='orbit'] .lgf-fx-a{animation:lgfOrbitA calc(10s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='orbit'] .lgf-fx-b{animation:lgfOrbitB calc(14s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='swirl'] .lgf-fx-a{animation:lgfSwirlBloom calc(34s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='swirl'] .lgf-fx-a{animation:lgfSwirlBloom calc(17s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='swirl'] .lgf-fx-a{animation:lgfSwirlBloom calc(9.5s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='pulse'] .lgf-fx-c{animation:lgfPulseC calc(23s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='pulse'] .lgf-fx-c{animation:lgfPulseC calc(10.5s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='pulse'] .lgf-fx-c{animation:lgfPulseC calc(5.8s / var(--lgf-energy)) ease-in-out infinite;}",
    "#lgf-root[data-speed='chill'][data-theme='orbit'] .lgf-fx-c{animation:lgfOrbitGroove calc(64s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='medium'][data-theme='orbit'] .lgf-fx-c{animation:lgfOrbitGroove calc(32s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-speed='lively'][data-theme='orbit'] .lgf-fx-c{animation:lgfOrbitGroove calc(18s / var(--lgf-energy)) linear infinite;}",
    "#lgf-root[data-theme='static-cover'] .lgf-swirl-a{animation:none;transform:scale(1.12);}",
    "#lgf-root.lgf-swirl-paused .lgf-swirl-layer,#lgf-root.lgf-swirl-paused .lgf-fx-layer{animation-play-state:paused!important;}",
    "#lgf-root .lgf-backdrop-scrim{position:absolute;inset:0;background:radial-gradient(ellipse at 32% 46%,rgba(0,0,0,0.10) 0%,rgba(0,0,0,0.38) 66%,rgba(0,0,0,0.62) 100%);}",
    "#lgf-root .lgf-backdrop-scrim[hidden]{display:none!important;}",
    "#lgf-root .lgf-bright-dim{position:absolute;inset:0;background:#000000;pointer-events:none;}",
    "#lgf-root .lgf-bright-dim[hidden]{display:none!important;}",
    "#lgf-root .lgf-bright-lift{position:absolute;inset:0;pointer-events:none;}",
    "#lgf-root .lgf-bright-lift[hidden]{display:none!important;}",
    /* Top-center unobstructed clock — scaled up for across-the-room readability */
    /* v1.4.0 clock: placement (center/left/right), spacing (compact/balanced/spacious), scale; always top >= 54px */
    "#lgf-root .lgf-clock{position:absolute;top:60px;left:50%;transform:translateX(-50%);z-index:20;",
    "font-size:calc(clamp(20px,1.9vw,30px) * var(--lgf-text-scale) * var(--lgf-clock-scale));font-weight:700;letter-spacing:0.04em;",
    "color:rgba(242,240,234,0.94);font-variant-numeric:tabular-nums;pointer-events:none;white-space:nowrap;line-height:1.2;padding:0 0.2em;}",
    "#lgf-root[data-clock-spacing='compact'] .lgf-clock{top:54px;letter-spacing:0.01em;}",
    "#lgf-root[data-clock-spacing='spacious'] .lgf-clock{top:70px;letter-spacing:0.09em;}",
    "#lgf-root[data-clock-place='left'] .lgf-clock{left:clamp(28px,3.2vw,56px);right:auto;transform:none;}",
    "#lgf-root[data-clock-place='right'] .lgf-clock{left:auto;right:clamp(28px,3.2vw,56px);transform:none;}",
    "#lgf-root .lgf-clock[hidden]{display:none;}",
    /* Bottom-right floating utility dock — single row, fully outside the top 48px window titlebar strip */
    "#lgf-root .lgf-utils{position:fixed;bottom:24px;right:28px;top:auto;left:auto;z-index:40;display:flex;align-items:center;gap:5px;",
    "max-width:calc(100vw - 56px);flex-wrap:nowrap;padding:6px;border-radius:14px;background:#1c1c1c;",
    "border:1px solid rgba(255,255,255,0.16);box-shadow:0 10px 28px rgba(0,0,0,0.48);}",
    "#lgf-root.lgf-anim .lgf-utils{transition:opacity 220ms ease;}",
    "#lgf-root.lgf-dock-auto.lgf-idle .lgf-utils,#lgf-root.lgf-minimal .lgf-utils{opacity:0;pointer-events:none;}",
    "#lgf-root.lgf-dock-hidden .lgf-utils{display:none!important;}",
    "#lgf-root .lgf-utils .lgf-util-btn{background:rgba(255,255,255,0.05);border-color:rgba(255,255,255,0.12);}",
    "#lgf-root .lgf-bg-btn{border-color:rgba(255,255,255,0.26)!important;background:rgba(255,255,255,0.10)!important;color:#ffffff!important;font-weight:700;}",
    "#lgf-root .lgf-bg-btn #lgf-backdrop-lbl{display:inline!important;}",
    /* Backdrop picker popover anchored above the dock */
    "#lgf-root .lgf-bg-pop{position:absolute;right:0;bottom:calc(100% + 10px);width:312px;z-index:45;padding:12px;",
    "background:#1c1c1c;border:1px solid rgba(255,255,255,0.18);border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,0.60);display:flex;flex-direction:column;gap:8px;}",
    "#lgf-root .lgf-bg-pop[hidden]{display:none!important;}",
    "#lgf-root .lgf-bg-pop-title{font-size:11.5px;font-weight:700;letter-spacing:0.07em;text-transform:uppercase;color:rgba(242,240,234,0.66);margin-top:2px;}",
    "#lgf-root .lgf-bg-pop-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}",
    "#lgf-root .lgf-bg-pop-grid.lgf-three{grid-template-columns:repeat(3,minmax(0,1fr));}",
    "#lgf-root .lgf-bg-pop button{border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.05);color:rgba(242,240,234,0.90);",
    "font:600 12.5px/1.2 inherit;padding:9px 8px;border-radius:8px;cursor:pointer;text-align:center;}",
    "#lgf-root .lgf-bg-pop button:hover{background:rgba(255,255,255,0.14);color:#ffffff;}",
    "#lgf-root .lgf-bg-pop button.lgf-active{background:rgba(255,255,255,0.20);border-color:var(--lgf-accent);color:#ffffff;}",
    /* Non-blocking backdrop toast */
    "#lgf-root .lgf-toast{position:fixed;left:50%;bottom:92px;transform:translateX(-50%);z-index:46;pointer-events:none;",
    "padding:9px 16px;border-radius:999px;background:#1c1c1c;border:1px solid rgba(255,255,255,0.18);color:#f2f0ea;font-size:13.5px;font-weight:600;",
    "box-shadow:0 10px 28px rgba(0,0,0,0.48);opacity:1;}",
    "#lgf-root .lgf-toast[hidden]{display:none!important;}",
    "#lgf-root.lgf-anim .lgf-toast{transition:opacity 200ms ease;}",
    "#lgf-root .lgf-util-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;",
    "height:calc(33px + 5px * var(--lgf-text-scale));min-width:34px;flex:0 0 auto;",
    "padding:0 9px;border-radius:9px;border:1px solid rgba(255,255,255,0.15);background:rgba(28,28,28,0.62);",
    "color:rgba(242,240,234,0.92);font-weight:600;font-size:calc(10.5px + 2px * var(--lgf-text-scale));line-height:1;font-family:inherit;cursor:pointer;white-space:nowrap;}",
    "@media (max-width: 1180px){",
    "#lgf-root .lgf-util-btn span:not(#lgf-backdrop-lbl){display:none;}",
    "#lgf-root .lgf-util-btn:not(.lgf-bg-btn){padding:0;width:36px;min-width:36px;height:36px;gap:0;}",
    "}",
    "#lgf-root .lgf-util-btn:hover{background:rgba(255,255,255,0.16);color:#ffffff;border-color:rgba(255,255,255,0.26);}",
    "#lgf-root .lgf-util-btn:focus-visible{outline:2px solid var(--lgf-accent);outline-offset:2px;}",
    "#lgf-root .lgf-util-btn.lgf-active{background:rgba(255,255,255,0.20);border-color:rgba(255,255,255,0.34);color:#ffffff;}",
    "#lgf-root .lgf-util-btn.lgf-icon-only{padding:0;width:36px;}",
    /* Bottom clearance so the dock never overlaps playback controls, lyrics, or queue */
    "#lgf-root .lgf-stage{padding-bottom:150px!important;}",
    "#lgf-root .lgf-side{max-height:calc(100vh - 176px);}",
    /* Stage layouts */
    "#lgf-root .lgf-stage{position:relative;z-index:10;height:100%;width:100%;display:flex;align-items:center;}",
    "#lgf-root .lgf-player-col{min-width:0;}",
    /* Default Classic: Left-anchored split column */
    "#lgf-root[data-layout='classic'] .lgf-stage{justify-content:flex-start;padding:70px clamp(32px,4.5vw,84px) 28px clamp(40px,6vw,108px);gap:clamp(28px,4vw,72px);}",
    "#lgf-root[data-layout='classic'] .lgf-player-col{flex:0 0 auto;width:clamp(390px,42vw,560px);display:flex;flex-direction:column;align-items:center;}",
    "#lgf-root[data-layout='classic'].lgf-has-side .lgf-player-col{width:clamp(360px,36vw,480px);}",
    /* Centered layout */
    "#lgf-root[data-layout='centered'] .lgf-stage{justify-content:center;padding:70px clamp(32px,4vw,56px) 28px;gap:clamp(28px,3.6vw,52px);}",
    "#lgf-root[data-layout='centered'] .lgf-player-col{flex:0 0 auto;width:clamp(400px,42vw,560px);display:flex;flex-direction:column;align-items:center;}",
    "#lgf-root[data-layout='centered'].lgf-has-side .lgf-player-col{width:clamp(360px,36vw,480px);}",
    /* Split gallery layout — strict min-width:0 and responsive gap so controls NEVER collide with UP NEXT */
    "#lgf-root[data-layout='split'] .lgf-stage{justify-content:center;padding:70px clamp(24px,3.5vw,72px) 28px;gap:clamp(24px,3vw,44px);}",
    "#lgf-root[data-layout='split'] .lgf-player-col{flex:1 1 0;max-width:1040px;min-width:0;display:grid;grid-template-columns:minmax(240px,440px) minmax(0,1fr);column-gap:clamp(24px,3.2vw,48px);align-items:center;}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-player-col{grid-template-columns:minmax(200px,310px) minmax(0,1fr);column-gap:clamp(20px,2.2vw,32px);}",
    "#lgf-root[data-layout='split'] .lgf-art-box{grid-row:1 / span 4;max-width:clamp(220px,44vh,440px);}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-art-box{max-width:clamp(200px,36vh,310px);}",
    "#lgf-root[data-layout='split'] .lgf-meta{text-align:left;align-items:flex-start;margin-top:0;max-width:100%;min-width:0;}",
    "#lgf-root[data-layout='split'] .lgf-controls,#lgf-root[data-layout='split'] .lgf-progress-wrap,#lgf-root[data-layout='split'] .lgf-vol-row{max-width:100%;min-width:0;}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-controls{flex-wrap:wrap;row-gap:8px;gap:4px;}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-btn{width:38px;height:38px;}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-btn-jump{min-width:40px;padding:0 6px;font-size:11.5px;}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-btn-play{width:48px;height:48px;}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-side{flex:0 1 clamp(320px,31vw,520px);min-width:290px;}",
    /* Album Art — hero presence clamp(260px, 52vh, 560px) */
    "#lgf-root .lgf-art-box{width:100%;max-width:clamp(260px,52vh,560px);aspect-ratio:1/1;border-radius:14px;overflow:hidden;",
    "border:1px solid rgba(255,255,255,0.16);box-shadow:0 24px 56px rgba(0,0,0,0.54);background:#1c1c1c;position:relative;}",
    "#lgf-root.lgf-has-side .lgf-art-box{max-width:clamp(240px,42vh,460px);}",
    "@media (max-height: 760px){",
    "#lgf-root[data-layout='classic'] .lgf-stage,#lgf-root[data-layout='centered'] .lgf-stage,#lgf-root[data-layout='split'] .lgf-stage{padding-top:66px;padding-bottom:16px;}",
    "#lgf-root .lgf-art-box{max-width:min(clamp(240px,40vh,560px),288px);}",
    "#lgf-root .lgf-meta{margin-top:10px;}",
    "#lgf-root .lgf-controls{margin-top:10px;}",
    "#lgf-root .lgf-progress-wrap{margin-top:8px;}",
    "#lgf-root .lgf-vol-row{margin-top:8px;}",
    "}",
    "#lgf-root .lgf-art{width:100%;height:100%;object-fit:cover;display:block;}",
    "#lgf-root .lgf-art-placeholder{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,0.28);font-size:16px;}",
    "#lgf-root .lgf-art-placeholder[hidden]{display:none!important;}",
    /* Metadata — large across-the-room typography */
    "#lgf-root .lgf-meta{width:100%;max-width:min(58vh,560px);min-width:0;margin-top:18px;display:flex;flex-direction:column;align-items:center;text-align:center;}",
    "#lgf-root .lgf-title{margin:0;font-size:calc(clamp(28px,3.1vw,48px) * var(--lgf-text-scale));font-weight:800;color:#ffffff;line-height:1.12;letter-spacing:-0.02em;",
    "display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;max-width:100%;}",
    "#lgf-root .lgf-artist{margin:7px 0 0;font-size:calc(clamp(18px,1.75vw,28px) * var(--lgf-text-scale));font-weight:600;color:rgba(242,240,234,0.88);line-height:1.25;",
    "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}",
    "#lgf-root .lgf-album{margin:4px 0 0;font-size:calc(clamp(14px,1.2vw,19px) * var(--lgf-text-scale));font-weight:500;color:rgba(242,240,234,0.68);line-height:1.3;",
    "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}",
    /* Rich Playback Row */
    "#lgf-root .lgf-controls{width:100%;max-width:min(58vh,560px);min-width:0;margin-top:18px;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;}",
    "#lgf-root.lgf-anim .lgf-controls,#lgf-root.lgf-anim .lgf-vol-row{transition:opacity 220ms ease;}",
    "#lgf-root .lgf-ctrl-group{display:flex;align-items:center;gap:4px;}",
    "#lgf-root .lgf-ctrl-center{display:flex;align-items:center;gap:8px;}",
    "#lgf-root .lgf-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:10px;",
    "border:1px solid transparent;background:transparent;color:rgba(242,240,234,0.84);cursor:pointer;padding:0;font:700 12.5px/1 inherit;}",
    "#lgf-root .lgf-btn:hover{background:rgba(255,255,255,0.12);color:#ffffff;}",
    "#lgf-root .lgf-btn:focus-visible{outline:2px solid var(--lgf-accent);outline-offset:2px;}",
    "#lgf-root .lgf-btn.lgf-active{background:rgba(255,255,255,0.16);border-color:rgba(255,255,255,0.24);color:var(--lgf-accent);}",
    "#lgf-root .lgf-btn.lgf-liked{color:#f43f5e;}",
    "#lgf-root .lgf-btn-jump{width:auto;min-width:44px;padding:0 8px;font-variant-numeric:tabular-nums;letter-spacing:-0.01em;border:1px solid rgba(255,255,255,0.10);background:rgba(28,28,28,0.34);}",
    "#lgf-root .lgf-btn-play{width:56px;height:56px;border-radius:50%;background:#ffffff;color:#1c1c1c;border:none;box-shadow:0 8px 22px rgba(0,0,0,0.36);}",
    "#lgf-root .lgf-btn-play:hover{background:#f2f0ea;color:#1c1c1c;}",
    "#lgf-root .lgf-repeat-badge{position:absolute;top:4px;right:4px;min-width:15px;height:15px;padding:0 3px;border-radius:999px;",
    "background:var(--lgf-accent);color:#1c1c1c;font-size:10px;font-weight:800;line-height:15px;text-align:center;}",
    "#lgf-root .lgf-repeat-badge[hidden]{display:none;}",
    /* Progress & Seek bar */
    "#lgf-root .lgf-progress-wrap{width:100%;max-width:min(58vh,560px);min-width:0;margin-top:14px;}",
    "#lgf-root .lgf-seek{position:relative;width:100%;height:20px;display:flex;align-items:center;cursor:pointer;}",
    "#lgf-root .lgf-seek-track{width:100%;height:5px;border-radius:999px;background:rgba(255,255,255,0.20);overflow:hidden;position:relative;}",
    "#lgf-root .lgf-seek-fill{height:100%;width:0%;background:#ffffff;border-radius:999px;}",
    "#lgf-root .lgf-seek-thumb{position:absolute;top:50%;width:14px;height:14px;border-radius:50%;background:#ffffff;",
    "transform:translate(-50%,-50%);opacity:0;pointer-events:none;box-shadow:0 2px 6px rgba(0,0,0,0.50);}",
    "#lgf-root .lgf-seek:hover .lgf-seek-thumb,#lgf-root .lgf-seek.lgf-dragging .lgf-seek-thumb{opacity:1;}",
    "#lgf-root .lgf-seek:hover .lgf-seek-fill{background:var(--lgf-accent);}",
    "#lgf-root .lgf-times{display:flex;justify-content:space-between;margin-top:5px;font-size:calc(clamp(14px,1.1vw,17px) * var(--lgf-text-scale));font-weight:600;",
    "color:rgba(242,240,234,0.74);font-variant-numeric:tabular-nums;}",
    /* Secondary row: Mute + wider Volume slider + Copy Track Info + Active Device pill */
    "#lgf-root .lgf-vol-row{width:100%;max-width:min(58vh,560px);min-width:0;margin-top:12px;display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;}",
    "#lgf-root .lgf-vol-group{display:flex;align-items:center;gap:8px;flex:1 1 140px;min-width:120px;}",
    "#lgf-root .lgf-vol-slider{flex:1 1 auto;min-width:80px;accent-color:var(--lgf-accent);cursor:pointer;height:5px;}",
    "#lgf-root .lgf-chip-btn{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 11px;border-radius:8px;flex:0 0 auto;",
    "border:1px solid rgba(255,255,255,0.14);background:rgba(28,28,28,0.50);color:rgba(242,240,234,0.88);font:600 12.5px/1 inherit;cursor:pointer;white-space:nowrap;}",
    "#lgf-root .lgf-chip-btn:hover{background:rgba(255,255,255,0.14);color:#ffffff;}",
    "#lgf-root .lgf-chip-btn.lgf-copied{border-color:var(--lgf-accent);color:var(--lgf-accent);}",
    "#lgf-root .lgf-chip-btn.lgf-copy-failed{border-color:#f87171;color:#fca5a5;}",
    "#lgf-root .lgf-device-pill{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 11px;border-radius:8px;flex:0 1 auto;",
    "border:1px solid rgba(255,255,255,0.10);background:rgba(28,28,28,0.40);color:rgba(242,240,234,0.82);font:500 12.5px/1 inherit;",
    "max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
    "#lgf-root .lgf-device-pill[hidden]{display:none!important;}",
    /* Minimal mode & True Idle Auto-Hide */
    "#lgf-root.lgf-minimal .lgf-controls,#lgf-root.lgf-minimal .lgf-vol-row,#lgf-root.lgf-minimal .lgf-side{display:none!important;}",
    "#lgf-root.lgf-minimal .lgf-stage{justify-content:center!important;}",
    "#lgf-root.lgf-idle .lgf-vol-row{opacity:0;pointer-events:none;}",
    "#lgf-root .lgf-minimal-badge{position:absolute;bottom:20px;left:50%;transform:translateX(-50%);z-index:25;",
    "padding:8px 16px;border-radius:999px;background:rgba(28,28,28,0.78);border:1px solid rgba(255,255,255,0.16);",
    "color:rgba(242,240,234,0.88);font-size:13px;font-weight:600;cursor:pointer;}",
    "#lgf-root .lgf-minimal-badge[hidden]{display:none;}",
    /* Right Open Canvas: Lyrics & Queue */
    "#lgf-root .lgf-side{flex:1 1 auto;min-width:300px;max-width:740px;height:min(76vh,720px);display:flex;flex-direction:column;gap:16px;}",
    "#lgf-root .lgf-side[hidden]{display:none;}",
    /* QA fix: on shorter viewports (<=980px tall) the Lyrics/Queue side panels in Classic/Centered start above the top-center clock bottom, so the clock overlapped the panel header. Push the panels below the clock (Split keeps its side panel right of the clock). */
    "@media (max-height: 980px){",
    "#lgf-root.lgf-has-side:not([data-layout='split']):has(.lgf-clock:not([hidden])) .lgf-side{padding-top:56px;}",
    "}",
    /* v1.4.0 Lyrics alignment nudges (X/Y offset + scale), applied to the Lyrics panel only */
    "#lgf-root .lgf-lyrics-panel{transform:translate(var(--lgf-lyrics-x),var(--lgf-lyrics-y)) scale(var(--lgf-lyrics-scale));transform-origin:50% 50%;}",
    "#lgf-root .lgf-panel{flex:1 1 0;min-height:0;display:flex;flex-direction:column;border-radius:14px;",
    "background:rgba(28,28,28,0.58);border:1px solid rgba(255,255,255,0.12);overflow:hidden;}",
    "#lgf-root .lgf-panel[hidden]{display:none;}",
    "#lgf-root .lgf-panel-hd{display:flex;align-items:center;justify-content:space-between;padding:14px 20px;",
    "border-bottom:1px solid rgba(255,255,255,0.09);font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:rgba(242,240,234,0.80);}",
    "#lgf-root .lgf-panel-badge{font-size:12px;font-weight:600;text-transform:none;letter-spacing:0;color:var(--lgf-accent);}",
    "#lgf-root .lgf-lyrics-body{flex:1 1 auto;overflow-y:auto;padding:24px 26px;display:flex;flex-direction:column;gap:16px;",
    "scrollbar-width:thin;scrollbar-color:rgba(255,255,255,0.22) transparent;}",
    "#lgf-root .lgf-lyric-line{font-size:calc(clamp(18px,1.65vw,26px) * var(--lgf-text-scale));font-weight:600;line-height:1.38;color:rgba(242,240,234,0.46);",
    "cursor:pointer;padding:3px 0;}",
    "#lgf-root .lgf-lyric-line:hover{color:rgba(242,240,234,0.84);}",
    "#lgf-root .lgf-lyric-line.lgf-lyric-past{color:rgba(242,240,234,0.34);}",
    "#lgf-root .lgf-lyric-line.lgf-lyric-active{color:#f2f0ea;font-size:calc(clamp(26px,2.5vw,40px) * var(--lgf-text-scale));font-weight:800;line-height:1.28;}",
    "#lgf-root.lgf-lyrics-low .lgf-lyric-line,#lgf-root.lgf-lyrics-low .lgf-lyrics-body{transition:none!important;scroll-behavior:auto!important;}",
    "#lgf-root.lgf-lyrics-low .lgf-lyric-line.lgf-lyric-active{font-size:calc(clamp(18px,1.65vw,26px) * var(--lgf-text-scale));font-weight:700;}",
    "@media (prefers-reduced-motion: reduce){",
    "#lgf-root .lgf-lyric-line,#lgf-root .lgf-lyrics-body{transition:none!important;scroll-behavior:auto!important;}",
    "}",
    "#lgf-root .lgf-empty{margin:auto;text-align:center;color:rgba(242,240,234,0.58);font-size:16px;max-width:340px;line-height:1.5;}",
    "#lgf-root .lgf-queue-list{flex:1 1 auto;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:6px;",
    "scrollbar-width:thin;scrollbar-color:rgba(255,255,255,0.22) transparent;}",
    "#lgf-root .lgf-queue-item{display:flex;align-items:center;gap:14px;padding:10px 12px;border-radius:10px;cursor:pointer;}",
    "#lgf-root .lgf-queue-item:hover{background:rgba(255,255,255,0.09);}",
    "#lgf-root .lgf-queue-num{width:24px;text-align:right;font-size:14px;font-weight:600;color:rgba(242,240,234,0.52);font-variant-numeric:tabular-nums;}",
    "#lgf-root .lgf-queue-thumb{width:46px;height:46px;border-radius:7px;object-fit:cover;background:#1c1c1c;flex:0 0 auto;}",
    "#lgf-root .lgf-queue-info{min-width:0;flex:1 1 auto;}",
    "#lgf-root .lgf-queue-title{font-size:calc(clamp(16px,1.25vw,20px) * var(--lgf-text-scale));font-weight:700;color:#f2f0ea;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
    "#lgf-root .lgf-queue-artist{font-size:calc(clamp(13px,1.0vw,16px) * var(--lgf-text-scale));color:rgba(242,240,234,0.66);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;}",
    "#lgf-root .lgf-queue-dur{font-size:14px;font-weight:600;color:rgba(242,240,234,0.56);font-variant-numeric:tabular-nums;}",
    /* Settings Modal (Zero Live GPU Filters — Solid Studio Surface) */
    "#lgf-root .lgf-modal-scrim{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,0.78);display:flex;align-items:center;justify-content:center;padding:64px 24px 32px;}",
    "#lgf-root .lgf-modal-scrim[hidden]{display:none!important;}",
    "#lgf-root .lgf-modal{width:min(1040px,100%);max-height:calc(100vh - 112px);display:flex;flex-direction:column;",
    "background:#1c1c1c;border:1px solid rgba(255,255,255,0.14);border-radius:16px;box-shadow:0 28px 64px rgba(0,0,0,0.68);overflow:hidden;}",
    "#lgf-root .lgf-modal-hd{display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-bottom:1px solid rgba(255,255,255,0.09);}",
    "#lgf-root .lgf-modal-title{margin:0;font-size:18px;font-weight:700;color:#ffffff;display:flex;align-items:center;gap:10px;}",
    "#lgf-root .lgf-ver-pill{font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,0.10);color:var(--lgf-accent);}",
    "#lgf-root .lgf-tabs{display:flex;gap:4px;padding:10px 22px 0;border-bottom:1px solid rgba(255,255,255,0.08);background:#181818;}",
    "#lgf-root .lgf-tab{padding:11px 16px;border:none;border-bottom:2px solid transparent;background:transparent;color:rgba(242,240,234,0.66);font:600 13.5px/1 inherit;cursor:pointer;}",
    "#lgf-root .lgf-tab:hover{color:#ffffff;}",
    "#lgf-root .lgf-tab.lgf-active{color:#ffffff;border-bottom-color:var(--lgf-accent);}",
    "#lgf-root .lgf-modal-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:20px 22px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,0.22) transparent;}",
    "#lgf-root .lgf-section{display:flex;flex-direction:column;gap:16px;}",
    "#lgf-root .lgf-section[hidden]{display:none;}",
    "#lgf-root .lgf-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:14px;border-bottom:1px solid rgba(255,255,255,0.07);}",
    "#lgf-root .lgf-row:last-child{border-bottom:none;padding-bottom:0;}",
    "#lgf-root .lgf-row-lbl{font-size:14.5px;font-weight:600;color:#f2f0ea;}",
    "#lgf-root .lgf-row-sub{font-size:12.5px;color:rgba(242,240,234,0.62);margin-top:3px;}",
    "#lgf-root .lgf-seg{display:inline-flex;flex-shrink:0;background:#141414;border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:3px;gap:3px;flex-wrap:nowrap;}",
    "#lgf-root .lgf-seg[data-setting='theme']{flex-wrap:wrap;justify-content:flex-end;max-width:340px;}",
    "#lgf-root .lgf-seg button{border:none;background:transparent;color:rgba(242,240,234,0.74);font:600 12.5px/1 inherit;padding:7px 11px;border-radius:6px;cursor:pointer;}",
    "#lgf-root .lgf-seg button.lgf-active{background:rgba(255,255,255,0.18);color:#ffffff;}",
    "#lgf-root .lgf-group-lbl{font-size:11.5px;font-weight:700;letter-spacing:0.07em;text-transform:uppercase;color:rgba(242,240,234,0.66);margin-bottom:6px;}",
    "#lgf-root .lgf-bg-group{display:flex;flex-direction:column;}",
    "#lgf-root .lgf-bg-group .lgf-seg{align-self:flex-start;flex-wrap:wrap;justify-content:flex-start;max-width:100%;}",
    "#lgf-root .lgf-subhead{font-size:15px;font-weight:700;color:#ffffff;padding-top:4px;}",
    "#lgf-root .lgf-preset-row{display:flex;gap:8px;flex-wrap:wrap;}",
    "#lgf-root .lgf-preset-btn{padding:9px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.06);color:#f2f0ea;font:600 12.5px/1 inherit;cursor:pointer;}",
    "#lgf-root .lgf-preset-btn:hover{background:rgba(255,255,255,0.14);}",
    "#lgf-root .lgf-preset-btn.lgf-active{border-color:var(--lgf-accent);color:var(--lgf-accent);}",
    "#lgf-root .lgf-ctl-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 16px;padding:12px 14px;border-radius:10px;background:#161616;border:1px solid rgba(255,255,255,0.09);}",
    "#lgf-root .lgf-toggle{display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:13.5px;color:rgba(242,240,234,0.88);}",
    "#lgf-root .lgf-toggle input{width:16px;height:16px;accent-color:var(--lgf-accent);cursor:pointer;}",
    "#lgf-root .lgf-range-wrap{display:flex;align-items:center;gap:10px;}",
    "#lgf-root .lgf-range-wrap input{width:130px;accent-color:var(--lgf-accent);cursor:pointer;}",
    "#lgf-root .lgf-range-val{width:52px;text-align:right;font-size:13px;font-weight:600;color:rgba(242,240,234,0.86);font-variant-numeric:tabular-nums;}",
    "#lgf-root .lgf-range-wrap input{width:170px;}",
    "#lgf-root .lgf-subtabs{display:inline-flex;align-self:flex-start;background:#141414;border:1px solid rgba(255,255,255,0.12);border-radius:9px;padding:3px;gap:3px;}",
    "#lgf-root .lgf-subtab{border:none;background:transparent;color:rgba(242,240,234,0.72);font:600 12.5px/1 inherit;padding:8px 13px;border-radius:6px;cursor:pointer;}",
    "#lgf-root .lgf-subtab:hover{color:#ffffff;}",
    "#lgf-root .lgf-subtab.lgf-active{background:rgba(255,255,255,0.16);color:#ffffff;}",
    "#lgf-root .lgf-prefs-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;align-items:start;}",
    "@media (max-width: 900px){#lgf-root .lgf-prefs-cols{grid-template-columns:minmax(0,1fr);}}",
    "#lgf-root .lgf-prefs-group{border:1px solid rgba(255,255,255,0.09);border-radius:12px;background:#181818;padding:0 16px 16px;}",
    "#lgf-root .lgf-prefs-group:not([open]){padding-bottom:0;}",
    "#lgf-root .lgf-prefs-group > :not(summary){margin-top:16px;}",
    "#lgf-root .lgf-prefs-summary{cursor:pointer;list-style:none;padding:13px 2px;font-size:14.5px;font-weight:700;color:#ffffff;display:flex;justify-content:space-between;align-items:center;}",
    "#lgf-root .lgf-prefs-summary::-webkit-details-marker{display:none;}",
    "#lgf-root .lgf-prefs-summary::after{content:'+';font-size:16px;color:var(--lgf-accent);}",
    "#lgf-root .lgf-prefs-group[open] > .lgf-prefs-summary::after{content:'-';}",
    "#lgf-root .lgf-preset-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;}",
    "#lgf-root .lgf-preset-grid .lgf-preset-btn{display:flex;flex-direction:column;align-items:flex-start;gap:4px;text-align:left;padding:10px 12px;}",
    "#lgf-root .lgf-preset-desc{font-size:11.5px;font-weight:500;color:rgba(242,240,234,0.60);line-height:1.35;}",
    "#lgf-root .lgf-preset-btn.lgf-active .lgf-preset-desc{color:rgba(242,240,234,0.78);}",
    "@media (max-width: 720px){#lgf-root .lgf-preset-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}",
    "#lgf-root .lgf-btn-danger{padding:8px 14px;border-radius:8px;border:1px solid rgba(244,63,94,0.42);background:rgba(244,63,94,0.14);color:#fda4af;font:600 12.5px/1 inherit;cursor:pointer;}",
    "#lgf-root .lgf-btn-danger:hover{background:rgba(244,63,94,0.24);color:#ffffff;}",
    "#lgf-root .lgf-btn-secondary{padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#f2f0ea;font:600 12.5px/1 inherit;cursor:pointer;}",
    "#lgf-root .lgf-btn-secondary:hover{background:rgba(255,255,255,0.14);}",
    "#lgf-root .lgf-card{background:#161616;border:1px solid rgba(255,255,255,0.09);border-radius:10px;padding:15px 17px;}",
    "#lgf-root .lgf-card h3{margin:0 0 8px;font-size:14.5px;font-weight:700;color:#ffffff;}",
    "#lgf-root .lgf-card p,#lgf-root .lgf-card li{margin:0;font-size:13.5px;line-height:1.58;color:rgba(242,240,234,0.80);}",
    "#lgf-root .lgf-card ul{margin:6px 0 0;padding-left:18px;display:flex;flex-direction:column;gap:5px;}",
    "#lgf-root .lgf-kbd-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:8px;}",
    "#lgf-root .lgf-kbd-item{display:flex;align-items:center;justify-content:space-between;font-size:13px;color:rgba(242,240,234,0.82);padding:6px 10px;border-radius:6px;background:rgba(255,255,255,0.04);}",
    "#lgf-root kbd{font-family:ui-monospace,Consolas,monospace;font-size:11.5px;padding:2px 6px;border-radius:4px;background:#222222;border:1px solid rgba(255,255,255,0.14);color:#f2f0ea;}",
    "#lgf-root .lgf-faq details{background:#161616;border:1px solid rgba(255,255,255,0.09);border-radius:10px;padding:12px 15px;}",
    "#lgf-root .lgf-faq summary{font-size:14px;font-weight:600;color:#ffffff;cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;}",
    "#lgf-root .lgf-faq summary::after{content:'+';font-size:16px;color:var(--lgf-accent);}",
    "#lgf-root .lgf-faq details[open] summary::after{content:'-';}",
    "#lgf-root .lgf-faq details p{margin:10px 0 0;font-size:13.5px;line-height:1.58;color:rgba(242,240,234,0.78);}",
    "#lgf-root .lgf-email-box{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px;padding:10px 14px;border-radius:8px;background:#1c1c1c;border:1px solid rgba(255,255,255,0.10);}",
    "#lgf-root .lgf-email-val{font-family:ui-monospace,Consolas,monospace;font-size:13.5px;color:#ffffff;}",
    /* Portrait / Vertical monitor layout */
    "@media (aspect-ratio < 1/1){",
    "#lgf-root[data-layout='classic'] .lgf-stage,#lgf-root[data-layout='centered'] .lgf-stage,#lgf-root[data-layout='split'] .lgf-stage{",
    "flex-direction:column;justify-content:center;padding:74px 28px 32px;gap:24px;}",
    "#lgf-root[data-layout='split'] .lgf-player-col{display:flex;flex-direction:column;width:min(86vw,460px);}",
    "#lgf-root .lgf-player-col{width:min(86vw,460px)!important;}",
    "#lgf-root .lgf-side{width:min(90vw,560px);height:32vh;flex:0 0 auto;}",
    "}",
    /* v1.4.0: Centered layout without side panels let the hero art rise under the top clock (also in v1.3.0). Keep the art below the clock. */
    "#lgf-root[data-layout='centered']:not(.lgf-has-side):has(.lgf-clock:not([hidden])) .lgf-stage{align-items:flex-start;padding-top:112px;}",
    "#lgf-root[data-layout='centered']:not(.lgf-has-side):has(.lgf-clock:not([hidden])) .lgf-art-box{max-width:min(clamp(260px,52vh,560px), calc(100vh - 560px));}",
    "@media (max-height: 800px){",
    "#lgf-root[data-layout='centered']:not(.lgf-has-side):has(.lgf-clock:not([hidden])) .lgf-stage{padding-top:100px;}",
    "#lgf-root[data-layout='centered']:not(.lgf-has-side):has(.lgf-clock:not([hidden])) .lgf-art-box{max-width:min(clamp(200px,40vh,560px), calc(100vh - 500px));}",
    "#lgf-root[data-layout='centered']:not(.lgf-has-side) .lgf-meta{margin-top:8px;}",
    "#lgf-root[data-layout='centered']:not(.lgf-has-side) .lgf-controls{margin-top:8px;}",
    "#lgf-root[data-layout='centered']:not(.lgf-has-side) .lgf-progress-wrap,#lgf-root[data-layout='centered']:not(.lgf-has-side) .lgf-vol-row{margin-top:6px;}",
    "}",
    /* v1.4.0: Top Left / Top Right clock sits over the side columns on shorter or narrower screens; reserve room below it. */
    "@media (max-height: 980px), (max-width: 1500px){",
    "#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='classic'] .lgf-stage,#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='centered'].lgf-has-side .lgf-stage{align-items:flex-start;padding-top:108px;}",
    "#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='classic'] .lgf-art-box,#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='centered'].lgf-has-side .lgf-art-box{max-width:min(clamp(200px,42vh,460px), calc(100vh - 440px));}",
    "#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='split'] .lgf-art-box{margin-top:76px;}",
    "#lgf-root[data-clock-place='right']:has(.lgf-clock:not([hidden])) .lgf-stage{align-items:flex-start;padding-top:108px;}",
    "#lgf-root[data-clock-place='right']:has(.lgf-clock:not([hidden])):not(.lgf-has-side)[data-layout='split'] .lgf-player-col{margin-top:40px;}",
    "#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden])) .lgf-side,#lgf-root[data-clock-place='right']:has(.lgf-clock:not([hidden])) .lgf-side{max-height:calc(100vh - 216px);}",
    "}",
    /* v1.4.0: larger default buttons need a wider control row on short viewports so the transport row never wraps into the dock. */
    "@media (max-height: 860px){",
    "#lgf-root:not([data-layout='split']) .lgf-controls,#lgf-root:not([data-layout='split']) .lgf-vol-row,#lgf-root:not([data-layout='split']) .lgf-progress-wrap{max-width:min(84vh,640px);}",
    "#lgf-root[data-layout='centered']:not(.lgf-has-side) .lgf-player-col{width:clamp(420px,46vw,640px);}",
    "#lgf-root[data-layout='classic']:not(.lgf-has-side) .lgf-art-box{max-width:min(clamp(220px,40vh,560px), calc(100vh - 500px));}",
    "#lgf-root .lgf-controls{flex-wrap:nowrap;}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-controls{flex-wrap:wrap;}",
    "}",
    /* v1.4.0: Centered layout without side panels, large buttons: keep the volume row above the bottom-right dock on mid-height screens. */
    "@media (max-height: 980px){",
    "#lgf-root[data-layout='centered']:not(.lgf-has-side):has(.lgf-clock:not([hidden])) .lgf-art-box{max-width:min(clamp(220px,52vh,560px), calc(100vh - 630px));}",
    "#lgf-root[data-clock-place='right']:not(.lgf-has-side)[data-layout='centered'] .lgf-stage,#lgf-root[data-clock-place='left']:not(.lgf-has-side)[data-layout='centered'] .lgf-stage{padding-top:56px;}",
    "}",
    /* v1.4.0: Classic player sits on the left, opposite a Top Right clock, so without side panels it does not need to be pushed down. */
    "#lgf-root[data-clock-place='right']:not(.lgf-has-side)[data-layout='classic'] .lgf-stage{padding-top:48px;align-items:flex-start;}",
    /* v1.4.0: Classic with a Top Left clock on short screens: shrink art so the volume row stays above the dock. */
    "@media (max-height: 800px){",
    "#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='classic'] .lgf-art-box{max-width:min(clamp(160px,30vh,460px), calc(100vh - 530px));}",
    "}",
    /* v1.4.0: keep the volume row on one line so the device pill never wraps below the viewport when a side panel narrows the player. */
    "#lgf-root .lgf-vol-row{flex-wrap:nowrap;}",
    "#lgf-root .lgf-vol-group{min-width:0;flex:1 1 auto;}",
    "#lgf-root .lgf-vol-slider{min-width:36px;}",
    "#lgf-root .lgf-device-pill{flex:0 1 auto;min-width:0;}",
    /* v1.4.0: Top Left clock at large scale sits over the classic / centered-with-side album art. Start that art below the clock at every size. */
    "#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='classic'] .lgf-stage,#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='centered'].lgf-has-side .lgf-stage{align-items:flex-start;padding-top:124px;}",
    /* v1.4.0: large clock extends lower; keep centered hero art below it. */
    "#lgf-root[data-clock-place='center'][data-layout='centered']:not(.lgf-has-side):has(.lgf-clock:not([hidden])) .lgf-stage{padding-top:124px;}",
    /* v1.4.0: classic album art must stay inside the viewport when large controls make the column taller than the stage. */
    "#lgf-root[data-layout='classic'] .lgf-stage{align-items:flex-start;padding-top:48px;}",
    "#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='classic'] .lgf-stage{padding-top:124px;}",
    "@media (max-height: 980px){",
    "#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='classic'] .lgf-art-box,#lgf-root[data-clock-place='left']:has(.lgf-clock:not([hidden]))[data-layout='centered'].lgf-has-side .lgf-art-box{max-width:min(clamp(150px,34vh,420px), calc(100vh - 560px));}",
    "#lgf-root[data-clock-place='right']:has(.lgf-clock:not([hidden])).lgf-has-side[data-layout='classic'] .lgf-art-box,#lgf-root[data-clock-place='right']:has(.lgf-clock:not([hidden])).lgf-has-side[data-layout='centered'] .lgf-art-box{max-width:min(clamp(150px,34vh,420px), calc(100vh - 540px));}",
    "}",
    /* v1.4.0: classic without side panels and Large buttons on mid-height screens: shrink art so the volume row stays inside the viewport. */
    "@media (max-height: 980px) and (min-height: 801px){",
    "#lgf-root[data-btn-size='large'][data-layout='classic']:not(.lgf-has-side) .lgf-art-box{max-width:min(clamp(200px,42vh,560px), calc(100vh - 520px));}",
    "}",
    /* v1.4.0: centered hero without side panels, Large buttons, tall screens: shrink art so the volume row clears the dock. */
    "@media (min-height: 981px){",
    "#lgf-root[data-btn-size='large'][data-layout='centered']:not(.lgf-has-side):has(.lgf-clock:not([hidden])) .lgf-art-box{max-width:min(clamp(260px,52vh,560px), calc(100vh - 600px));}",
    "}",
    /* v1.4.0: on tall Classic/Centered screens the side panels also start under the top-center clock; reserve room so Lyrics Y nudges are not swallowed by clock clearance. */
    "#lgf-root.lgf-has-side:not([data-layout='split']):has(.lgf-clock:not([hidden])) .lgf-side{padding-top:76px;}",
    /* v1.4.0: denser Preferences rows so presets, Backdrop & Motion, and Lyrics alignment fit in one 1080p view. */
    "#lgf-root .lgf-modal-body{padding:14px 18px;}",
    "#lgf-root .lgf-section{gap:12px;}",
    "#lgf-root .lgf-row{padding-bottom:9px;}",
    "#lgf-root .lgf-prefs-group{padding:0 14px 10px;}",
    "#lgf-root .lgf-prefs-group > :not(summary){margin-top:10px;}",
    "#lgf-root .lgf-prefs-summary{padding:10px 2px;}",
    "#lgf-root .lgf-row-sub{font-size:12px;margin-top:2px;line-height:1.35;}",
    "#lgf-root .lgf-preset-grid .lgf-preset-btn{padding:8px 10px;}",
    /* v1.4.0 Button Size: Compact (v1.3.0 size) / Standard (default, scaled up) / Large */
    "#lgf-root{--lgf-btn-scale:1.18;}",
    "#lgf-root[data-btn-size='compact']{--lgf-btn-scale:1;}",
    "#lgf-root[data-btn-size='large']{--lgf-btn-scale:1.36;}",
    "#lgf-root .lgf-btn{width:calc(42px * var(--lgf-btn-scale));height:calc(42px * var(--lgf-btn-scale));border-radius:calc(10px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-btn svg{width:calc(21px * var(--lgf-btn-scale));height:calc(21px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-btn-jump{min-width:calc(44px * var(--lgf-btn-scale));padding:0 calc(8px * var(--lgf-btn-scale));font-size:calc(12.5px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-btn-play{width:calc(56px * var(--lgf-btn-scale));height:calc(56px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-btn-play svg{width:calc(26px * var(--lgf-btn-scale));height:calc(26px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-btn-mute{width:calc(34px * var(--lgf-btn-scale))!important;height:calc(34px * var(--lgf-btn-scale))!important;}",
    "#lgf-root .lgf-btn-mute svg{width:calc(19px * var(--lgf-btn-scale));height:calc(19px * var(--lgf-btn-scale));}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-btn{width:calc(38px * var(--lgf-btn-scale));height:calc(38px * var(--lgf-btn-scale));}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-btn-jump{min-width:calc(40px * var(--lgf-btn-scale));padding:0 calc(6px * var(--lgf-btn-scale));font-size:calc(11.5px * var(--lgf-btn-scale));}",
    "#lgf-root[data-layout='split'].lgf-has-side .lgf-btn-play{width:calc(48px * var(--lgf-btn-scale));height:calc(48px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-util-btn{height:calc((33px + 5px * var(--lgf-text-scale)) * var(--lgf-btn-scale));min-width:calc(34px * var(--lgf-btn-scale));",
    "padding:0 calc(9px * var(--lgf-btn-scale));border-radius:calc(9px * var(--lgf-btn-scale));font-size:calc((10.5px + 2px * var(--lgf-text-scale)) * var(--lgf-btn-scale));gap:calc(5px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-util-btn svg{width:calc(17px * var(--lgf-btn-scale));height:calc(17px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-util-btn.lgf-icon-only{width:calc(38px * var(--lgf-btn-scale));}",
    "@media (max-width: 1180px){",
    "#lgf-root .lgf-util-btn:not(.lgf-bg-btn){width:calc(36px * var(--lgf-btn-scale));min-width:calc(36px * var(--lgf-btn-scale));height:calc(36px * var(--lgf-btn-scale));}",
    "}",
    "#lgf-root .lgf-chip-btn,#lgf-root .lgf-device-pill{height:calc(34px * var(--lgf-btn-scale));padding:0 calc(11px * var(--lgf-btn-scale));border-radius:calc(8px * var(--lgf-btn-scale));font-size:calc(12.5px * var(--lgf-btn-scale));gap:calc(6px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-chip-btn svg,#lgf-root .lgf-device-pill svg{width:calc(15px * var(--lgf-btn-scale));height:calc(15px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-device-pill{max-width:calc(200px * var(--lgf-btn-scale));}",
    "#lgf-root .lgf-vol-slider{height:calc(5px * var(--lgf-btn-scale));}",
    /* Short viewports: cap the effective scale so larger buttons never crowd the dock or panels */
    "@media (max-height: 800px){",
    "#lgf-root[data-btn-size='standard']{--lgf-btn-scale:1.1;}",
    "#lgf-root[data-btn-size='large']{--lgf-btn-scale:1.22;}",
    "}",
    "@media (prefers-reduced-motion: reduce){",
    "#lgf-root .lgf-backdrop,#lgf-root .lgf-utils,#lgf-root .lgf-controls,#lgf-root .lgf-vol-row{transition:none!important;}",
    "#lgf-root .lgf-swirl-layer,#lgf-root .lgf-fx-layer{animation:none!important;}",
    "}"
  ].join("\n");

  // ------------------------------------------------------------------ Helpers
  function fmtTime(ms) {
    if (!ms || ms < 0 || !isFinite(ms)) return "0:00";
    var totalSec = Math.floor(ms / 1000);
    var m = Math.floor(totalSec / 60);
    var s = totalSec % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  function fmtClock(date) {
    var h = date.getHours();
    var m = date.getMinutes();
    var mStr = m < 10 ? "0" + m : String(m);
    if (settings.clockFormat === "24h") {
      return (h < 10 ? "0" + h : String(h)) + ":" + mStr;
    }
    var ampm = h >= 12 ? "PM" : "AM";
    var h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ":" + mStr + " " + ampm;
  }

  function resolveImageUrl(uri) {
    if (!uri) return "";
    if (/^(https?:|data:|blob:)/.test(uri)) return uri;
    if (uri.indexOf("spotify:image:") === 0) {
      return "https://i.scdn.co/image/" + uri.slice("spotify:image:".length);
    }
    return uri;
  }

  function el(tag, cls, html) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html !== undefined) node.innerHTML = html;
    return node;
  }

  // ------------------------------------------------------------------ Spicetify Adapter
  function getSpicetify() {
    return window.Spicetify || null;
  }

  function readActiveDeviceName() {
    var S = getSpicetify();
    try {
      var api = S && S.Platform && S.Platform.ConnectAPI;
      if (api) {
        var active = typeof api.getActiveDevice === "function" ? api.getActiveDevice() : null;
        if (active && active.name) return String(active.name);
        var st = api.state || (typeof api.getState === "function" ? api.getState() : null);
        if (st && st.activeDevice && st.activeDevice.name) {
          return String(st.activeDevice.name);
        }
      }
    } catch (_e) { /* unavailable */ }
    return "";
  }

  function probeActiveDeviceAsync() {
    var S = getSpicetify();
    if (!S || !S.CosmosAsync || typeof S.CosmosAsync.get !== "function") return;
    try {
      Promise.resolve(S.CosmosAsync.get("sp://connect-state/v1/devices/hobs"))
        .then(function (resp) {
          if (!resp || typeof resp !== "object") return;
          var devs = resp.devices || resp;
          var found = "";
          if (devs && typeof devs === "object") {
            var keys = Object.keys(devs);
            for (var i = 0; i < keys.length; i++) {
              var d = devs[keys[i]];
              if (d && d.is_active && d.name) {
                found = String(d.name);
                break;
              }
            }
          }
          if (found !== state.deviceName) {
            state.deviceName = found;
            renderDevicePill();
          }
        })
        .catch(function () { /* hide pill cleanly */ });
    } catch (_e) { /* ignore */ }
  }

  function readSpicetifyTrack() {
    var S = getSpicetify();
    if (!S || !S.Player || !S.Player.data) return null;
    var data = S.Player.data;
    var item = data.item || data.track || {};
    var meta = item.metadata || {};
    var title = item.name || meta.title || "Nothing Playing";
    var artist = meta.artist_name ||
      (Array.isArray(item.artists) ? item.artists.map(function (a) { return a.name; }).join(", ") : "");
    var album = meta.album_title || (item.album && item.album.name) || "";
    var artRaw = meta.image_xlarge_url || meta.image_large_url || meta.image_url ||
      (item.album && item.album.images && item.album.images[0] && item.album.images[0].url) || "";
    var durationMs = Number(item.duration && item.duration.milliseconds) || Number(meta.duration) || Number(data.duration) || 0;
    var progressMs = (typeof S.Player.getProgress === "function" ? S.Player.getProgress() : 0) || 0;
    var isPlaying = typeof S.Player.isPlaying === "function" ? !!S.Player.isPlaying() : !data.is_paused;
    var isLiked = typeof S.Player.getHeart === "function" ? !!S.Player.getHeart() : false;
    var shuffle = typeof S.Player.getShuffle === "function" ? !!S.Player.getShuffle() : false;
    var repeat = typeof S.Player.getRepeat === "function" ? (S.Player.getRepeat() || 0) : 0;
    var volume = typeof S.Player.getVolume === "function" ? S.Player.getVolume() : state.volume;
    var muted = typeof S.Player.getMute === "function" ? !!S.Player.getMute() : state.muted;
    return {
      trackUri: item.uri || "",
      artUri: artRaw,
      artUrl: resolveImageUrl(artRaw),
      title: title,
      artist: artist,
      album: album,
      deviceName: readActiveDeviceName(),
      durationMs: durationMs,
      progressMs: progressMs,
      isPlaying: isPlaying,
      isLiked: isLiked,
      shuffle: shuffle,
      repeat: repeat,
      volume: typeof volume === "number" && isFinite(volume) ? volume : state.volume,
      muted: muted
    };
  }

  function readSpicetifyQueue() {
    var S = getSpicetify();
    var list = (S && S.Queue && Array.isArray(S.Queue.nextTracks)) ? S.Queue.nextTracks : [];
    var out = [];
    for (var i = 0; i < list.length && out.length < 15; i++) {
      var entry = list[i];
      var tr = entry && (entry.contextTrack || entry);
      var meta = (tr && tr.metadata) || {};
      var name = meta.title || (tr && tr.name) || "";
      if (!name) continue;
      out.push({
        uri: (tr && tr.uri) || "",
        title: name,
        artist: meta.artist_name || (tr && tr.artist) || "",
        artUrl: resolveImageUrl(meta.image_url || (tr && tr.artUrl) || ""),
        durationMs: Number(meta.duration) || Number(tr && tr.durationMs) || 0
      });
    }
    return out;
  }

  function fetchTrackLyrics(trackUri) {
    var S = getSpicetify();
    if (!trackUri) return Promise.resolve({ status: "empty", lyrics: null });
    if (S && S.LowGPULyrics && typeof S.LowGPULyrics.get === "function") {
      try {
        return Promise.resolve(S.LowGPULyrics.get(trackUri))
          .then(function (res) {
            if (!res || !Array.isArray(res.lines) || !res.lines.length) {
              return { status: "empty", lyrics: null };
            }
            return { status: "ok", lyrics: res };
          })
          .catch(function () {
            return { status: "error", lyrics: null };
          });
      } catch (_e) {
        return Promise.resolve({ status: "error", lyrics: null });
      }
    }
    if (S && S.CosmosAsync && typeof S.CosmosAsync.get === "function" && trackUri.indexOf("spotify:track:") === 0) {
      var trackId = trackUri.split(":")[2];
      return S.CosmosAsync.get("https://spclient.wg.spotify.com/color-lyrics/v2/track/" + trackId + "?format=json&market=from_token")
        .then(function (resp) {
          var lyr = resp && resp.lyrics;
          if (!lyr || !Array.isArray(lyr.lines) || !lyr.lines.length) {
            return { status: "empty", lyrics: null };
          }
          var synced = lyr.syncType === "LINE_SYNCED";
          var cleaned = lyr.lines.map(function (ln) {
            return { timeMs: Number(ln.startTimeMs) || 0, text: ln.words || "" };
          }).filter(function (ln) { return ln.text.trim().length > 0; });
          if (!cleaned.length) return { status: "empty", lyrics: null };
          return { status: "ok", lyrics: { synced: synced, lines: cleaned } };
        })
        .catch(function (err) {
          var code = err && (err.status || err.statusCode);
          if (code === 404) return { status: "empty", lyrics: null };
          return { status: "error", lyrics: null };
        });
    }
    return Promise.resolve({ status: "empty", lyrics: null });
  }

  // ------------------------------------------------------------------ DOM Construction
  function ensureMounted() {
    if (dom.root) return;

    var style = document.createElement("style");
    style.id = "lgf-style";
    style.textContent = CSS;
    document.head.appendChild(style);

    var root = el("div");
    root.id = "lgf-root";
    root.hidden = true;
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Spicetify Low-GPU Fullscreen Player");
    root.setAttribute("data-layout", settings.layout);
    root.setAttribute("data-theme", settings.theme);
    root.setAttribute("data-text-size", settings.textSize);
    root.setAttribute("data-speed", settings.animSpeed);

    // Layered zero-filter backdrop (Swirl + Aurora + Pulse + Orbit)
    var backdropWrap = el("div", "lgf-backdrop-wrap");
    var backdrop = el("div", "lgf-backdrop");
    var swirlA = el("div", "lgf-swirl-layer lgf-swirl-a");
    var swirlB = el("div", "lgf-swirl-layer lgf-swirl-b");
    var fxA = el("div", "lgf-fx-layer lgf-fx-a");
    var fxB = el("div", "lgf-fx-layer lgf-fx-b");
    var fxC = el("div", "lgf-fx-layer lgf-fx-c");
    fxA.hidden = true;
    fxB.hidden = true;
    fxC.hidden = true;
    var scrim = el("div", "lgf-backdrop-scrim");
    var dim = el("div", "lgf-bright-dim");
    var lift = el("div", "lgf-bright-lift");
    dim.hidden = true;
    lift.hidden = true;
    backdropWrap.append(backdrop, swirlA, swirlB, fxA, fxB, fxC, lift, scrim, dim);
    root.appendChild(backdropWrap);

    // Top-center unobstructed clock
    var clock = el("div", "lgf-clock");
    clock.setAttribute("aria-live", "off");
    root.appendChild(clock);

    // Bottom-right floating utility dock (fully outside the top 48px window titlebar strip)
    var utils = el("div", "lgf-utils");
    utils.setAttribute("aria-label", "Fullscreen Controls");
    utils.setAttribute("role", "toolbar");

    var btnOsFs = el("button", "lgf-util-btn", ICONS.expand + '<span>Full</span>');
    btnOsFs.type = "button";
    btnOsFs.title = "Toggle OS Fullscreen";
    btnOsFs.setAttribute("aria-label", "Toggle OS Fullscreen");

    var btnLayout = el("button", "lgf-util-btn", ICONS.layout + '<span id="lgf-layout-lbl">Classic</span>');
    btnLayout.type = "button";
    btnLayout.title = "Cycle Layout (G)";
    btnLayout.setAttribute("aria-label", "Cycle Layout");

    var btnBackdrop = el("button", "lgf-util-btn lgf-bg-btn", ICONS.backdrop + '<span id="lgf-backdrop-lbl">BG: Swirl</span>');
    btnBackdrop.type = "button";
    btnBackdrop.title = "Choose Backdrop Style (T cycles)";
    btnBackdrop.setAttribute("aria-label", "Choose Backdrop Style");
    btnBackdrop.setAttribute("aria-haspopup", "true");
    btnBackdrop.setAttribute("aria-expanded", "false");

    var bgPop = el("div", "lgf-bg-pop");
    bgPop.hidden = true;
    bgPop.setAttribute("role", "dialog");
    bgPop.setAttribute("aria-label", "Backdrop Picker");
    function popBtn(val, label, attr) {
      return '<button type="button" ' + attr + '="' + val + '">' + label + "</button>";
    }
    bgPop.innerHTML = [
      '<div class="lgf-bg-pop-title">Animated</div>',
      '<div class="lgf-bg-pop-grid">',
      popBtn("swirl", "Swirl Cover", "data-bg"),
      popBtn("aurora", "Aurora Drift", "data-bg"),
      popBtn("pulse", "Color Pulse", "data-bg"),
      popBtn("orbit", "Vinyl Orbit", "data-bg"),
      "</div>",
      '<div class="lgf-bg-pop-title">Static</div>',
      '<div class="lgf-bg-pop-grid lgf-three">',
      popBtn("static-cover", "Static Cover", "data-bg"),
      popBtn("quad", "4-Quadrant Gradient", "data-bg"),
      popBtn("oled", "True Black OLED", "data-bg"),
      "</div>",
      '<div class="lgf-bg-pop-title">Speed</div>',
      '<div class="lgf-bg-pop-grid lgf-three">',
      popBtn("chill", "Chill", "data-speed"),
      popBtn("medium", "Medium", "data-speed"),
      popBtn("lively", "Lively", "data-speed"),
      "</div>"
    ].join("");
    utils.appendChild(bgPop);

    var btnLyrics = el("button", "lgf-util-btn", ICONS.lyrics + "<span>Lyrics</span>");
    btnLyrics.type = "button";
    btnLyrics.title = "Toggle Lyrics (L)";

    var btnQueue = el("button", "lgf-util-btn", ICONS.queue + "<span>Queue</span>");
    btnQueue.type = "button";
    btnQueue.title = "Toggle Queue (Q)";

    var btnMinimal = el("button", "lgf-util-btn", ICONS.minimal + "<span>Min</span>");
    btnMinimal.type = "button";
    btnMinimal.title = "Toggle Minimal Mode (M)";
    btnMinimal.setAttribute("aria-label", "Toggle Minimal Mode");

    var btnSettings = el("button", "lgf-util-btn lgf-icon-only", ICONS.settings);
    btnSettings.type = "button";
    btnSettings.title = "Settings (S)";
    btnSettings.setAttribute("aria-label", "Open Settings");

    var btnClose = el("button", "lgf-util-btn lgf-icon-only", ICONS.close);
    btnClose.type = "button";
    btnClose.title = "Exit Fullscreen (Esc)";
    btnClose.setAttribute("aria-label", "Exit Fullscreen");

    utils.append(btnOsFs, btnLayout, btnBackdrop, btnLyrics, btnQueue, btnMinimal, btnSettings, btnClose);
    root.appendChild(utils);

    // Stage
    var stage = el("div", "lgf-stage");
    var col = el("div", "lgf-player-col");

    // Album art
    var artBox = el("div", "lgf-art-box");
    var artPlaceholder = el("div", "lgf-art-placeholder", "No Artwork");
    var artImg = document.createElement("img");
    artImg.className = "lgf-art";
    artImg.alt = "Album artwork";
    artImg.hidden = true;
    artBox.append(artPlaceholder, artImg);

    // Track metadata
    var meta = el("div", "lgf-meta");
    var titleEl = el("h1", "lgf-title", "Nothing Playing");
    var artistEl = el("div", "lgf-artist", "");
    var albumEl = el("div", "lgf-album", "");
    meta.append(titleEl, artistEl, albumEl);

    // Rich Playback Row: Like + Shuffle | -15s + Prev + Play/Pause + Next + +15s | Repeat (with 1 badge)
    var controls = el("div", "lgf-controls");
    var leftGrp = el("div", "lgf-ctrl-group");
    var btnLike = el("button", "lgf-btn", ICONS.heart);
    btnLike.type = "button";
    btnLike.title = "Save to Liked Songs";
    btnLike.setAttribute("aria-label", "Like track");

    var btnShuffle = el("button", "lgf-btn", ICONS.shuffle);
    btnShuffle.type = "button";
    btnShuffle.title = "Shuffle";
    btnShuffle.setAttribute("aria-label", "Toggle Shuffle");
    leftGrp.append(btnLike, btnShuffle);

    var centerGrp = el("div", "lgf-ctrl-center");
    var btnBack15 = el("button", "lgf-btn lgf-btn-jump", "-15s");
    btnBack15.type = "button";
    btnBack15.title = "Seek Back 15 Seconds";
    btnBack15.setAttribute("aria-label", "Seek back 15 seconds");

    var btnPrev = el("button", "lgf-btn", ICONS.prev);
    btnPrev.type = "button";
    btnPrev.title = "Previous Track (Shift+Left)";
    btnPrev.setAttribute("aria-label", "Previous track");

    var btnPlay = el("button", "lgf-btn lgf-btn-play", ICONS.play);
    btnPlay.type = "button";
    btnPlay.title = "Play / Pause (Space)";
    btnPlay.setAttribute("aria-label", "Play or Pause");

    var btnNext = el("button", "lgf-btn", ICONS.next);
    btnNext.type = "button";
    btnNext.title = "Next Track (Shift+Right)";
    btnNext.setAttribute("aria-label", "Next track");

    var btnFwd15 = el("button", "lgf-btn lgf-btn-jump", "+15s");
    btnFwd15.type = "button";
    btnFwd15.title = "Seek Forward 15 Seconds";
    btnFwd15.setAttribute("aria-label", "Seek forward 15 seconds");

    centerGrp.append(btnBack15, btnPrev, btnPlay, btnNext, btnFwd15);

    var rightGrp = el("div", "lgf-ctrl-group");
    var btnRepeat = el("button", "lgf-btn", ICONS.repeat + '<span class="lgf-repeat-badge" hidden>1</span>');
    btnRepeat.type = "button";
    btnRepeat.title = "Repeat (Off / All / One)";
    btnRepeat.setAttribute("aria-label", "Cycle Repeat Mode");
    rightGrp.append(btnRepeat);

    controls.append(leftGrp, centerGrp, rightGrp);

    // Seek bar + timestamps
    var progWrap = el("div", "lgf-progress-wrap");
    var seekEl = el("div", "lgf-seek");
    seekEl.setAttribute("role", "slider");
    seekEl.setAttribute("aria-label", "Track progress");
    seekEl.setAttribute("aria-valuemin", "0");
    seekEl.setAttribute("aria-valuemax", "100");
    seekEl.setAttribute("aria-valuenow", "0");
    seekEl.tabIndex = 0;
    var seekTrack = el("div", "lgf-seek-track");
    var seekFill = el("div", "lgf-seek-fill");
    seekTrack.appendChild(seekFill);
    var seekThumb = el("div", "lgf-seek-thumb");
    seekEl.append(seekTrack, seekThumb);

    var times = el("div", "lgf-times");
    var timeElapsed = el("span", "", "0:00");
    var timeTotal = el("span", "", "0:00");
    times.append(timeElapsed, timeTotal);
    progWrap.append(seekEl, times);

    // Secondary row: Volume Mute + wider Volume slider + Copy Track Info + Active Device pill
    var volRow = el("div", "lgf-vol-row");
    var volGroup = el("div", "lgf-vol-group");
    var btnMute = el("button", "lgf-btn", ICONS.vol);
    btnMute.type = "button";
    btnMute.classList.add("lgf-btn-mute");
    btnMute.title = "Mute / Unmute";
    btnMute.setAttribute("aria-label", "Toggle Mute");
    var volSlider = document.createElement("input");
    volSlider.type = "range";
    volSlider.className = "lgf-vol-slider";
    volSlider.min = "0";
    volSlider.max = "100";
    volSlider.value = String(Math.round(state.volume * 100));
    volSlider.setAttribute("aria-label", "Volume");
    volGroup.append(btnMute, volSlider);

    var btnCopyTrack = el("button", "lgf-chip-btn", ICONS.copy + '<span id="lgf-copy-lbl">Copy</span>');
    btnCopyTrack.type = "button";
    btnCopyTrack.title = "Copy Track Info";
    btnCopyTrack.setAttribute("aria-label", "Copy track title and artist");

    var devicePill = el("div", "lgf-device-pill", ICONS.device + '<span id="lgf-device-lbl"></span>');
    devicePill.title = "Active Playback Device";
    devicePill.hidden = true;

    volRow.append(volGroup, btnCopyTrack, devicePill);

    col.append(artBox, meta, controls, progWrap, volRow);

    // Right-hand open canvas (Lyrics + Queue panels)
    var side = el("div", "lgf-side");
    side.hidden = true;

    var lyricsPanel = el("section", "lgf-panel lgf-lyrics-panel");
    lyricsPanel.hidden = true;
    lyricsPanel.setAttribute("aria-label", "Lyrics");
    var lyricsHd = el("div", "lgf-panel-hd", '<span>Lyrics</span><span class="lgf-panel-badge" id="lgf-lyrics-mode"></span>');
    var lyricsBody = el("div", "lgf-lyrics-body");
    lyricsPanel.append(lyricsHd, lyricsBody);

    var queuePanel = el("section", "lgf-panel");
    queuePanel.hidden = true;
    queuePanel.setAttribute("aria-label", "Up Next Queue");
    var queueHd = el("div", "lgf-panel-hd", '<span>Up Next</span><span class="lgf-panel-badge" id="lgf-queue-count">0 tracks</span>');
    var queueList = el("div", "lgf-queue-list");
    queuePanel.append(queueHd, queueList);

    side.append(lyricsPanel, queuePanel);
    stage.append(col, side);
    root.appendChild(stage);

    // Minimal mode restore badge
    var minimalBadge = el("button", "lgf-minimal-badge", "Minimal Mode · Press M to exit");
    minimalBadge.type = "button";
    minimalBadge.hidden = true;
    root.appendChild(minimalBadge);

    // Backdrop toast (non-blocking)
    var toast = el("div", "lgf-toast");
    toast.hidden = true;
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    root.appendChild(toast);

    // Settings Modal
    var modalScrim = buildSettingsModal();
    root.appendChild(modalScrim);

    document.body.appendChild(root);

    dom = {
      root: root,
      backdrop: backdrop,
      swirlA: swirlA,
      swirlB: swirlB,
      fxA: fxA,
      fxB: fxB,
      fxC: fxC,
      scrim: scrim,
      dim: dim,
      lift: lift,
      clock: clock,
      utils: utils,
      btnOsFs: btnOsFs,
      btnLayout: btnLayout,
      layoutLbl: btnLayout.querySelector("#lgf-layout-lbl"),
      btnBackdrop: btnBackdrop,
      bgPop: bgPop,
      toast: toast,
      backdropLbl: btnBackdrop.querySelector("#lgf-backdrop-lbl"),
      btnLyrics: btnLyrics,
      btnQueue: btnQueue,
      btnMinimal: btnMinimal,
      btnSettings: btnSettings,
      btnClose: btnClose,
      artImg: artImg,
      artPlaceholder: artPlaceholder,
      titleEl: titleEl,
      artistEl: artistEl,
      albumEl: albumEl,
      btnLike: btnLike,
      btnShuffle: btnShuffle,
      btnBack15: btnBack15,
      btnPrev: btnPrev,
      btnPlay: btnPlay,
      btnNext: btnNext,
      btnFwd15: btnFwd15,
      btnRepeat: btnRepeat,
      repeatBadge: btnRepeat.querySelector(".lgf-repeat-badge"),
      seekEl: seekEl,
      seekFill: seekFill,
      seekThumb: seekThumb,
      timeElapsed: timeElapsed,
      timeTotal: timeTotal,
      btnMute: btnMute,
      volSlider: volSlider,
      btnCopyTrack: btnCopyTrack,
      copyLbl: btnCopyTrack.querySelector("#lgf-copy-lbl"),
      devicePill: devicePill,
      deviceLbl: devicePill.querySelector("#lgf-device-lbl"),
      side: side,
      lyricsPanel: lyricsPanel,
      lyricsMode: lyricsHd.querySelector("#lgf-lyrics-mode"),
      lyricsBody: lyricsBody,
      queuePanel: queuePanel,
      queueCount: queueHd.querySelector("#lgf-queue-count"),
      queueList: queueList,
      minimalBadge: minimalBadge,
      modalScrim: modalScrim
    };

    bindEvents();
    applySettingsToDOM();
  }

  function buildSettingsModal() {
    var scrim = el("div", "lgf-modal-scrim");
    scrim.hidden = true;
    scrim.setAttribute("role", "dialog");
    scrim.setAttribute("aria-modal", "true");
    scrim.setAttribute("aria-label", "Fullscreen Settings");

    var modal = el("div", "lgf-modal");
    var hd = el("div", "lgf-modal-hd");
    hd.innerHTML = '<h2 class="lgf-modal-title">Low-GPU Fullscreen Settings <span class="lgf-ver-pill">v' + VERSION + "</span></h2>";
    var closeBtn = el("button", "lgf-util-btn lgf-icon-only", ICONS.close);
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close Settings");
    closeBtn.setAttribute("data-settings-close", "1");
    hd.appendChild(closeBtn);

    var tabs = el("div", "lgf-tabs");
    tabs.setAttribute("role", "tablist");
    var tabDefs = [
      ["preferences", "Preferences"],
      ["support", "Support"],
      ["contact", "Contact Us"],
      ["faq", "FAQ"]
    ];
    tabDefs.forEach(function (t) {
      var b = el("button", "lgf-tab" + (t[0] === "preferences" ? " lgf-active" : ""), t[1]);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("data-tab", t[0]);
      b.setAttribute("aria-selected", t[0] === "preferences" ? "true" : "false");
      tabs.appendChild(b);
    });

    var body = el("div", "lgf-modal-body");

    // 1. Preferences (v1.4.0: profile presets + segmented sub-groups)
    var secPref = el("div", "lgf-section");
    secPref.setAttribute("data-panel", "preferences");
    function rangeRow(label, sub, id, key, unit) {
      var r = NUM_RANGES[key];
      return [
        '<div class="lgf-row">',
        '  <div><div class="lgf-row-lbl">' + label + '</div><div class="lgf-row-sub">' + sub + '</div></div>',
        '  <div class="lgf-range-wrap">',
        '    <input type="range" min="' + r[0] + '" max="' + r[1] + '" step="1" id="' + id + '" data-num="' + key + '" aria-label="' + label + '" />',
        '    <span class="lgf-range-val" id="' + id + '-val">' + DEFAULTS[key] + unit + '</span>',
        '  </div>',
        '</div>'
      ].join("");
    }
    secPref.innerHTML = [
      '<div><div class="lgf-subhead">Profile Presets</div><div class="lgf-row-sub">One click applies a complete look. Every value stays adjustable below.</div></div>',
      '<div class="lgf-preset-grid">',
      '  <button type="button" class="lgf-preset-btn" data-profile="clean" id="lgf-preset-clean"><span>Clean (daksh2k-style)</span><span class="lgf-preset-desc">Auto-hide dock, essential playback only</span></button>',
      '  <button type="button" class="lgf-preset-btn" data-profile="full" id="lgf-preset-full"><span>Full Controls</span><span class="lgf-preset-desc">Dock shown, every control visible</span></button>',
      '  <button type="button" class="lgf-preset-btn" data-profile="vivid" id="lgf-preset-vivid"><span>Vivid Lounge</span><span class="lgf-preset-desc">Aurora Drift, high boldness and energy</span></button>',
      '  <button type="button" class="lgf-preset-btn" data-profile="oled" id="lgf-preset-oled"><span>OLED Stealth</span><span class="lgf-preset-desc">True Black OLED, minimal controls</span></button>',
      '</div>',
      '<div class="lgf-prefs-cols">',
      '<details class="lgf-prefs-group" data-prefs-group="backdrop" open>',
      '<summary class="lgf-prefs-summary">Backdrop &amp; Motion</summary>',
      '<div class="lgf-row" style="flex-direction:column;align-items:stretch;gap:10px;">',
      '  <div><div class="lgf-row-lbl">Backdrop Style</div><div class="lgf-row-sub">7 track-color-adaptive styles. Press <kbd>T</kbd> to cycle, or use the <strong>BG:</strong> button on the bottom-right dock. 256x256 dithered cover art baked once per track with zero live GPU filters.</div></div>',
      '  <div style="display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:14px;">',
      '    <div class="lgf-bg-group">',
      '      <div class="lgf-group-lbl">Animated</div>',
      '      <div class="lgf-seg" data-setting="theme">',
      '        <button type="button" data-val="swirl">Swirl Cover</button>',
      '        <button type="button" data-val="aurora">Aurora Drift</button>',
      '        <button type="button" data-val="pulse">Color Pulse</button>',
      '        <button type="button" data-val="orbit">Vinyl Orbit</button>',
      '      </div>',
      '    </div>',
      '    <div class="lgf-bg-group">',
      '      <div class="lgf-group-lbl">Static</div>',
      '      <div class="lgf-seg" data-setting="theme">',
      '        <button type="button" data-val="static-cover">Static Cover</button>',
      '        <button type="button" data-val="quad">4-Quadrant Gradient</button>',
      '        <button type="button" data-val="oled">True Black OLED</button>',
      '      </div>',
      '    </div>',
      '  </div>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Animation Speed</div><div class="lgf-row-sub">Applies to the 4 animated backdrops. Motion pauses on pause, hidden window, Minimal Mode, or reduced motion.</div></div>',
      '  <div class="lgf-seg" data-setting="animSpeed">',
      '    <button type="button" data-val="chill">Chill</button>',
      '    <button type="button" data-val="medium">Medium</button>',
      '    <button type="button" data-val="lively">Lively</button>',
      '  </div>',
      '</div>',
      rangeRow("Motion Energy", "Scales kinetic travel and tempo of the animated backdrops (50%&ndash;160%).", "lgf-set-energy", "motionEnergy", "%"),
      rangeRow("Backdrop Brightness", "Dims or lifts the backdrop with a solid veil or accent lift. No live filters.", "lgf-set-brightness", "brightness", "%"),
      rangeRow("Color Boldness", "Chroma of the one-shot per-track cover bake. Re-bakes once, shortly after you stop dragging.", "lgf-set-boldness", "colorBoldness", "%"),
      rangeRow("Contrast Scrim", "Darkening behind text and controls for readability (0%&ndash;70%).", "lgf-set-scrim", "scrim", "%"),
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Smooth Motion &amp; Swirl</div><div class="lgf-row-sub">Automatically paused when reduced-motion is active or playback pauses.</div></div>',
      '  <label class="lgf-toggle"><input type="checkbox" id="lgf-set-transitions" /><span>Enabled</span></label>',
      '</div>',
      '</details>',

      '<details class="lgf-prefs-group" data-prefs-group="layout" open>',
      '<summary class="lgf-prefs-summary">Layout &amp; Alignment</summary>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Layout Mode</div><div class="lgf-row-sub">Classic uses a left-anchored split column with open ambient canvas.</div></div>',
      '  <div class="lgf-seg" data-setting="layout">',
      '    <button type="button" data-val="split">Split</button>',
      '    <button type="button" data-val="classic">Classic</button>',
      '    <button type="button" data-val="centered">Centered</button>',
      '  </div>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Text Size</div><div class="lgf-row-sub">Scale track title, clock, lyrics, and queue typography for your viewing distance.</div></div>',
      '  <div class="lgf-seg" data-setting="textSize">',
      '    <button type="button" data-val="compact">Compact</button>',
      '    <button type="button" data-val="large">Large</button>',
      '    <button type="button" data-val="xl">XL</button>',
      '  </div>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Button Size</div><div class="lgf-row-sub">Scales transport, dock, Copy, and Device buttons and their icons. Standard is scaled up for across-the-room use.</div></div>',
      '  <div class="lgf-seg" data-setting="buttonSize">',
      '    <button type="button" data-val="compact">Compact</button>',
      '    <button type="button" data-val="standard">Standard</button>',
      '    <button type="button" data-val="large">Large</button>',
      '  </div>',
      '</div>',
      '<div class="lgf-subhead">Lyrics Alignment</div>',
      rangeRow("Lyrics Horizontal Offset", "Negative moves Lyrics left, positive moves it right (-60px to +100px).", "lgf-set-lyrics-x", "lyricsX", "px"),
      rangeRow("Lyrics Vertical Offset", "Negative moves Lyrics up, positive moves it down (-60px to +60px).", "lgf-set-lyrics-y", "lyricsY", "px"),
      rangeRow("Lyrics Scale", "Size of the Lyrics panel (85%&ndash;125%).", "lgf-set-lyrics-scale", "lyricsScale", "%"),
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Reset Alignment</div><div class="lgf-row-sub">Restore the default Lyrics offset (+18px right, -16px up) and 100% scale.</div></div>',
      '  <button type="button" class="lgf-btn-secondary" id="lgf-reset-align">Reset Alignment</button>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Low-motion Lyrics</div><div class="lgf-row-sub">Jump lyrics instantly instead of smooth-scrolling, and keep the active line from growing. Reduced-motion system settings also force this mode.</div></div>',
      '  <label class="lgf-toggle"><input type="checkbox" id="lgf-set-lyrics-motion" /><span>Low motion</span></label>',
      '</div>',
      '<div class="lgf-subhead">Clock Placement &amp; Spacing</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Clock</div><div class="lgf-row-sub">Shown below the top window strip. Toggle with <kbd>C</kbd>.</div></div>',
      '  <div style="display:flex;align-items:center;gap:12px;">',
      '    <label class="lgf-toggle"><input type="checkbox" id="lgf-set-clock" /><span>Show</span></label>',
      '    <div class="lgf-seg" data-setting="clockFormat">',
      '      <button type="button" data-val="12h">12h</button>',
      '      <button type="button" data-val="24h">24h</button>',
      '    </div>',
      '  </div>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Clock Placement</div><div class="lgf-row-sub">Top Center, Top Left, or Top Right.</div></div>',
      '  <div class="lgf-seg" data-setting="clockPlace">',
      '    <button type="button" data-val="left">Top Left</button>',
      '    <button type="button" data-val="center">Top Center</button>',
      '    <button type="button" data-val="right">Top Right</button>',
      '  </div>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Clock Spacing</div><div class="lgf-row-sub">Vertical breathing room and letter spacing.</div></div>',
      '  <div class="lgf-seg" data-setting="clockSpacing">',
      '    <button type="button" data-val="compact">Compact</button>',
      '    <button type="button" data-val="balanced">Balanced</button>',
      '    <button type="button" data-val="spacious">Spacious</button>',
      '  </div>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Clock Scale</div><div class="lgf-row-sub">Clock size, independent of Text Size.</div></div>',
      '  <div class="lgf-seg" data-setting="clockScale">',
      '    <button type="button" data-val="small">Small</button>',
      '    <button type="button" data-val="medium">Medium</button>',
      '    <button type="button" data-val="large">Large</button>',
      '  </div>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Side Panels &amp; Minimal Mode</div><div class="lgf-row-sub">Choose default panels on fullscreen open.</div></div>',
      '  <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">',
      '    <label class="lgf-toggle"><input type="checkbox" id="lgf-set-lyrics" /><span>Lyrics</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" id="lgf-set-queue" /><span>Queue</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" id="lgf-set-minimal" /><span>Minimal</span></label>',
      '  </div>',
      '</div>',
      '</details>',
      '</div>',

      '<details class="lgf-prefs-group" data-prefs-group="controls">',
      '<summary class="lgf-prefs-summary">Controls</summary>',
      '<div class="lgf-row" style="flex-direction:column;align-items:stretch;gap:10px;" id="lgf-controls-section">',
      '  <div><div class="lgf-subhead">Customize Controls</div><div class="lgf-row-sub">Show or hide individual on-screen controls. Choices are saved automatically.</div></div>',
      '  <div class="lgf-row" style="padding-bottom:0;border-bottom:none;">',
      '    <div><div class="lgf-row-lbl">Utility Dock</div><div class="lgf-row-sub">Bottom-right dock. When Hidden or Auto-hide, <kbd>S</kbd> still opens Settings and <kbd>Esc</kbd> still exits.</div></div>',
      '    <div class="lgf-seg" data-setting="dockMode">',
      '      <button type="button" data-val="show">Show</button>',
      '      <button type="button" data-val="auto">Auto-hide</button>',
      '      <button type="button" data-val="hidden">Hidden</button>',
      '    </div>',
      '  </div>',
      '  <div class="lgf-ctl-grid">',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="clock" /><span>Clock</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="showAlbum" /><span>Album Subtitle</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="showLike" /><span>Like / Heart</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="showShuffle" /><span>Shuffle</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="showSkip" /><span>&plusmn;15s Skip Buttons</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="showRepeat" /><span>Repeat</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="showSeek" /><span>Seek Bar &amp; Timestamps</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="showVolume" /><span>Volume &amp; Mute</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="showCopy" /><span>Copy Track Info</span></label>',
      '    <label class="lgf-toggle"><input type="checkbox" data-ctl="showDevice" /><span>Device Pill</span></label>',
      '  </div>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Auto-Hide Controls</div><div class="lgf-row-sub">Delay before the bottom-right dock fades when Utility Dock is set to Auto-hide, and before secondary controls fade.</div></div>',
      '  <div class="lgf-seg" data-setting="autoHideSec">',
      '    <button type="button" data-val="0">Off</button>',
      '    <button type="button" data-val="3">3s</button>',
      '    <button type="button" data-val="5">5s</button>',
      '    <button type="button" data-val="10">10s</button>',
      '  </div>',
      '</div>',
      '<div class="lgf-row">',
      '  <div><div class="lgf-row-lbl">Reset Preferences</div><div class="lgf-row-sub">Restore all local preferences to factory defaults.</div></div>',
      '  <div style="display:flex;align-items:center;gap:8px;">',
      '    <button type="button" class="lgf-btn-danger" id="lgf-reset-btn">Reset to Defaults</button>',
      '    <button type="button" class="lgf-btn-danger" id="lgf-reset-confirm" hidden>Confirm Reset</button>',
      '    <button type="button" class="lgf-btn-secondary" id="lgf-reset-cancel" hidden>Cancel</button>',
      '  </div>',
      '</div>',
      '</details>'
    ].join("");

    // 2. Support
    var secSupport = el("div", "lgf-section");
    secSupport.setAttribute("data-panel", "support");
    secSupport.hidden = true;
    secSupport.innerHTML = [
      '<div class="lgf-card">',
      '  <h3>Keyboard Shortcuts</h3>',
      '  <div class="lgf-kbd-grid">',
      '    <div class="lgf-kbd-item"><span>Toggle Fullscreen</span><kbd>Alt+F</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Exit / Close Modal</span><kbd>Esc</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Play / Pause</span><kbd>Space</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Seek -5s / +5s</span><kbd>Left / Right</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Prev / Next Track</span><kbd>Shift+Arrows</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Cycle Layout</span><kbd>G</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Cycle Backdrop</span><kbd>T</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Toggle Lyrics</span><kbd>L</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Toggle Queue</span><kbd>Q</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Minimal Mode</span><kbd>M</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Open Settings</span><kbd>S</kbd></div>',
      '    <div class="lgf-kbd-item"><span>Toggle Clock</span><kbd>C</kbd></div>',
      '  </div>',
      '</div>',
      '<div class="lgf-card">',
      '  <h3>Troubleshooting</h3>',
      '  <ul>',
      '    <li><strong>Button not visible after Spotify update:</strong> Re-run <code>install.ps1</code> or <code>spicetify apply</code> in PowerShell, then restart Spotify.</li>',
      '    <li><strong>Windows caption overlap check:</strong> Utility controls sit in the bottom-right dock, completely clear of the top window titlebar strip, the top-center clock, and the Windows caption buttons.</li>',
      '    <li><strong>Lyrics show unavailable:</strong> Some tracks lack synced lyrics in Spotify&#39;s catalog, or offline mode is active. Playback and artwork continue normally.</li>',
      '    <li><strong>Clean rollback:</strong> Run <code>install.ps1 -Uninstall</code> (or <code>install.sh --uninstall</code> on Linux/macOS) to unregister and remove the extension. Saved preferences are kept.</li>',
      '  </ul>',
      '</div>',
      '<div class="lgf-card">',
      '  <h3>Runtime Architecture</h3>',
      '  <p>Spicetify Low-GPU Fullscreen v' + VERSION + ' runs 100% locally inside Spotify with zero external network calls, zero live GPU filters, and a single-shot 256x256 dithered offscreen cover-art bake cached per track in an LRU-96 map.</p>',
      '</div>'
    ].join("");

    // 3. Contact Us
    var secContact = el("div", "lgf-section");
    secContact.setAttribute("data-panel", "contact");
    secContact.hidden = true;
    secContact.innerHTML = [
      '<div class="lgf-card">',
      '  <h3>Support &amp; Feedback</h3>',
      '  <p>Have a bug report, GPU measurement from your rig, or a feature request for Spicetify Low-GPU Fullscreen? Reach out using the support address below or open an issue in your local release repository.</p>',
      '  <div class="lgf-email-box">',
      '    <span class="lgf-email-val" id="lgf-support-email">support@[your-domain].com</span>',
      '    <button type="button" class="lgf-btn-secondary" id="lgf-copy-email">Copy Email</button>',
      '  </div>',
      '</div>',
      '<div class="lgf-card">',
      '  <h3>What to Include in a Bug Report</h3>',
      '  <ul>',
      '    <li>Extension version: <strong>v' + VERSION + '</strong></li>',
      '    <li>Spicetify CLI version (<code>spicetify -v</code>) and Spotify desktop version</li>',
      '    <li>Display resolution, Text Size, and Backdrop Style setting</li>',
      '    <li>Task Manager GPU percentage in Fullscreen vs. Standard view</li>',
      '  </ul>',
      '</div>'
    ].join("");

    // 4. FAQ
    var secFaq = el("div", "lgf-section lgf-faq");
    secFaq.setAttribute("data-panel", "faq");
    secFaq.hidden = true;
    secFaq.innerHTML = [
      '<details open><summary>How GPU-heavy are the backdrops?</summary><p>Static backdrops are the lightest choice. The 4 animated backdrops avoid live full-screen GPU filters: Swirl Cover bakes a single-shot 256x256 dithered cover bitmap once per track change (cached in an LRU-96 map), while Aurora Drift, Color Pulse, and Vinyl Orbit animate pre-computed track-palette gradients using compositor-only CSS transforms and opacity. Animations pause when playback pauses, the window hides, or Minimal Mode is active. Animated backdrops can still load the GPU heavily on some hybrid laptops; choose a Static backdrop there.</p></details>',
      '<details><summary>Why are utility controls in the bottom-right dock?</summary><p>On Windows, the top ~48px strip holds the app menu, the minimize, maximize, and close buttons, and the window-drag region. Placing the utility dock at the bottom-right keeps every control clear of that strip, and every overlay control opts out of window dragging so clicks are never swallowed.</p></details>',
      '<details><summary>Does this extension send any data or telemetry online?</summary><p>No. All color sampling, cover baking, and preference persistence run 100% locally in your Spotify client. Settings are stored only in localStorage and never leave your machine.</p></details>',
      '<details><summary>Can I adjust text size for across-the-room readability?</summary><p>Yes. Open Settings &rarr; Preferences &rarr; Text Size and choose Compact, Large (default), or XL. Your choice persists automatically across sessions.</p></details>',
      '<details><summary>How does the installer find the Spicetify configuration directory?</summary><p>Lowburn v1.4.2 checks the standard configuration directories without opening a file manager. Use <code>install.ps1 -ConfigDir</code> or <code>install.sh --config-dir</code> with an absolute path to choose another directory containing config-xpui.ini. If no configuration directory is found, the installer stops without changing anything.</p></details>',
      '<details><summary>How do I uninstall or revert safely?</summary><p>Run the included <code>install.ps1 -Uninstall</code> script (or <code>install.sh --uninstall</code> on Linux/macOS). It removes the extension entry, keeps your saved preferences, and runs <code>spicetify apply</code>.</p></details>'
    ].join("");

    body.append(secPref, secSupport, secContact, secFaq);
    modal.append(hd, tabs, body);
    scrim.appendChild(modal);
    return scrim;
  }

  // ------------------------------------------------------------------ Rendering & Sync
  // Keep the nudged Lyrics panel inside the viewport, below the top 48px strip, clear of the clock and above the dock.
  // Measures the untransformed panel box, then limits the requested offsets (settings keep the requested values).
  function clampLyricsAlignment() {
    if (!dom.root || !dom.lyricsPanel) return;
    var setVars = function (x, y) {
      dom.root.style.setProperty("--lgf-lyrics-x", Math.round(x) + "px");
      dom.root.style.setProperty("--lgf-lyrics-y", Math.round(y) + "px");
    };
    setVars(settings.lyricsX, settings.lyricsY);
    if (!state.open || dom.lyricsPanel.hidden || dom.side.hidden) return;
    var panel = dom.lyricsPanel;
    var prev = panel.style.transform;
    panel.style.maxHeight = "";
    panel.style.transform = "none";
    var base = panel.getBoundingClientRect();
    panel.style.transform = prev;
    if (!base.width || !base.height) return;
    var sc = settings.lyricsScale / 100;
    // If the scaled panel cannot fit between the clock band and the dock, cap its unscaled height.
    var dockTop = window.innerHeight - 8;
    if (dom.utils && settings.dockMode === "show" && !state.minimalActive) {
      var dd = dom.utils.getBoundingClientRect();
      if (dd.height) dockTop = Math.min(dockTop, dd.top - 10);
    }
    var bandTop = 50;
    if (settings.clock && dom.clock && !dom.clock.hidden) {
      var cc = dom.clock.getBoundingClientRect();
      if (cc.width && base.left < cc.right + 6 && base.right > cc.left - 6) bandTop = Math.max(bandTop, cc.bottom + 10);
    }
    var avail = dockTop - bandTop;
    if (avail > 120 && base.height * sc > avail) {
      panel.style.maxHeight = Math.floor(avail / sc) + "px";
      panel.style.transform = "none";
      base = panel.getBoundingClientRect();
      panel.style.transform = prev;
    }
    var vw = window.innerWidth, vh = window.innerHeight;
    var insetX = (base.width * sc - base.width) / 2;
    var insetY = (base.height * sc - base.height) / 2;
    var x = settings.lyricsX, y = settings.lyricsY;
    var margin = 8;
    var minLeft = margin, maxRight = vw - margin;
    var minTop = 50, maxBottom = vh - margin;
    if (dom.utils && settings.dockMode === "show" && !state.minimalActive) {
      var d = dom.utils.getBoundingClientRect();
      if (d.height) maxBottom = Math.min(maxBottom, d.top - 10);
    }
    // horizontal bounds
    var left = base.left - insetX + x;
    var right = base.right + insetX + x;
    if (right > maxRight) x -= right - maxRight;
    left = base.left - insetX + x;
    if (left < minLeft) x += minLeft - left;
    // keep clear of the player column (album art, metadata, transport, seek, volume row)
    var col = dom.lyricsPanel.parentNode && dom.lyricsPanel.parentNode.previousElementSibling;
    if (col && col.classList.contains("lgf-player-col")) {
      var cr = col.getBoundingClientRect();
      left = base.left - insetX + x;
      if (cr.width && left < cr.right + 12) {
        var nx = x + (cr.right + 12 - left);
        if (base.right + insetX + nx <= maxRight) x = nx;
      }
    }
    // vertical bounds
    var top = base.top - insetY + y;
    if (top < minTop) y += minTop - top;
    var bottom = base.bottom + insetY + y;
    if (bottom > maxBottom) y -= bottom - maxBottom;
    top = base.top - insetY + y;
    if (top < minTop) y += minTop - top;
    // clock clearance when horizontally overlapping
    if (settings.clock && dom.clock && !dom.clock.hidden) {
      var c = dom.clock.getBoundingClientRect();
      left = base.left - insetX + x;
      right = base.right + insetX + x;
      if (c.width && left < c.right + 6 && right > c.left - 6) {
        top = base.top - insetY + y;
        if (top < c.bottom + 10) y += (c.bottom + 10) - top;
      }
    }
    // When the queue shares the side column, keep the nudged lyrics panel above it.
    var qp = dom.queuePanel;
    if (qp && !qp.hidden && qp.getBoundingClientRect().height) {
      var qr = qp.getBoundingClientRect();
      left = base.left - insetX + x;
      right = base.right + insetX + x;
      if (left < qr.right - 1 && qr.left < right - 1) {
        var lTop = base.top - insetY + y;
        var lBottom = base.bottom + insetY + y;
        if (lBottom > qr.top - 8 && lTop < qr.bottom) {
          var room = (qr.top - 8) - Math.max(minTop, bandTop);
          var minLyricsTop = minTop;
          if (settings.clock && dom.clock && !dom.clock.hidden) {
            var ck = dom.clock.getBoundingClientRect();
            if (ck.width && left < ck.right + 6 && right > ck.left - 6) minLyricsTop = Math.max(minLyricsTop, ck.bottom + 10);
          }
          room = (qr.top - 8) - minLyricsTop;
          if (room > 120 && (base.bottom - base.top) * sc > room) {
            panel.style.maxHeight = Math.floor(room / sc) + "px";
            panel.style.transform = "none";
            base = panel.getBoundingClientRect();
            panel.style.transform = prev;
            insetX = (base.width * sc - base.width) / 2;
            insetY = (base.height * sc - base.height) / 2;
          }
          lBottom = base.bottom + insetY + y;
          if (lBottom > qr.top - 8) y -= lBottom - (qr.top - 8);
          lTop = base.top - insetY + y;
          if (lTop < minLyricsTop) y += minLyricsTop - lTop;
          lTop = base.top - insetY + y;
          lBottom = base.bottom + insetY + y;
          if (lBottom > qr.top - 8) {
            var over = lBottom - (qr.top - 8);
            var curH = base.bottom - base.top;
            if (curH - over / sc > 120) {
              panel.style.maxHeight = Math.floor(curH - over / sc) + "px";
              panel.style.transform = "none";
              base = panel.getBoundingClientRect();
              panel.style.transform = prev;
              insetX = (base.width * sc - base.width) / 2;
              insetY = (base.height * sc - base.height) / 2;
              lTop = base.top - insetY + y;
              if (lTop < minLyricsTop) y += minLyricsTop - lTop;
            }
          }
        }
      }
    }
    setVars(x, y);
  }

  function applySettingsToDOM() {
    if (!dom.root) return;
    dom.root.setAttribute("data-layout", settings.layout);
    dom.root.setAttribute("data-theme", settings.theme);
    dom.root.setAttribute("data-text-size", settings.textSize);
    dom.root.setAttribute("data-speed", settings.animSpeed);
    dom.root.setAttribute("data-clock-place", settings.clockPlace);
    dom.root.setAttribute("data-clock-spacing", settings.clockSpacing);
    dom.root.setAttribute("data-clock-scale", settings.clockScale);
    dom.root.setAttribute("data-btn-size", settings.buttonSize);
    dom.root.style.setProperty("--lgf-clock-scale", settings.clockScale === "small" ? "0.8" : (settings.clockScale === "large" ? "1.25" : "1"));
    dom.root.style.setProperty("--lgf-energy", (settings.motionEnergy / 100).toFixed(2));
    dom.root.style.setProperty("--lgf-lyrics-scale", (settings.lyricsScale / 100).toFixed(3));
    clampLyricsAlignment();
    dom.root.classList.toggle("lgf-dock-auto", settings.dockMode === "auto");
    dom.root.classList.toggle("lgf-dock-hidden", settings.dockMode === "hidden");
    if (settings.dockMode !== "auto") dom.root.classList.remove("lgf-idle");
    dom.root.classList.toggle("lgf-anim", settings.transitions && !prefersReducedMotion());
    dom.root.classList.toggle("lgf-lyrics-low", lyricsLowMotion());
    dom.root.setAttribute("data-lyrics-motion", lyricsLowMotion() ? "low" : "full");
    syncSwirlPlayState();
    dom.root.classList.toggle("lgf-minimal", !!state.minimalActive);
    dom.clock.hidden = !settings.clock;
    dom.minimalBadge.hidden = !state.minimalActive;
    dom.btnMinimal.classList.toggle("lgf-active", !!state.minimalActive);
    if (dom.layoutLbl) dom.layoutLbl.textContent = LAYOUT_LABELS[settings.layout] || "Classic";
    if (dom.backdropLbl) dom.backdropLbl.textContent = "BG: " + (THEME_SHORT[settings.theme] || "Swirl");
    applyControlVisibility();
    syncBgPicker();
    applyPalette(state.palette);
    updateClock();
    syncSidePanels();
    syncSettingsUI();
    resetIdleTimer();
  }

  function applyControlVisibility() {
    if (!dom.root) return;
    dom.albumEl.hidden = !settings.showAlbum;
    dom.btnLike.hidden = !settings.showLike;
    dom.btnShuffle.hidden = !settings.showShuffle;
    dom.btnBack15.hidden = !settings.showSkip;
    dom.btnFwd15.hidden = !settings.showSkip;
    dom.btnRepeat.hidden = !settings.showRepeat;
    dom.progressWrap = dom.progressWrap || dom.seekEl.parentNode;
    dom.progressWrap.hidden = !settings.showSeek;
    dom.volGroup = dom.volGroup || dom.btnMute.parentNode;
    dom.volGroup.hidden = !settings.showVolume;
    dom.btnCopyTrack.hidden = !settings.showCopy;
    renderDevicePill();
    var volRow = dom.volGroup.parentNode;
    var deviceVisible = !dom.devicePill.hidden;
    volRow.hidden = !settings.showVolume && !settings.showCopy && !deviceVisible;
  }

  function syncBgPicker() {
    if (!dom.bgPop) return;
    var bgs = dom.bgPop.querySelectorAll("button[data-bg]");
    for (var i = 0; i < bgs.length; i++) {
      bgs[i].classList.toggle("lgf-active", bgs[i].getAttribute("data-bg") === settings.theme);
    }
    var sps = dom.bgPop.querySelectorAll("button[data-speed]");
    for (var j = 0; j < sps.length; j++) {
      sps[j].classList.toggle("lgf-active", sps[j].getAttribute("data-speed") === settings.animSpeed);
    }
  }

  function setBgPickerOpen(open) {
    if (!dom.bgPop) return;
    state.bgPickerOpen = !!open && settings.dockMode !== "hidden" && !state.minimalActive;
    dom.bgPop.hidden = !state.bgPickerOpen;
    dom.btnBackdrop.setAttribute("aria-expanded", state.bgPickerOpen ? "true" : "false");
    dom.btnBackdrop.classList.toggle("lgf-active", state.bgPickerOpen);
    if (state.bgPickerOpen) {
      syncBgPicker();
      resetIdleTimer();
    }
  }

  function backdropToastText() {
    var name = THEME_FULL[settings.theme] || settings.theme;
    if (ANIMATED_THEMES.indexOf(settings.theme) >= 0) {
      return "Backdrop: " + name + " (Animated \u00b7 " + (SPEED_LABELS[settings.animSpeed] || "Medium") + ")";
    }
    return "Backdrop: " + name + " (Static)";
  }

  function showToast(text) {
    if (!dom.toast) return;
    dom.toast.textContent = text;
    dom.toast.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      if (dom.toast) dom.toast.hidden = true;
      state.toastTimer = null;
    }, 2200);
  }

  var PROFILE_KEYS = ["theme", "animSpeed", "motionEnergy", "brightness", "colorBoldness", "scrim", "lyricsX", "lyricsY", "lyricsScale",
    "clockPlace", "clockSpacing", "clockScale", "dockMode"].concat(CONTROL_KEYS);

  function profileMatches(kind) {
    var want = profileValues(kind);
    return Object.keys(want).every(function (k) { return settings[k] === want[k]; });
  }

  function profileValues(kind) {
    var v = {};
    if (kind === "clean") {
      v = { dockMode: "auto", clock: true, showAlbum: false, showLike: true, showShuffle: false, showSkip: false, showRepeat: false, showSeek: true, showVolume: false, showCopy: false, showDevice: false };
    } else if (kind === "full") {
      v = { dockMode: "show" };
      CONTROL_KEYS.forEach(function (k) { v[k] = true; });
    } else if (kind === "vivid") {
      v = { theme: "aurora", animSpeed: "medium", motionEnergy: 135, brightness: 108, colorBoldness: 150, scrim: 22,
        lyricsX: 18, lyricsY: -16, lyricsScale: 100, clockPlace: "center", clockSpacing: "spacious", clockScale: "medium", dockMode: "show" };
      CONTROL_KEYS.forEach(function (k) { v[k] = true; });
    } else if (kind === "oled") {
      v = { theme: "oled", dockMode: "auto", clock: true, showAlbum: false, showLike: false, showShuffle: false, showSkip: false, showRepeat: false, showSeek: true, showVolume: false, showCopy: false, showDevice: false };
    }
    return v;
  }

  function applyControlsPreset(kind) {
    var before = settings.colorBoldness;
    var vals = profileValues(kind);
    Object.keys(vals).forEach(function (k) { settings[k] = vals[k]; });
    if (settings.colorBoldness !== before) scheduleRebake();
    saveSettings();
    applySettingsToDOM();
  }

  function syncSidePanels() {
    if (!dom.root) return;
    setTimeout(clampLyricsAlignment, 0);
    setTimeout(clampQueuePanel, 0);
    var any = !state.minimalActive && (state.lyricsOpen || state.queueOpen);
    dom.root.classList.toggle("lgf-has-side", any);
    dom.side.hidden = !any;
    dom.lyricsPanel.hidden = !state.lyricsOpen;
    dom.queuePanel.hidden = !state.queueOpen;
    dom.btnLyrics.classList.toggle("lgf-active", state.lyricsOpen);
    dom.btnQueue.classList.toggle("lgf-active", state.queueOpen);
    manageQueueTimer();
    if (state.lyricsOpen && state.activeLyricIdx >= 0 && dom.lyricsBody) {
      var activeNode = dom.lyricsBody.querySelector(".lgf-lyric-active");
      if (activeNode) {
        try { activeNode.scrollIntoView({ block: "center", behavior: "auto" }); } catch (_e) {}
      }
    }
  }

  function syncSettingsUI() {
    if (!dom.modalScrim) return;
    var segs = dom.modalScrim.querySelectorAll(".lgf-seg[data-setting]");
    for (var i = 0; i < segs.length; i++) {
      var key = segs[i].getAttribute("data-setting");
      var cur = String(settings[key]);
      var btns = segs[i].querySelectorAll("button[data-val]");
      for (var j = 0; j < btns.length; j++) {
        btns[j].classList.toggle("lgf-active", btns[j].getAttribute("data-val") === cur);
      }
    }
    var nums = dom.modalScrim.querySelectorAll("input[data-num]");
    for (var n = 0; n < nums.length; n++) {
      var nk = nums[n].getAttribute("data-num");
      nums[n].value = String(settings[nk]);
      var nv = dom.modalScrim.querySelector("#" + nums[n].id + "-val");
      if (nv) nv.textContent = settings[nk] + (nk === "lyricsX" || nk === "lyricsY" ? "px" : "%");
    }
    var profs = dom.modalScrim.querySelectorAll(".lgf-preset-btn[data-profile]");
    for (var pp = 0; pp < profs.length; pp++) {
      profs[pp].classList.toggle("lgf-active", profileMatches(profs[pp].getAttribute("data-profile")));
    }

    var cbClock = dom.modalScrim.querySelector("#lgf-set-clock");
    var cbLyrics = dom.modalScrim.querySelector("#lgf-set-lyrics");
    var cbQueue = dom.modalScrim.querySelector("#lgf-set-queue");
    var cbMin = dom.modalScrim.querySelector("#lgf-set-minimal");
    var cbTrans = dom.modalScrim.querySelector("#lgf-set-transitions");
    var cbLyricMotion = dom.modalScrim.querySelector("#lgf-set-lyrics-motion");
    if (cbClock) cbClock.checked = !!settings.clock;
    var ctls = dom.modalScrim.querySelectorAll("input[data-ctl]");
    for (var c = 0; c < ctls.length; c++) {
      ctls[c].checked = !!settings[ctls[c].getAttribute("data-ctl")];
    }
    if (cbLyrics) cbLyrics.checked = !!settings.lyricsDefault;
    if (cbQueue) cbQueue.checked = !!settings.queueDefault;
    if (cbMin) cbMin.checked = !!settings.minimalDefault;
    if (cbTrans) cbTrans.checked = !!settings.transitions;
    if (cbLyricMotion) cbLyricMotion.checked = settings.lyricsMotion === "low" || prefersReducedMotion();

    var rb = dom.modalScrim.querySelector("#lgf-reset-btn");
    var rc = dom.modalScrim.querySelector("#lgf-reset-confirm");
    var rx = dom.modalScrim.querySelector("#lgf-reset-cancel");
    if (rb && rc && rx) {
      rb.hidden = state.confirmReset;
      rc.hidden = !state.confirmReset;
      rx.hidden = !state.confirmReset;
    }
  }

  function renderDevicePill() {
    if (!dom.devicePill || !dom.deviceLbl) return;
    var name = (state.deviceName || "").trim();
    if (name && settings.showDevice) {
      dom.deviceLbl.textContent = name;
      dom.devicePill.title = "Active Playback Device: " + name;
      dom.devicePill.hidden = false;
    } else {
      dom.deviceLbl.textContent = "";
      dom.devicePill.hidden = true;
    }
  }

  function renderTrack() {
    if (!dom.root) return;
    var tText = state.title || "Nothing Playing";
    dom.titleEl.textContent = tText;
    dom.titleEl.title = tText;
    dom.artistEl.textContent = state.artist || "";
    dom.artistEl.title = state.artist || "";
    dom.albumEl.textContent = state.album || "";
    dom.albumEl.title = state.album || "";
    dom.albumEl.hidden = !state.album || !settings.showAlbum;
    renderDevicePill();

    var url = resolveImageUrl(state.artUri);
    if (url) {
      if (dom.artImg.src !== url) dom.artImg.src = url;
      dom.artImg.hidden = false;
      dom.artPlaceholder.hidden = true;
    } else {
      dom.artImg.hidden = true;
      dom.artPlaceholder.hidden = false;
    }
    renderControlsState();
    renderProgress();
  }

  function renderControlsState() {
    if (!dom.root) return;
    dom.btnPlay.innerHTML = state.isPlaying ? ICONS.pause : ICONS.play;
    dom.btnPlay.setAttribute("aria-label", state.isPlaying ? "Pause" : "Play");
    dom.btnLike.innerHTML = state.isLiked ? ICONS.heartFill : ICONS.heart;
    dom.btnLike.classList.toggle("lgf-liked", !!state.isLiked);
    dom.btnShuffle.classList.toggle("lgf-active", !!state.shuffle);
    dom.btnRepeat.classList.toggle("lgf-active", state.repeat > 0);
    if (dom.repeatBadge) dom.repeatBadge.hidden = state.repeat !== 2;
    dom.btnRepeat.title = state.repeat === 2 ? "Repeat One" : state.repeat === 1 ? "Repeat All" : "Repeat Off";
    dom.btnMute.innerHTML = (state.muted || state.volume === 0) ? ICONS.volMute : ICONS.vol;
    dom.volSlider.value = String(Math.round((state.muted ? 0 : state.volume) * 100));
    syncSwirlPlayState();
  }

  function renderProgress() {
    if (!dom.root) return;
    var dur = state.durationMs || 0;
    var pos = state.seeking ? state.seekPreviewMs : state.progressMs;
    var pct = dur > 0 ? Math.max(0, Math.min(100, (pos / dur) * 100)) : 0;
    dom.seekFill.style.width = pct.toFixed(2) + "%";
    dom.seekThumb.style.left = pct.toFixed(2) + "%";
    dom.seekEl.setAttribute("aria-valuenow", String(Math.round(pct)));
    dom.timeElapsed.textContent = fmtTime(pos);
    dom.timeTotal.textContent = fmtTime(dur);
    syncActiveLyric();
  }

  function renderLyrics() {
    if (!dom.lyricsBody) return;
    dom.lyricsBody.innerHTML = "";
    state.activeLyricIdx = -1;
    if (!state.lyrics || !state.lyrics.lines || !state.lyrics.lines.length) {
      if (state.lyricsStatus === "error") {
        dom.lyricsMode.textContent = "Lyrics unavailable";
        dom.lyricsBody.appendChild(el("div", "lgf-empty", "Lyrics unavailable right now. Playback continues locally with zero network overhead."));
      } else {
        dom.lyricsMode.textContent = "No lyrics for this track";
        dom.lyricsBody.appendChild(el("div", "lgf-empty", "No lyrics for this track."));
      }
      return;
    }
    dom.lyricsMode.textContent = state.lyrics.synced ? "Synced" : "Static";
    var frag = document.createDocumentFragment();
    state.lyrics.lines.forEach(function (ln, idx) {
      var div = el("div", "lgf-lyric-line");
      div.textContent = ln.text;
      div.setAttribute("data-idx", String(idx));
      if (state.lyrics.synced) div.setAttribute("data-time", String(ln.timeMs));
      frag.appendChild(div);
    });
    dom.lyricsBody.appendChild(frag);
    syncActiveLyric();
  }

  function syncActiveLyric() {
    if (!dom.lyricsBody || !state.lyrics || !state.lyrics.synced || !state.lyrics.lines.length) return;
    var pos = state.progressMs;
    var idx = -1;
    for (var i = 0; i < state.lyrics.lines.length; i++) {
      if (pos >= state.lyrics.lines[i].timeMs) idx = i;
      else break;
    }
    if (idx === state.activeLyricIdx) return;
    state.activeLyricIdx = idx;
    var nodes = dom.lyricsBody.querySelectorAll(".lgf-lyric-line");
    for (var j = 0; j < nodes.length; j++) {
      nodes[j].classList.toggle("lgf-lyric-active", j === idx);
      nodes[j].classList.toggle("lgf-lyric-past", j < idx);
    }
    if (idx >= 0 && nodes[idx] && state.lyricsOpen) {
      try {
        nodes[idx].scrollIntoView({ block: "center", behavior: lyricsLowMotion() ? "auto" : "smooth" });
      } catch (_e) {}
    }
  }

  function renderQueue() {
    if (!dom.queueList) return;
    dom.queueList.innerHTML = "";
    dom.queueCount.textContent = state.queue.length + (state.queue.length === 1 ? " track" : " tracks");
    if (!state.queue.length) {
      dom.queueList.appendChild(el("div", "lgf-empty", "Queue is empty."));
      return;
    }
    var frag = document.createDocumentFragment();
    state.queue.forEach(function (q, idx) {
      var item = el("div", "lgf-queue-item");
      item.setAttribute("data-uri", q.uri || "");
      item.setAttribute("data-qidx", String(idx));
      var num = el("span", "lgf-queue-num", String(idx + 1));
      var thumb = document.createElement("img");
      thumb.className = "lgf-queue-thumb";
      thumb.alt = "";
      if (q.artUrl) thumb.src = q.artUrl;
      var info = el("div", "lgf-queue-info");
      var qt = el("div", "lgf-queue-title");
      qt.textContent = q.title;
      qt.title = q.title;
      var qa = el("div", "lgf-queue-artist");
      qa.textContent = q.artist;
      qa.title = q.artist;
      info.append(qt, qa);
      var dur = el("span", "lgf-queue-dur", q.durationMs ? fmtTime(q.durationMs) : "");
      item.append(num, thumb, info, dur);
      frag.appendChild(item);
    });
    dom.queueList.appendChild(frag);
  }

  function updateClock() {
    if (!dom.clock || !settings.clock) return;
    dom.clock.textContent = fmtClock(new Date());
  }

  function syncOsFullscreenBtn() {
    if (!dom.btnOsFs) return;
    var active = !!document.fullscreenElement;
    state.osFullscreen = active;
    dom.btnOsFs.classList.toggle("lgf-active", active);
    dom.btnOsFs.innerHTML = (active ? ICONS.shrink : ICONS.expand) + "<span>" + (active ? "Win" : "Full") + "</span>";
  }

  // Queue panel: keep its header below the top 48px strip and clear of a clock it horizontally overlaps.
  function clampQueuePanel() {
    if (!dom.root || !dom.queuePanel) return;
    var panel = dom.queuePanel;
    panel.style.transform = "";
    if (!state.open || panel.hidden || dom.side.hidden) return;
    var r = panel.getBoundingClientRect();
    if (!r.height) return;
    var dy = 0;
    if (r.top < 50) dy = 50 - r.top;
    if (settings.clock && dom.clock && !dom.clock.hidden) {
      var c = dom.clock.getBoundingClientRect();
      if (c.width && r.left < c.right + 6 && r.right > c.left - 6 && r.top + dy < c.bottom + 10) dy = (c.bottom + 10) - r.top;
    }
    if (dy > 0) panel.style.transform = "translateY(" + Math.ceil(dy) + "px)";
    if (dom.lyricsPanel && !dom.lyricsPanel.hidden) {
      clampLyricsAlignment();
      var lr = dom.lyricsPanel.getBoundingClientRect();
      var qr2 = panel.getBoundingClientRect();
      if (lr.height && qr2.height && lr.left < qr2.right - 1 && qr2.left < lr.right - 1 && lr.bottom > qr2.top - 8 && lr.top < qr2.bottom) {
        var push = Math.ceil(lr.bottom + 8 - qr2.top);
        panel.style.transform = "translateY(" + Math.ceil(dy + push) + "px)";
      }
    }
  }

  // ------------------------------------------------------------------ Timers (Zero rAF Loops)
  function clearTimers() {
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (queueTimer) { clearInterval(queueTimer); queueTimer = null; }
  }

  function refreshQueueIfChanged() {
    var nextQ = readSpicetifyQueue();
    var changed = nextQ.length !== state.queue.length;
    if (!changed) {
      for (var i = 0; i < nextQ.length; i++) {
        if (nextQ[i].uri !== state.queue[i].uri || nextQ[i].title !== state.queue[i].title) {
          changed = true;
          break;
        }
      }
    }
    if (changed) {
      state.queue = nextQ;
      renderQueue();
    }
  }

  function manageQueueTimer() {
    if (queueTimer) { clearInterval(queueTimer); queueTimer = null; }
    if (!state.open || !state.queueOpen || state.minimalActive || document.hidden) return;
    queueTimer = setInterval(function () {
      if (!state.open || !state.queueOpen || state.minimalActive || document.hidden) return;
      refreshQueueIfChanged();
    }, QUEUE_REFRESH_MS);
  }

  function manageTimers() {
    clearTimers();
    syncSwirlPlayState();
    if (!state.open || document.hidden) return;
    manageQueueTimer();
    updateClock();
    clockTimer = setInterval(updateClock, CLOCK_MS);
    tickTimer = setInterval(function () {
      if (!state.open || document.hidden) return;
      var S = getSpicetify();
      if (S && S.Player) {
        if (typeof S.Player.getProgress === "function") {
          state.progressMs = S.Player.getProgress() || 0;
        } else if (state.isPlaying) {
          state.progressMs = Math.min(state.durationMs, state.progressMs + TICK_MS);
        }
        if (typeof S.Player.isPlaying === "function") {
          var p = !!S.Player.isPlaying();
          if (p !== state.isPlaying) {
            state.isPlaying = p;
            renderControlsState();
          }
        }
      }
      renderProgress();
    }, TICK_MS);
    resetIdleTimer();
  }

  function resetIdleTimer() {
    if (!dom.root) return;
    state.idleHidden = false;
    dom.root.classList.remove("lgf-idle");
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (!state.open || state.settingsOpen || state.bgPickerOpen) return;
    var delay = settings.autoHideSec;
    if (settings.dockMode === "auto" && delay <= 0) delay = 3;
    if (delay <= 0) return;
    idleTimer = setTimeout(function () {
      if (state.open && !state.settingsOpen && !state.bgPickerOpen) {
        state.idleHidden = true;
        dom.root.classList.add("lgf-idle");
      }
    }, delay * 1000);
  }

  // ------------------------------------------------------------------ Lifecycle & Sync
  function syncFromSpicetify(forceSample) {
    var tr = readSpicetifyTrack();
    if (!tr) return;
    var trackChanged = tr.trackUri !== state.trackUri || tr.artUri !== state.artUri;
    state.trackUri = tr.trackUri;
    state.artUri = tr.artUri;
    state.title = tr.title;
    state.artist = tr.artist;
    state.album = tr.album;
    state.deviceName = tr.deviceName;
    state.durationMs = tr.durationMs;
    state.progressMs = tr.progressMs;
    state.isPlaying = tr.isPlaying;
    state.isLiked = tr.isLiked;
    state.shuffle = tr.shuffle;
    state.repeat = tr.repeat;
    state.volume = tr.volume;
    state.muted = tr.muted;
    stats.lastTrackUri = tr.trackUri;

    renderTrack();
    state.queue = readSpicetifyQueue();
    renderQueue();

    if (!state.deviceName && (trackChanged || forceSample)) {
      probeActiveDeviceAsync();
    }

    if (trackChanged || forceSample) {
      sampleTrackArt(tr.artUri || tr.trackUri, tr.artUrl);
      fetchTrackLyrics(tr.trackUri).then(function (res) {
        if (state.trackUri === tr.trackUri) {
          state.lyricsStatus = (res && res.status) || "empty";
          state.lyrics = (res && res.lyrics) || null;
          renderLyrics();
        }
      });
    }
  }

  function openFullscreen() {
    ensureMounted();
    state.open = true;
    state.minimalActive = !!settings.minimalDefault;
    dom.root.hidden = false;
    applySettingsToDOM();
    syncFromSpicetify(true);
    manageTimers();
    syncSwirlPlayState();
  }

  function closeFullscreen() {
    if (!dom.root) return;
    state.open = false;
    setSettingsOpen(false);
    dom.root.hidden = true;
    clearTimers();
    syncSwirlPlayState();
    if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
      try {
        Promise.resolve(document.exitFullscreen()).catch(function () {});
      } catch (_e) { /* ignore */ }
    }
  }

  function toggleFullscreen() {
    if (state.open) closeFullscreen();
    else openFullscreen();
  }

  function setSettingsOpen(open) {
    state.settingsOpen = !!open;
    state.confirmReset = false;
    if (state.settingsOpen) setBgPickerOpen(false);
    if (!dom.modalScrim) return;
    dom.modalScrim.hidden = !state.settingsOpen;
    if (state.settingsOpen) {
      syncSettingsUI();
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      dom.root.classList.remove("lgf-idle");
    } else {
      resetIdleTimer();
    }
  }

  function switchSettingsTab(tabName) {
    state.settingsTab = tabName;
    var tabs = dom.modalScrim.querySelectorAll(".lgf-tab[data-tab]");
    var panels = dom.modalScrim.querySelectorAll(".lgf-section[data-panel]");
    for (var i = 0; i < tabs.length; i++) {
      var active = tabs[i].getAttribute("data-tab") === tabName;
      tabs[i].classList.toggle("lgf-active", active);
      tabs[i].setAttribute("aria-selected", active ? "true" : "false");
    }
    for (var j = 0; j < panels.length; j++) {
      panels[j].hidden = panels[j].getAttribute("data-panel") !== tabName;
    }
  }

  function seekToMs(ms) {
    var clamped = Math.max(0, Math.min(state.durationMs || 0, ms));
    state.progressMs = clamped;
    var S = getSpicetify();
    if (S && S.Player && typeof S.Player.seek === "function") {
      try { S.Player.seek(clamped); } catch (_e) {}
    }
    renderProgress();
  }

  function cycleLayout() {
    var idx = LAYOUT_ORDER.indexOf(settings.layout);
    settings.layout = LAYOUT_ORDER[(idx + 1) % LAYOUT_ORDER.length];
    saveSettings();
    applySettingsToDOM();
  }

  function cycleBackdrop() {
    var idx = THEME_ORDER.indexOf(settings.theme);
    settings.theme = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    saveSettings();
    applySettingsToDOM();
    showToast(backdropToastText());
  }

  function setBackdrop(theme) {
    if (THEME_ORDER.indexOf(theme) < 0) return;
    settings.theme = theme;
    saveSettings();
    applySettingsToDOM();
  }

  function toggleOsFullscreen() {
    try {
      if (document.fullscreenElement) {
        if (typeof document.exitFullscreen === "function") {
          Promise.resolve(document.exitFullscreen()).catch(function () {});
        }
      } else if (document.documentElement && typeof document.documentElement.requestFullscreen === "function") {
        Promise.resolve(document.documentElement.requestFullscreen()).catch(function () {});
      }
    } catch (_e) { /* graceful fallback */ }
  }

  function fallbackCopyText(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      var ok = typeof document.execCommand === "function" && document.execCommand("copy");
      document.body.removeChild(ta);
      return !!ok;
    } catch (_e) {
      return false;
    }
  }

  function copyTrackInfo() {
    var text = state.title || "Nothing Playing";
    if (state.artist) text += " — " + state.artist;
    if (state.album) text += " (" + state.album + ")";
    function showFeedback(ok) {
      if (!dom.btnCopyTrack || !dom.copyLbl) return;
      dom.btnCopyTrack.classList.toggle("lgf-copied", !!ok);
      dom.btnCopyTrack.classList.toggle("lgf-copy-failed", !ok);
      dom.copyLbl.textContent = ok ? "Copied" : "Copy failed";
      if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
      copyFeedbackTimer = setTimeout(function () {
        dom.btnCopyTrack.classList.remove("lgf-copied", "lgf-copy-failed");
        dom.copyLbl.textContent = "Copy";
      }, 1800);
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(text)
        .then(function () { showFeedback(true); })
        .catch(function () { showFeedback(false); });
    } else {
      showFeedback(fallbackCopyText(text));
    }
  }

  // ------------------------------------------------------------------ Events
  function bindEvents() {
    dom.root.addEventListener("mousemove", resetIdleTimer, { passive: true });
    dom.root.addEventListener("mousedown", resetIdleTimer, { passive: true });

    dom.btnOsFs.addEventListener("click", toggleOsFullscreen);
    dom.btnLayout.addEventListener("click", cycleLayout);
    dom.btnBackdrop.addEventListener("click", function (ev) {
      ev.stopPropagation();
      setBgPickerOpen(!state.bgPickerOpen);
    });
    dom.bgPop.addEventListener("click", function (ev) {
      ev.stopPropagation();
      var bg = ev.target.closest("button[data-bg]");
      if (bg) {
        setBackdrop(bg.getAttribute("data-bg"));
        return;
      }
      var sp = ev.target.closest("button[data-speed]");
      if (sp) {
        settings.animSpeed = sp.getAttribute("data-speed");
        saveSettings();
        applySettingsToDOM();
      }
    });
    dom.root.addEventListener("click", function (ev) {
      if (!state.bgPickerOpen) return;
      if (ev.target.closest(".lgf-bg-pop") || ev.target.closest(".lgf-bg-btn")) return;
      setBgPickerOpen(false);
    });

    dom.btnLyrics.addEventListener("click", function () {
      state.lyricsOpen = !state.lyricsOpen;
      syncSidePanels();
    });
    dom.btnQueue.addEventListener("click", function () {
      state.queueOpen = !state.queueOpen;
      syncSidePanels();
    });
    dom.btnMinimal.addEventListener("click", function () {
      state.minimalActive = !state.minimalActive;
      applySettingsToDOM();
    });
    dom.minimalBadge.addEventListener("click", function () {
      state.minimalActive = false;
      applySettingsToDOM();
      resetIdleTimer();
    });
    dom.btnSettings.addEventListener("click", function () {
      setSettingsOpen(!state.settingsOpen);
    });
    dom.btnClose.addEventListener("click", closeFullscreen);

    // Playback controls
    dom.btnPlay.addEventListener("click", function () {
      var S = getSpicetify();
      if (S && S.Player && typeof S.Player.togglePlay === "function") S.Player.togglePlay();
      syncFromSpicetify(false);
    });
    dom.btnBack15.addEventListener("click", function () {
      seekToMs(state.progressMs - 15000);
    });
    dom.btnFwd15.addEventListener("click", function () {
      seekToMs(state.progressMs + 15000);
    });
    dom.btnPrev.addEventListener("click", function () {
      var S = getSpicetify();
      if (S && S.Player && typeof S.Player.back === "function") S.Player.back();
      syncFromSpicetify(false);
    });
    dom.btnNext.addEventListener("click", function () {
      var S = getSpicetify();
      if (S && S.Player && typeof S.Player.next === "function") S.Player.next();
      syncFromSpicetify(false);
    });
    dom.btnLike.addEventListener("click", function () {
      var S = getSpicetify();
      if (S && S.Player && typeof S.Player.toggleHeart === "function") S.Player.toggleHeart();
      else state.isLiked = !state.isLiked;
      syncFromSpicetify(false);
    });
    dom.btnShuffle.addEventListener("click", function () {
      var S = getSpicetify();
      if (S && S.Player && typeof S.Player.toggleShuffle === "function") S.Player.toggleShuffle();
      else state.shuffle = !state.shuffle;
      syncFromSpicetify(false);
    });
    dom.btnRepeat.addEventListener("click", function () {
      var S = getSpicetify();
      if (S && S.Player && typeof S.Player.toggleRepeat === "function") S.Player.toggleRepeat();
      else state.repeat = (state.repeat + 1) % 3;
      syncFromSpicetify(false);
    });
    dom.btnMute.addEventListener("click", function () {
      var S = getSpicetify();
      if (S && S.Player && typeof S.Player.toggleMute === "function") S.Player.toggleMute();
      else state.muted = !state.muted;
      syncFromSpicetify(false);
    });
    dom.volSlider.addEventListener("input", function () {
      var v = Math.max(0, Math.min(1, Number(dom.volSlider.value) / 100));
      state.volume = v;
      state.muted = v === 0;
      var S = getSpicetify();
      if (S && S.Player && typeof S.Player.setVolume === "function") S.Player.setVolume(v);
      renderControlsState();
    });
    dom.btnCopyTrack.addEventListener("click", copyTrackInfo);

    // Seek bar click & drag
    function calcSeekMs(clientX) {
      var rect = dom.seekEl.getBoundingClientRect();
      if (!rect.width) return state.progressMs;
      var ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * (state.durationMs || 0);
    }
    dom.seekEl.addEventListener("pointerdown", function (ev) {
      state.seeking = true;
      dom.seekEl.classList.add("lgf-dragging");
      state.seekPreviewMs = calcSeekMs(ev.clientX);
      renderProgress();
      try { dom.seekEl.setPointerCapture(ev.pointerId); } catch (_e) {}
    });
    dom.seekEl.addEventListener("pointermove", function (ev) {
      if (!state.seeking) return;
      state.seekPreviewMs = calcSeekMs(ev.clientX);
      renderProgress();
    });
    dom.seekEl.addEventListener("pointerup", function (ev) {
      if (!state.seeking) return;
      state.seeking = false;
      dom.seekEl.classList.remove("lgf-dragging");
      seekToMs(calcSeekMs(ev.clientX));
    });

    // Click lyric line to seek
    dom.lyricsBody.addEventListener("click", function (ev) {
      var line = ev.target.closest(".lgf-lyric-line[data-time]");
      if (!line) return;
      var t = Number(line.getAttribute("data-time"));
      if (isFinite(t)) seekToMs(t);
    });

    // Click queue item to jump cleanly (prefer Player.next for immediate next track to preserve queue context)
    dom.queueList.addEventListener("click", function (ev) {
      var item = ev.target.closest(".lgf-queue-item");
      if (!item) return;
      var uri = item.getAttribute("data-uri");
      var qIdx = Number(item.getAttribute("data-qidx"));
      var S = getSpicetify();
      if (!S || !S.Player) return;
      try {
        if (qIdx === 0 && typeof S.Player.next === "function") {
          S.Player.next();
        } else if (typeof S.Player.playUri === "function" && uri) {
          S.Player.playUri(uri);
        }
      } catch (_e) { /* graceful fallback */ }
      syncFromSpicetify(false);
    });

    // Settings modal interactions
    dom.modalScrim.addEventListener("click", function (ev) {
      if (ev.target === dom.modalScrim || ev.target.closest("[data-settings-close]")) {
        setSettingsOpen(false);
        return;
      }
      var tab = ev.target.closest(".lgf-tab[data-tab]");
      if (tab) {
        switchSettingsTab(tab.getAttribute("data-tab"));
        return;
      }
      var segBtn = ev.target.closest(".lgf-seg[data-setting] button[data-val]");
      if (segBtn) {
        var seg = segBtn.closest(".lgf-seg[data-setting]");
        var key = seg.getAttribute("data-setting");
        var raw = segBtn.getAttribute("data-val");
        settings[key] = key === "autoHideSec" ? Number(raw) : raw;
        saveSettings();
        applySettingsToDOM();
        return;
      }
      var presetBtn = ev.target.closest(".lgf-preset-btn[data-profile]");
      if (presetBtn) {
        applyControlsPreset(presetBtn.getAttribute("data-profile"));
        return;
      }
      if (ev.target.id === "lgf-reset-align") {
        settings.lyricsX = DEFAULTS.lyricsX;
        settings.lyricsY = DEFAULTS.lyricsY;
        settings.lyricsScale = DEFAULTS.lyricsScale;
        saveSettings();
        applySettingsToDOM();
        return;
      }
      if (ev.target.id === "lgf-reset-btn") {
        state.confirmReset = true;
        syncSettingsUI();
        return;
      }
      if (ev.target.id === "lgf-reset-cancel") {
        state.confirmReset = false;
        syncSettingsUI();
        return;
      }
      if (ev.target.id === "lgf-reset-confirm") {
        settings = cloneDefaults();
        state.lyricsOpen = settings.lyricsDefault;
        state.queueOpen = settings.queueDefault;
        state.minimalActive = !!settings.minimalDefault;
        state.confirmReset = false;
        saveSettings();
        applySettingsToDOM();
        return;
      }
      if (ev.target.id === "lgf-copy-email") {
        var emailText = "support@[your-domain].com";
        var btn = ev.target;
        function showEmailStatus(ok) {
          btn.textContent = ok ? "Copied!" : "Copy failed";
          setTimeout(function () { btn.textContent = "Copy Email"; }, 1800);
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(emailText)
            .then(function () { showEmailStatus(true); })
            .catch(function () { showEmailStatus(false); });
        } else {
          showEmailStatus(fallbackCopyText(emailText));
        }
      }
    });

    dom.modalScrim.addEventListener("input", function (ev) {
      var nk = ev.target.getAttribute && ev.target.getAttribute("data-num");
      if (!nk || !NUM_RANGES[nk]) return;
      var prev = settings[nk];
      settings[nk] = clampNum(nk, Number(ev.target.value));
      if (settings[nk] === prev) return;
      saveSettings();
      applySettingsToDOM();
      if (nk === "colorBoldness") scheduleRebake();
    });

    dom.modalScrim.addEventListener("change", function (ev) {
      var id = ev.target.id;
      var ctl = ev.target.getAttribute && ev.target.getAttribute("data-ctl");
      if (ctl && CONTROL_KEYS.indexOf(ctl) >= 0) {
        settings[ctl] = !!ev.target.checked;
        saveSettings();
        applySettingsToDOM();
        return;
      }
      if (id === "lgf-set-clock") settings.clock = ev.target.checked;
      else if (id === "lgf-set-lyrics") {
        settings.lyricsDefault = ev.target.checked;
        state.lyricsOpen = ev.target.checked;
      } else if (id === "lgf-set-queue") {
        settings.queueDefault = ev.target.checked;
        state.queueOpen = ev.target.checked;
      } else if (id === "lgf-set-minimal") {
        settings.minimalDefault = ev.target.checked;
        state.minimalActive = ev.target.checked;
      }
      else if (id === "lgf-set-transitions") settings.transitions = ev.target.checked;
      else if (id === "lgf-set-lyrics-motion") settings.lyricsMotion = ev.target.checked ? "low" : "full";
      else return;
      saveSettings();
      applySettingsToDOM();
    });

    // Global keyboard shortcuts
    document.addEventListener("keydown", function (ev) {
      var k = ev.key;
      // Alt+F toggles Low-GPU Fullscreen even when an input/search box has focus.
      // Plain F is left alone so it never collides with another fullscreen extension bound to F.
      if ((k === "f" || k === "F" || ev.code === "KeyF") && ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
        ev.preventDefault();
        toggleFullscreen();
        return;
      }

      var tag = ev.target && ev.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (ev.target && ev.target.isContentEditable)) {
        if (k === "Escape" && state.settingsOpen) {
          ev.preventDefault();
          setSettingsOpen(false);
        }
        return;
      }
      if (k === "f" || k === "F") {
        return;
      }
      if (!state.open) return;
      resetIdleTimer();

      var hasMod = ev.ctrlKey || ev.metaKey || ev.altKey;

      if (k === "Escape") {
        ev.preventDefault();
        if (state.settingsOpen) setSettingsOpen(false);
        else if (state.bgPickerOpen) setBgPickerOpen(false);
        else closeFullscreen();
      } else if (k === " " && !hasMod && !state.settingsOpen) {
        ev.preventDefault();
        dom.btnPlay.click();
      } else if (k === "ArrowLeft" && !hasMod && !state.settingsOpen) {
        ev.preventDefault();
        if (ev.shiftKey) dom.btnPrev.click();
        else seekToMs(state.progressMs - 5000);
      } else if (k === "ArrowRight" && !hasMod && !state.settingsOpen) {
        ev.preventDefault();
        if (ev.shiftKey) dom.btnNext.click();
        else seekToMs(state.progressMs + 5000);
      } else if (!hasMod && (k === "g" || k === "G") && !state.settingsOpen) {
        ev.preventDefault();
        cycleLayout();
      } else if (!hasMod && (k === "t" || k === "T") && !state.settingsOpen) {
        ev.preventDefault();
        cycleBackdrop();
      } else if (!hasMod && (k === "l" || k === "L") && !state.settingsOpen) {
        ev.preventDefault();
        state.lyricsOpen = !state.lyricsOpen;
        syncSidePanels();
      } else if (!hasMod && (k === "q" || k === "Q") && !state.settingsOpen) {
        ev.preventDefault();
        state.queueOpen = !state.queueOpen;
        syncSidePanels();
      } else if (!hasMod && (k === "m" || k === "M") && !state.settingsOpen) {
        ev.preventDefault();
        state.minimalActive = !state.minimalActive;
        applySettingsToDOM();
      } else if (!hasMod && (k === "s" || k === "S")) {
        ev.preventDefault();
        setSettingsOpen(!state.settingsOpen);
      } else if (!hasMod && (k === "c" || k === "C") && !state.settingsOpen) {
        ev.preventDefault();
        settings.clock = !settings.clock;
        saveSettings();
        applySettingsToDOM();
      }
    });

    document.addEventListener("visibilitychange", manageTimers);
    window.addEventListener("blur", function () { windowBlurred = true; manageTimers(); });
    window.addEventListener("focus", function () { windowBlurred = false; manageTimers(); });
    window.addEventListener("pagehide", function () { windowBlurred = true; manageTimers(); });
    window.addEventListener("pageshow", function () { windowBlurred = false; manageTimers(); });
    try {
      var motionMq = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
      if (motionMq && typeof motionMq.addEventListener === "function") {
        motionMq.addEventListener("change", function () { applySettingsToDOM(); });
      }
    } catch (_e) {}
    window.addEventListener("resize", function () { clampLyricsAlignment(); clampQueuePanel(); }, { passive: true });
    document.addEventListener("fullscreenchange", syncOsFullscreenBtn);
  }

  // ------------------------------------------------------------------ Spicetify Hookup
  function injectTriggerButton() {
    var S = getSpicetify();
    if (S && S.Topbar && typeof S.Topbar.Button === "function") {
      try {
        new S.Topbar.Button("Low-GPU Fullscreen (Alt+F)", ICONS.expand, toggleFullscreen, false);
        return true;
      } catch (_e) {}
    }
    var bar = document.querySelector(".main-nowPlayingBar-extraControls, .ExtraControls");
    if (bar && !document.getElementById("lgf-trigger-btn")) {
      var btn = document.createElement("button");
      btn.id = "lgf-trigger-btn";
      btn.type = "button";
      btn.title = "Low-GPU Fullscreen (Alt+F)";
      btn.setAttribute("aria-label", "Low-GPU Fullscreen");
      btn.style.cssText = "background:transparent;border:none;color:inherit;cursor:pointer;padding:6px;display:inline-flex;align-items:center;";
      btn.innerHTML = ICONS.expand;
      btn.addEventListener("click", toggleFullscreen);
      bar.appendChild(btn);
      return true;
    }
    return false;
  }

  function attachSpicetifyListeners() {
    var S = getSpicetify();
    if (!S || !S.Player || typeof S.Player.addEventListener !== "function") return false;
    S.Player.addEventListener("songchange", function () {
      if (state.open) syncFromSpicetify(true);
    });
    S.Player.addEventListener("onplaypause", function () {
      if (state.open) syncFromSpicetify(false);
    });
    try {
      S.Player.addEventListener("queuechange", function () {
        if (state.open) refreshQueueIfChanged();
      });
    } catch (_e) { /* optional event */ }
    injectTriggerButton();
    registerProfileMenuItem();
    return true;
  }

  // Profile menu entry so "Low-GPU Fullscreen" is easy to find next to other fullscreen options
  function registerProfileMenuItem() {
    var S = getSpicetify();
    if (!S || !S.Menu || typeof S.Menu.Item !== "function") return false;
    if (window.__lowgpuProfileMenuRegistered) return true;
    try {
      new S.Menu.Item("Low-GPU Fullscreen (Alt+F)", false, toggleFullscreen).register();
      window.__lowgpuProfileMenuRegistered = true;
      return true;
    } catch (_e) {
      return false;
    }
  }

  // Public API for client integration and automated verification
  window.LowGPUFullscreen = {
    version: VERSION,
    open: openFullscreen,
    close: closeFullscreen,
    toggle: toggleFullscreen,
    isOpen: function () { return state.open; },
    getSettings: function () { return Object.assign({}, settings); },
    getStats: function () {
      return {
        version: VERSION,
        samples: stats.samples,
        cacheHits: stats.cacheHits,
        cacheSize: paletteCache.size,
        lastCacheHit: stats.lastCacheHit,
        lastSampleMs: stats.lastSampleMs,
        lastTrackUri: stats.lastTrackUri,
        hasSwirlDataUrl: !!(state.palette && state.palette.swirlDataUrl && state.palette.swirlDataUrl.indexOf("data:image/") === 0),
        swirlDataUrlLen: (state.palette && state.palette.swirlDataUrl) ? state.palette.swirlDataUrl.length : 0,
        bakeSize: SAMPLE_SIZE,
        themeOrder: THEME_ORDER.slice(),
        swirlPaused: isBackdropAnimPaused(),
        backdropAnimPaused: isBackdropAnimPaused(),
        animFpsCap: ANIM_FPS_CAP,
        animConcurrencyCap: ANIM_CONCURRENCY_CAP,
        animDriverActive: animDriverTimer !== null,
        motionLive: !!(dom.root && dom.root.classList.contains("lgf-motion-live")),
        lyricsMotion: lyricsLowMotion() ? "low" : "full",
        prefsSchema: settings.prefsSchema || PREFS_SCHEMA,
        windowInactive: windowIsInactive(),
        palette: state.palette,
        layout: settings.layout,
        theme: settings.theme,
        textSize: settings.textSize,
        deviceName: state.deviceName,
        minimal: state.minimalActive,
        minimalDefault: settings.minimalDefault,
        lyricsStatus: state.lyricsStatus,
        lyricsOpen: state.lyricsOpen,
        queueOpen: state.queueOpen,
        settingsOpen: state.settingsOpen,
        tickActive: tickTimer !== null
      };
    }
  };

  function boot(attempt) {
    if (attachSpicetifyListeners()) return;
    if (attempt < 40) {
      setTimeout(function () { boot(attempt + 1); }, 250);
    }
  }

  boot(0);
})();
