#!/usr/bin/env node
"use strict";

/**
 * Nyx Text Composer - Automated Plugin Validator
 * Run: npm test  (or: node scripts/validate.js)
 *
 * Verifies:
 *  1. Client JS syntax & ExtendScript ES3 compliance (comment/string-stripped + ES5+/ES6+ builtins)
 *  2. Universal AE expressions (no English-only effect param lookups)
 *  3. Deep preset schema, unique IDs/names, valid categories/controls/colors/ranges, host parity
 *  4. 1:1 parity between every preset preview.mode and applyUnitPose switch cases
 *  5. Version consistency across package.json, client/config.js, CSXS/manifest.xml
 *  6. All updateFiles in client/config.js exist on disk and include CSXS/manifest.xml
 *  7. UI copy hygiene (no em dashes, including client/presets.js)
 *  8. Mock-AE execution, Wave Warp direction, counter auto-parse, security/edge cases, preview & stress audits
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

function stripCommentsAndStrings(src) {
  var out = "";
  var i = 0;
  var len = src.length;
  while (i < len) {
    var ch = src[i];
    var next = src[i + 1];
    if (ch === "/" && next === "/") {
      while (i < len && src[i] !== "\n") i++;
      out += "\n";
    } else if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
    } else if (ch === '"' || ch === "'") {
      var q = ch;
      out += q + q;
      i++;
      while (i < len) {
        if (src[i] === "\\") {
          i += 2;
        } else if (src[i] === q) {
          i++;
          break;
        } else {
          if (src[i] === "\n") out += "\n";
          i++;
        }
      }
    } else if (ch === "`") {
      out += ch;
      i++;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

function extractFunction(src, fnName) {
  var re = new RegExp("function\\s+" + fnName + "\\s*\\(");
  var match = re.exec(src);
  if (!match) return null;
  var braceStart = src.indexOf("{", match.index);
  if (braceStart === -1) return null;
  var depth = 0;
  var i = braceStart;
  var len = src.length;
  while (i < len) {
    var ch = src[i];
    var next = src[i + 1];
    if (ch === "/" && next === "/") {
      while (i < len && src[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      var q = ch;
      i++;
      while (i < len) {
        if (src[i] === "\\") i += 2;
        else if (src[i] === q) { i++; break; }
        else i++;
      }
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return src.slice(match.index, i + 1);
    }
    i++;
  }
  return null;
}

function isFiniteNum(v) {
  return typeof v === "number" && isFinite(v);
}

function isRgbaArray(v) {
  return Array.isArray(v) && v.length === 4 && v.every(function (n) {
    return isFiniteNum(n) && n >= 0 && n <= 1;
  });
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
var jsxStripped = stripCommentsAndStrings(jsxCode);
try {
  new vm.Script(jsxCode, { filename: "host/index.jsx" });
  var es3Issues = [];
  if (/\b(let|const|class|async|await|yield)\b/.test(jsxStripped)) {
    es3Issues.push("ES6 keyword (let/const/class/async/await/yield)");
  }
  if (/=>|`/.test(jsxStripped)) {
    es3Issues.push("arrow function or template literal");
  }
  if (/\bfor\s*\(\s*var\s+[A-Za-z_$][\w$]*\s+of\b/.test(jsxStripped)) {
    es3Issues.push("for...of loop");
  }
  if (/function\s*[A-Za-z_$]*\s*\([^)]*=[^)]*\)/.test(jsxStripped)) {
    es3Issues.push("default parameter");
  }
  if (/(\[|\(|,)\s*\.\.\.[A-Za-z_$]/.test(jsxStripped)) {
    es3Issues.push("spread/rest syntax");
  }
  if (/\bvar\s*[\{\[]/.test(jsxStripped)) {
    es3Issues.push("destructuring declaration");
  }
  if (/,\s*[\}\]]/.test(jsxStripped)) {
    es3Issues.push("trailing comma in object/array literal");
  }
  if (/\b(Object\.(keys|values|entries|assign)|Array\.isArray|JSON\.(parse|stringify)|Promise|Symbol|Map|Set)\b/.test(jsxStripped)) {
    es3Issues.push("ES5+/ES6+ global API unsupported in ExtendScript ES3");
  }
  if (/\.(includes|startsWith|endsWith|forEach|map|filter|reduce|find|findIndex|trim|padStart|padEnd|repeat)\s*\(/.test(jsxStripped)) {
    es3Issues.push("ES5+/ES6+ prototype method unsupported in ExtendScript ES3");
  }
  if (es3Issues.length > 0) {
    fail("host/index.jsx ES3 violations: " + es3Issues.join("; "));
  } else {
    pass("host/index.jsx ES3 syntax & runtime API compliance");
  }
} catch (e) {
  fail("host/index.jsx parse error: " + e.message);
}

var englishExprLookupRe = /effect\s*\([^;]*\)\s*\(\s*["'](Slider|Checkbox|Color|Angle|Point|Layer|Popup|Dropdown Menu)["']\s*\)/;
var englishPropNoFallbackRe = /\.property\(\s*["'](Slider|Checkbox|Color|Shadow Color|Opacity|Direction|Distance|Softness|Wave Type|Wave Height|Wave Width|Wave Speed|Border|Edge Sharpness|Fractal Influence|Scale|Evolution|Amount|Size|Offset \(Turbulence\)|Based On)["']\s*\)(?!\s*\|\|)/;
var exprIssues = [];
if (englishExprLookupRe.test(jsxCode)) {
  exprIssues.push('English-only effect(...)(paramName) lookup; use numeric index (1) instead');
}
jsxCode.split(/\r?\n/).forEach(function (line, idx) {
  if (/^\s*\/\//.test(line)) return;
  if (englishPropNoFallbackRe.test(line)) {
    exprIssues.push("line " + (idx + 1) + ": .property(EnglishName) without || fallback: " + line.trim());
  }
});
if (exprIssues.length > 0) {
  fail("host/index.jsx universal expression check: " + exprIssues.join(" | "));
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
var applyUnitPoseSrc = extractFunction(appCode, "applyUnitPose");
var resetCardPreviewSrc = extractFunction(appCode, "resetCardPreview");
var previewCases = {};
if (!applyUnitPoseSrc) {
  fail("Could not extract applyUnitPose() from client/app.js");
} else {
  var caseRegex = /case\s+"([^"]+)"\s*:/g;
  var m;
  while ((m = caseRegex.exec(applyUnitPoseSrc)) !== null) {
    previewCases[m[1]] = true;
  }
}

var VALID_BASED_ON = { chars: 1, words: 1, lines: 1, all: 1 };
var VALID_PREVIEW_UNITS = { chars: 1, words: 1, whole: 1 };
var VALID_EASES = {
  expo: 1, cubic: 1, back: 1, elastic: 1, step: 1, flicker: 1,
  glitch: 1, posterize12: 1, impact: 1, strobe: 1, decode: 1, twitch: 1, linear: 1
};
var VALID_FX_EFFECTS = {
  inkStamp: 1, hologram: 1, crtGlow: 1, hardShadow: 1, vhsTracking: 1,
  vhsBleed: 1, jumpscarePulse: 1, rottingInk: 1, analogHorror: 1, boilingDecay: 1,
  sirenGlow: 1, goldGlow: 1, matrixGlow: 1, rgbPulse: 1, digitalSlice: 1,
  underwater: 1, heatHaze: 1, filmWarmth: 1
};
var VALID_BG_SHAPES = {
  highlighter: 1, box: 1, underline: 1, wipeBlock: 1, brackets: 1, horizon: 1
};
var VALID_LOOP_MODES = {
  wiggle: 1, wave: 1, drift: 1, pulse: 1, hue: 1, vhs: 1,
  neonFlicker: 1, shimmer: 1, ripple: 1, rumble: 1, convulse: 1, fluorescent: 1,
  heartbeat: 1, squashBounce: 1, orbit: 1, figure8: 1, marqueeOpacity: 1,
  spinCycle: 1, tilt3D: 1, cipherLoop: 1, chromaPulse: 1, glitchBurst: 1,
  arcadeBounce: 1, shimmerBlur: 1, gateWeave: 1, dualColor: 1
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
var seenNames = {};
var presetIssues = [];

// Cross-check allowlists against host/index.jsx branches
function collectHostValues(re) {
  var out = {};
  var mm;
  while ((mm = re.exec(jsxCode)) !== null) out[mm[1]] = true;
  return out;
}
var hostEases = collectHostValues(/easeType\s*===\s*"([^"]+)"/g);
var hostFx = collectHostValues(/fxType\s*===\s*"([^"]+)"/g);
var hostBg = collectHostValues(/shapeType\s*===\s*"([^"]+)"/g);
var hostLoops = collectHostValues(/mode\s*===\s*"([^"]+)"/g);

presets.forEach(function (p) {
  if (!p || !p.id) {
    presetIssues.push("Preset missing id");
    return;
  }
  if (!/^[a-z0-9_]+$/.test(p.id)) presetIssues.push("Invalid id format on " + p.id);
  if (seenIds[p.id]) presetIssues.push("Duplicate preset id: " + p.id);
  seenIds[p.id] = true;

  if (!p.name || typeof p.name !== "string") {
    presetIssues.push("Missing name on " + p.id);
  } else {
    if (seenNames[p.name]) presetIssues.push("Duplicate preset name '" + p.name + "' (" + seenNames[p.name] + ", " + p.id + ")");
    seenNames[p.name] = p.id;
  }

  if (!catMap[p.category]) presetIssues.push("Unknown category '" + p.category + "' on " + p.id);
  if (!VALID_BASED_ON[p.defaultBasedOn]) presetIssues.push("Invalid defaultBasedOn '" + p.defaultBasedOn + "' on " + p.id);
  if (!isFiniteNum(p.defaultDuration) || p.defaultDuration <= 0) presetIssues.push("Invalid defaultDuration on " + p.id);
  if (!isFiniteNum(p.defaultStagger) || p.defaultStagger < 0 || p.defaultStagger > 100) presetIssues.push("Invalid defaultStagger on " + p.id);
  if (!isFiniteNum(p.defaultOvershoot) || p.defaultOvershoot < 0 || p.defaultOvershoot > 100) presetIssues.push("Invalid defaultOvershoot on " + p.id);
  if (!p.sampleText || typeof p.sampleText !== "string") presetIssues.push("Missing sampleText on " + p.id);
  if (!Array.isArray(p.tags) || p.tags.some(function (t) { return typeof t !== "string" || !t; })) {
    presetIssues.push("Invalid tags on " + p.id);
  }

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
      presetIssues.push("Preview mode '" + p.preview.mode + "' not handled in applyUnitPose (" + p.id + ")");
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
    if (!!p.isCounter !== !!p.ae.counter) presetIssues.push("isCounter mismatch with ae.counter on " + p.id);
    if (!!p.isTerminal !== !!p.ae.terminal) presetIssues.push("isTerminal mismatch with ae.terminal on " + p.id);

    if (p.ae.ease) {
      if (!VALID_EASES[p.ae.ease]) presetIssues.push("Unknown ae.ease '" + p.ae.ease + "' on " + p.id);
      else if (p.ae.ease !== "linear" && !hostEases[p.ae.ease]) presetIssues.push("ae.ease '" + p.ae.ease + "' missing branch in host/index.jsx (" + p.id + ")");
    }
    if (p.ae.fxEffect) {
      if (!VALID_FX_EFFECTS[p.ae.fxEffect]) presetIssues.push("Unknown ae.fxEffect '" + p.ae.fxEffect + "' on " + p.id);
      else if (!hostFx[p.ae.fxEffect]) presetIssues.push("ae.fxEffect '" + p.ae.fxEffect + "' missing branch in host/index.jsx (" + p.id + ")");
    }
    if (p.ae.bgShape) {
      if (!VALID_BG_SHAPES[p.ae.bgShape]) presetIssues.push("Unknown ae.bgShape '" + p.ae.bgShape + "' on " + p.id);
      else if (!hostBg[p.ae.bgShape]) presetIssues.push("ae.bgShape '" + p.ae.bgShape + "' missing branch in host/index.jsx (" + p.id + ")");
      if (!p.ae.bgColor) presetIssues.push("ae.bgShape without ae.bgColor on " + p.id);
    } else if (p.ae.bgColor) {
      presetIssues.push("ae.bgColor without ae.bgShape on " + p.id);
    }
    if (p.ae.loopMode) {
      if (!VALID_LOOP_MODES[p.ae.loopMode]) presetIssues.push("Unknown ae.loopMode '" + p.ae.loopMode + "' on " + p.id);
      else if (!hostLoops[p.ae.loopMode]) presetIssues.push("ae.loopMode '" + p.ae.loopMode + "' missing branch in host/index.jsx (" + p.id + ")");
      if (p.ae.loopMode === "dualColor" && (!p.ae.accentColor || !p.ae.accentColor2)) {
        presetIssues.push("dualColor loop missing accentColor/accentColor2 on " + p.id);
      }
    }

    if (p.ae.accentColor && !isRgbaArray(p.ae.accentColor)) presetIssues.push("Invalid ae.accentColor RGBA on " + p.id);
    if (p.ae.accentColor2 && !isRgbaArray(p.ae.accentColor2)) presetIssues.push("Invalid ae.accentColor2 RGBA on " + p.id);
    if (p.ae.bgColor && !isRgbaArray(p.ae.bgColor)) presetIssues.push("Invalid ae.bgColor RGBA on " + p.id);

    if (p.ae.controls !== undefined) {
      if (!Array.isArray(p.ae.controls)) {
        presetIssues.push("ae.controls must be an array on " + p.id);
      } else {
        var ctrlSeen = {};
        p.ae.controls.forEach(function (ctrl) {
          if (!ctrl || typeof ctrl.name !== "string" || !ctrl.name.trim()) {
            presetIssues.push("Invalid ae.controls entry name on " + p.id);
            return;
          }
          if (!isFiniteNum(ctrl.value)) presetIssues.push("Non-finite control value '" + ctrl.name + "' on " + p.id);
          if (ctrlSeen[ctrl.name]) presetIssues.push("Duplicate control name '" + ctrl.name + "' on " + p.id);
          ctrlSeen[ctrl.name] = true;
          if (jsxCode.indexOf(ctrl.name) === -1) presetIssues.push("Control '" + ctrl.name + "' not referenced in host/index.jsx (" + p.id + ")");
        });
      }
    }

    if (p.ae.props) {
      var pr = p.ae.props;
      Object.keys(pr).forEach(function (k) {
        if (!VALID_PROPS[k]) {
          presetIssues.push("Unknown ae.props." + k + " on " + p.id);
          return;
        }
        var val = pr[k];
        if (k === "position" || k === "scale" || k === "blur") {
          if (!Array.isArray(val) || val.length !== 2 || !val.every(isFiniteNum)) {
            presetIssues.push("Invalid ae.props." + k + " (expected [num,num]) on " + p.id);
          } else if ((k === "scale" || k === "blur") && (val[0] < 0 || val[1] < 0)) {
            presetIssues.push("Negative ae.props." + k + " on " + p.id);
          }
        } else if (k === "position3D") {
          if (!Array.isArray(val) || val.length !== 3 || !val.every(isFiniteNum)) {
            presetIssues.push("Invalid ae.props.position3D (expected [num,num,num]) on " + p.id);
          }
        } else if (k === "fillColor" || k === "strokeColor") {
          if (!isRgbaArray(val)) presetIssues.push("Invalid ae.props." + k + " RGBA on " + p.id);
        } else {
          if (!isFiniteNum(val)) presetIssues.push("Invalid numeric ae.props." + k + " on " + p.id);
          if ((k === "opacity" || k === "fillOpacity") && (val < 0 || val > 100)) {
            presetIssues.push("Out-of-range ae.props." + k + " (0..100) on " + p.id);
          }
        }
      });
      if (pr.fillColor && !p.ae.accentColor) {
        presetIssues.push("ae.props.fillColor without ae.accentColor on " + p.id);
      }
      if (p.ae.mask && !pr.position) {
        presetIssues.push("ae.mask=true without ae.props.position on " + p.id);
      }
      if (p.ae.perChar3D && !(pr.rotationX || pr.rotationY || pr.position3D)) {
        presetIssues.push("ae.perChar3D=true without 3D prop on " + p.id);
      }
    } else if (p.ae.mask) {
      presetIssues.push("ae.mask=true without ae.props on " + p.id);
    }
  }
});

if (presetIssues.length > 0) {
  presetIssues.forEach(function (msg) { fail("Preset check: " + msg); });
} else {
  pass("All " + presets.length + " presets deep schema, host parity & preview parity");
}

// 4. Version parity across package.json, client/config.js, CSXS/manifest.xml (attribute-order independent)
var pkg = JSON.parse(readRel("package.json"));
var manifest = readRel("CSXS/manifest.xml");
var bundleVerMatch = manifest.match(/ExtensionBundleVersion="([^"]+)"/);
var extTagMatch = manifest.match(/<Extension\b[^>]*>/);
var extVerMatch = extTagMatch ? extTagMatch[0].match(/\bVersion="([^"]+)"/) : null;
var bundleVer = bundleVerMatch ? bundleVerMatch[1] : "";
var extVer = extVerMatch ? extVerMatch[1] : "";

if (pkg.version === config.version && pkg.version === bundleVer && pkg.version === extVer) {
  pass("Version parity (" + pkg.version + ")");
} else {
  fail("Version mismatch: package.json=" + pkg.version + ", config.js=" + config.version + ", manifest=" + bundleVer + "/" + extVer);
}

// 5. Verify all updateFiles exist and include CSXS/manifest.xml
var updateFiles = config.updateFiles || [];
var missingFiles = updateFiles.filter(function (f) {
  return !fs.existsSync(path.join(ROOT, f));
});
if (missingFiles.length > 0) {
  fail("Missing updateFiles: " + missingFiles.join(", "));
} else if (updateFiles.indexOf("CSXS/manifest.xml") === -1) {
  fail("client/config.js updateFiles must include CSXS/manifest.xml");
} else {
  pass("All " + updateFiles.length + " updateFiles exist and include CSXS/manifest.xml");
}

// 6. UI copy hygiene (no em dashes, including presets.js names)
var uiFiles = ["client/index.html", "client/app.js", "client/styles.css", "client/presets.js", "package.json"];
var emDashFiles = uiFiles.filter(function (f) { return readRel(f).indexOf("\u2014") !== -1; });
if (emDashFiles.length > 0) {
  fail("Em dash found in: " + emDashFiles.join(", "));
} else {
  pass("UI copy hygiene (zero em dashes)");
}

// 7. Deep Mock-AE Execution + Generated Expression Runtime Audit
var EFFECT_DEFS = {
  "ADBE Slider Control": [
    { name: "Slider", match: "ADBE Slider Control-0001", val: 0 }
  ],
  "ADBE Checkbox Control": [
    { name: "Checkbox", match: "ADBE Checkbox Control-0001", val: 0 }
  ],
  "ADBE Color Control": [
    { name: "Color", match: "ADBE Color Control-0001", val: [1, 1, 1, 1] }
  ],
  "ADBE Roughen Edges": [
    { name: "Edge Type", match: "ADBE Roughen Edges-0001", val: 1 },
    { name: "Border", match: "ADBE Roughen Edges-0002", val: 8 },
    { name: "Edge Sharpness", match: "ADBE Roughen Edges-0003", val: 1 },
    { name: "Fractal Influence", match: "ADBE Roughen Edges-0004", val: 1 },
    { name: "Scale", match: "ADBE Roughen Edges-0005", val: 100 },
    { name: "Stretch Width or Height", match: "ADBE Roughen Edges-0006", val: 0 },
    { name: "Offset (Turbulence)", match: "ADBE Roughen Edges-0007", val: [0, 0] },
    { name: "Complexity", match: "ADBE Roughen Edges-0008", val: 2 },
    { name: "Evolution", match: "ADBE Roughen Edges-0009", val: 0 }
  ],
  "ADBE Venetian Blinds": [
    { name: "Transition Completion", match: "ADBE Venetian Blinds-0001", val: 0 },
    { name: "Direction", match: "ADBE Venetian Blinds-0002", val: 0 },
    { name: "Width", match: "ADBE Venetian Blinds-0003", val: 20 },
    { name: "Feather", match: "ADBE Venetian Blinds-0004", val: 0 }
  ],
  "ADBE Glo2": [
    { name: "Glow Based On", match: "ADBE Glo2-0001", val: 1 },
    { name: "Glow Threshold", match: "ADBE Glo2-0002", val: 60 },
    { name: "Glow Radius", match: "ADBE Glo2-0003", val: 10 },
    { name: "Glow Intensity", match: "ADBE Glo2-0004", val: 1 }
  ],
  "ADBE Drop Shadow": [
    { name: "Shadow Color", match: "ADBE Drop Shadow-0001", val: [0, 0, 0, 1] },
    { name: "Opacity", match: "ADBE Drop Shadow-0002", val: 127.5 },
    { name: "Direction", match: "ADBE Drop Shadow-0003", val: 135 },
    { name: "Distance", match: "ADBE Drop Shadow-0004", val: 5 },
    { name: "Softness", match: "ADBE Drop Shadow-0005", val: 0 }
  ],
  "ADBE Wave Warp": [
    { name: "Wave Type", match: "ADBE Wave Warp-0001", val: 1 },
    { name: "Wave Height", match: "ADBE Wave Warp-0002", val: 10 },
    { name: "Wave Width", match: "ADBE Wave Warp-0003", val: 40 },
    { name: "Direction", match: "ADBE Wave Warp-0004", val: 90 },
    { name: "Wave Speed", match: "ADBE Wave Warp-0005", val: 1 }
  ],
  "ADBE Turbulent Displace": [
    { name: "Displacement", match: "ADBE Turbulent Displace-0001", val: 1 },
    { name: "Amount", match: "ADBE Turbulent Displace-0002", val: 50 },
    { name: "Size", match: "ADBE Turbulent Displace-0003", val: 100 },
    { name: "Offset (Turbulence)", match: "ADBE Turbulent Displace-0004", val: [0, 0] },
    { name: "Complexity", match: "ADBE Turbulent Displace-0005", val: 1 },
    { name: "Evolution", match: "ADBE Turbulent Displace-0006", val: 0 }
  ]
};

function makeMockProp(name, matchName, initialVal) {
  var children = [];
  var prop = {
    name: name,
    matchName: matchName || name,
    value: initialVal,
    expression: "",
    numKeys: 0,
    _keys: [],
    setValue: function (v) { this.value = v; },
    valueAtTime: function () { return this.value; },
    setValueAtTime: function (t, v) {
      this._keys.push({ time: t, value: v });
      this.numKeys = this._keys.length;
    },
    keyTime: function (i) { return this._keys[i - 1] ? this._keys[i - 1].time : null; },
    keyValue: function (i) { return this._keys[i - 1] ? this._keys[i - 1].value : null; },
    removeKey: function (i) { this._keys.splice(i - 1, 1); this.numKeys = this._keys.length; },
    get numProperties() { return children.length; },
    canAddProperty: function () { return true; },
    property: function (key) {
      if (typeof key === "number") return children[key - 1] || null;
      for (var i = 0; i < children.length; i++) {
        if (children[i].name === key || children[i].matchName === key) return children[i];
      }
      return null;
    },
    addProperty: function (childMatch) {
      var child = makeMockProp(childMatch, childMatch, 0);
      if (childMatch === "ADBE Text Animator") {
        var propsGrp = makeMockProp("Properties", "ADBE Text Animator Properties", null);
        var selsGrp = makeMockProp("Selectors", "ADBE Text Selectors", null);
        child._addChild(propsGrp);
        child._addChild(selsGrp);
        propsGrp.addProperty = function (pm) {
          var def = pm === "ADBE Text Position 3D" ? [0, 0, 0] : (pm === "ADBE Text Scale 3D" ? [100, 100, 100] : (pm === "ADBE Text Blur" ? [0, 0] : (pm.indexOf("Color") !== -1 ? [1, 1, 1, 1] : 0)));
          var p = makeMockProp(pm, pm, def);
          propsGrp._addChild(p);
          return p;
        };
        selsGrp.addProperty = function (sm) {
          var s = makeMockProp(sm, sm, null);
          s._addChild(makeMockProp("Amount", "ADBE Text Expressible Amount", 0));
          s._addChild(makeMockProp("Offset", "ADBE Text Expressible Offset", 0));
          s._addChild(makeMockProp("Ease", "ADBE Text Expressible Ease", 0));
          s._addChild(makeMockProp("Based On", "ADBE Text Range Type2", 1));
          selsGrp._addChild(s);
          return s;
        };
      } else if (EFFECT_DEFS[childMatch]) {
        EFFECT_DEFS[childMatch].forEach(function (d) {
          child._addChild(makeMockProp(d.name, d.match, d.val));
        });
      } else if (childMatch === "ADBE Mask Atom") {
        child.maskMode = 1;
        child._addChild(makeMockProp("Mask Shape", "ADBE Mask Shape", null));
      } else if (childMatch === "ADBE Vector Group") {
        var vc = makeMockProp("Contents", "ADBE Vectors Group", null);
        var vt = makeMockProp("Transform", "ADBE Vector Transform Group", null);
        vt._addChild(makeMockProp("Position", "ADBE Vector Position", [0, 0]));
        vt._addChild(makeMockProp("Scale", "ADBE Vector Scale", [100, 100]));
        vc.addProperty = function (vm) {
          var v = makeMockProp(vm, vm, null);
          if (vm === "ADBE Vector Shape - Rect") {
            v._addChild(makeMockProp("Size", "ADBE Vector Rect Size", [100, 100]));
            v._addChild(makeMockProp("Position", "ADBE Vector Rect Position", [0, 0]));
            v._addChild(makeMockProp("Roundness", "ADBE Vector Rect Roundness", 0));
          } else if (vm === "ADBE Vector Graphic - Fill") {
            v._addChild(makeMockProp("Color", "ADBE Vector Fill Color", [1, 1, 1, 1]));
          } else if (vm === "ADBE Vector Graphic - Stroke") {
            v._addChild(makeMockProp("Color", "ADBE Vector Stroke Color", [1, 1, 1, 1]));
            v._addChild(makeMockProp("Width", "ADBE Vector Stroke Width", 2));
            v._addChild(makeMockProp("Opacity", "ADBE Vector Stroke Opacity", 100));
          } else if (vm === "ADBE Vector Shape - Group") {
            v._addChild(makeMockProp("Path", "ADBE Vector Shape", null));
          }
          vc._addChild(v);
          return v;
        };
        child._addChild(vc);
        child._addChild(vt);
      }
      children.push(child);
      return child;
    },
    _addChild: function (c) { children.push(c); },
    _children: children,
    remove: function () {
      if (this._parent) {
        var idx = this._parent._children.indexOf(this);
        if (idx !== -1) this._parent._children.splice(idx, 1);
      }
    }
  };
  var origAdd = prop._addChild;
  prop._addChild = function (c) { c._parent = prop; origAdd(c); };
  var origAddProp = prop.addProperty;
  prop.addProperty = function (cm) {
    var c = origAddProp.call(prop, cm);
    c._parent = prop;
    return c;
  };
  return prop;
}

function collectExpressions(prop, pathPrefix, out) {
  if (!prop) return;
  if (prop.expression) {
    out.push({ path: pathPrefix + "/" + prop.name, matchName: prop.matchName, expr: prop.expression, initialVal: prop.value });
  }
  if (prop._children) {
    prop._children.forEach(function (c) {
      collectExpressions(c, pathPrefix + "/" + prop.name, out);
    });
  }
}

function checkExprValue(val, label, outErrors) {
  if (val === undefined || val === null) {
    outErrors.push("Undefined/null result on " + label);
    return;
  }
  if (typeof val === "number" && !isFinite(val)) {
    outErrors.push("Non-finite number (" + val + ") on " + label);
    return;
  }
  if (Array.isArray(val)) {
    for (var ai = 0; ai < val.length; ai++) {
      if (typeof val[ai] === "number" && !isFinite(val[ai])) {
        outErrors.push("Non-finite array element (" + val[ai] + ") on " + label);
      }
    }
  }
}

function createMockAE() {
  function TextLayer() {}
  function CompItem() {}
  function MarkerValue(comment) { this.comment = comment; }

  function makeLayer(name, isText) {
    var root = makeMockProp("Root", "Root", null);
    var textProps = makeMockProp("Text", "ADBE Text Properties", null);
    textProps._addChild(makeMockProp("Source Text", "ADBE Text Document", { text: "$10,000" }));
    textProps._addChild(makeMockProp("Animators", "ADBE Text Animators", null));
    var more = makeMockProp("More Options", "ADBE Text More Options", null);
    more._addChild(makeMockProp("Anchor Point Grouping", "ADBE Text Anchor Point Option", 1));
    more._addChild(makeMockProp("Anchor Point Align", "ADBE Text Anchor Point Align", [0, 0]));
    textProps._addChild(more);
    var tr = makeMockProp("Transform", "ADBE Transform Group", null);
    ["ADBE Anchor Point", "ADBE Position", "ADBE Scale", "ADBE Orientation", "ADBE Rotate X", "ADBE Rotate Y", "ADBE Rotate Z"].forEach(function (m) {
      tr._addChild(makeMockProp(m, m, m.indexOf("Scale") !== -1 ? [100, 100] : (m.indexOf("Rotate") !== -1 ? 0 : [0, 0])));
    });
    root._addChild(textProps);
    root._addChild(makeMockProp("Effects", "ADBE Effect Parade", null));
    root._addChild(makeMockProp("Masks", "ADBE Mask Parade", null));
    root._addChild(makeMockProp("Marker", "ADBE Marker", null));
    root._addChild(makeMockProp("Contents", "ADBE Root Vectors Group", null));
    root._addChild(tr);

    var layer = isText ? Object.create(TextLayer.prototype) : {};
    layer.name = name;
    layer.inPoint = 0;
    layer.outPoint = 5;
    layer.locked = false;
    layer.selected = true;
    layer.threeDLayer = false;
    layer.parent = null;
    layer._root = root;
    layer.property = function (k) { return root.property(k); };
    layer.moveBefore = function () {};
    layer.moveAfter = function () {};
    layer.remove = function () {
      var idx = comp._layers.indexOf(layer);
      if (idx !== -1) comp._layers.splice(idx, 1);
    };
    return layer;
  }

  var comp = Object.create(CompItem.prototype);
  comp.time = 0;
  comp._layers = [];
  Object.defineProperty(comp, "numLayers", { get: function () { return comp._layers.length; } });
  comp.layer = function (i) { return comp._layers[i - 1]; };
  Object.defineProperty(comp, "selectedLayers", {
    get: function () { return comp._layers.filter(function (l) { return l.selected; }); }
  });
  comp.layers = {
    addShape: function () {
      var s = makeLayer("Shape", false);
      comp._layers.push(s);
      return s;
    }
  };

  var ctx = {
    TextLayer: TextLayer,
    CompItem: CompItem,
    MarkerValue: MarkerValue,
    MaskMode: { ADD: 1 },
    app: {
      project: { activeItem: comp },
      beginUndoGroup: function () {},
      endUndoGroup: function () {},
      findMenuCommandId: function () { return 0; },
      executeCommand: function () {}
    },
    _comp: comp,
    _makeLayer: makeLayer
  };
  vm.runInNewContext(jsxCode, ctx);
  return ctx;
}

function evalAeExpr(exprStr, layer, t, textIndex, textTotal, initialVal) {
  var effectsProp = layer.property("ADBE Effect Parade");
  var markerProp = layer.property("ADBE Marker");
  var exprCtx = {
    time: t,
    inPoint: layer.inPoint,
    outPoint: layer.outPoint,
    textIndex: textIndex,
    textTotal: textTotal,
    value: initialVal !== undefined ? initialVal : 0,
    Math: Math,
    String: String,
    clamp: function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); },
    posterizeTime: function () {},
    createPath: function (pts, it, ot, closed) { return { pts: pts, closed: closed }; },
    sourceRectAtTime: function () { return { left: -120, top: -40, width: 240, height: 60 }; },
    effect: function (efName) {
      var ef = effectsProp.property(efName);
      if (!ef) throw new Error("Missing effect: " + efName);
      return function (paramIdx) {
        var p = ef.property(paramIdx);
        if (!p) throw new Error("Missing param " + paramIdx + " on " + efName);
        return p.value;
      };
    },
    marker: {
      key: function (comment) {
        for (var i = 0; i < markerProp._keys.length; i++) {
          if (markerProp._keys[i].value.comment === comment) {
            return { time: markerProp._keys[i].time, comment: comment };
          }
        }
        throw new Error("Missing marker: " + comment);
      }
    },
    thisLayer: {
      hasParent: !!layer.parent,
      parent: layer.parent ? {
        inPoint: layer.parent.inPoint,
        outPoint: layer.parent.outPoint,
        sourceRectAtTime: function () { return { left: -120, top: -40, width: 240, height: 60 }; },
        effect: function (efName) {
          var ef = layer.parent.property("ADBE Effect Parade").property(efName);
          if (!ef) throw new Error("Missing parent effect: " + efName);
          return function (paramIdx) { return ef.property(paramIdx).value; };
        },
        marker: {
          key: function (comment) {
            var mp = layer.parent.property("ADBE Marker");
            for (var i = 0; i < mp._keys.length; i++) {
              if (mp._keys[i].value.comment === comment) return { time: mp._keys[i].time };
            }
            throw new Error("Missing parent marker: " + comment);
          }
        }
      } : null
    }
  };
  return vm.runInNewContext(exprStr, exprCtx);
}

var mockAe = createMockAE();
var exprErrors = [];
var testedApplyCalls = 0;
var testedExprEvals = 0;
var sampleTimes = [0, 0.05, 0.12, 0.25, 0.4, 0.65, 1.0, 1.45, 2.1, 3.3, 4.9];

var testLayer = mockAe._makeLayer("Test Text", true);
mockAe._comp._layers.push(testLayer);

presets.forEach(function (p) {
  var dirs = p.isLoop ? ["fx"] : (p.isCounter ? ["counter"] : (p.isTerminal ? ["terminal"] : ["in", "out", "both"]));
  dirs.forEach(function (dir) {
    var payload = {
      id: p.id,
      name: p.name,
      direction: dir,
      duration: p.defaultDuration,
      stagger: p.defaultStagger,
      overshoot: p.defaultOvershoot || 0,
      basedOn: p.defaultBasedOn,
      reverse: false,
      ae: p.ae
    };
    var rawResp = mockAe.TextComposer_applyPreset(JSON.stringify(payload));
    var resp;
    try { resp = JSON.parse(rawResp); } catch (e) {
      exprErrors.push("Bad JSON response on " + p.id + " (" + dir + "): " + rawResp);
      return;
    }
    if (!resp.ok) {
      exprErrors.push("Apply failed on " + p.id + " (" + dir + "): " + resp.message);
      return;
    }
    testedApplyCalls++;

    var exprs = [];
    collectExpressions(testLayer._root, testLayer.name, exprs);
    var bgLayers = mockAe._comp._layers.filter(function (l) { return l.parent === testLayer; });
    bgLayers.forEach(function (l) { collectExpressions(l._root, l.name, exprs); });

    var loopVaries = {};
    exprs.forEach(function (ex) {
      if (/\b(let|const)\b|=>|`/.test(ex.expr)) {
        exprErrors.push("ES6 in expression on " + p.id + " " + ex.path);
      }
      var seenVals = {};
      var evalLayer = ex.path.indexOf("[TC BG]") === 0 && bgLayers.length > 0 ? bgLayers[0] : testLayer;
      sampleTimes.forEach(function (t) {
        [1, 3, 5].forEach(function (ti) {
          try {
            var val = evalAeExpr(ex.expr, evalLayer, t, ti, 5, ex.initialVal);
            testedExprEvals++;
            checkExprValue(val, p.id + " (" + dir + ") " + ex.path + " at t=" + t + " i=" + ti, exprErrors);
            seenVals[JSON.stringify(val)] = true;
          } catch (e) {
            exprErrors.push("Expr runtime error on " + p.id + " (" + dir + ") " + ex.path + " at t=" + t + ": " + e.message);
          }
        });
      });
      if (p.isLoop && ex.matchName === "ADBE Text Expressible Amount") {
        loopVaries[ex.path] = Object.keys(seenVals).length > 1;
      }
    });

    if (p.isLoop) {
      var varyKeys = Object.keys(loopVaries);
      if (varyKeys.length === 0) {
        exprErrors.push("Loop preset has zero Expression Selectors: " + p.id);
      } else {
        varyKeys.forEach(function (k) {
          if (!loopVaries[k]) {
            exprErrors.push("Loop selector stuck constant across time on " + p.id + " (" + k + ")");
          }
        });
      }
      exprs.forEach(function (ex) {
        if (ex.matchName === "ADBE Text Expressible Amount") {
          try {
            var v1 = evalAeExpr(ex.expr, testLayer, 0.75, 1, 1, ex.initialVal);
            checkExprValue(v1, "textTotal=1 on " + p.id + " " + ex.path, exprErrors);
          } catch (e) {
            exprErrors.push("textTotal=1 threw on " + p.id + ": " + e.message);
          }
        }
      });
    }

    // Clear after every preset (including non-loop) and verify zero leftovers including BG shape layers
    var clearResp = JSON.parse(mockAe.TextComposer_clearSelected());
    if (!clearResp.ok) exprErrors.push("Clear failed after " + p.id + " (" + dir + "): " + clearResp.message);
    if (testLayer.property("ADBE Text Properties").property("ADBE Text Animators").numProperties !== 0) {
      exprErrors.push("Leftover animator after Clear on " + p.id + " (" + dir + ")");
    }
    if (testLayer.property("ADBE Effect Parade").numProperties !== 0) {
      exprErrors.push("Leftover effect after Clear on " + p.id + " (" + dir + ")");
    }
    var leftoverBg = mockAe._comp._layers.filter(function (l) { return l.parent === testLayer && l.name.indexOf("[TC BG]") === 0; });
    if (leftoverBg.length > 0) {
      exprErrors.push("Leftover [TC BG] shape layer after Clear on " + p.id + " (" + dir + ")");
    }
  });
});

// Locked-layer guard
testLayer.locked = true;
var lockedResp = JSON.parse(mockAe.TextComposer_applyPreset(JSON.stringify({ id: "loop_orbit_float", name: "Orbit", direction: "fx", basedOn: "chars", ae: { loopMode: "orbit" } })));
if (lockedResp.ok) exprErrors.push("Locked layer should have been rejected");
testLayer.locked = false;

if (exprErrors.length > 0) {
  exprErrors.slice(0, 20).forEach(function (msg) { fail("AE Mock Audit: " + msg); });
} else {
  pass("AE Mock Audit: " + testedApplyCalls + " applies & " + testedExprEvals + " expression evals passed with zero leftovers");
}

// 8. Verify every loop preview mode executes cleanly and animates in client/app.js
var previewErrors = [];
var loopPresets = presets.filter(function (p) { return !!p.isLoop; });
if (!applyUnitPoseSrc || !resetCardPreviewSrc) {
  fail("Could not extract applyUnitPose/resetCardPreview from client/app.js");
} else {
  var previewSandbox = {
    Math: Math,
    SCRAMBLE_CHARS: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*",
    DEFAULT_COUNTER: { start: 0, end: 10000, decimals: 0, separator: "comma", prefix: "$", suffix: "" },
    state: { counter: { useCustom: false, start: 0, end: 10000, decimals: 0, separator: "comma", prefix: "$", suffix: "" } },
    formatCounterValue: function (v, d, s, pre, suf) { return (pre || "") + Number(v).toFixed(d || 0) + (suf || ""); },
    isLightTheme: function () { return false; },
    clamp01: function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  };
  vm.runInNewContext(applyUnitPoseSrc + "\n" + resetCardPreviewSrc, previewSandbox);

  loopPresets.forEach(function (p) {
    var states = {};
    var units = [];
    for (var ui = 0; ui < 5; ui++) {
      units.push({ style: { opacity: "", transform: "", transformOrigin: "", filter: "", letterSpacing: "", color: "", textShadow: "", background: "", padding: "" }, dataset: { char: (p.sampleText || "TEST").charAt(ui) || "A" }, textContent: "" });
    }
    var fakeCard = { querySelectorAll: function () { return units; } };

    [0, 120, 280, 460, 750, 1100, 1650, 2300, 3100].forEach(function (ms) {
      units.forEach(function (u, idx) {
        try {
          previewSandbox.applyUnitPose(u, p, 1, u.dataset.char, idx, units.length, ms);
          var sig = u.style.opacity + "|" + u.style.transform + "|" + u.style.filter + "|" + u.style.letterSpacing + "|" + u.style.color + "|" + u.style.textShadow + "|" + u.textContent;
          if (/NaN|Infinity|undefined/.test(sig)) {
            previewErrors.push("Preview NaN/Infinity/undefined on " + p.id + " at ms=" + ms + ": " + sig);
          }
          states[sig] = true;
        } catch (e) {
          previewErrors.push("Preview threw on " + p.id + " at ms=" + ms + ": " + e.message);
        }
      });
    });

    if (Object.keys(states).length < 2) {
      previewErrors.push("Loop preview appears static (no visual change over time): " + p.id);
    }

    previewSandbox.resetCardPreview(fakeCard, p);
    units.forEach(function (u) {
      if (u.style.transformOrigin !== "" || u.style.transform !== "" || u.style.color !== "" || u.style.textShadow !== "") {
        previewErrors.push("resetCardPreview left dirty style on " + p.id);
      }
    });
  });

  if (previewErrors.length > 0) {
    previewErrors.slice(0, 20).forEach(function (msg) { fail("Preview Audit: " + msg); });
  } else {
    pass("Preview Audit: all " + loopPresets.length + " Loops & FX animate smoothly and reset cleanly");
  }
}

// 9. Duty-Cycle, Non-Zero inPoint, Speed=0, Intensity=0/200, and IN/OUT Stacking Audit
var stressErrors = [];
var stressLayer = mockAe._makeLayer("Stress Text", true);
stressLayer.inPoint = 2.5;
stressLayer.outPoint = 7.5;
mockAe._comp._layers.forEach(function (l) { l.selected = false; });
mockAe._comp._layers.push(stressLayer);

var baseTrans = presets.find(function (p) { return p.id === "overshoot_up"; });
var baseApply = JSON.parse(mockAe.TextComposer_applyPreset(JSON.stringify({
  id: baseTrans.id, name: baseTrans.name, direction: "both",
  duration: baseTrans.defaultDuration, stagger: baseTrans.defaultStagger,
  overshoot: baseTrans.defaultOvershoot, basedOn: baseTrans.defaultBasedOn, reverse: false, ae: baseTrans.ae
})));
if (!baseApply.ok) stressErrors.push("Failed to apply base IN/OUT transition");

var fps30Times = [];
for (var fi = 0; fi < 150; fi++) {
  fps30Times.push(2.5 + fi / 30);
}

loopPresets.forEach(function (p) {
  var r = JSON.parse(mockAe.TextComposer_applyPreset(JSON.stringify({
    id: p.id, name: p.name, direction: "fx",
    duration: p.defaultDuration, stagger: p.defaultStagger,
    overshoot: 0, basedOn: p.defaultBasedOn, reverse: false, ae: p.ae
  })));
  if (!r.ok) {
    stressErrors.push("Stack apply failed on " + p.id + ": " + r.message);
    return;
  }

  var anims = stressLayer.property("ADBE Text Properties").property("ADBE Text Animators");
  var hasIn = false, hasOut = false, fxCount = 0;
  for (var ai = 1; ai <= anims.numProperties; ai++) {
    var an = anims.property(ai).name;
    if (an.indexOf("[TC IN]") === 0) hasIn = true;
    if (an.indexOf("[TC OUT]") === 0) hasOut = true;
    if (an.indexOf("[TC FX]") === 0) fxCount++;
  }
  if (!hasIn || !hasOut) stressErrors.push("Loop swap clobbered [TC IN]/[TC OUT] on " + p.id);
  if (fxCount === 0) stressErrors.push("No [TC FX] animator created on " + p.id);

  var fxExprs = [];
  collectExpressions(stressLayer._root, stressLayer.name, fxExprs);
  fxExprs.forEach(function (ex) {
    if (ex.path.indexOf("[TC FX]") === -1 || ex.matchName !== "ADBE Text Expressible Amount") return;
    var minV = Infinity, maxV = -Infinity;
    var nonZero = 0;
    fps30Times.forEach(function (t) {
      var v = evalAeExpr(ex.expr, stressLayer, t, 2, 6, ex.initialVal);
      checkExprValue(v, p.id + " " + ex.path, stressErrors);
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
      if (Math.abs(v) > 1e-3) nonZero++;
    });
    if (maxV - minV < 1e-2) {
      stressErrors.push("Near-static loop over 5s@30fps on " + p.id + " (" + ex.path + "): min=" + minV + " max=" + maxV);
    }
    if (nonZero === 0) {
      stressErrors.push("Always-zero loop over 5s@30fps on " + p.id + " (" + ex.path + ")");
    }
  });

  var spdEf = stressLayer.property("ADBE Effect Parade").property("[TC FX] Speed");
  var intEf = stressLayer.property("ADBE Effect Parade").property("[TC FX] Intensity (%)");
  if (spdEf && intEf) {
    var origSpd = spdEf.property(1).value;
    var origInt = intEf.property(1).value;
    spdEf.property(1).setValue(0);
    intEf.property(1).setValue(0);
    fxExprs.forEach(function (ex) {
      if (ex.path.indexOf("[TC FX]") === -1) return;
      try {
        var v0 = evalAeExpr(ex.expr, stressLayer, 3.5, 2, 6, ex.initialVal);
        checkExprValue(v0, "Speed=0,Int=0 on " + p.id + " " + ex.path, stressErrors);
      } catch (e) {
        stressErrors.push("Threw at Speed=0,Int=0 on " + p.id + " " + ex.path + ": " + e.message);
      }
    });
    spdEf.property(1).setValue(origSpd);
    intEf.property(1).setValue(200);
    fxExprs.forEach(function (ex) {
      if (ex.path.indexOf("[TC FX]") === -1) return;
      try {
        var v2 = evalAeExpr(ex.expr, stressLayer, 3.5, 2, 6, ex.initialVal);
        checkExprValue(v2, "Int=200 on " + p.id + " " + ex.path, stressErrors);
      } catch (e) {
        stressErrors.push("Threw at Int=200 on " + p.id + " " + ex.path + ": " + e.message);
      }
    });
    intEf.property(1).setValue(origInt);
  }
});

var noEfxLoop = loopPresets.find(function (p) { return !p.ae.fxEffect; });
if (noEfxLoop) {
  mockAe.TextComposer_applyPreset(JSON.stringify({
    id: noEfxLoop.id, name: noEfxLoop.name, direction: "fx",
    duration: 1, stagger: 0, overshoot: 0, basedOn: noEfxLoop.defaultBasedOn, reverse: false, ae: noEfxLoop.ae
  }));
  var efParade = stressLayer.property("ADBE Effect Parade");
  for (var ei = 1; ei <= efParade.numProperties; ei++) {
    if (efParade.property(ei).name.indexOf("[TC FX EFX]") === 0) {
      stressErrors.push("Leftover [TC FX EFX] after swapping to " + noEfxLoop.id);
    }
  }
}

var respAll = JSON.parse(mockAe.TextComposer_clearSelected());
if (!respAll.ok) stressErrors.push("Stress clear failed");
if (stressLayer.property("ADBE Text Properties").property("ADBE Text Animators").numProperties !== 0) {
  stressErrors.push("Leftover animators after stress clear");
}
if (stressLayer.property("ADBE Effect Parade").numProperties !== 0) {
  stressErrors.push("Leftover effects after stress clear");
}
if (stressLayer.property("ADBE Marker").numKeys !== 0) {
  stressErrors.push("Leftover markers after stress clear");
}

if (stressErrors.length > 0) {
  stressErrors.slice(0, 20).forEach(function (msg) { fail("Stress Audit: " + msg); });
} else {
  pass("Stress Audit: " + loopPresets.length + " loop swaps, 150-frame@30fps duty cycles, IN/OUT stacking, non-zero inPoint, Speed=0 & Int=0/200 passed");
}

// 10. Security, Control-Char Escaping, Edge Cases, Wave Warp Direction & Counter Auto-Parse
var edgeErrors = [];
var edgeAe = createMockAE();
var edgeLayer = edgeAe._makeLayer("Edge Text", true);
edgeAe._comp._layers.push(edgeLayer);

// 10a. TextComposer_readSelectedText with \x03 soft break & \f
edgeLayer.property("ADBE Text Properties").property("ADBE Text Document").setValue({ text: "hello\x03world\fline" });
var rawRead = edgeAe.TextComposer_readSelectedText();
try {
  var parsedRead = JSON.parse(rawRead);
  if (!parsedRead.ok || parsedRead.message !== "hello\x03world\fline") {
    edgeErrors.push("readSelectedText mismatch for control chars: " + JSON.stringify(parsedRead));
  }
} catch (e) {
  edgeErrors.push("readSelectedText returned invalid JSON for \\x03/\\f: " + e.message);
}

// 10b. tc_parseJSON rejects code injection & null
[
  "(function(){ return { name: 'pwn', direction: 'in', ae: {} }; })()",
  "1 + 1",
  "null",
  '{"name":"bad"} trailing'
].forEach(function (badPayload) {
  try {
    var r = JSON.parse(edgeAe.TextComposer_applyPreset(badPayload));
    if (r.ok) edgeErrors.push("applyPreset should reject payload: " + badPayload);
  } catch (e) {
    edgeErrors.push("applyPreset threw on payload '" + badPayload + "': " + e.message);
  }
});

// 10c. Unknown direction returns {ok: false}
var badDir = JSON.parse(edgeAe.TextComposer_applyPreset(JSON.stringify({
  id: "overshoot_up", name: "Test", direction: "bogus", duration: 0.8, stagger: 35, overshoot: 20, basedOn: "chars", ae: { ease: "back", props: { opacity: 0 } }
})));
if (badDir.ok) edgeErrors.push("Unknown direction 'bogus' should return ok:false");

// 10d. basedOn: "all" & reverse: true
var allPreset = JSON.parse(edgeAe.TextComposer_applyPreset(JSON.stringify({
  id: "overshoot_up", name: "All Test", direction: "in", duration: 0.8, stagger: 50, overshoot: 20, basedOn: "all", reverse: true, ae: { ease: "back", props: { opacity: 0 } }
})));
if (!allPreset.ok) {
  edgeErrors.push("basedOn:'all' reverse:true failed: " + allPreset.message);
} else {
  var allExprs = [];
  collectExpressions(edgeLayer._root, edgeLayer.name, allExprs);
  var amtExpr = allExprs.find(function (e) { return e.matchName === "ADBE Text Expressible Amount"; });
  if (amtExpr) {
    var va1 = evalAeExpr(amtExpr.expr, edgeLayer, 0.25, 1, 5, 0);
    var va5 = evalAeExpr(amtExpr.expr, edgeLayer, 0.25, 5, 5, 0);
    if (Math.abs(va1 - va5) > 1e-4) edgeErrors.push("basedOn:'all' should treat all indices identically (got " + va1 + " vs " + va5 + ")");
  }
}
edgeAe.TextComposer_clearSelected();

// 10e. Negative inPoint & 1-frame duration (markerTime <= outPoint)
edgeLayer.inPoint = -2.0;
edgeLayer.outPoint = -2.0 + 1 / 30;
var shortRes = JSON.parse(edgeAe.TextComposer_applyPreset(JSON.stringify({
  id: "overshoot_up", name: "Short", direction: "both", duration: 0.8, stagger: 35, overshoot: 20, basedOn: "chars", ae: { ease: "back", props: { opacity: 0 } }
})));
if (!shortRes.ok) {
  edgeErrors.push("Negative inPoint / 1-frame duration apply failed: " + shortRes.message);
} else {
  var mp = edgeLayer.property("ADBE Marker");
  for (var mi = 1; mi <= mp.numKeys; mi++) {
    var mt = mp.keyTime(mi);
    if (mt < edgeLayer.inPoint - 1e-6 || mt > edgeLayer.outPoint + 1e-6) {
      edgeErrors.push("Marker '" + mp.keyValue(mi).comment + "' time " + mt + " outside [" + edgeLayer.inPoint + ", " + edgeLayer.outPoint + "]");
    }
  }
  var sExprs = [];
  collectExpressions(edgeLayer._root, edgeLayer.name, sExprs);
  sExprs.forEach(function (ex) {
    var sv = evalAeExpr(ex.expr, edgeLayer, edgeLayer.inPoint, 1, 3, ex.initialVal);
    checkExprValue(sv, "1-frame edge " + ex.path, edgeErrors);
  });
}
edgeAe.TextComposer_clearSelected();
edgeLayer.inPoint = 0;
edgeLayer.outPoint = 5;

// 10f. Wave Warp Direction === 0 for vhsTracking, vhsBleed, digitalSlice
[
  { id: "retro_vhs_wobble", dir: "fx", fxEffect: "vhsTracking" },
  { id: "retro_tape_bleed", dir: "in", fxEffect: "vhsBleed" },
  { id: "loop_glitch_slice", dir: "fx", fxEffect: "digitalSlice" }
].forEach(function (tc) {
  var pr = presets.find(function (p) { return p.id === tc.id; });
  edgeAe.TextComposer_applyPreset(JSON.stringify({
    id: pr.id, name: pr.name, direction: tc.dir, duration: pr.defaultDuration, stagger: 0, overshoot: 0, basedOn: pr.defaultBasedOn, reverse: false, ae: pr.ae
  }));
  var efP = edgeLayer.property("ADBE Effect Parade");
  var foundWarp = false;
  for (var wi = 1; wi <= efP.numProperties; wi++) {
    var ef = efP.property(wi);
    if (ef.matchName === "ADBE Wave Warp") {
      foundWarp = true;
      var wDir = ef.property("ADBE Wave Warp-0004") || ef.property(4);
      if (!wDir || wDir.value !== 0) {
        edgeErrors.push("Wave Warp Direction on " + tc.id + " must be 0 (horizontal tear), got " + (wDir ? wDir.value : "missing"));
      }
    }
  }
  if (!foundWarp) edgeErrors.push("Expected ADBE Wave Warp on " + tc.id);
  edgeAe.TextComposer_clearSelected();
});

// 10g. Counter auto-parse cases
[
  { input: "0.500", expect: "0.500" },
  { input: "10,5", expect: "10.5" },
  { input: "Hello.", expectNoMangle: true },
  { input: "No. 1,000", expect: "No. 1,000" },
  { input: "COVID-19", expect: "COVID-19" },
  { input: "$10,000.", expect: "$10,000." },
  { input: "NO NUMBER", expectNoMangle: true },
  { input: "v1.8.0", expectNoMangle: true },
  { input: "v1.8.0 500", expect: "v1.8.0 500" },
  { input: "1..2", expectNoMangle: true },
  { input: "foo 1.2.3 bar 42", expect: "foo 1.2.3 bar 42" }
].forEach(function (tc) {
  edgeLayer.property("ADBE Text Properties").property("ADBE Text Document").setValue({ text: tc.input });
  var cr = JSON.parse(edgeAe.TextComposer_applyPreset(JSON.stringify({
    id: "mech_number_counter", name: "Number Counter", direction: "counter", duration: 1.5, stagger: 0, overshoot: 0, basedOn: "chars", ae: { counter: true, ease: "expo" }
  })));
  var srcP = edgeLayer.property("ADBE Text Properties").property("ADBE Text Document");
  if (tc.expectNoMangle) {
    if (cr.ok && srcP.expression) {
      var outNoNum = evalAeExpr(srcP.expression, edgeLayer, 5, 1, 1, tc.input);
      if (outNoNum !== tc.input) {
        edgeErrors.push("Counter mangled non-numeric '" + tc.input + "' into '" + outNoNum + "'");
      }
    }
  } else {
    if (!cr.ok || !srcP.expression) {
      edgeErrors.push("Counter failed on '" + tc.input + "': " + cr.message);
    } else {
      var outVal = evalAeExpr(srcP.expression, edgeLayer, 5, 1, 1, tc.input);
      if (outVal !== tc.expect) {
        edgeErrors.push("Counter auto-parse '" + tc.input + "' expected '" + tc.expect + "', got '" + outVal + "'");
      }
    }
  }
  edgeAe.TextComposer_clearSelected();
});

// 10h. TextComposer_readSelectedText disables expressionEnabled to read pre-expression text and restores it
(function () {
  var srcDoc = edgeLayer.property("ADBE Text Properties").property("ADBE Text Document");
  var origValue = srcDoc.value;
  var origExpr = srcDoc.expression;
  var origValueAtTime = srcDoc.valueAtTime;
  var exprEnabled = true;
  var sawDisabled = false;
  var readWhileDisabled = false;

  srcDoc.expression = "/*TC_COUNTER*/ \"$999\";";
  Object.defineProperty(srcDoc, "expressionEnabled", {
    configurable: true,
    get: function () { return exprEnabled; },
    set: function (v) {
      exprEnabled = !!v;
      if (!exprEnabled) sawDisabled = true;
    }
  });
  Object.defineProperty(srcDoc, "value", {
    configurable: true,
    get: function () {
      if (!exprEnabled) readWhileDisabled = true;
      return exprEnabled ? { text: "$999" } : { text: "$10,000" };
    },
    set: function (v) { origValue = v; }
  });
  srcDoc.valueAtTime = function (_t, preExpr) {
    if (preExpr) return { text: "$10,000" };
    return exprEnabled ? { text: "$999" } : { text: "$10,000" };
  };

  var rawActive = edgeAe.TextComposer_readSelectedText();
  var parsedActive = JSON.parse(rawActive);
  if (!parsedActive.ok || parsedActive.message !== "$10,000") {
    edgeErrors.push("readSelectedText with active expression should return '$10,000', got " + JSON.stringify(parsedActive));
  }
  if (!sawDisabled || !readWhileDisabled) {
    edgeErrors.push("readSelectedText must disable expressionEnabled to read pre-expression text");
  }
  if (exprEnabled !== true) {
    edgeErrors.push("readSelectedText must restore expressionEnabled=true after reading");
  }

  // Restore mock property descriptor cleanly
  delete srcDoc.expressionEnabled;
  delete srcDoc.value;
  srcDoc.value = origValue;
  srcDoc.expression = origExpr;
  srcDoc.valueAtTime = origValueAtTime;
})();

if (edgeErrors.length > 0) {
  edgeErrors.forEach(function (msg) { fail("Edge/Security Audit: " + msg); });
} else {
  pass("Edge/Security Audit: control chars, JSON injection, bad direction, basedOn='all', 1-frame/neg inPoint, Wave Warp dir=0, counter auto-parse & readSelectedText expressionEnabled restore passed");
}

console.log("\nSummary: " + (checks - errors.length) + "/" + checks + " checks passed.");
if (errors.length > 0) {
  process.exit(1);
}
