(function () {
  "use strict";

  var csInterface = new window.CSInterface();
  var config = window.TEXT_COMPOSER_CONFIG || { version: "1.8.0", githubRepo: "", branch: "main", updateFiles: [] };
  var categories = window.TEXT_COMPOSER_CATEGORIES || [];
  var presets = window.TEXT_COMPOSER_PRESETS || [];

  var STORAGE_FAVS = "tc_favorites_v1";
  var STORAGE_TOKEN = "tc_github_token_v1";
  var STORAGE_THEME = "nyx_theme_v1";
  var STORAGE_COUNTER = "nyx_counter_cfg_v1";
  var MAX_COUNTER_AFFIX = 24;
  var DEFAULT_COUNTER = {
    start: 0,
    end: 10000,
    prefix: "$",
    suffix: "",
    decimals: 0,
    separator: "comma",
    useCustom: false
  };
  var state = {
    viewMode: "transitions", // "transitions" | "loops"
    category: "all",
    search: "",
    favoritesOnly: false,
    autoPlayAll: false,
    favorites: loadFavorites(),
    counter: loadCounterConfig(),
    settings: {
      basedOn: "auto",
      duration: 0, // 0 = preset default
      stagger: -1, // -1 = preset default
      reverse: false
    }
  };

  // Active preview animation entries keyed by preset id (driven by ONE shared RAF loop)
  var activeLoops = {};
  var sharedRafId = 0;
  var autoPlayObserver = null;
  var isApplying = false;
  var applyReqId = 0;
  var applyTimeoutId = 0;
  var isUpdating = false;
  var isChecking = false;
  var currentTheme = "nyx-plum";
  var SCRAMBLE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*";

  // DOM refs
  var elCount = document.getElementById("presetCount");
  var elTabTransitions = document.getElementById("tabTransitions");
  var elTabLoops = document.getElementById("tabLoops");
  var elCountTransitions = document.getElementById("countTransitions");
  var elCountLoops = document.getElementById("countLoops");
  var elCategoryBar = document.getElementById("categoryBar");
  var elGridContainer = document.getElementById("gridContainer");
  var elGrid = document.getElementById("presetGrid");
  var elEmpty = document.getElementById("emptyState");
  var elSearch = document.getElementById("searchInput");
  var elClearSearch = document.getElementById("btnClearSearch");
  var elBtnFavFilter = document.getElementById("btnFavFilter");
  var elBtnAutoPlay = document.getElementById("btnAutoPlay");
  var elBtnUpdate = document.getElementById("btnUpdate");
  var elUpdateDot = document.getElementById("updateDot");
  var elUpdateBanner = document.getElementById("updateBanner");
  var elUpdateBannerText = document.getElementById("updateBannerText");
  var elBtnInstallUpdate = document.getElementById("btnInstallUpdate");
  var elBtnDismissUpdate = document.getElementById("btnDismissUpdate");
  var elBtnClearLayer = document.getElementById("btnClearLayer");
  var pendingRemoteVersion = "";
  var elBtnResetFilters = document.getElementById("btnResetFilters");
  var elBtnToggleSettings = document.getElementById("btnToggleSettings");
  var elDrawerBody = document.getElementById("drawerBody");
  var elSettingsSummary = document.getElementById("settingsSummary");
  var elOptTheme = document.getElementById("optTheme");
  var elOptBasedOn = document.getElementById("optBasedOn");
  var elOptDuration = document.getElementById("optDuration");
  var elValDuration = document.getElementById("valDuration");
  var elOptStagger = document.getElementById("optStagger");
  var elValStagger = document.getElementById("valStagger");
  var elOptReverse = document.getElementById("optReverse");
  var elOptGithubToken = document.getElementById("optGithubToken");
  var elStatusTag = document.getElementById("statusTag");
  var elStatusText = document.getElementById("statusText");
  var elCounterModal = document.getElementById("counterModal");
  var elBtnCloseCounterModal = document.getElementById("btnCloseCounterModal");
  var elCounterPreviewText = document.getElementById("counterPreviewText");
  var elCntStart = document.getElementById("cntStart");
  var elCntEnd = document.getElementById("cntEnd");
  var elCntPrefix = document.getElementById("cntPrefix");
  var elCntSuffix = document.getElementById("cntSuffix");
  var elCntDecimals = document.getElementById("cntDecimals");
  var elCntSeparator = document.getElementById("cntSeparator");
  var elBtnCounterFromLayer = document.getElementById("btnCounterFromLayer");
  var elBtnCounterResetAuto = document.getElementById("btnCounterResetAuto");
  var elBtnCounterCancel = document.getElementById("btnCounterCancel");
  var elBtnCounterSave = document.getElementById("btnCounterSave");
  var elBtnCounterApply = document.getElementById("btnCounterApply");
  var activeCounterPreset = null;
  var counterReturnFocusEl = null;
  var counterModalOpen = false;
  var counterModalGen = 0;
  var counterReadReqId = 0;
  var prefersReducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function loadFavorites() {
    try {
      var raw = localStorage.getItem(STORAGE_FAVS);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      var out = [];
      var seen = {};
      for (var i = 0; i < parsed.length; i++) {
        var id = parsed[i];
        if (typeof id === "string" && id.length > 0 && !seen[id]) {
          seen[id] = 1;
          out.push(id);
        }
      }
      return out;
    } catch (e) {
      return [];
    }
  }

  function saveFavorites() {
    try {
      localStorage.setItem(STORAGE_FAVS, JSON.stringify(state.favorites));
    } catch (e) {}
  }

  function loadCounterConfig() {
    try {
      var raw = localStorage.getItem(STORAGE_COUNTER);
      if (!raw) return Object.assign({}, DEFAULT_COUNTER);
      var p = JSON.parse(raw);
      if (!p || typeof p !== "object") return Object.assign({}, DEFAULT_COUNTER);
      var sep = (p.separator === "dot" || p.separator === "none") ? p.separator : "comma";
      var dec = parseInt(p.decimals, 10);
      if (isNaN(dec) || dec < 0) dec = 0;
      if (dec > 6) dec = 6;
      return {
        start: (typeof p.start === "number" && isFinite(p.start)) ? p.start : 0,
        end: (typeof p.end === "number" && isFinite(p.end)) ? p.end : 10000,
        prefix: typeof p.prefix === "string" ? p.prefix.slice(0, MAX_COUNTER_AFFIX) : DEFAULT_COUNTER.prefix,
        suffix: typeof p.suffix === "string" ? p.suffix.slice(0, MAX_COUNTER_AFFIX) : DEFAULT_COUNTER.suffix,
        decimals: dec,
        separator: sep,
        useCustom: !!p.useCustom
      };
    } catch (e) {
      return Object.assign({}, DEFAULT_COUNTER);
    }
  }

  function saveCounterConfig() {
    try {
      localStorage.setItem(STORAGE_COUNTER, JSON.stringify(state.counter));
    } catch (e) {}
  }

  function formatCounterValue(val, decimals, separator, prefix, suffix) {
    var dec = parseInt(decimals, 10);
    if (isNaN(dec) || dec < 0) dec = 0;
    if (dec > 6) dec = 6;
    var num = Number(val);
    if (!isFinite(num)) num = 0;
    if (Math.abs(num) >= 1e21) {
      return (prefix || "") + num.toExponential(Math.min(dec > 0 ? dec : 2, 6)) + (suffix || "");
    }
    var fixed = num.toFixed(dec);
    if (/^-0(?:\.0+)?$/.test(fixed)) fixed = fixed.slice(1);
    if (fixed.indexOf("e") !== -1 || fixed.indexOf("E") !== -1) {
      return (prefix || "") + fixed + (suffix || "");
    }
    var parts = fixed.split(".");
    var sepChar = separator === "dot" ? "." : ",";
    var decChar = separator === "dot" ? "," : ".";
    if (separator !== "none") {
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, sepChar);
    }
    return (prefix || "") + parts.join(decChar) + (suffix || "");
  }

  function parseCounterText(rawText) {
    var txt = String(rawText || "");
    // Find first valid number token containing at least one digit.
    // Skip invalid/multi-dot tokens (e.g. "v1.8.0" in "v1.8.0 500", "1.2.3" in "foo 1.2.3 bar 42", "1..2").
    // Do not stop at '.' or '-' inside prefixes ("No. 1,000", "Est. 2026", "A - B 100").
    // Do not treat hyphen inside alphanumeric labels ("COVID-19") as unary minus.
    var re = /(-)?(\d(?:[\d.,]*\d)?|\.\d+)/g;
    var match;
    while ((match = re.exec(txt)) !== null) {
      var startIdx = match.index;
      var hasMinus = !!match[1];
      var core = match[2];
      var numStart = startIdx;
      if (hasMinus && startIdx > 0 && /[A-Za-z0-9]/.test(txt.charAt(startIdx - 1))) {
        hasMinus = false;
        numStart = startIdx + 1;
      }

      var prefix = txt.slice(0, numStart);
      var rawNum = (hasMinus ? "-" : "") + core;
      var suffix = txt.slice(startIdx + match[0].length);
      var sep = "none";
      var numStr;

      if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(rawNum)) {
        sep = "dot";
        numStr = rawNum.replace(/\./g, "").replace(",", ".");
      } else if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(rawNum)) {
        sep = "comma";
        numStr = rawNum.replace(/,/g, "");
      } else if (/^-?\d+,\d{1,2}$/.test(rawNum)) {
        sep = "none";
        numStr = rawNum.replace(",", ".");
      } else {
        numStr = rawNum.replace(/,/g, "");
        if ((numStr.match(/\./g) || []).length > 1) {
          continue;
        }
        var absTest = Math.abs(parseFloat(numStr));
        if (isFinite(absTest) && Math.floor(absTest) === absTest && absTest >= 1000 && numStr.indexOf(".") === -1) {
          sep = "comma";
        } else {
          sep = "none";
        }
      }

      var endVal = parseFloat(numStr);
      if (!isFinite(endVal)) {
        continue;
      }
      var dotIdx = numStr.indexOf(".");
      var dec = dotIdx !== -1 ? Math.min(6, numStr.length - dotIdx - 1) : 0;
      return {
        prefix: prefix,
        end: endVal,
        suffix: suffix,
        decimals: dec,
        separator: sep
      };
    }
    return null;
  }

  function setStatus(msg, level) {
    elStatusText.textContent = msg;
    elStatusText.title = msg || "";
    if (!level) {
      elStatusTag.className = "status-tag hidden";
      elStatusTag.textContent = "";
      return;
    }
    var labels = { ok: "DONE", warn: "NOTE", err: "ERROR" };
    elStatusTag.textContent = labels[level] || "";
    elStatusTag.className = "status-tag " + level;
  }

  function isLightTheme() {
    return currentTheme === "swiss-paper";
  }

  // ==================== EASING MATH FOR LIVE PREVIEWS ====================
  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function evalEase(t, type) {
    t = clamp01(t);
    if (type === "expo") {
      return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
    }
    if (type === "cubic") {
      return 1 - Math.pow(1 - t, 3);
    }
    if (type === "back") {
      var c1 = 1.9;
      var c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }
    if (type === "elastic") {
      if (t === 0 || t === 1) return t;
      var c4 = (2 * Math.PI) / 3.2;
      return Math.pow(2, -8 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
    }
    if (type === "step") {
      return t >= 0.5 ? 1 : 0;
    }
    if (type === "flicker") {
      if (t <= 0.01) return 0;
      if (t >= 0.99) return 1;
      var s = Math.sin(t * 42) + Math.cos(t * 19);
      return s > -0.15 ? 1 : 0;
    }
    if (type === "glitch") {
      if (t <= 0.01) return 0;
      if (t >= 0.99) return 1;
      var step = Math.floor(t * 6) / 6;
      return step + (Math.sin(t * 60) * 0.12);
    }
    if (type === "posterize12") {
      if (t <= 0.01) return 0;
      if (t >= 0.99) return 1;
      var st12 = Math.floor(t * 5) / 5;
      return 1 - Math.pow(1 - st12, 2);
    }
    if (type === "impact") {
      if (t <= 0.01) return 0;
      if (t >= 0.99) return 1;
      if (t < 0.35) return 1 - Math.pow(1 - (t / 0.35), 3);
      var decay = Math.exp(-8 * (t - 0.35));
      return 1 + Math.sin((t - 0.35) * 42) * 0.14 * decay;
    }
    if (type === "strobe") {
      if (t <= 0.01) return 0;
      if (t >= 0.99) return 1;
      return t < 0.45 ? (Math.floor(t * 16) % 2 === 0 ? 1 : 0) : 1;
    }
    return t;
  }

  // ==================== PREVIEW ANIMATION ENGINE ====================
  function applyUnitPose(el, preset, p, origChar, unitIdx, totalUnits, nowMs) {
    var mode = preset.preview.mode;
    var inv = 1 - p; // 1 = hidden/start, 0 = resting
    var opacity = clamp01(p * 1.4);
    var transform = "";
    var filter = "none";
    var letterSpacing = "";

    switch (mode) {
      case "mask-up":
        transform = "translate3d(0," + (inv * 30).toFixed(2) + "px,0)";
        opacity = 1;
        break;
      case "mask-down":
        transform = "translate3d(0," + (-inv * 30).toFixed(2) + "px,0)";
        opacity = 1;
        break;
      case "mask-left":
        transform = "translate3d(" + (inv * 72).toFixed(2) + "px,0,0)";
        opacity = 1;
        break;
      case "slide-up":
        transform = "translate3d(0," + (inv * 24).toFixed(2) + "px,0)";
        break;
      case "slide-down":
        transform = "translate3d(0," + (-inv * 24).toFixed(2) + "px,0)";
        break;
      case "slide-left":
        transform = "translate3d(" + (inv * 48).toFixed(2) + "px,0,0) skewX(" + (-inv * 14).toFixed(1) + "deg)";
        break;
      case "skew-slide":
        transform = "translate3d(" + (-inv * 44).toFixed(2) + "px,0,0) skewX(" + (inv * 24).toFixed(1) + "deg)";
        break;
      case "pop":
        var sc = Math.max(0, p);
        transform = "scale(" + sc.toFixed(3) + ")";
        break;
      case "bounce-y":
        var scb = Math.max(0.2, 0.4 + 0.6 * p);
        transform = "translate3d(0," + (-inv * 26).toFixed(2) + "px,0) scale(" + scb.toFixed(3) + ")";
        break;
      case "pop-spin":
        var scp = Math.max(0, p);
        transform = "scale(" + scp.toFixed(3) + ") rotate(" + (-inv * 55).toFixed(1) + "deg)";
        break;
      case "zoom-down":
        var scz = 1 + inv * 0.95;
        transform = "scale(" + scz.toFixed(3) + ")";
        break;
      case "tracking-in":
        letterSpacing = (0.06 + inv * 0.45).toFixed(3) + "em";
        break;
      case "tracking-out":
        letterSpacing = (0.06 - inv * 0.22).toFixed(3) + "em";
        break;
      case "fade-up":
        transform = "translate3d(0," + (inv * 12).toFixed(2) + "px,0)";
        opacity = clamp01(p);
        break;
      case "fade-random":
        transform = "scale(" + (0.85 + 0.15 * p).toFixed(3) + ")";
        opacity = clamp01(p);
        break;
      case "flip-x":
        transform = "rotateX(" + (-inv * 92).toFixed(1) + "deg) translate3d(0," + (inv * 10).toFixed(1) + "px,0)";
        break;
      case "flip-y":
        transform = "rotateY(" + (inv * 92).toFixed(1) + "deg)";
        break;
      case "fly-z":
        transform = "translate3d(0,0," + (-inv * 180).toFixed(1) + "px) scale(" + (1 + inv * 0.5).toFixed(3) + ")";
        filter = inv > 0.02 ? "blur(" + (inv * 6).toFixed(1) + "px)" : "none";
        break;
      case "tumble-3d":
        transform = "rotateX(" + (inv * 75).toFixed(1) + "deg) rotateY(" + (-inv * 55).toFixed(1) + "deg) translate3d(0," + (-inv * 18).toFixed(1) + "px,0)";
        break;
      case "typewriter":
      case "typewriter-word":
        opacity = p >= 0.5 ? 1 : 0;
        break;
      case "decode":
        if (p <= 0.02) {
          opacity = 0;
          el.textContent = origChar === " " ? "\u00A0" : origChar;
        } else if (p < 0.96) {
          opacity = 1;
          var idx = Math.floor((nowMs / 45 + unitIdx * 7)) % SCRAMBLE_CHARS.length;
          el.textContent = origChar === " " ? "\u00A0" : SCRAMBLE_CHARS.charAt(idx);
        } else {
          opacity = 1;
          el.textContent = origChar === " " ? "\u00A0" : origChar;
        }
        break;
      case "blur-in":
        filter = inv > 0.02 ? "blur(" + (inv * 8).toFixed(1) + "px)" : "none";
        transform = "scale(" + (1 + inv * 0.16).toFixed(3) + ")";
        opacity = clamp01(p);
        break;
      case "blur-whip":
        transform = "translate3d(" + (-inv * 54).toFixed(1) + "px,0,0)";
        filter = inv > 0.02 ? "blur(" + (inv * 7).toFixed(1) + "px)" : "none";
        break;
      case "stretch-y":
        transform = "scaleY(" + Math.max(0.05, p).toFixed(3) + ") translate3d(0," + (inv * 16).toFixed(1) + "px,0)";
        break;
      case "stretch-x":
        transform = "scaleX(" + (1 + inv * 1.1).toFixed(3) + ") scaleY(" + (0.35 + 0.65 * clamp01(p)).toFixed(3) + ")";
        filter = inv > 0.05 ? "blur(" + (inv * 4).toFixed(1) + "px)" : "none";
        break;
      case "flicker":
        opacity = p >= 0.5 ? 1 : 0;
        break;
      case "glitch-jitter":
        var jx = inv > 0.02 ? (Math.sin(nowMs * 0.09 + unitIdx * 13) * 10 * inv) : 0;
        var jy = inv > 0.02 ? (Math.cos(nowMs * 0.11 + unitIdx * 7) * 5 * inv) : 0;
        transform = "translate3d(" + jx.toFixed(1) + "px," + jy.toFixed(1) + "px,0) skewX(" + (inv * 22).toFixed(1) + "deg)";
        opacity = p > 0.05 ? 1 : 0;
        break;
      // ---- NEW PACK 1: CONTINUOUS LOOPS & FX ----
      case "loop-wiggle":
        var stepT = Math.floor(nowMs / 100); // ~10fps posterized
        var wx = Math.sin(stepT * 12.7 + unitIdx * 4.3) * 2.8;
        var wy = Math.cos(stepT * 9.3 + unitIdx * 6.1) * 2.8;
        var wr = Math.sin(stepT * 7.1 + unitIdx * 2.9) * 4.5;
        transform = "translate3d(" + wx.toFixed(1) + "px," + wy.toFixed(1) + "px,0) rotate(" + wr.toFixed(1) + "deg)";
        opacity = 1;
        break;
      case "loop-wave":
        var waveY = Math.sin(nowMs * 0.001 * 1.8 * 3.14159 + unitIdx * 0.7) * 7;
        transform = "translate3d(0," + waveY.toFixed(2) + "px,0)";
        opacity = 1;
        break;
      case "loop-drift":
        var drift = ((nowMs % 2200) / 2200) * 0.14;
        letterSpacing = (0.04 + drift).toFixed(3) + "em";
        opacity = 1;
        break;
      case "loop-pulse":
        var pulseAmt = (Math.sin(nowMs * 0.001 * 2.0 * 3.14159) + 1) * 0.5;
        var pulse = 1 + pulseAmt * 0.12;
        transform = "scale(" + pulse.toFixed(3) + ")";
        opacity = 1;
        break;
      case "loop-hue":
        var hue = Math.floor((nowMs * 0.18 + unitIdx * 34) % 360);
        el.style.color = "hsl(" + hue + ", 90%, " + (isLightTheme() ? "36%" : "68%") + ")";
        opacity = 1;
        break;
      // ---- NEW PACK 2: SOCIAL & CAPTIONS ----
      case "karaoke-pop":
        var isLit = p > 0.15 && p < 0.92;
        var kScale = isLit ? 1.18 : 1.0;
        transform = "scale(" + kScale.toFixed(3) + ")";
        el.style.color = isLit ? (isLightTheme() ? "#b45309" : "#ffd61f") : "";
        opacity = 1;
        break;
      case "outline-fill":
        opacity = 1;
        if (p < 0.5) {
          el.style.color = "transparent";
          el.style.webkitTextStroke = "1.2px var(--text-primary)";
        } else {
          el.style.color = "";
          el.style.webkitTextStroke = "0px transparent";
        }
        break;
      case "highlighter":
        opacity = clamp01(p * 1.4);
        transform = "translate3d(0," + (inv * 6).toFixed(1) + "px,0)";
        el.style.padding = "2px 6px";
        el.style.borderRadius = "3px";
        el.style.color = p > 0.35 ? "#171215" : "";
        el.style.background = "linear-gradient(90deg, #facc15 " + Math.round(clamp01(p) * 100) + "%, transparent " + Math.round(clamp01(p) * 100) + "%)";
        break;
      // ---- NEW PACK 3: MECHANICAL & DATA ----
      case "slot-roll":
        opacity = 1;
        transform = "translate3d(0," + (-inv * 28).toFixed(2) + "px,0)";
        if (p > 0.04 && p < 0.92) {
          var sIdx = Math.floor((nowMs / 35 + unitIdx * 5)) % SCRAMBLE_CHARS.length;
          el.textContent = origChar === " " ? "\u00A0" : SCRAMBLE_CHARS.charAt(sIdx);
        } else {
          el.textContent = origChar === " " ? "\u00A0" : origChar;
        }
        break;
      case "split-flap":
        opacity = p > 0.05 ? 1 : 0;
        transform = "rotateX(" + (-inv * 110).toFixed(1) + "deg)";
        if (p > 0.05 && p < 0.92) {
          var fIdx = Math.floor((nowMs / 55 + unitIdx * 3)) % SCRAMBLE_CHARS.length;
          el.textContent = origChar === " " ? "\u00A0" : SCRAMBLE_CHARS.charAt(fIdx);
        } else {
          el.textContent = origChar === " " ? "\u00A0" : origChar;
        }
        break;
      case "counter":
        opacity = 1;
        var cCfg = state.counter.useCustom ? state.counter : DEFAULT_COUNTER;
        var cStart = cCfg.start;
        var cEnd = cCfg.end;
        var cVal = cStart + (cEnd - cStart) * clamp01(p);
        el.textContent = formatCounterValue(cVal, cCfg.decimals, cCfg.separator, cCfg.prefix, cCfg.suffix);
        break;
      // ---- NEW PACK 4: EDITORIAL & BOXES ----
      case "center-out":
        transform = "scale(" + Math.max(0, p).toFixed(3) + ")";
        opacity = clamp01(p * 1.4);
        break;
      case "auto-box":
        var boxP = clamp01(p * 1.45);
        var txtP = clamp01((p - 0.18) / 0.82);
        opacity = 1;
        el.style.padding = "4px 10px";
        el.style.borderRadius = "3px";
        el.style.color = txtP > 0.05 ? "#F3F3F3" : "transparent";
        el.style.background = "linear-gradient(90deg, #E65747 " + Math.round(boxP * 100) + "%, transparent " + Math.round(boxP * 100) + "%)";
        transform = "translate3d(0," + ((1 - txtP) * 10).toFixed(1) + "px,0)";
        break;
      case "underline":
        var lineP = clamp01(p * 1.35);
        var headP = clamp01((p - 0.12) / 0.88);
        opacity = clamp01(headP * 1.6);
        el.style.paddingBottom = "5px";
        el.style.backgroundImage = "linear-gradient(#FAA971, #FAA971)";
        el.style.backgroundRepeat = "no-repeat";
        el.style.backgroundPosition = "0 100%";
        el.style.backgroundSize = Math.round(lineP * 100) + "% 2px";
        transform = "translate3d(0," + ((1 - headP) * 14).toFixed(1) + "px,0)";
        break;
      case "rgb-hit":
        var scRgb = 1 + (1 - p) * 0.35;
        var hitAmt = p < 0.92 ? (Math.exp(-4.5 * clamp01(p)) * Math.cos(p * 26) * 9) : 0;
        var absHit = Math.abs(hitAmt).toFixed(1);
        transform = "scale(" + Math.max(0.92, scRgb).toFixed(3) + ")";
        el.style.textShadow = Math.abs(hitAmt) > 0.4 ? (absHit + "px 0 #ff2058, -" + absHit + "px 0 #00e5ff") : "none";
        opacity = p > 0.02 ? 1 : 0;
        break;
      // ---- NEW PACK 5: BRUTALIST & PRINT ----
      case "hard-snap":
        transform = "translate3d(0," + (inv * 24).toFixed(1) + "px,0) scale(" + (1 + inv * 0.25).toFixed(3) + ")";
        opacity = p > 0.05 ? 1 : 0;
        break;
      case "archival-cut":
        var tilt = -inv * 12;
        transform = "translate3d(0," + (-inv * 20).toFixed(1) + "px,0) rotate(" + tilt.toFixed(1) + "deg)";
        opacity = p > 0.05 ? 1 : 0;
        break;
      case "block-wipe":
        opacity = p > 0.45 ? 1 : 0.01;
        var bw = p < 0.5 ? Math.round((p / 0.5) * 100) : Math.round(((1 - p) / 0.5) * 100);
        el.style.padding = "2px 6px";
        el.style.background = p < 0.98 ? ("linear-gradient(90deg, var(--text-primary) " + bw + "%, transparent " + bw + "%)") : "transparent";
        el.style.color = p < 0.5 ? "transparent" : "";
        break;
      // ---- NEW PACK 6: SCI-FI & HUD ----
      case "terminal-cursor":
        opacity = 1;
        var charsShown = Math.floor(clamp01(p) * origChar.length);
        var blink = Math.floor(nowMs / 360) % 2 === 0 ? "_" : "\u00A0";
        el.textContent = origChar.slice(0, charsShown) + blink;
        el.style.color = isLightTheme() ? "#047857" : "#6ee7b7";
        break;
      case "hud-brackets":
        opacity = clamp01(p * 1.4);
        el.style.padding = "2px 8px";
        el.style.borderLeft = "2px solid rgba(5, 217, 232, " + clamp01(p).toFixed(2) + ")";
        el.style.borderRight = "2px solid rgba(5, 217, 232, " + clamp01(p).toFixed(2) + ")";
        transform = "scaleX(" + (0.4 + 0.6 * clamp01(p)).toFixed(3) + ")";
        break;
      case "hologram":
        opacity = p >= 0.5 ? 0.92 : 0;
        el.style.color = isLightTheme() ? "#0369a1" : "#38bdf8";
        el.style.textShadow = isLightTheme() ? "0 0 6px rgba(3, 105, 161, 0.32)" : "0 0 8px rgba(56, 189, 248, 0.7)";
        filter = inv > 0.05 ? "blur(" + (inv * 3).toFixed(1) + "px)" : "none";
        break;
      case "target-lock":
        letterSpacing = (0.06 + inv * 0.5).toFixed(3) + "em";
        opacity = clamp01(p * 1.4);
        if (p > 0.04 && p < 0.85) {
          var tIdx = Math.floor((nowMs / 40 + unitIdx * 7)) % SCRAMBLE_CHARS.length;
          el.textContent = origChar === " " ? "\u00A0" : SCRAMBLE_CHARS.charAt(tIdx);
        } else {
          el.textContent = origChar === " " ? "\u00A0" : origChar;
        }
        break;
      // ---- NEW PACK 7: ANIME & IMPACT ----
      case "beat-slam":
        var scBeat = 1 + (1 - p) * 0.85;
        transform = "scale(" + Math.max(0.85, scBeat).toFixed(3) + ")";
        filter = inv > 0.05 ? "blur(" + (Math.abs(inv) * 6).toFixed(1) + "px)" : "none";
        opacity = p > 0.02 ? 1 : 0;
        break;
      case "cyber-tracking":
        var trJitter = inv > 0.02 ? (inv * 0.55 + Math.sin(nowMs * 0.08) * 0.12 * inv) : 0;
        letterSpacing = (0.06 + Math.max(0, trJitter)).toFixed(3) + "em";
        transform = "scale(" + (1 + inv * 0.25).toFixed(3) + "," + (1 - inv * 0.15).toFixed(3) + ")";
        filter = inv > 0.04 ? "blur(" + (inv * 4).toFixed(1) + "px)" : "none";
        opacity = p > 0.04 ? 1 : 0;
        break;
      case "shear-slice":
        var dirS = unitIdx % 2 === 0 ? 1 : -1;
        transform = "translate3d(" + (dirS * inv * 38).toFixed(1) + "px,0,0) skewX(" + (-dirS * inv * 34).toFixed(1) + "deg)";
        opacity = clamp01(p * 1.5);
        break;
      case "strobe":
        opacity = p >= 0.5 ? 1 : 0;
        transform = "scale(" + (1 + (1 - clamp01(p)) * 0.25).toFixed(3) + ")";
        break;
      // ---- NEW PACK 8: RETRO & VHS ----
      case "crt-on":
        var sxCrt = 1 + inv * 1.3;
        var syCrt = 0.05 + 0.95 * clamp01(p);
        transform = "scale(" + sxCrt.toFixed(3) + "," + syCrt.toFixed(3) + ")";
        el.style.textShadow = isLightTheme() ? "0 0 8px rgba(46,44,41,0.32)" : "0 0 10px rgba(255,255,255,0.65)";
        opacity = p > 0.02 ? 1 : 0;
        break;
      case "retro-stutter":
        transform = "scale(" + Math.max(0, p).toFixed(3) + ") rotate(" + (-inv * 8).toFixed(1) + "deg)";
        el.style.textShadow = "3px 3px 0 #ff2a6d";
        opacity = p > 0.05 ? 1 : 0;
        break;
      case "loop-vhs":
        var vx = Math.sin(nowMs * 0.015) * 3.5 + (Math.sin(nowMs * 0.09) > 0.92 ? 6 : 0);
        var vy = Math.cos(nowMs * 0.021) * 1.2;
        transform = "translate3d(" + vx.toFixed(1) + "px," + vy.toFixed(1) + "px,0) skewX(" + (vx * 0.7).toFixed(1) + "deg)";
        el.style.textShadow = "2px 0 rgba(255,42,109,0.65), -2px 0 rgba(5,217,232,0.65)";
        opacity = 1;
        break;
      case "tape-bleed":
        opacity = p >= 0.5 ? 1 : 0;
        filter = inv > 0.04 ? "blur(" + (inv * 5).toFixed(1) + "px)" : "none";
        el.style.textShadow = "2.5px 0 rgba(255,36,86,0.75), -2.5px 0 rgba(10,224,255,0.75)";
        break;
      // ---- NEW PACK 9: LUXURY & FASHION ----
      case "velvet-serif":
        letterSpacing = (0.06 + inv * 0.34).toFixed(3) + "em";
        transform = "scale(" + (1 + inv * 0.08).toFixed(3) + ")";
        opacity = clamp01(p);
        break;
      case "3d-whisper":
        transform = "rotateY(" + (inv * 30).toFixed(1) + "deg)";
        filter = inv > 0.03 ? "blur(" + (inv * 5).toFixed(1) + "px)" : "none";
        opacity = clamp01(p);
        break;
      case "silk-curtain":
        transform = "translate3d(0," + (inv * 28).toFixed(1) + "px,0) scale(" + (1 + inv * 0.08).toFixed(3) + ")";
        opacity = 1;
        break;
      case "horizon-line":
        var hLine = clamp01(p * 1.35);
        var hTxt = clamp01((p - 0.12) / 0.88);
        opacity = clamp01(hTxt * 1.6);
        letterSpacing = (0.06 + (1 - hTxt) * 0.28).toFixed(3) + "em";
        el.style.paddingBottom = "5px";
        el.style.backgroundImage = "linear-gradient(var(--text-primary), var(--text-primary))";
        el.style.backgroundRepeat = "no-repeat";
        el.style.backgroundPosition = "50% 100%";
        el.style.backgroundSize = Math.round(hLine * 100) + "% 1.5px";
        transform = "translate3d(0," + ((1 - hTxt) * 14).toFixed(1) + "px,0)";
        break;
      // ---- NEW PACK 10: KINETIC POSTER ----
      case "staircase":
        var dirY = unitIdx % 2 === 0 ? 1 : -1;
        transform = "translate3d(0," + (dirY * inv * 24).toFixed(1) + "px,0)";
        opacity = clamp01(p * 1.5);
        break;
      case "accordion":
        var sxAcc = 0.4 + 0.6 * clamp01(p);
        letterSpacing = (0.06 - inv * 0.2).toFixed(3) + "em";
        transform = "scaleX(" + sxAcc.toFixed(3) + ")";
        opacity = clamp01(p * 1.5);
        break;
      case "pendulum":
        transform = "rotate(" + (inv * 38).toFixed(1) + "deg)";
        opacity = clamp01(p * 1.6);
        break;
      case "domino-3d":
        transform = "translate3d(0," + (-inv * 24).toFixed(1) + "px," + (inv * 50).toFixed(1) + "px) rotateX(" + (inv * 100).toFixed(1) + "deg) rotate(" + (inv * 12).toFixed(1) + "deg)";
        opacity = clamp01(p * 1.8);
        break;
      // ---- NEW PACK 11: MORE LOOPS & FX ----
      case "loop-neon-flicker":
        var nf = Math.sin(nowMs * 0.032 + unitIdx * 4.7) + Math.cos(nowMs * 0.019 + unitIdx * 2.1);
        opacity = nf > -0.75 ? 1 : 0.15;
        el.style.textShadow = opacity > 0.5 ? "0 0 8px rgba(250,169,113,0.75)" : "none";
        break;
      case "loop-shimmer":
        var shPhase = (((nowMs * 0.001 * 1.4 * 0.7) % 1.8) + 1.8) % 1.8 - 0.4;
        var dist = Math.abs((unitIdx / Math.max(1, totalUnits - 1)) - shPhase);
        var glint = Math.max(0, 1 - dist * 3.5);
        transform = "scale(" + (1 + glint * 0.12).toFixed(3) + ")";
        el.style.textShadow = glint > 0.15
          ? ("0 0 " + (glint * 10).toFixed(1) + "px " + (isLightTheme() ? "rgba(184,66,46,0.55)" : "rgba(255,255,255,0.85)"))
          : "none";
        opacity = 1;
        break;
      case "loop-ripple":
        var rSy = 1 + (Math.sin(nowMs * 0.001 * 2.2 * 3.14159 + unitIdx * 0.7) * 0.5 + 0.5) * 0.28;
        transform = "scaleY(" + rSy.toFixed(3) + ")";
        opacity = 1;
        break;
      case "loop-3d-sway":
        var swPhase = nowMs * 0.001 * 1.4 * 3.14159 + unitIdx * 0.7;
        var swY = Math.sin(swPhase) * 22;
        var swPos = Math.sin(swPhase) * 4;
        transform = "rotateY(" + swY.toFixed(1) + "deg) translate3d(0," + swPos.toFixed(1) + "px,0)";
        opacity = 1;
        break;
      case "loop-rumble":
        var rx = Math.sin(nowMs * 0.095) * 2.8;
        var ry = Math.cos(nowMs * 0.113) * 2.4;
        var rr = Math.sin(nowMs * 0.071) * 1.8;
        transform = "translate3d(" + rx.toFixed(1) + "px," + ry.toFixed(1) + "px,0) rotate(" + rr.toFixed(1) + "deg)";
        opacity = 1;
        break;
      case "loop-pendulum":
        var pr = Math.sin(nowMs * 0.001 * 1.2 * 3.14159 + unitIdx * 0.7) * 8;
        transform = "rotate(" + pr.toFixed(1) + "deg)";
        opacity = 1;
        break;
      // ---- NEW PACK 12: HORROR & THRILLER ----
      case "creeping-dread":
        var scDread = 0.88 + 0.12 * clamp01(p);
        letterSpacing = (0.04 + clamp01(p) * 0.14).toFixed(3) + "em";
        transform = "scale(" + scDread.toFixed(3) + ")";
        filter = inv > 0.04 ? "blur(" + (inv * 6).toFixed(1) + "px)" : "none";
        opacity = clamp01(p);
        break;
      case "possessed-twitch":
        var twStep = Math.floor(nowMs / 65);
        var tx = inv > 0.03 ? Math.sin(twStep * 17.3 + unitIdx * 9) * 8 * inv : 0;
        var ty = inv > 0.03 ? Math.cos(twStep * 13.7 + unitIdx * 5) * 9 * inv : 0;
        var tr = inv > 0.03 ? Math.sin(twStep * 11.1 + unitIdx * 7) * 16 * inv : 0;
        transform = "translate3d(" + tx.toFixed(1) + "px," + ty.toFixed(1) + "px,0) rotate(" + tr.toFixed(1) + "deg)";
        opacity = p > 0.08 ? 1 : 0;
        break;
      case "rotting-ink":
        var rk = Math.sin(Math.floor(nowMs / 90) * 11 + unitIdx * 3) * 0.6;
        filter = "blur(" + (0.4 + inv * 4.5).toFixed(1) + "px)";
        transform = "translate3d(" + rk.toFixed(1) + "px,0,0)";
        el.style.textShadow = "0 0 4px rgba(180,30,30,0.45)";
        opacity = clamp01(p);
        break;
      case "analog-alert":
        var aStep = Math.floor(nowMs / 120);
        var ax = Math.sin(aStep * 15 + unitIdx * 4) * 2.2;
        transform = "translate3d(" + ax.toFixed(1) + "px,0,0)";
        el.style.textShadow = "1.5px 0 rgba(255,40,70,0.5), -1.5px 0 rgba(60,220,255,0.5)";
        opacity = p >= 0.5 ? 0.92 : 0;
        break;
      case "ghostly-fog":
        filter = inv > 0.02 ? "blur(" + (inv * 10).toFixed(1) + "px)" : "none";
        letterSpacing = (0.06 + inv * 0.25).toFixed(3) + "em";
        opacity = clamp01(p * 0.95);
        break;
      case "jumpscare-slam":
        var scJump = 1 + (1 - p) * 1.5;
        var jShake = p < 0.85 ? (Math.sin(nowMs * 0.14) * (1 - clamp01(p)) * 7) : 0;
        var jRot = (1 - p) * -12;
        letterSpacing = (0.06 + Math.max(0, 1 - p) * 0.32).toFixed(3) + "em";
        transform = "scale(" + Math.max(0.85, scJump).toFixed(3) + ") rotate(" + jRot.toFixed(1) + "deg) translate3d(" + jShake.toFixed(1) + "px,0,0)";
        el.style.textShadow = p < 0.8 ? "4px 0 #dc143c, -4px 0 #00e5ff" : "none";
        filter = inv > 0.05 ? "blur(" + (Math.abs(inv) * 6).toFixed(1) + "px)" : "none";
        opacity = p > 0.02 ? 1 : 0;
        break;
      case "loop-creep":
        var scCreep = 1 + ((nowMs % 2400) / 2400) * 0.14;
        transform = "scale(" + scCreep.toFixed(3) + ")";
        opacity = 1;
        break;
      case "loop-convulse":
        var cStep = Math.floor(nowMs / 95);
        var cx = Math.sin(cStep * 23.1 + unitIdx * 7.3) * 3.5;
        var cy = Math.cos(cStep * 19.7 + unitIdx * 5.1) * 4.0;
        var cr = Math.sin(cStep * 13.3 + unitIdx * 3.7) * 9;
        transform = "translate3d(" + cx.toFixed(1) + "px," + cy.toFixed(1) + "px,0) rotate(" + cr.toFixed(1) + "deg)";
        opacity = 1;
        break;
      case "loop-boiling":
        var bStep = Math.floor(nowMs / 125);
        var bx = Math.sin(bStep * 17 + unitIdx * 6) * 1.8;
        var by = Math.cos(bStep * 13 + unitIdx * 4) * 1.8;
        transform = "translate3d(" + bx.toFixed(1) + "px," + by.toFixed(1) + "px,0) skewX(" + (bx * 1.5).toFixed(1) + "deg)";
        filter = "blur(0.5px)";
        opacity = 1;
        break;
      case "loop-fluorescent":
        var fl = Math.sin(nowMs * 0.045) + Math.sin(nowMs * 0.117) * 0.7;
        opacity = fl < -1.05 ? 0.12 : 0.95;
        el.style.textShadow = opacity > 0.5
          ? (isLightTheme() ? "0 0 6px rgba(30,64,115,0.28)" : "0 0 8px rgba(210,235,255,0.55)")
          : "none";
        break;
      // ---- NEW PACK 13: 20 NEW LOOPS & FX (1:1 MATH WITH AE ENGINE) ----
      case "loop-heartbeat":
        var tHb = nowMs * 0.001;
        var phHb = ((tHb * 1.15) % 1 + 1) % 1;
        var hb1 = Math.exp(-Math.pow((phHb - 0.12) / 0.045, 2));
        var hb2 = 0.58 * Math.exp(-Math.pow((phHb - 0.30) / 0.055, 2));
        var hbAmt = Math.min(1, hb1 + hb2);
        transform = "scale(" + (1 + hbAmt * 0.20).toFixed(3) + ")";
        opacity = 1;
        break;
      case "loop-squash-bounce":
        var tSb = nowMs * 0.001;
        var sSb = Math.abs(Math.sin(tSb * 1.35 * 3.14159 + unitIdx * 0.55));
        var sqSb = Math.pow(1 - sSb, 3) - 0.65 * Math.sin(sSb * 3.14159);
        el.style.transformOrigin = "50% 88%";
        transform = "translate3d(0," + (-sSb * 12).toFixed(2) + "px,0) scale(" + (1 + sqSb * 0.26).toFixed(3) + "," + (1 - sqSb * 0.24).toFixed(3) + ")";
        opacity = 1;
        break;
      case "loop-orbit":
        var tOrb = nowMs * 0.001;
        var angOrb = tOrb * 1.5 * 2.0 + unitIdx * 0.85;
        transform = "translate3d(" + (Math.cos(angOrb) * 5).toFixed(2) + "px," + (Math.sin(angOrb) * 5).toFixed(2) + "px,0)";
        opacity = 1;
        break;
      case "loop-figure8":
        var tF8 = nowMs * 0.001;
        var angF8 = tF8 * 1.2 * 2.0 + unitIdx * 0.6;
        var f8x = Math.sin(angF8) * 6;
        var f8y = Math.sin(angF8 * 2.0) * 3.5;
        var f8r = Math.sin(angF8) * 5;
        transform = "translate3d(" + f8x.toFixed(2) + "px," + f8y.toFixed(2) + "px,0) rotate(" + f8r.toFixed(1) + "deg)";
        opacity = 1;
        break;
      case "loop-skew":
        var tSk = nowMs * 0.001;
        var skDeg = Math.sin(tSk * 2.0 * 3.14159 + unitIdx * 0.7) * 22;
        el.style.transformOrigin = "50% 85%";
        transform = "skewX(" + (-skDeg).toFixed(1) + "deg)";
        opacity = 1;
        break;
      case "loop-breathe-track":
        var tBt = nowMs * 0.001;
        var btAmt = (Math.sin(tBt * 1.1 * 3.14159) + 1) * 0.5;
        letterSpacing = (0.04 + btAmt * 0.18).toFixed(3) + "em";
        opacity = 1;
        break;
      case "loop-mexican-wave":
        var tMw = nowMs * 0.001;
        var totMw = Math.max(1, totalUnits - 1);
        var phMw = (((tMw * 1.5 * 0.7) % 1.8) + 1.8) % 1.8 - 0.4;
        var dMw = Math.abs((unitIdx / totMw) - phMw);
        var wMw = Math.max(0, 1 - dMw * 3.5);
        transform = "translate3d(0," + (-wMw * 8).toFixed(2) + "px,0) scale(" + (1 + wMw * 0.18).toFixed(3) + ")";
        el.style.color = wMw > 0.12 ? "#FAA971" : "";
        el.style.textShadow = wMw > 0.2 ? ("0 0 " + (wMw * 8).toFixed(1) + "px rgba(250,169,113,0.65)") : "none";
        opacity = 1;
        break;
      case "loop-siren":
        var tSr = nowMs * 0.001;
        var vSr = Math.sin(tSr * 2.8 * 3.14159);
        if (vSr >= 0) {
          el.style.color = "rgba(255," + Math.round(255 - vSr * 214) + "," + Math.round(255 - vSr * 181) + ",1)";
          el.style.textShadow = vSr > 0.15 ? ("0 0 " + (vSr * 12).toFixed(1) + "px rgba(255,41,74," + (vSr * 0.85).toFixed(2) + ")") : "none";
        } else {
          var bSr = -vSr;
          el.style.color = "rgba(" + Math.round(255 - bSr * 209) + "," + Math.round(255 - bSr * 115) + ",255,1)";
          el.style.textShadow = bSr > 0.15 ? ("0 0 " + (bSr * 12).toFixed(1) + "px rgba(46,140,255," + (bSr * 0.85).toFixed(2) + ")") : "none";
        }
        opacity = 1;
        break;
      case "loop-gold-gleam":
        var tGg = nowMs * 0.001;
        var totGg = Math.max(1, totalUnits - 1);
        var phGg = (((tGg * 1.15 * 0.7) % 1.8) + 1.8) % 1.8 - 0.4;
        var dGg = Math.abs((unitIdx / totGg) - phGg);
        var wGg = Math.max(0, 1 - dGg * 3.5);
        transform = "scale(" + (1 + wGg * 0.06).toFixed(3) + ")";
        el.style.color = wGg > 0.1 ? (isLightTheme() ? "#92400e" : "#FFD66B") : "";
        el.style.textShadow = wGg > 0.12
          ? ("0 0 " + (wGg * 11).toFixed(1) + "px " + (isLightTheme() ? "rgba(180,83,9,0.45)" : "rgba(255,214,107,0.85)"))
          : "none";
        opacity = 1;
        break;
      case "loop-marquee-fade":
        var tMf = nowMs * 0.001;
        var bandMf = Math.max(0, Math.sin(tMf * 2.0 * 3.14159 - unitIdx * 0.65));
        opacity = 0.2 + 0.8 * bandMf;
        break;
      case "loop-3d-helix":
        var tHx = nowMs * 0.001;
        var hwHx = Math.sin(tHx * 1.7 * 3.14159 + unitIdx * 0.7);
        transform = "translate3d(0," + (hwHx * 6).toFixed(2) + "px," + (hwHx * 18).toFixed(1) + "px) rotateX(" + (hwHx * 35).toFixed(1) + "deg)";
        opacity = 1;
        break;
      case "loop-3d-flip":
        var tFl3 = nowMs * 0.001;
        var cyFl3 = (((tFl3 * 0.7 * 0.6 + unitIdx * 0.08) % 1) + 1) % 1;
        transform = "rotateY(" + (cyFl3 * 360).toFixed(1) + "deg)";
        opacity = 1;
        break;
      case "loop-3d-tilt":
        var tTt = nowMs * 0.001;
        var ryTt = Math.sin(tTt * 1.0 * 1.4) * 16;
        var rxTt = Math.cos(tTt * 1.0 * 0.95) * 10;
        transform = "rotateY(" + ryTt.toFixed(1) + "deg) rotateX(" + rxTt.toFixed(1) + "deg)";
        opacity = 1;
        break;
      case "loop-cipher":
        var tCi = nowMs * 0.001;
        var stCi = Math.floor(tCi * 10);
        var hCi = Math.sin(stCi * 13.7 + (unitIdx + 1) * 17.3);
        if (hCi > 0.72 && origChar !== " ") {
          var cIdx = Math.abs(Math.floor(stCi * 7 + unitIdx * 11)) % SCRAMBLE_CHARS.length;
          el.textContent = SCRAMBLE_CHARS.charAt(cIdx);
          el.style.color = isLightTheme() ? "#047857" : "#59FFA6";
          el.style.textShadow = isLightTheme() ? "0 0 6px rgba(4,120,87,0.35)" : "0 0 8px rgba(89,255,166,0.75)";
        } else {
          el.textContent = origChar === " " ? "\u00A0" : origChar;
          el.style.color = "";
          el.style.textShadow = "none";
        }
        opacity = 1;
        break;
      case "loop-rgb-pulse":
        var tRp = nowMs * 0.001;
        var phRp = ((tRp * 1.4) % 1 + 1) % 1;
        var pRp = phRp < 0.35 ? Math.abs(Math.cos(phRp * 28)) * Math.exp(-10 * phRp) : 0;
        var offRp = pRp * 7;
        transform = "scale(" + (1 + pRp * 0.04).toFixed(3) + ")";
        el.style.textShadow = offRp > 0.35 ? (offRp.toFixed(1) + "px 0 #ff2058, -" + offRp.toFixed(1) + "px 0 #00e5ff") : "none";
        opacity = 1;
        break;
      case "loop-glitch-slice":
        var tGs = nowMs * 0.001;
        var stGs = Math.floor(tGs * 6);
        var burstGs = Math.sin(stGs * 9.7) > Math.cos(0.30 * Math.PI) ? 1 : 0;
        var valGs = burstGs * Math.sin(stGs * 21.3 + (unitIdx + 1) * 7.1);
        transform = "translate3d(" + (valGs * 8).toFixed(1) + "px,0,0) skewX(" + (-valGs * 26).toFixed(1) + "deg)";
        el.style.textShadow = burstGs ? "2px 0 rgba(255,42,109,0.7), -2px 0 rgba(5,217,232,0.7)" : "none";
        opacity = 1;
        break;
      case "loop-arcade-bounce":
        var tAb = nowMs * 0.001;
        var stAb = Math.floor(tAb * 8);
        var onAb = ((Math.abs(stAb) + unitIdx) % 2) === 0 ? 1 : 0;
        transform = "translate3d(0," + (-onAb * 5).toFixed(1) + "px,0) scale(" + (1 + onAb * 0.1).toFixed(3) + ")";
        el.style.textShadow = onAb ? (isLightTheme() ? "0 0 6px rgba(46,44,41,0.28)" : "0 0 8px rgba(255,255,255,0.55)") : "none";
        opacity = 1;
        break;
      case "loop-underwater":
        var tUw = nowMs * 0.001;
        var uwY = Math.sin(tUw * 1.0 * 3.14159 + unitIdx * 0.7) * 5;
        var uwX = Math.sin(tUw * 1.3 + unitIdx * 1.1) * 1.8;
        var uwR = Math.sin(tUw * 1.0 * 3.14159 + unitIdx * 0.7) * 3;
        transform = "translate3d(" + uwX.toFixed(2) + "px," + uwY.toFixed(2) + "px,0) rotate(" + uwR.toFixed(1) + "deg)";
        filter = "blur(0.4px)";
        el.style.textShadow = "0 0 8px rgba(100,220,255,0.45)";
        opacity = 1;
        break;
      case "loop-heat-mirage":
        var tHm = nowMs * 0.001;
        var hpHm = (Math.sin(tHm * 2.2 * 3.14159) + 1) * 0.5;
        var hmSk = Math.sin(tHm * 7.5) * 3;
        var hmY = Math.sin(tHm * 9.2) * 1.2;
        transform = "translate3d(0," + hmY.toFixed(2) + "px,0) skewX(" + hmSk.toFixed(1) + "deg)";
        filter = "blur(" + (hpHm * 1.6).toFixed(2) + "px)";
        opacity = 1;
        break;
      case "loop-gate-weave":
        var tGw = nowMs * 0.001;
        var stGw = Math.floor(tGw * 18);
        var gxGw = Math.sin(stGw * 19.3) * 1.4;
        var gyGw = Math.cos(stGw * 23.7) * 1.0;
        var grGw = Math.cos(stGw * 23.7) * 0.6;
        transform = "translate3d(" + gxGw.toFixed(2) + "px," + gyGw.toFixed(2) + "px,0) rotate(" + grGw.toFixed(2) + "deg)";
        opacity = Math.sin(stGw * 7.9) > 0.68 ? 0.82 : 1;
        el.style.textShadow = "0 0 9px rgba(255,215,175,0.35)";
        break;
      default:
        opacity = clamp01(p);
    }

    el.style.opacity = opacity.toFixed(3);
    el.style.transform = transform;
    el.style.filter = filter;
    if (letterSpacing) {
      el.style.letterSpacing = letterSpacing;
    }
  }

  function resetCardPreview(card, preset) {
    var units = card.querySelectorAll(".preview-unit");
    for (var i = 0; i < units.length; i++) {
      var u = units[i];
      u.style.opacity = "1";
      u.style.transform = "";
      u.style.transformOrigin = "";
      u.style.filter = "none";
      u.style.letterSpacing = "";
      u.style.color = "";
      u.style.webkitTextStroke = "";
      u.style.background = "";
      u.style.backgroundImage = "";
      u.style.backgroundRepeat = "";
      u.style.backgroundPosition = "";
      u.style.backgroundSize = "";
      u.style.padding = "";
      u.style.paddingBottom = "";
      u.style.borderRadius = "";
      u.style.borderLeft = "";
      u.style.borderRight = "";
      u.style.textShadow = "";
      if (u.dataset.char) {
        u.textContent = u.dataset.char === " " ? "\u00A0" : u.dataset.char;
      }
    }
  }

  function ensureSharedLoop() {
    if (sharedRafId || document.hidden) return;
    if (Object.keys(activeLoops).length === 0) return;
    sharedRafId = requestAnimationFrame(tickAllPreviews);
  }

  function tickAllPreviews(now) {
    sharedRafId = 0;
    if (document.hidden) return;
    var ids = Object.keys(activeLoops);
    if (ids.length === 0) return;

    for (var k = 0; k < ids.length; k++) {
      var entry = activeLoops[ids[k]];
      if (!entry) continue;
      var preset = entry.preset;
      var units = entry.units;
      var total = entry.total;
      var elapsed = now > entry.startTs ? ((now - entry.startTs) % entry.cycleMs) : 0;
      var globalT = clamp01(elapsed / entry.animDurMs);
      var staggerFrac = entry.staggerFrac;
      var span = entry.span;
      var order = entry.order;

      for (var i = 0; i < total; i++) {
        var idx = order[i];
        var delay;
        if (preset.ae && preset.ae.centerOut && total > 1) {
          var mid = (total - 1) / 2;
          delay = (Math.abs(i - mid) / Math.max(0.5, mid)) * staggerFrac;
        } else {
          delay = total > 1 ? (idx / (total - 1)) * staggerFrac : 0;
        }
        var localT = clamp01((globalT - delay) / span);
        var eased = evalEase(localT, preset.preview.ease);
        applyUnitPose(units[i], preset, eased, units[i].dataset.char || "", i, total, now);
      }
    }

    if (Object.keys(activeLoops).length > 0 && !document.hidden) {
      sharedRafId = requestAnimationFrame(tickAllPreviews);
    }
  }

  function startCardPreview(card, preset) {
    if (activeLoops[preset.id]) return;

    var units = Array.prototype.slice.call(card.querySelectorAll(".preview-unit"));
    var total = units.length || 1;
    var animDurMs = Math.max(550, preset.defaultDuration * 1000);
    var holdMs = 700;
    var rawStagger = typeof preset.defaultStagger === "number" ? preset.defaultStagger : 40;
    var staggerFrac = clamp01(rawStagger / 100) * 0.72;

    // Deterministic pseudo-random order for random-order presets
    var order = [];
    for (var i = 0; i < total; i++) order.push(i);
    if (preset.ae && preset.ae.randomOrder) {
      order.sort(function (a, b) {
        return Math.sin(a * 12.9898 + 1.5) - Math.sin(b * 12.9898 + 1.5);
      });
    }

    activeLoops[preset.id] = {
      card: card,
      preset: preset,
      units: units,
      total: total,
      animDurMs: animDurMs,
      cycleMs: animDurMs + holdMs,
      staggerFrac: staggerFrac,
      span: Math.max(0.08, 1 - staggerFrac),
      order: order,
      startTs: performance.now()
    };

    ensureSharedLoop();
  }

  function stopCardPreview(card, preset) {
    if (activeLoops[preset.id]) {
      delete activeLoops[preset.id];
    }
    if (Object.keys(activeLoops).length === 0 && sharedRafId) {
      cancelAnimationFrame(sharedRafId);
      sharedRafId = 0;
    }
    resetCardPreview(card, preset);
  }

  function stopAllPreviews() {
    if (autoPlayObserver) {
      autoPlayObserver.disconnect();
      autoPlayObserver = null;
    }
    if (sharedRafId) {
      cancelAnimationFrame(sharedRafId);
      sharedRafId = 0;
    }
    Object.keys(activeLoops).forEach(function (id) {
      delete activeLoops[id];
    });
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      if (sharedRafId) {
        cancelAnimationFrame(sharedRafId);
        sharedRafId = 0;
      }
    } else {
      ensureSharedLoop();
    }
  });

  // ==================== RENDER UI ====================
  function updateModeTabs() {
    var transCount = presets.filter(function (p) { return !p.isLoop; }).length;
    var loopCount = presets.filter(function (p) { return !!p.isLoop; }).length;
    if (elCountTransitions) elCountTransitions.textContent = String(transCount);
    if (elCountLoops) elCountLoops.textContent = String(loopCount);

    var isLoops = state.viewMode === "loops";
    if (elTabTransitions) {
      elTabTransitions.classList.toggle("active", !isLoops);
      elTabTransitions.setAttribute("aria-selected", !isLoops ? "true" : "false");
    }
    if (elTabLoops) {
      elTabLoops.classList.toggle("active", isLoops);
      elTabLoops.setAttribute("aria-selected", isLoops ? "true" : "false");
    }
    elCategoryBar.classList.toggle("hidden", isLoops);
  }

  function renderCategories() {
    elCategoryBar.innerHTML = "";
    if (state.viewMode === "loops") return;

    categories.forEach(function (cat) {
      if (cat.id === "loops") return;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat-tab" + (state.category === cat.id ? " active" : "");
      btn.setAttribute("aria-pressed", state.category === cat.id ? "true" : "false");
      btn.textContent = cat.label;
      btn.addEventListener("click", function () {
        state.category = cat.id;
        renderCategories();
        renderGrid();
      });
      elCategoryBar.appendChild(btn);
    });
  }

  function getFilteredPresets() {
    var q = state.search.trim().toLowerCase();
    var wantLoops = state.viewMode === "loops";
    return presets.filter(function (p) {
      if (wantLoops && !p.isLoop) return false;
      if (!wantLoops && p.isLoop) return false;
      if (state.favoritesOnly && state.favorites.indexOf(p.id) === -1) return false;
      if (!wantLoops && state.category !== "all" && p.category !== state.category) return false;
      if (q) {
        var hay = (p.name + " " + p.category + " " + (p.tags || []).join(" ")).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function buildPreviewSpans(preset) {
    var wrap = document.createElement("div");
    wrap.className = "preview-mask-box" + (preset.ae && preset.ae.mask ? " is-masked" : "");

    var textEl = document.createElement("div");
    textEl.className = "preview-text";

    var unitMode = preset.preview.unit;
    var str = preset.sampleText || "TEXT";
    if (preset.isCounter && state.counter.useCustom) {
      str = formatCounterValue(
        state.counter.end,
        state.counter.decimals,
        state.counter.separator,
        state.counter.prefix,
        state.counter.suffix
      );
    }

    if (unitMode === "whole") {
      var span = document.createElement("span");
      span.className = "preview-unit";
      span.textContent = str;
      span.dataset.char = str;
      textEl.appendChild(span);
    } else if (unitMode === "words") {
      var words = str.split(" ");
      words.forEach(function (w, idx) {
        var span = document.createElement("span");
        span.className = "preview-unit";
        span.textContent = w;
        span.dataset.char = w;
        textEl.appendChild(span);
        if (idx < words.length - 1) {
          var sp = document.createElement("span");
          sp.className = "preview-unit space";
          sp.innerHTML = "&nbsp;";
          sp.dataset.char = " ";
          textEl.appendChild(sp);
        }
      });
    } else {
      for (var i = 0; i < str.length; i++) {
        var ch = str.charAt(i);
        var s = document.createElement("span");
        s.className = "preview-unit" + (ch === " " ? " space" : "");
        s.textContent = ch === " " ? "\u00A0" : ch;
        s.dataset.char = ch;
        textEl.appendChild(s);
      }
    }

    wrap.appendChild(textEl);
    return wrap;
  }

  function renderGrid() {
    stopAllPreviews();
    var list = getFilteredPresets();
    elGrid.innerHTML = "";
    elCount.textContent = list.length + " preset" + (list.length === 1 ? "" : "s");

    if (list.length === 0) {
      var elEmptyMsg = document.getElementById("emptyMessage");
      if (elEmptyMsg) {
        if (state.favoritesOnly && state.favorites.length === 0) {
          elEmptyMsg.textContent = "No favorites saved yet. Click the star on any preset card to save it.";
        } else if (state.favoritesOnly && state.favorites.length > 0) {
          var otherTabHasFav = presets.some(function (p) {
            var inOtherTab = state.viewMode === "loops" ? !p.isLoop : !!p.isLoop;
            return inOtherTab && state.favorites.indexOf(p.id) !== -1;
          });
          if (otherTabHasFav) {
            var otherLabel = state.viewMode === "loops" ? "Transitions" : "Loops & FX";
            elEmptyMsg.textContent = "No favorites in this tab. Switch to " + otherLabel + " to see your saved presets.";
          } else {
            elEmptyMsg.textContent = "No presets match your current search or category filter.";
          }
        } else {
          elEmptyMsg.textContent = "No presets match your current search or category filter.";
        }
      }
      elEmpty.classList.remove("hidden");
      return;
    }
    elEmpty.classList.add("hidden");

    // In Auto-Play mode, only animate cards currently visible in the scroll viewport
    var useObserver = state.autoPlayAll && !prefersReducedMotion && typeof window.IntersectionObserver === "function";
    if (useObserver) {
      autoPlayObserver = new window.IntersectionObserver(
        function (entries) {
          for (var eIdx = 0; eIdx < entries.length; eIdx++) {
            var ent = entries[eIdx];
            var pObj = ent.target._tcPreset;
            if (!pObj) continue;
            if (ent.isIntersecting) {
              startCardPreview(ent.target, pObj);
            } else {
              stopCardPreview(ent.target, pObj);
            }
          }
        },
        { root: elGridContainer || null, rootMargin: "60px 0px" }
      );
    }

    list.forEach(function (preset) {
      var card = document.createElement("article");
      card.className = "preset-card";
      card.setAttribute("data-preset-id", preset.id);
      card._tcPreset = preset;

      // Semantic Preview Wrapper (no nested buttons: stage button + sibling fav button)
      var previewWrap = document.createElement("div");
      previewWrap.className = "preview-wrap";

      var stage = document.createElement("button");
      stage.type = "button";
      stage.className = "preview-stage";
      var defaultModeLabel = preset.isLoop ? "loop effect" : (preset.isCounter ? "number counter" : (preset.isTerminal ? "terminal cursor" : "In animation"));
      stage.setAttribute("aria-label", "Apply " + preset.name + " as " + defaultModeLabel);
      stage.title = "Click to apply " + preset.name;
      stage.appendChild(buildPreviewSpans(preset));

      stage.addEventListener("click", function () {
        if (preset.isLoop) applyPreset(preset, "fx");
        else if (preset.isCounter) applyPreset(preset, "counter");
        else if (preset.isTerminal) applyPreset(preset, "terminal");
        else applyPreset(preset, "in");
      });

      previewWrap.appendChild(stage);

      if (preset.ae && preset.ae.perChar3D) {
        var badge = document.createElement("span");
        badge.className = "mode-badge";
        badge.textContent = "3D";
        previewWrap.appendChild(badge);
      } else if (preset.isLoop) {
        var badgeFx = document.createElement("span");
        badgeFx.className = "mode-badge";
        badgeFx.textContent = "LOOP";
        previewWrap.appendChild(badgeFx);
      } else if (preset.isCounter) {
        var badgeNum = document.createElement("span");
        badgeNum.className = "mode-badge";
        badgeNum.textContent = "DATA";
        previewWrap.appendChild(badgeNum);
      } else if (preset.isTerminal) {
        var badgeTerm = document.createElement("span");
        badgeTerm.className = "mode-badge";
        badgeTerm.textContent = "TERM";
        previewWrap.appendChild(badgeTerm);
      }

      // Favorite star (sibling button, accessible name & aria-pressed)
      var isFav = state.favorites.indexOf(preset.id) !== -1;
      var favBtn = document.createElement("button");
      favBtn.type = "button";
      favBtn.className = "fav-btn" + (isFav ? " is-fav" : "");
      favBtn.setAttribute("aria-label", (isFav ? "Remove " : "Save ") + preset.name + (isFav ? " from favorites" : " to favorites"));
      favBtn.setAttribute("aria-pressed", isFav ? "true" : "false");
      favBtn.title = isFav ? "Remove from favorites" : "Save to favorites";
      favBtn.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8 1.4l2.06 4.18 4.61.67-3.34 3.25.79 4.6L8 11.93 3.88 14.1l.79-4.6L1.33 6.25l4.61-.67L8 1.4z"/></svg>';
      favBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        toggleFavorite(preset.id);
      });
      previewWrap.appendChild(favBtn);

      // Card Meta & Buttons
      var meta = document.createElement("div");
      meta.className = "card-meta";

      var title = document.createElement("div");
      title.className = "card-title";
      title.textContent = preset.name;

      var actions = document.createElement("div");
      var actionModeClass = preset.isCounter ? " counter-actions" : ((preset.isLoop || preset.isTerminal) ? " single-action" : "");
      actions.className = "card-actions" + actionModeClass;

      if (preset.isLoop) {
        var btnFx = document.createElement("button");
        btnFx.type = "button";
        btnFx.className = "apply-btn btn-primary";
        btnFx.textContent = "APPLY LOOP FX";
        btnFx.title = "Apply continuous effect (stacks with In and Out presets)";
        btnFx.addEventListener("click", function () { applyPreset(preset, "fx"); });
        actions.appendChild(btnFx);
      } else if (preset.isCounter) {
        var btnCounter = document.createElement("button");
        btnCounter.type = "button";
        btnCounter.className = "apply-btn btn-primary";
        btnCounter.textContent = "APPLY COUNTER";
        btnCounter.title = state.counter.useCustom
          ? ("Apply custom counter (" + formatCounterValue(state.counter.start, state.counter.decimals, state.counter.separator, state.counter.prefix, state.counter.suffix) + " to " + formatCounterValue(state.counter.end, state.counter.decimals, state.counter.separator, state.counter.prefix, state.counter.suffix) + ")")
          : "Animate Source Text number from 0 to target value (click gear to customize)";
        btnCounter.addEventListener("click", function () { applyPreset(preset, "counter"); });
        actions.appendChild(btnCounter);

        var btnCfgCounter = document.createElement("button");
        btnCfgCounter.type = "button";
        btnCfgCounter.className = "counter-edit-btn" + (state.counter.useCustom ? " is-custom" : "");
        btnCfgCounter.setAttribute("aria-label", "Configure Number Counter values, prefix, and suffix");
        btnCfgCounter.title = "Edit start/end number, prefix & suffix";
        btnCfgCounter.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M9.4 1.6l.3 1.7c.5.1.9.3 1.3.6l1.6-.6 1.2 2.1-1.3 1.1c.1.4.1.9 0 1.4l1.3 1.1-1.2 2.1-1.6-.6c-.4.3-.8.5-1.3.6l-.3 1.7H6.6l-.3-1.7c-.5-.1-.9-.3-1.3-.6l-1.6.6-1.2-2.1 1.3-1.1a4 4 0 0 1 0-1.4L2.2 5.4l1.2-2.1 1.6.6c.4-.3.8-.5 1.3-.6l.3-1.7h2.8zM8 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z"/></svg>';
        btnCfgCounter.addEventListener("click", function (e) {
          e.stopPropagation();
          openCounterModal(preset, btnCfgCounter);
        });
        actions.appendChild(btnCfgCounter);
      } else if (preset.isTerminal) {
        var btnTerm = document.createElement("button");
        btnTerm.type = "button";
        btnTerm.className = "apply-btn btn-primary";
        btnTerm.textContent = "APPLY TERMINAL";
        btnTerm.title = "Type out text with a blinking cursor";
        btnTerm.addEventListener("click", function () { applyPreset(preset, "terminal"); });
        actions.appendChild(btnTerm);
      } else {
        var btnIn = document.createElement("button");
        btnIn.type = "button";
        btnIn.className = "apply-btn btn-primary";
        btnIn.textContent = "IN";
        btnIn.title = "Apply as In animation with draggable In marker";
        btnIn.addEventListener("click", function () { applyPreset(preset, "in"); });

        var btnOut = document.createElement("button");
        btnOut.type = "button";
        btnOut.className = "apply-btn btn-out";
        btnOut.textContent = "OUT";
        btnOut.title = "Apply as Out animation with draggable Out marker";
        btnOut.addEventListener("click", function () { applyPreset(preset, "out"); });

        var btnBoth = document.createElement("button");
        btnBoth.type = "button";
        btnBoth.className = "apply-btn btn-both";
        btnBoth.textContent = "BOTH";
        btnBoth.title = "Apply both In and Out animations";
        btnBoth.addEventListener("click", function () { applyPreset(preset, "both"); });

        actions.appendChild(btnIn);
        actions.appendChild(btnOut);
        actions.appendChild(btnBoth);
      }

      meta.appendChild(title);
      meta.appendChild(actions);

      card.appendChild(previewWrap);
      card.appendChild(meta);

      // Hover & keyboard focus preview triggers
      card.addEventListener("mouseenter", function () {
        if (!state.autoPlayAll) startCardPreview(card, preset);
      });
      card.addEventListener("mouseleave", function () {
        if (!state.autoPlayAll) stopCardPreview(card, preset);
      });
      stage.addEventListener("focus", function () {
        if (!state.autoPlayAll) startCardPreview(card, preset);
      });
      stage.addEventListener("blur", function () {
        if (!state.autoPlayAll) stopCardPreview(card, preset);
      });

      elGrid.appendChild(card);

      if (state.autoPlayAll && !prefersReducedMotion) {
        if (autoPlayObserver) {
          autoPlayObserver.observe(card);
        } else {
          startCardPreview(card, preset);
        }
      }
    });
  }

  function toggleFavorite(id) {
    var idx = state.favorites.indexOf(id);
    var isFav;
    if (idx === -1) {
      state.favorites.push(id);
      isFav = true;
    } else {
      state.favorites.splice(idx, 1);
      isFav = false;
    }
    saveFavorites();

    if (state.favoritesOnly) {
      renderGrid();
      return;
    }

    var cards = elGrid.querySelectorAll(".preset-card");
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      if (card._tcPreset && card._tcPreset.id === id) {
        var btn = card.querySelector(".fav-btn");
        if (btn) {
          var name = card._tcPreset.name;
          btn.classList.toggle("is-fav", isFav);
          btn.setAttribute("aria-pressed", isFav ? "true" : "false");
          btn.setAttribute("aria-label", (isFav ? "Remove " : "Save ") + name + (isFav ? " from favorites" : " to favorites"));
          btn.title = isFav ? "Remove from favorites" : "Save to favorites";
        }
        return;
      }
    }
    renderGrid();
  }

  // ==================== EXTENDSCRIPT BRIDGE ====================
  function buildPayload(preset, direction) {
    var duration = state.settings.duration > 0 ? state.settings.duration : preset.defaultDuration;
    var stagger = state.settings.stagger >= 0 ? state.settings.stagger : preset.defaultStagger;
    var basedOn = state.settings.basedOn !== "auto" ? state.settings.basedOn : preset.defaultBasedOn;

    var payload = {
      id: preset.id,
      name: preset.name,
      direction: direction, // "in" | "out" | "both"
      duration: duration,
      stagger: stagger,
      overshoot: preset.defaultOvershoot || 0,
      basedOn: basedOn, // "chars" | "words" | "lines"
      reverse: !!state.settings.reverse,
      ae: preset.ae
    };
    if (direction === "counter" && state.counter.useCustom) {
      payload.counter = {
        useCustom: true,
        start: state.counter.start,
        end: state.counter.end,
        prefix: state.counter.prefix,
        suffix: state.counter.suffix,
        decimals: state.counter.decimals,
        separator: state.counter.separator
      };
    }
    return payload;
  }

  function escapeForEvalScript(str) {
    return String(str)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
  }

  function escapeForEvalScriptDouble(str) {
    return String(str)
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
  }

  function isEvalScriptError(rawResult) {
    return !rawResult || rawResult === "EvalScript error.";
  }

  function runHostScript(script, statusMsg) {
    if (isApplying) {
      setStatus("Busy applying previous action. Please wait...", "warn");
      return;
    }
    isApplying = true;
    var reqId = ++applyReqId;
    clearTimeout(applyTimeoutId);
    applyTimeoutId = setTimeout(function () {
      if (reqId !== applyReqId) return;
      isApplying = false;
      setStatus("After Effects took too long to respond. Try again if needed.", "warn");
    }, 10000);
    setStatus(statusMsg, "");

    csInterface.evalScript(script, function (rawResult) {
      if (reqId !== applyReqId) return;
      clearTimeout(applyTimeoutId);
      isApplying = false;
      handleHostResponse(rawResult);
    });
  }

  function applyPreset(preset, direction) {
    var payload = buildPayload(preset, direction);
    var safeStr = escapeForEvalScript(JSON.stringify(payload));
    runHostScript(
      "TextComposer_applyPreset('" + safeStr + "')",
      "Applying " + preset.name + " (" + direction.toUpperCase() + ")..."
    );
  }

  function clearSelectedLayers() {
    runHostScript("TextComposer_clearSelected()", "Clearing Text Composer animations...");
  }

  function handleHostResponse(rawResult) {
    if (isEvalScriptError(rawResult)) {
      setStatus("ExtendScript error. Check that After Effects has an active comp.", "err");
      return;
    }
    try {
      var res = JSON.parse(rawResult);
      if (res.ok) {
        setStatus(res.message || "Done.", res.previewMode ? "warn" : "ok");
      } else {
        setStatus(res.message || "Could not apply preset.", "warn");
      }
    } catch (e) {
      setStatus(String(rawResult), "warn");
    }
  }

  // ==================== SETTINGS & EVENTS ====================
  function updateSettingsSummary() {
    var durText = state.settings.duration > 0 ? state.settings.duration.toFixed(2) + "s" : "Auto Dur";
    var unitMap = { auto: "Auto Unit", chars: "Chars", words: "Words", lines: "Lines" };
    var parts = [durText, unitMap[state.settings.basedOn]];
    if (state.settings.reverse) parts.push("Rev");
    elSettingsSummary.textContent = parts.join(" \u00B7 ");
  }

  elSearch.addEventListener("input", function () {
    state.search = elSearch.value;
    elClearSearch.classList.toggle("hidden", !state.search);
    renderGrid();
  });

  elClearSearch.addEventListener("click", function () {
    elSearch.value = "";
    state.search = "";
    elClearSearch.classList.add("hidden");
    renderGrid();
  });

  elBtnFavFilter.addEventListener("click", function () {
    state.favoritesOnly = !state.favoritesOnly;
    elBtnFavFilter.classList.toggle("active", state.favoritesOnly);
    elBtnFavFilter.setAttribute("aria-pressed", state.favoritesOnly ? "true" : "false");
    renderGrid();
  });

  elBtnAutoPlay.addEventListener("click", function () {
    if (prefersReducedMotion) {
      state.autoPlayAll = false;
      elBtnAutoPlay.classList.remove("active");
      elBtnAutoPlay.setAttribute("aria-pressed", "false");
      setStatus("Auto-play is disabled while system Reduced Motion is enabled.", "warn");
      return;
    }
    state.autoPlayAll = !state.autoPlayAll;
    elBtnAutoPlay.classList.toggle("active", state.autoPlayAll);
    elBtnAutoPlay.setAttribute("aria-pressed", state.autoPlayAll ? "true" : "false");
    renderGrid();
  });

  elBtnClearLayer.addEventListener("click", clearSelectedLayers);

  elBtnResetFilters.addEventListener("click", function () {
    state.category = "all";
    state.search = "";
    state.favoritesOnly = false;
    elSearch.value = "";
    elClearSearch.classList.add("hidden");
    elBtnFavFilter.classList.remove("active");
    elBtnFavFilter.setAttribute("aria-pressed", "false");
    renderCategories();
    renderGrid();
  });

  elBtnToggleSettings.addEventListener("click", function () {
    var expanded = elBtnToggleSettings.getAttribute("aria-expanded") === "true";
    elBtnToggleSettings.setAttribute("aria-expanded", String(!expanded));
    elDrawerBody.classList.toggle("hidden", expanded);
  });

  elOptBasedOn.addEventListener("change", function () {
    state.settings.basedOn = elOptBasedOn.value;
    updateSettingsSummary();
  });

  elOptDuration.addEventListener("input", function () {
    var v = parseFloat(elOptDuration.value);
    state.settings.duration = v;
    elValDuration.textContent = v > 0 ? v.toFixed(2) + "s" : "Auto";
    updateSettingsSummary();
  });

  elOptStagger.addEventListener("input", function () {
    var v = parseInt(elOptStagger.value, 10);
    state.settings.stagger = v;
    elValStagger.textContent = v >= 0 ? v + "%" : "Auto";
    updateSettingsSummary();
  });

  elOptReverse.addEventListener("change", function () {
    state.settings.reverse = elOptReverse.checked;
    updateSettingsSummary();
  });

  // ==================== GITHUB 1-CLICK AUTO-UPDATER ====================
  function loadToken() {
    try {
      return (localStorage.getItem(STORAGE_TOKEN) || "").trim();
    } catch (e) {
      return "";
    }
  }

  function saveToken(val) {
    try {
      var clean = String(val || "").trim();
      if (clean) localStorage.setItem(STORAGE_TOKEN, clean);
      else localStorage.removeItem(STORAGE_TOKEN);
    } catch (e) {}
  }

  function isValidToken(val) {
    var clean = String(val || "").trim();
    if (!clean) return true;
    return /^[\x21-\x7E]+$/.test(clean);
  }

  function isRepoConfigured() {
    return (
      typeof config.githubRepo === "string" &&
      config.githubRepo.indexOf("YOUR_USERNAME") === -1 &&
      /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(config.githubRepo)
    );
  }

  function parseSemver(v) {
    var raw = String(v || "0.0.0").trim().replace(/^v/i, "");
    var dashIdx = raw.indexOf("-");
    var core = dashIdx === -1 ? raw : raw.slice(0, dashIdx);
    var pre = dashIdx === -1 ? "" : raw.slice(dashIdx + 1).split("+")[0];
    core = core.split("+")[0];
    var nums = core.split(".").map(function (seg) {
      var n = /^\d+$/.test(seg) ? parseInt(seg, 10) : 0;
      return isFinite(n) ? n : 0;
    });
    return {
      major: nums[0] || 0,
      minor: nums[1] || 0,
      patch: nums[2] || 0,
      pre: pre ? pre.split(".") : []
    };
  }

  function compareSemver(a, b) {
    var pa = parseSemver(a);
    var pb = parseSemver(b);
    if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
    if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
    if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

    var aPre = pa.pre;
    var bPre = pb.pre;
    if (aPre.length === 0 && bPre.length === 0) return 0;
    if (aPre.length === 0) return 1;  // release > prerelease
    if (bPre.length === 0) return -1; // prerelease < release

    var maxLen = Math.max(aPre.length, bPre.length);
    for (var i = 0; i < maxLen; i++) {
      if (i >= aPre.length) return -1;
      if (i >= bPre.length) return 1;
      var sa = aPre[i];
      var sb = bPre[i];
      if (sa === sb) continue;
      var aNum = /^\d+$/.test(sa);
      var bNum = /^\d+$/.test(sb);
      if (aNum && bNum) {
        var na = parseInt(sa, 10);
        var nb = parseInt(sb, 10);
        return na > nb ? 1 : -1;
      }
      if (aNum) return -1; // numeric < alphanumeric per semver
      if (bNum) return 1;
      return sa > sb ? 1 : -1;
    }
    return 0;
  }

  function fetchWithTimeout(url, options, timeoutMs) {
    var ms = timeoutMs || 15000;
    if (typeof window.AbortController === "function") {
      var ctrl = new window.AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, ms);
      var opts = Object.assign({}, options || {}, { signal: ctrl.signal });
      return fetch(url, opts).then(
        function (r) { clearTimeout(timer); return r; },
        function (e) { clearTimeout(timer); throw e; }
      );
    }
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) {
          done = true;
          reject(new Error("Request timed out"));
        }
      }, ms);
      fetch(url, options || {}).then(
        function (r) { if (!done) { done = true; clearTimeout(timer); resolve(r); } },
        function (e) { if (!done) { done = true; clearTimeout(timer); reject(e); } }
      );
    });
  }

  function encodeRepoPath(relPath) {
    var clean = String(relPath || "").replace(/\\/g, "/");
    if (!clean || clean.charAt(0) === "/") {
      throw new Error("Invalid update path: " + relPath);
    }
    var segs = clean.split("/");
    for (var i = 0; i < segs.length; i++) {
      if (!segs[i] || segs[i] === "." || segs[i] === "..") {
        throw new Error("Unsafe update path: " + relPath);
      }
    }
    return segs.map(encodeURIComponent).join("/");
  }

  function fetchLatestSha() {
    var token = loadToken();
    if (!isValidToken(token)) {
      return Promise.reject(new Error("Update Token contains invalid non-ASCII characters."));
    }
    var branch = config.branch || "main";
    var url = "https://api.github.com/repos/" + config.githubRepo + "/commits/" + encodeURIComponent(branch);
    var headers = {
      "Accept": "application/vnd.github.sha",
      "X-GitHub-Api-Version": "2022-11-28"
    };
    if (token) {
      headers["Authorization"] = "Bearer " + token;
    }
    return fetchWithTimeout(url, { headers: headers, cache: "no-store" }, 12000)
      .then(function (resp) {
        if (!resp.ok) {
          if ((resp.status === 404 || resp.status === 401 || resp.status === 403) && !token) {
            throw new Error("Private repo or GitHub API limit (HTTP " + resp.status + "). Add a read-only Update Token in Apply Settings.");
          }
          if (resp.status === 401 || resp.status === 403) {
            throw new Error("Invalid or expired Update Token (HTTP " + resp.status + ").");
          }
          throw new Error("Could not resolve latest commit SHA (HTTP " + resp.status + ").");
        }
        return resp.text().then(function (sha) {
          var clean = String(sha || "").trim();
          if (!/^[0-9a-f]{7,40}$/i.test(clean)) {
            throw new Error("Unexpected commit SHA received from GitHub.");
          }
          return clean;
        });
      });
  }

  function fetchRepoFile(relPath, refOverride) {
    var token = loadToken();
    if (!isValidToken(token)) {
      return Promise.reject(new Error("Update Token contains invalid non-ASCII characters."));
    }
    var encodedPath;
    try {
      encodedPath = encodeRepoPath(relPath);
    } catch (pathErr) {
      return Promise.reject(pathErr);
    }
    var ref = refOverride || config.branch || "main";
    if (token) {
      var apiUrl = "https://api.github.com/repos/" + config.githubRepo + "/contents/" + encodedPath + "?ref=" + encodeURIComponent(ref);
      return fetchWithTimeout(apiUrl, {
        cache: "no-store",
        headers: {
          "Authorization": "Bearer " + token,
          "Accept": "application/vnd.github.raw+json",
          "X-GitHub-Api-Version": "2022-11-28"
        }
      }, 15000);
    }
    var rawUrl = "https://raw.githubusercontent.com/" + config.githubRepo + "/" + encodeURIComponent(ref) + "/" + encodedPath;
    return fetchWithTimeout(rawUrl, { cache: "no-store" }, 15000);
  }

  function validateDownloadedFile(relPath, content) {
    var txt = String(content || "");
    var trimmed = txt.trim();
    if (trimmed.length < 10) {
      throw new Error("Downloaded file is empty or truncated: " + relPath);
    }
    if (/\.json$/i.test(relPath)) {
      var parsed = JSON.parse(txt);
      if (relPath === "package.json" && (!parsed || typeof parsed.version !== "string")) {
        throw new Error("Invalid package.json downloaded.");
      }
    } else if (/\.js$/i.test(relPath)) {
      if (/^<!doctype\s+html|^<html/i.test(trimmed)) {
        throw new Error("Unexpected HTML error page received for " + relPath);
      }
      try {
        // Syntax-only parse check for classic JS files (does not execute)
        new Function(txt);
      } catch (syntaxErr) {
        throw new Error("Invalid JavaScript downloaded for " + relPath + ": " + syntaxErr.message);
      }
    } else if (/\.jsx$/i.test(relPath)) {
      if (/^<!doctype\s+html|^<html|^\{/i.test(trimmed)) {
        throw new Error("Unexpected error body received for " + relPath);
      }
      if (relPath === "host/index.jsx" && txt.indexOf("function TextComposer_") === -1) {
        throw new Error("Incomplete host/index.jsx downloaded.");
      }
    } else if (/\.css$/i.test(relPath)) {
      if (/^<!doctype\s+html|^<html|^\{/i.test(trimmed)) {
        throw new Error("Unexpected error body received for " + relPath);
      }
    } else if (/\.xml$/i.test(relPath)) {
      if (/^<!doctype\s+html|^<html/i.test(trimmed) || txt.indexOf("</ExtensionManifest>") === -1) {
        throw new Error("Invalid or incomplete XML manifest downloaded: " + relPath);
      }
    } else if (/\.html$/i.test(relPath)) {
      if (txt.toLowerCase().indexOf("</html>") === -1) {
        throw new Error("Incomplete HTML file downloaded: " + relPath);
      }
    }
  }

  var latestRemoteRef = "";

  function getNodeRequire() {
    if (window.cep_node && typeof window.cep_node.require === "function") return window.cep_node.require;
    if (typeof window.require === "function") return window.require;
    return null;
  }

  function checkForUpdates(silent, forceUpdate) {
    if (isUpdating) {
      if (!silent) setStatus("Update already in progress.", "warn");
      return;
    }
    if (isChecking) return;

    if (!isRepoConfigured()) {
      if (!silent) {
        setStatus("Set a valid GitHub owner/repo in client/config.js to enable 1-click updates.", "warn");
      }
      return;
    }

    isChecking = true;
    if (!silent) {
      elBtnUpdate.classList.add("spinning");
      setStatus("Checking GitHub (" + config.githubRepo + ") for updates...", "");
    }

    fetchLatestSha()
      .then(function (ref) {
        latestRemoteRef = ref;
        return fetchRepoFile("package.json", ref);
      })
      .then(function (resp) {
        if (!resp.ok) {
          if ((resp.status === 404 || resp.status === 401 || resp.status === 403) && !loadToken()) {
            throw new Error("Private repo: paste your read-only Update Token in Apply Settings.");
          }
          if (resp.status === 401 || resp.status === 403) {
            throw new Error("Invalid or expired Update Token (HTTP " + resp.status + ").");
          }
          throw new Error("HTTP " + resp.status);
        }
        return resp.text().then(function (txt) {
          validateDownloadedFile("package.json", txt);
          return JSON.parse(txt);
        });
      })
      .then(function (remotePkg) {
        isChecking = false;
        var remoteVer = remotePkg.version || "1.0.0";
        var hasNewer = compareSemver(remoteVer, config.version) > 0;

        if (hasNewer) {
          pendingRemoteVersion = remoteVer;
          elUpdateDot.classList.remove("hidden");
          elBtnUpdate.title = "Update available: v" + remoteVer + " (click to install)";
          if (elUpdateBanner && elUpdateBannerText) {
            elUpdateBannerText.textContent = "Update v" + remoteVer + " available";
            elUpdateBanner.classList.remove("hidden");
          }
          if (silent) {
            setStatus("Update v" + remoteVer + " is available. Click Install update to apply.", "ok");
          }
        }

        if (silent) return;

        if (!hasNewer && !forceUpdate) {
          elBtnUpdate.classList.remove("spinning");
          setStatus("Nyx Text Composer v" + config.version + " is up to date.", "ok");
          return;
        }

        performUpdate(remoteVer, latestRemoteRef);
      })
      .catch(function (err) {
        isChecking = false;
        if (!silent) {
          elBtnUpdate.classList.remove("spinning");
          setStatus("Update check failed: " + err.message, "err");
        }
      });
  }

  function performUpdate(remoteVer, refOverride) {
    if (isUpdating) {
      setStatus("Update already in progress.", "warn");
      return;
    }
    if (!isRepoConfigured()) {
      elBtnUpdate.classList.remove("spinning");
      setStatus("Set a valid GitHub owner/repo in client/config.js to enable updates.", "warn");
      return;
    }
    var nodeReq = getNodeRequire();
    if (!nodeReq || !csInterface.isCEP()) {
      elBtnUpdate.classList.remove("spinning");
      setStatus("Update v" + remoteVer + " available! Open inside After Effects to auto-install.", "warn");
      return;
    }

    var fs = nodeReq("fs");
    var path = nodeReq("path");
    var extRoot = csInterface.getSystemPath("extension");
    if (!extRoot) {
      elBtnUpdate.classList.remove("spinning");
      setStatus("Could not locate extension install folder.", "err");
      return;
    }

    var resolvedRoot = path.resolve(extRoot);
    var files = config.updateFiles || [];
    var targetRef = refOverride || latestRemoteRef;
    if (!targetRef || !/^[0-9a-f]{7,40}$/i.test(targetRef)) {
      elBtnUpdate.classList.remove("spinning");
      setStatus("Update aborted: commit SHA not pinned. Click Check for updates again.", "err");
      return;
    }
    isUpdating = true;
    setStatus("Downloading v" + remoteVer + " (" + files.length + " files)...", "");

    Promise.all(
      files.map(function (relPath) {
        var resolvedTarget = path.resolve(resolvedRoot, relPath);
        var relCheck = path.relative(resolvedRoot, resolvedTarget);
        if (!relCheck || relCheck === ".." || relCheck.indexOf(".." + path.sep) === 0 || path.isAbsolute(relCheck)) {
          return Promise.reject(new Error("Unsafe update path blocked: " + relPath));
        }
        return fetchRepoFile(relPath, targetRef).then(function (r) {
          if (!r.ok) throw new Error("Failed " + relPath + " (HTTP " + r.status + ")");
          return r.text().then(function (txt) {
            validateDownloadedFile(relPath, txt);
            return { relPath: relPath, fullPath: resolvedTarget, content: txt };
          });
        });
      })
    )
      .then(function (downloaded) {
        // Ensure downloaded client/config.js matches package.json version to avoid update loops
        var cfgItem = null;
        for (var c = 0; c < downloaded.length; c++) {
          if (downloaded[c].relPath === "client/config.js") {
            cfgItem = downloaded[c];
            break;
          }
        }
        if (cfgItem) {
          var cfgVerMatch = cfgItem.content.match(/version\s*:\s*["']([^"']+)["']/);
          if (!cfgVerMatch || cfgVerMatch[1] !== remoteVer) {
            throw new Error(
              "Version mismatch in update payload (package.json v" +
                remoteVer +
                " vs client/config.js v" +
                (cfgVerMatch ? cfgVerMatch[1] : "unknown") +
                ")."
            );
          }
        }
        var manifestItem = null;
        for (var mIdx = 0; mIdx < downloaded.length; mIdx++) {
          if (downloaded[mIdx].relPath === "CSXS/manifest.xml") {
            manifestItem = downloaded[mIdx];
            break;
          }
        }
        if (manifestItem) {
          var bundleMatch = manifestItem.content.match(/ExtensionBundleVersion\s*=\s*["']([^"']+)["']/);
          var extTagMatch = manifestItem.content.match(/<Extension\b[^>]*\bVersion\s*=\s*["']([^"']+)["'][^>]*>/);
          if (!bundleMatch || bundleMatch[1] !== remoteVer || !extTagMatch || extTagMatch[1] !== remoteVer) {
            throw new Error(
              "Version mismatch in CSXS/manifest.xml (expected v" +
                remoteVer +
                ", got bundle=" +
                (bundleMatch ? bundleMatch[1] : "unknown") +
                ", ext=" +
                (extTagMatch ? extTagMatch[1] : "unknown") +
                ")."
            );
          }
        }

        // Backup existing files in memory so we can roll back safely if any write/rename fails
        var backups = [];
        downloaded.forEach(function (item) {
          var existed = fs.existsSync(item.fullPath);
          backups.push({
            fullPath: item.fullPath,
            existed: existed,
            content: existed ? fs.readFileSync(item.fullPath, "utf8") : null
          });
        });

        var attemptedCount = 0;
        var tmpPaths = [];
        var stamp = Date.now() + "_" + Math.floor(Math.random() * 10000);
        try {
          downloaded.forEach(function (item, idx) {
            var dir = path.dirname(item.fullPath);
            if (!fs.existsSync(dir)) {
              fs.mkdirSync(dir, { recursive: true });
            }
            var tmpPath = item.fullPath + ".nyx_" + stamp + "_" + idx + ".tmp";
            tmpPaths.push(tmpPath);
            fs.writeFileSync(tmpPath, item.content, "utf8");
            attemptedCount = idx + 1;
            fs.renameSync(tmpPath, item.fullPath);
          });
        } catch (writeErr) {
          // Roll back every attempted file (including the one whose rename/write failed)
          for (var b = 0; b < attemptedCount; b++) {
            try {
              if (backups[b].existed) {
                fs.writeFileSync(backups[b].fullPath, backups[b].content, "utf8");
              } else if (fs.existsSync(backups[b].fullPath)) {
                fs.unlinkSync(backups[b].fullPath);
              }
            } catch (rbErr) {}
          }
          throw new Error("Write failed (rolled back safely): " + writeErr.message);
        } finally {
          for (var t = 0; t < tmpPaths.length; t++) {
            try {
              if (fs.existsSync(tmpPaths[t])) fs.unlinkSync(tmpPaths[t]);
            } catch (tmpErr) {}
          }
        }

        // Hot-reload ExtendScript host file inside After Effects
        var jsxPath = escapeForEvalScriptDouble(path.join(resolvedRoot, "host", "index.jsx").replace(/\\/g, "/"));
        csInterface.evalScript('$.evalFile("' + jsxPath + '")', function (evalRes) {
          isUpdating = false;
          elBtnUpdate.classList.remove("spinning");
          if (evalRes === "EvalScript error." || /^Error\b/i.test(String(evalRes || ""))) {
            setStatus("Files updated to v" + remoteVer + ", but host reload failed. Restart After Effects.", "err");
            return;
          }
          setStatus("Updated to v" + remoteVer + "! Reloading panel...", "ok");
          setTimeout(function () {
            window.location.reload();
          }, 600);
        });
      })
      .catch(function (err) {
        isUpdating = false;
        elBtnUpdate.classList.remove("spinning");
        setStatus("Update failed: " + err.message, "err");
      });
  }

  if (elOptGithubToken) {
    elOptGithubToken.value = loadToken();
    elOptGithubToken.addEventListener("change", function () {
      var rawTok = elOptGithubToken.value;
      if (!isValidToken(rawTok)) {
        setStatus("Update Token must contain only printable ASCII characters.", "err");
        return;
      }
      saveToken(rawTok);
      setStatus(rawTok.trim() ? "Update Token saved locally." : "Update Token cleared.", "ok");
    });
  }

  if (elBtnUpdate) {
    elBtnUpdate.addEventListener("click", function (e) {
      if (isUpdating) {
        setStatus("Update already in progress.", "warn");
        return;
      }
      if (elOptGithubToken && isValidToken(elOptGithubToken.value)) saveToken(elOptGithubToken.value);
      checkForUpdates(false, !!e.shiftKey);
    });
  }

  if (elBtnInstallUpdate) {
    elBtnInstallUpdate.addEventListener("click", function () {
      if (isUpdating) {
        setStatus("Update already in progress.", "warn");
        return;
      }
      if (elOptGithubToken && isValidToken(elOptGithubToken.value)) saveToken(elOptGithubToken.value);
      if (pendingRemoteVersion && latestRemoteRef) {
        elBtnUpdate.classList.add("spinning");
        performUpdate(pendingRemoteVersion, latestRemoteRef);
      } else {
        checkForUpdates(false, false);
      }
    });
  }

  if (elBtnDismissUpdate) {
    elBtnDismissUpdate.addEventListener("click", function () {
      if (elUpdateBanner) elUpdateBanner.classList.add("hidden");
    });
  }

  // ==================== NUMBER COUNTER SETTINGS MODAL ====================
  function readCounterInputs(strict) {
    var startRaw = String(elCntStart.value || "").trim();
    var endRaw = String(elCntEnd.value || "").trim();
    var start = startRaw === "" ? NaN : parseFloat(startRaw);
    var end = endRaw === "" ? NaN : parseFloat(endRaw);
    var dec = parseInt(elCntDecimals.value, 10);

    if (strict) {
      if (!isFinite(start)) {
        return { error: "Enter a valid finite Start number." };
      }
      if (!isFinite(end)) {
        return { error: "Enter a valid finite End number." };
      }
    } else {
      if (!isFinite(start)) start = 0;
      if (!isFinite(end)) end = 0;
    }

    if (isNaN(dec) || dec < 0) dec = 0;
    if (dec > 6) dec = 6;
    var sep = elCntSeparator.value;
    if (sep !== "dot" && sep !== "none") sep = "comma";
    return {
      start: start,
      end: end,
      prefix: String(elCntPrefix.value || "").slice(0, MAX_COUNTER_AFFIX),
      suffix: String(elCntSuffix.value || "").slice(0, MAX_COUNTER_AFFIX),
      decimals: dec,
      separator: sep
    };
  }

  function updateCounterModalPreview() {
    if (!elCounterPreviewText) return;
    var v = readCounterInputs(false);
    var sText = formatCounterValue(v.start, v.decimals, v.separator, v.prefix, v.suffix);
    var eText = formatCounterValue(v.end, v.decimals, v.separator, v.prefix, v.suffix);
    elCounterPreviewText.textContent = sText + " \u2192 " + eText;
  }

  function getModalFocusables() {
    if (!elCounterModal) return [];
    return Array.prototype.slice.call(
      elCounterModal.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])')
    );
  }

  function findCounterGearBtn(presetId) {
    if (!elGrid) return null;
    var cards = elGrid.querySelectorAll(".preset-card");
    for (var i = 0; i < cards.length; i++) {
      if (cards[i]._tcPreset && (presetId ? cards[i]._tcPreset.id === presetId : cards[i]._tcPreset.isCounter)) {
        return cards[i].querySelector(".counter-edit-btn");
      }
    }
    return null;
  }

  function openCounterModal(preset, triggerEl) {
    if (!elCounterModal) return;
    activeCounterPreset = preset;
    counterReturnFocusEl = triggerEl || null;
    counterModalOpen = true;
    counterModalGen++;
    if (elBtnCounterFromLayer) elBtnCounterFromLayer.disabled = false;
    elCntStart.value = String(state.counter.start);
    elCntEnd.value = String(state.counter.end);
    elCntPrefix.value = state.counter.prefix;
    elCntSuffix.value = state.counter.suffix;
    elCntDecimals.value = String(state.counter.decimals);
    elCntSeparator.value = state.counter.separator;
    updateCounterModalPreview();
    elCounterModal.classList.remove("hidden");
    elCntEnd.focus();
    elCntEnd.select();
  }

  function closeCounterModal(restoreAfterRebuild) {
    if (!elCounterModal) return;
    counterModalOpen = false;
    counterModalGen++;
    if (elBtnCounterFromLayer) elBtnCounterFromLayer.disabled = false;
    elCounterModal.classList.add("hidden");
    var targetEl = restoreAfterRebuild
      ? findCounterGearBtn(activeCounterPreset ? activeCounterPreset.id : null)
      : counterReturnFocusEl;
    if (targetEl && document.contains(targetEl) && typeof targetEl.focus === "function") {
      targetEl.focus();
    }
    counterReturnFocusEl = null;
  }

  function commitCounterModal(shouldApply) {
    var vals = readCounterInputs(true);
    if (vals.error) {
      setStatus(vals.error, "warn");
      if (!isFinite(parseFloat(String(elCntStart.value || "").trim()))) elCntStart.focus();
      else elCntEnd.focus();
      return;
    }
    state.counter = {
      start: vals.start,
      end: vals.end,
      prefix: vals.prefix,
      suffix: vals.suffix,
      decimals: vals.decimals,
      separator: vals.separator,
      useCustom: true
    };
    saveCounterConfig();
    renderGrid();
    var targetPreset = activeCounterPreset || presets.filter(function (p) { return p.isCounter; })[0];
    closeCounterModal(true);
    if (shouldApply && targetPreset) {
      applyPreset(targetPreset, "counter");
    } else {
      setStatus(
        "Counter saved: " +
          formatCounterValue(vals.start, vals.decimals, vals.separator, vals.prefix, vals.suffix) +
          " \u2192 " +
          formatCounterValue(vals.end, vals.decimals, vals.separator, vals.prefix, vals.suffix),
        "ok"
      );
    }
  }

  if (elCounterModal) {
    [elCntStart, elCntEnd, elCntPrefix, elCntSuffix, elCntDecimals].forEach(function (inp) {
      if (inp) inp.addEventListener("input", updateCounterModalPreview);
    });
    if (elCntSeparator) elCntSeparator.addEventListener("change", updateCounterModalPreview);

    if (elBtnCloseCounterModal) elBtnCloseCounterModal.addEventListener("click", function () { closeCounterModal(false); });
    if (elBtnCounterCancel) elBtnCounterCancel.addEventListener("click", function () { closeCounterModal(false); });
    if (elBtnCounterSave) elBtnCounterSave.addEventListener("click", function () { commitCounterModal(false); });
    if (elBtnCounterApply) elBtnCounterApply.addEventListener("click", function () { commitCounterModal(true); });

    if (elBtnCounterResetAuto) {
      elBtnCounterResetAuto.addEventListener("click", function () {
        state.counter = Object.assign({}, DEFAULT_COUNTER);
        saveCounterConfig();
        renderGrid();
        closeCounterModal(true);
        setStatus("Number Counter reset to auto-read from selected Text Layer.", "ok");
      });
    }

    if (elBtnCounterFromLayer) {
      elBtnCounterFromLayer.addEventListener("click", function () {
        if (!csInterface.isCEP()) {
          setStatus("Open inside After Effects to read text from a selected layer.", "warn");
          return;
        }
        if (elBtnCounterFromLayer.disabled) return;
        var reqGen = counterModalGen;
        var reqId = ++counterReadReqId;
        elBtnCounterFromLayer.disabled = true;
        setStatus("Reading selected Text Layer...", "");

        csInterface.evalScript("TextComposer_readSelectedText()", function (rawResult) {
          if (reqId !== counterReadReqId) return;
          elBtnCounterFromLayer.disabled = false;
          if (!counterModalOpen || reqGen !== counterModalGen) return;
          if (isEvalScriptError(rawResult)) {
            setStatus("ExtendScript error while reading selected Text Layer.", "err");
            return;
          }
          try {
            var res = JSON.parse(rawResult);
            if (!res || !res.ok) {
              setStatus((res && res.message) || "Select a Text Layer first.", "warn");
              return;
            }
            var parsed = parseCounterText(res.message);
            if (!parsed) {
              setStatus("No number found in selected layer text.", "warn");
              return;
            }
            elCntStart.value = "0";
            elCntEnd.value = String(parsed.end);
            elCntPrefix.value = parsed.prefix.slice(0, MAX_COUNTER_AFFIX);
            elCntSuffix.value = parsed.suffix.slice(0, MAX_COUNTER_AFFIX);
            elCntDecimals.value = String(parsed.decimals);
            elCntSeparator.value = parsed.separator;
            updateCounterModalPreview();
            setStatus("Loaded values from selected Text Layer.", "ok");
          } catch (e) {
            setStatus("Could not read selected Text Layer.", "err");
          }
        });
      });
    }

    elCounterModal.addEventListener("click", function (e) {
      if (e.target === elCounterModal) closeCounterModal(false);
    });

    document.addEventListener("keydown", function (e) {
      if (!counterModalOpen || elCounterModal.classList.contains("hidden")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeCounterModal(false);
        return;
      }
      if (e.key === "Tab") {
        var focusables = getModalFocusables();
        if (focusables.length === 0) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !elCounterModal.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last || !elCounterModal.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    });
  }

  // ==================== THEME SWITCHER ====================
  function applyTheme(themeId) {
    var valid = { "nyx-plum": 1, "obsidian-amber": 1, "slate-sage": 1, "swiss-paper": 1 };
    var chosen = valid[themeId] ? themeId : "nyx-plum";
    currentTheme = chosen;
    document.documentElement.setAttribute("data-theme", chosen);
    if (elOptTheme) elOptTheme.value = chosen;
    try {
      localStorage.setItem(STORAGE_THEME, chosen);
    } catch (e) {}
  }

  function loadTheme() {
    try {
      return localStorage.getItem(STORAGE_THEME) || "nyx-plum";
    } catch (e) {
      return "nyx-plum";
    }
  }

  if (elOptTheme) {
    elOptTheme.addEventListener("change", function () {
      applyTheme(elOptTheme.value);
      setStatus("Panel theme switched to " + elOptTheme.options[elOptTheme.selectedIndex].text + ".", "ok");
    });
  }

  if (elTabTransitions) {
    elTabTransitions.addEventListener("click", function () {
      state.viewMode = "transitions";
      updateModeTabs();
      renderCategories();
      renderGrid();
    });
  }

  if (elTabLoops) {
    elTabLoops.addEventListener("click", function () {
      state.viewMode = "loops";
      updateModeTabs();
      renderCategories();
      renderGrid();
    });
  }

  // Init
  applyTheme(loadTheme());
  updateModeTabs();
  renderCategories();
  renderGrid();
  updateSettingsSummary();

  if (!csInterface.isCEP()) {
    setStatus("Browser preview mode: hover or focus cards to preview. Open in After Effects to apply.", "warn");
  } else {
    checkForUpdates(true, false);
  }
})();
