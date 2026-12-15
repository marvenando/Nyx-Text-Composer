#!/usr/bin/env node
"use strict";

/**
 * Nyx Text Composer - Automated Plugin Validator
 * Run: npm test  (or: node scripts/validate.js)
 *
 * Verifies:
 *  1. Client JS syntax & ExtendScript ES3 compliance (no let/const/arrow/templates)
 *  2. Universal AE expressions (no English-only ("Slider")/("Checkbox")/("Color") lookups)
 *  3. Preset schema, unique IDs, valid categories, supported AE props/eases/effects/shapes
 *  4. 1:1 parity between every preset preview.mode and client/app.js switch cases
 *  5. Version consistency across package.json, client/config.js, CSXS/manifest.xml
 *  6. All updateFiles in client/config.js exist on disk
 *  7. UI copy hygiene (no em dashes)
 */

var fs = require("fs");
var path = require("path");
var vm = require("vm");

var ROOT = path.resolve(__dirname, "..");
var errors = [];
var checks = 0;

function pass(label) {
  checks++;
  console.log("[PASS] " + label);
}

function fail(label) {
  checks++;
  errors.push(label);
  console.error("[FAIL] " + label);
}

function readRel(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

// 1. JS syntax check via vm.Script
var jsFiles = [
  "client/config.js",
  "client/presets.js",
  "client/app.js",
  "client/lib/CSInterface.js"
];

jsFiles.forEach(function (f) {
  try {
    new vm.Script(readRel(f), { filename: f });
    pass("JS syntax: " + f);
  } catch (e) {
    fail("JS syntax error in " + f + ": " + e.message);
  }
});

// 2. ExtendScript host/index.jsx ES3 + universal expression check
var jsxCode = readRel("host/index.jsx");
try {
  new vm.Script(jsxCode, { filename: "host/index.jsx" });
  if (/\b(let|const)\b|=>|`/.test(jsxCode)) {
    fail("host/index.jsx contains ES6+ syntax (let/const/arrow/template literal)");
  } else {
    pass("host/index.jsx ES3 syntax");
  }
} catch (e) {
  fail("host/index.jsx parse error: " + e.message);
}

if (/effect\([^)]+\)\("(Slider|Checkbox|Color)"\)/.test(jsxCode)) {
  fail('host/index.jsx contains English-only expression lookup ("Slider"|"Checkbox"|"Color"); use (1) instead');
} else {
  pass("host/index.jsx universal multi-language AE expression lookups");
}

// 3. Load presets.js & config.js in sandbox
var presetCtx = { window: {} };
vm.runInNewContext(readRel("client/presets.js"), presetCtx);
var categories = presetCtx.window.TEXT_COMPOSER_CATEGORIES || [];
var presets = presetCtx.window.TEXT_COMPOSER_PRESETS || [];

var configCtx = { window: {} };
vm.runInNewContext(readRel("client/config.js"), configCtx);
var config = configCtx.window.TEXT_COMPOSER_CONFIG || {};

var appCode = readRel("client/app.js");
var previewCases = {};
var caseRegex = /case\s+"([^"]+)"\s*:/g;
var m;
while ((m = caseRegex.exec(appCode)) !== null) {
  previewCases[m[1]] = true;
}

var VALID_BASED_ON = { chars: 1, words: 1, lines: 1, all: 1 };
var VALID_PREVIEW_UNITS = { chars: 1, words: 1, whole: 1 };
var VALID_EASES = {
  expo: 1, cubic: 1, back: 1, elastic: 1, step: 1, flicker: 1,
  glitch: 1, posterize12: 1, impact: 1, strobe: 1, decode: 1, twitch: 1, linear: 1
};
var VALID_FX_EFFECTS = {
  inkStamp: 1, hologram: 1, crtGlow: 1, hardShadow: 1, vhsTracking: 1,
  vhsBleed: 1, jumpscarePulse: 1, rottingInk: 1, analogHorror: 1, boilingDecay: 1
};
var VALID_BG_SHAPES = {
  highlighter: 1, box: 1, underline: 1, wipeBlock: 1, brackets: 1, horizon: 1
};
var VALID_LOOP_MODES = {
  wiggle: 1, wave: 1, drift: 1, pulse: 1, hue: 1, vhs: 1,
  neonFlicker: 1, shimmer: 1, ripple: 1, rumble: 1, convulse: 1, fluorescent: 1
};
var VALID_PROPS = {
  position: 1, position3D: 1, scale: 1, opacity: 1, rotation: 1,
  rotationX: 1, rotationY: 1, skew: 1, tracking: 1, blur: 1,
  charOffset: 1, fillColor: 1, fillHue: 1, fillOpacity: 1,
  strokeColor: 1, strokeWidth: 1
};

var catMap = {};
categories.forEach(function (c) { catMap[c.id] = true; });

var seenIds = {};
var presetIssues = [];

presets.forEach(function (p) {
  if (!p || !p.id) {
    presetIssues.push("Preset missing id");
    return;
  }
  if (seenIds[p.id]) presetIssues.push("Duplicate preset id: " + p.id);
  seenIds[p.id] = true;

  if (!p.name) presetIssues.push("Missing name on " + p.id);
  if (!catMap[p.category]) presetIssues.push("Unknown category '" + p.category + "' on " + p.id);
  if (!VALID_BASED_ON[p.defaultBasedOn]) presetIssues.push("Invalid defaultBasedOn '" + p.defaultBasedOn + "' on " + p.id);

  if (p.isLoop && p.category !== "loops") {
    presetIssues.push("isLoop=true should use category 'loops' on " + p.id);
  }
  if (!p.isLoop && p.category === "loops") {
    presetIssues.push("category='loops' must set isLoop: true on " + p.id);
  }

  if (!p.preview) {
    presetIssues.push("Missing preview on " + p.id);
  } else {
    if (!previewCases[p.preview.mode]) {
      presetIssues.push("Preview mode '" + p.preview.mode + "' not handled in client/app.js (" + p.id + ")");
    }
    if (!VALID_PREVIEW_UNITS[p.preview.unit]) {
      presetIssues.push("Invalid preview.unit '" + p.preview.unit + "' on " + p.id);
    }
    if (!VALID_EASES[p.preview.ease]) {
      presetIssues.push("Invalid preview.ease '" + p.preview.ease + "' on " + p.id);
    }
  }

  if (!p.ae) {
    presetIssues.push("Missing ae config on " + p.id);
  } else {
    if (p.ae.ease && !VALID_EASES[p.ae.ease]) {
      presetIssues.push("Unknown ae.ease '" + p.ae.ease + "' on " + p.id);
    }
    if (p.ae.fxEffect && !VALID_FX_EFFECTS[p.ae.fxEffect]) {
      presetIssues.push("Unknown ae.fxEffect '" + p.ae.fxEffect + "' on " + p.id);
    }
    if (p.ae.bgShape && !VALID_BG_SHAPES[p.ae.bgShape]) {
      presetIssues.push("Unknown ae.bgShape '" + p.ae.bgShape + "' on " + p.id);
    }
    if (p.ae.loopMode && !VALID_LOOP_MODES[p.ae.loopMode]) {
      presetIssues.push("Unknown ae.loopMode '" + p.ae.loopMode + "' on " + p.id);
    }
    if (p.ae.props) {
      Object.keys(p.ae.props).forEach(function (k) {
        if (!VALID_PROPS[k]) {
          presetIssues.push("Unknown ae.props." + k + " on " + p.id);
        }
      });
      if (p.ae.props.fillColor && !p.ae.accentColor) {
        presetIssues.push("ae.props.fillColor without ae.accentColor on " + p.id);
      }
    }
  }
});

if (presetIssues.length > 0) {
  presetIssues.forEach(function (msg) { fail("Preset check: " + msg); });
} else {
  pass("All " + presets.length + " presets schema & preview parity");
}

// 4. Version parity across package.json, client/config.js, CSXS/manifest.xml
var pkg = JSON.parse(readRel("package.json"));
var manifest = readRel("CSXS/manifest.xml");
var bundleVerMatch = manifest.match(/ExtensionBundleVersion="([^"]+)"/);
var extVerMatch = manifest.match(/<Extension\s+Id="[^"]+"\s+Version="([^"]+)"/);
var bundleVer = bundleVerMatch ? bundleVerMatch[1] : "";
var extVer = extVerMatch ? extVerMatch[1] : "";

if (pkg.version === config.version && pkg.version === bundleVer && pkg.version === extVer) {
  pass("Version parity (" + pkg.version + ")");
} else {
  fail("Version mismatch: package.json=" + pkg.version + ", config.js=" + config.version + ", manifest=" + bundleVer + "/" + extVer);
}

// 5. Verify all updateFiles exist
var missingFiles = (config.updateFiles || []).filter(function (f) {
  return !fs.existsSync(path.join(ROOT, f));
});
if (missingFiles.length > 0) {
  fail("Missing updateFiles: " + missingFiles.join(", "));
} else {
  pass("All " + (config.updateFiles || []).length + " updateFiles exist");
}

// 6. UI copy hygiene (no em dashes)
var uiFiles = ["client/index.html", "client/app.js", "client/styles.css", "package.json"];
var emDashFiles = uiFiles.filter(function (f) { return readRel(f).indexOf("\u2014") !== -1; });
if (emDashFiles.length > 0) {
  fail("Em dash found in: " + emDashFiles.join(", "));
} else {
  pass("UI copy hygiene (zero em dashes)");
}

console.log("\nSummary: " + (checks - errors.length) + "/" + checks + " checks passed.");
if (errors.length > 0) {
  process.exit(1);
}
