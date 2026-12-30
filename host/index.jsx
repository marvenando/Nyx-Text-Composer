/**
 * Text Composer - After Effects ExtendScript Host Engine (ES3 Compatible)
 * Supports After Effects 2022 - 2026+ (JavaScript & Legacy Expression Engines).
 *
 * Non-destructive architecture:
 *  - [TC IN] / [TC OUT] Text Animators + Expression Selectors anchored to inPoint / outPoint.
 *  - [TC FX] Continuous Loop / Wiggle / Wave / Hue modifiers (stack with IN & OUT).
 *  - [TC NUM] Expression-driven Number Counter / Odometer on Source Text.
 *  - [TC BG] Auto-sizing parented Shape Layers (Box, Highlighter, Underline).
 *  - [TC Mask] Dynamic auto-sizing Mask for Mask Reveal presets.
 */

var TC_PREFIX_IN = "[TC IN]";
var TC_PREFIX_OUT = "[TC OUT]";
var TC_PREFIX_FX = "[TC FX]";
var TC_PREFIX_FX_EFX = "[TC FX EFX]";
var TC_PREFIX_NUM = "[TC NUM]";
var TC_PREFIX_TERM = "[TC TERM]";
var TC_PREFIX_EFX = "[TC EFX]";
var TC_PREFIX_BG = "[TC BG]";
var TC_PREFIX_RGB = "[TC RGB]";
var TC_MASK_NAME = "[TC Mask]";

// ==================== ES3 SAFE JSON & VALUE HELPERS ====================
function tc_num(val, fallback) {
    return (typeof val === "number" && isFinite(val)) ? val : fallback;
}

function tc_isValidColor(rgba) {
    if (!rgba || rgba.length !== 4) return false;
    for (var i = 0; i < 4; i++) {
        if (typeof rgba[i] !== "number" || !isFinite(rgba[i])) return false;
    }
    return true;
}

function tc_truncateSafe(str, maxLen) {
    var s = String(str);
    if (s.length <= maxLen) return s;
    var cut = maxLen;
    var prevCode = s.charCodeAt(cut - 1);
    if (prevCode >= 0xD800 && prevCode <= 0xDBFF) {
        cut--;
    }
    return s.slice(0, cut);
}

function tc_escapeStr(s) {
    return String(s)
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\x08/g, "\\b")
        .replace(/\x0c/g, "\\f")
        .replace(/\r/g, "\\r")
        .replace(/\n/g, "\\n")
        .replace(/\t/g, "\\t")
        .replace(/[\x00-\x1f]/g, function (ch) {
            var h = ch.charCodeAt(0).toString(16);
            return "\\u" + ("0000" + h).slice(-4);
        })
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029");
}

function tc_jsonResponse(ok, message) {
    return '{"ok":' + (ok ? "true" : "false") + ',"message":"' + tc_escapeStr(message) + '"}';
}

function tc_parseJSON(str) {
    if (typeof str !== "string") {
        throw new Error("JSON input must be a string.");
    }
    var pos = 0;
    var len = str.length;
    var MAX_DEPTH = 64;

    function skipWS() {
        while (pos < len) {
            var ch = str.charCodeAt(pos);
            if (ch === 32 || ch === 9 || ch === 10 || ch === 13) {
                pos++;
            } else {
                break;
            }
        }
    }

    function parseString() {
        if (str.charAt(pos) !== '"') {
            throw new Error("Expected string at position " + pos);
        }
        pos++;
        var out = "";
        while (pos < len) {
            var ch = str.charAt(pos);
            var code = str.charCodeAt(pos);
            if (ch === '"') {
                pos++;
                return out;
            }
            if (code < 0x20) {
                throw new Error("Unescaped control character in string at position " + pos);
            }
            if (ch === "\\") {
                pos++;
                if (pos >= len) {
                    throw new Error("Unterminated escape sequence.");
                }
                var esc = str.charAt(pos);
                if (esc === '"') { out += '"'; pos++; }
                else if (esc === "\\") { out += "\\"; pos++; }
                else if (esc === "/") { out += "/"; pos++; }
                else if (esc === "b") { out += "\b"; pos++; }
                else if (esc === "f") { out += "\f"; pos++; }
                else if (esc === "n") { out += "\n"; pos++; }
                else if (esc === "r") { out += "\r"; pos++; }
                else if (esc === "t") { out += "\t"; pos++; }
                else if (esc === "u") {
                    if (pos + 4 >= len) {
                        throw new Error("Invalid \\u escape at position " + pos);
                    }
                    var hex = str.slice(pos + 1, pos + 5);
                    if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
                        throw new Error("Invalid hex digits in \\u escape at position " + pos);
                    }
                    out += String.fromCharCode(parseInt(hex, 16));
                    pos += 5;
                } else {
                    throw new Error("Invalid escape character '\\" + esc + "' at position " + pos);
                }
            } else {
                out += ch;
                pos++;
            }
        }
        throw new Error("Unterminated string.");
    }

    function parseNumber() {
        var start = pos;
        if (str.charAt(pos) === "-") pos++;
        if (pos >= len) throw new Error("Invalid number at position " + start);
        if (str.charAt(pos) === "0") {
            pos++;
        } else if (str.charCodeAt(pos) >= 49 && str.charCodeAt(pos) <= 57) {
            while (pos < len && str.charCodeAt(pos) >= 48 && str.charCodeAt(pos) <= 57) pos++;
        } else {
            throw new Error("Invalid number at position " + start);
        }
        if (pos < len && str.charAt(pos) === ".") {
            pos++;
            var fracStart = pos;
            while (pos < len && str.charCodeAt(pos) >= 48 && str.charCodeAt(pos) <= 57) pos++;
            if (pos === fracStart) throw new Error("Invalid fraction in number at position " + start);
        }
        if (pos < len && (str.charAt(pos) === "e" || str.charAt(pos) === "E")) {
            pos++;
            if (pos < len && (str.charAt(pos) === "+" || str.charAt(pos) === "-")) pos++;
            var expStart = pos;
            while (pos < len && str.charCodeAt(pos) >= 48 && str.charCodeAt(pos) <= 57) pos++;
            if (pos === expStart) throw new Error("Invalid exponent in number at position " + start);
        }
        var num = Number(str.slice(start, pos));
        return num;
    }

    function parseArray(depth) {
        if (depth >= MAX_DEPTH) throw new Error("JSON nesting too deep.");
        pos++; // skip '['
        var arr = [];
        skipWS();
        if (pos < len && str.charAt(pos) === "]") {
            pos++;
            return arr;
        }
        while (pos < len) {
            arr.push(parseValue(depth + 1));
            skipWS();
            if (pos >= len) throw new Error("Unterminated array.");
            var sep = str.charAt(pos);
            if (sep === "]") {
                pos++;
                return arr;
            }
            if (sep !== ",") {
                throw new Error("Expected ',' or ']' at position " + pos);
            }
            pos++;
            skipWS();
        }
        throw new Error("Unterminated array.");
    }

    function parseObject(depth) {
        if (depth >= MAX_DEPTH) throw new Error("JSON nesting too deep.");
        pos++; // skip '{'
        var obj = {};
        skipWS();
        if (pos < len && str.charAt(pos) === "}") {
            pos++;
            return obj;
        }
        while (pos < len) {
            if (str.charAt(pos) !== '"') {
                throw new Error("Expected object key string at position " + pos);
            }
            var key = parseString();
            skipWS();
            if (pos >= len || str.charAt(pos) !== ":") {
                throw new Error("Expected ':' at position " + pos);
            }
            pos++;
            var val = parseValue(depth + 1);
            obj[key] = val;
            skipWS();
            if (pos >= len) throw new Error("Unterminated object.");
            var sep = str.charAt(pos);
            if (sep === "}") {
                pos++;
                return obj;
            }
            if (sep !== ",") {
                throw new Error("Expected ',' or '}' at position " + pos);
            }
            pos++;
            skipWS();
        }
        throw new Error("Unterminated object.");
    }

    function parseValue(depth) {
        skipWS();
        if (pos >= len) throw new Error("Unexpected end of JSON input.");
        var ch = str.charAt(pos);
        if (ch === "{") return parseObject(depth);
        if (ch === "[") return parseArray(depth);
        if (ch === '"') return parseString();
        if (ch === "-" || (str.charCodeAt(pos) >= 48 && str.charCodeAt(pos) <= 57)) return parseNumber();
        if (str.slice(pos, pos + 4) === "true") { pos += 4; return true; }
        if (str.slice(pos, pos + 5) === "false") { pos += 5; return false; }
        if (str.slice(pos, pos + 4) === "null") { pos += 4; return null; }
        throw new Error("Unexpected token '" + ch + "' at position " + pos);
    }

    var result = parseValue(0);
    skipWS();
    if (pos !== len) {
        throw new Error("Unexpected trailing content at position " + pos);
    }
    return result;
}

// ==================== CLEANUP HELPERS ====================
function tc_matchesPrefix(name, prefix) {
    if (!name || name.indexOf(prefix) !== 0) return false;
    if (prefix === TC_PREFIX_FX && name.indexOf(TC_PREFIX_FX_EFX) === 0) return false;
    return true;
}

function tc_removeByPrefix(layer, prefix) {
    var textProp = layer.property("ADBE Text Properties");
    if (textProp) {
        var animators = textProp.property("ADBE Text Animators");
        if (animators) {
            for (var i = animators.numProperties; i >= 1; i--) {
                var a = animators.property(i);
                if (a && tc_matchesPrefix(a.name, prefix)) {
                    a.remove();
                }
            }
        }
    }

    var effects = layer.property("ADBE Effect Parade");
    if (effects) {
        for (var j = effects.numProperties; j >= 1; j--) {
            var ef = effects.property(j);
            if (ef && tc_matchesPrefix(ef.name, prefix)) {
                ef.remove();
            }
        }
    }
}

function tc_removeMask(layer) {
    var masks = layer.property("ADBE Mask Parade");
    if (!masks) return;
    for (var i = masks.numProperties; i >= 1; i--) {
        var m = masks.property(i);
        if (m && m.name === TC_MASK_NAME) {
            m.remove();
        }
    }
}

// ==================== TIMELINE MARKERS ("In" / "Out") ====================
function tc_ensureMarker(layer, commentName, targetTime) {
    var mProp = layer.property("ADBE Marker");
    if (!mProp) return;
    for (var i = 1; i <= mProp.numKeys; i++) {
        var mv = mProp.keyValue(i);
        if (mv && mv.comment === commentName) {
            return; // Keep user's existing marker timing when swapping presets
        }
    }
    var layerIn = layer.inPoint;
    var layerOut = Math.max(layerIn, layer.outPoint);
    var layerDur = layerOut - layerIn;
    var pad = layerDur >= 0.1 ? 0.05 : layerDur * 0.5;
    var minT = layerIn + pad;
    var maxT = Math.max(minT, layerOut - pad);
    var t = targetTime < minT ? minT : (targetTime > maxT ? maxT : targetTime);
    if (t < layerIn) t = layerIn;
    if (t > layerOut) t = layerOut;
    mProp.setValueAtTime(t, new MarkerValue(commentName));
}

function tc_removeMarker(layer, commentName) {
    var mProp = layer.property("ADBE Marker");
    if (!mProp) return;
    for (var i = mProp.numKeys; i >= 1; i--) {
        var mv = mProp.keyValue(i);
        if (mv && mv.comment === commentName) {
            mProp.removeKey(i);
        }
    }
}

function tc_isLinkedBg(l, layer) {
    return !!(l && l.parent && l.parent.index === layer.index && l.name.indexOf(TC_PREFIX_BG) === 0);
}

function tc_removeLinkedBg(comp, layer) {
    for (var i = comp.numLayers; i >= 1; i--) {
        var l = comp.layer(i);
        if (tc_isLinkedBg(l, layer)) {
            try {
                if (l.locked) l.locked = false;
                l.remove();
            } catch (e) {}
        }
    }
}

function tc_syncLinkedBg3D(comp, layer) {
    for (var i = comp.numLayers; i >= 1; i--) {
        var l = comp.layer(i);
        if (tc_isLinkedBg(l, layer) && l.threeDLayer !== layer.threeDLayer) {
            try {
                var wasLocked = l.locked;
                if (wasLocked) l.locked = false;
                l.threeDLayer = layer.threeDLayer;
                var tr = l.property("ADBE Transform Group");
                if (tr) {
                    if (layer.threeDLayer) {
                        var isWipe = l.name.indexOf(TC_PREFIX_BG + " WIPEBLOCK") === 0;
                        try { tr.property("ADBE Anchor Point").setValue([0, 0, 0]); } catch (e) {}
                        try { tr.property("ADBE Position").setValue([0, 0, isWipe ? -1 : 1]); } catch (e) {}
                        try { tr.property("ADBE Scale").setValue([100, 100, 100]); } catch (e) {}
                        try { tr.property("ADBE Orientation").setValue([0, 0, 0]); } catch (e) {}
                        try { tr.property("ADBE Rotate X").setValue(0); } catch (e) {}
                        try { tr.property("ADBE Rotate Y").setValue(0); } catch (e) {}
                        try { tr.property("ADBE Rotate Z").setValue(0); } catch (e) {}
                    } else {
                        try { tr.property("ADBE Anchor Point").setValue([0, 0]); } catch (e) {}
                        try { tr.property("ADBE Position").setValue([0, 0]); } catch (e) {}
                        try { tr.property("ADBE Scale").setValue([100, 100]); } catch (e) {}
                        try { tr.property("ADBE Rotate Z").setValue(0); } catch (e) {}
                    }
                }
                if (wasLocked) l.locked = true;
            } catch (e) {}
        }
    }
}

function tc_clearCounter(layer) {
    try {
        var src = layer.property("ADBE Text Properties").property("ADBE Text Document");
        if (src && src.expression && (src.expression.indexOf("/*TC_COUNTER*/") !== -1 || src.expression.indexOf("/*TC_TERMINAL*/") !== -1)) {
            src.expression = "";
        }
    } catch (e) {}
    tc_removeByPrefix(layer, TC_PREFIX_NUM);
    tc_removeByPrefix(layer, TC_PREFIX_TERM);
}

function tc_hasAnimatorTag(layer, tag) {
    var textProp = layer.property("ADBE Text Properties");
    if (!textProp) return false;
    var animators = textProp.property("ADBE Text Animators");
    if (!animators) return false;
    for (var i = 1; i <= animators.numProperties; i++) {
        if (animators.property(i).name.indexOf(tag) !== -1) {
            return true;
        }
    }
    return false;
}

function tc_hasAnyMaskPreset(layer) {
    return tc_hasAnimatorTag(layer, "[M]");
}

// ==================== EFFECT CONTROLS ====================
function tc_addSlider(effects, name, val) {
    var s = effects.addProperty("ADBE Slider Control");
    s.name = name;
    var p = s.property("ADBE Slider Control-0001") || s.property(1);
    if (p) p.setValue(tc_num(val, 0));
    return s;
}

function tc_addCheckbox(effects, name, checked) {
    var c = effects.addProperty("ADBE Checkbox Control");
    c.name = name;
    var p = c.property("ADBE Checkbox Control-0001") || c.property(1);
    if (p) p.setValue(checked ? 1 : 0);
    return c;
}

function tc_addColor(effects, name, rgba) {
    var col = effects.addProperty("ADBE Color Control");
    col.name = name;
    var p = col.property("ADBE Color Control-0001") || col.property(1);
    if (p && tc_isValidColor(rgba)) p.setValue([rgba[0], rgba[1], rgba[2], rgba[3]]);
    return col;
}

function tc_setExprSelector(expSel, basedOnCode, exprStr) {
    var basedOnProp = expSel.property("ADBE Text Range Type2") || expSel.property("Based On") || expSel.property(4);
    if (basedOnProp) {
        try { basedOnProp.setValue(basedOnCode); } catch (e) {}
    }
    var amountProp = expSel.property("ADBE Text Expressible Amount") || expSel.property("Amount") || expSel.property(1);
    if (amountProp) {
        amountProp.expression = exprStr;
    }
}

function tc_setAnchorGrouping(layer, basedOn, centerPivot) {
    try {
        var textProp = layer.property("ADBE Text Properties");
        var moreOpts = textProp.property("ADBE Text More Options");
        var grpProp = moreOpts.property("ADBE Text Anchor Point Option");
        if (grpProp) {
            // 1 = Character, 2 = Word, 3 = Line, 4 = All
            var code = 1;
            if (basedOn === "words") code = 2;
            else if (basedOn === "lines") code = 3;
            else if (basedOn === "all") code = 4;
            grpProp.setValue(code);
        }
        var alignProp = moreOpts.property("ADBE Text Anchor Point Align");
        if (alignProp) {
            alignProp.setValue(centerPivot ? [0, -35] : [0, 0]);
        }
    } catch (e) {}
}

function tc_ensureControls(layer, prefix, cfg) {
    var effects = layer.property("ADBE Effect Parade");
    tc_addSlider(effects, prefix + " Duration (s)", tc_num(cfg.duration, 0.8));
    tc_addSlider(effects, prefix + " Stagger (%)", tc_num(cfg.stagger, 40));
    tc_addSlider(effects, prefix + " Overshoot", tc_num(cfg.overshoot, 0));
    tc_addCheckbox(effects, prefix + " Reverse Order", !!cfg.reverse);
    if (cfg.ae && tc_isValidColor(cfg.ae.accentColor)) {
        tc_addColor(effects, prefix + " Accent Color", cfg.ae.accentColor);
    }
}

// ==================== AUTO-SIZING MASK ====================
function tc_ensureMask(layer) {
    tc_removeMask(layer);
    var masks = layer.property("ADBE Mask Parade");
    if (!masks) return;

    var mask = masks.addProperty("ADBE Mask Atom");
    mask.name = TC_MASK_NAME;
    mask.maskMode = MaskMode.ADD;

    var maskPath = mask.property("ADBE Mask Shape");
    var maskExpr = [
        "var midT = inPoint + (outPoint - inPoint) * 0.5;",
        "var r = sourceRectAtTime(midT, false);",
        "var padX = 20;",
        "var padY = 8;",
        "var l = r.left - padX;",
        "var t = r.top - padY;",
        "var ri = r.left + r.width + padX;",
        "var b = r.top + r.height + padY;",
        "createPath([[l, t], [ri, t], [ri, b], [l, b]], [], [], true);"
    ].join("\n");

    maskPath.expression = maskExpr;
}

// ==================== AUTO-SIZING LINKED SHAPE (BOX / HIGHLIGHTER / UNDERLINE) ====================
function tc_ensureBgShape(comp, layer, shapeType, bgColor, direction) {
    tc_removeLinkedBg(comp, layer);

    var shape = comp.layers.addShape();
    var shortName = tc_truncateSafe(layer.name || "Text", 40);
    shape.name = TC_PREFIX_BG + " " + shapeType.toUpperCase() + " - " + shortName;
    shape.inPoint = layer.inPoint;
    shape.outPoint = layer.outPoint;
    if (shapeType === "wipeBlock") {
        shape.moveBefore(layer);
    } else {
        shape.moveAfter(layer);
    }
    shape.parent = layer;

    // Reset child transform cleanly so scaled, rotated, or 3D text layers stay pixel-aligned
    var tr = shape.property("ADBE Transform Group");
    if (layer.threeDLayer) {
        shape.threeDLayer = true;
        try { tr.property("ADBE Anchor Point").setValue([0, 0, 0]); } catch (e) {}
        try { tr.property("ADBE Position").setValue([0, 0, shapeType === "wipeBlock" ? -1 : 1]); } catch (e) {}
        try { tr.property("ADBE Scale").setValue([100, 100, 100]); } catch (e) {}
        try { tr.property("ADBE Orientation").setValue([0, 0, 0]); } catch (e) {}
        try { tr.property("ADBE Rotate X").setValue(0); } catch (e) {}
        try { tr.property("ADBE Rotate Y").setValue(0); } catch (e) {}
        try { tr.property("ADBE Rotate Z").setValue(0); } catch (e) {}
    } else {
        try { tr.property("ADBE Anchor Point").setValue([0, 0]); } catch (e) {}
        try { tr.property("ADBE Position").setValue([0, 0]); } catch (e) {}
        try { tr.property("ADBE Scale").setValue([100, 100]); } catch (e) {}
        try { tr.property("ADBE Rotate Z").setValue(0); } catch (e) {}
    }

    var effects = shape.property("ADBE Effect Parade");
    tc_addColor(effects, TC_PREFIX_BG + " Color", bgColor || [0.90, 0.34, 0.28, 1]);
    var defPadX = (shapeType === "underline" || shapeType === "horizon") ? 4 : (shapeType === "box" ? 36 : 26);
    var defPadY = shapeType === "horizon" ? 2 : (shapeType === "underline" ? 4 : (shapeType === "box" ? 18 : 14));
    var defRound = (shapeType === "box" || shapeType === "highlighter") ? 6 : (shapeType === "wipeBlock" ? 0 : 2);
    tc_addSlider(effects, TC_PREFIX_BG + " Pad X", defPadX);
    tc_addSlider(effects, TC_PREFIX_BG + " Pad Y", defPadY);
    if (shapeType !== "brackets") {
        tc_addSlider(effects, TC_PREFIX_BG + " Roundness", defRound);
    }

    var contents = shape.property("ADBE Root Vectors Group");
    var grp = contents.addProperty("ADBE Vector Group");
    grp.name = "Auto Shape";

    var grpContents = grp.property("ADBE Vectors Group");

    var useIn = (direction === "in" || direction === "both");
    var useOut = (direction === "out" || direction === "both");

    // Shared progress expression snippet (s in [0..1], synced to parent In / Out markers, safe if unparented)
    var progLines = [
        "if (!thisLayer.hasParent) { value; } else {",
        "var p = thisLayer.parent;",
        "var midT = p.inPoint + (p.outPoint - p.inPoint) * 0.5;",
        "var r = p.sourceRectAtTime(midT, false);",
        'var padX = 20; try { padX = effect("' + TC_PREFIX_BG + ' Pad X")(1); } catch(e) {}',
        'var padY = 10; try { padY = effect("' + TC_PREFIX_BG + ' Pad Y")(1); } catch(e) {}',
        "var s = 1;"
    ];
    if (useIn) {
        progLines.push('var dIn = 0.6; try { dIn = Math.max(0.05, p.effect("' + TC_PREFIX_IN + ' Duration (s)")(1)); } catch(e) {}');
        progLines.push('try { dIn = Math.max(0.05, p.marker.key("In").time - p.inPoint); } catch(e) {}');
        progLines.push("var tIn = clamp((time - p.inPoint) / (dIn * 0.8), 0, 1);");
        progLines.push("var eIn = (tIn >= 1) ? 1 : (tIn <= 0 ? 0 : 1 - Math.pow(2, -10 * tIn));");
        progLines.push("s *= eIn;");
    }
    if (useOut) {
        progLines.push('var dOut = 0.6; try { dOut = Math.max(0.05, p.effect("' + TC_PREFIX_OUT + ' Duration (s)")(1)); } catch(e) {}');
        progLines.push('try { dOut = Math.max(0.05, p.outPoint - p.marker.key("Out").time); } catch(e) {}');
        progLines.push("var tOut = clamp((time - (p.outPoint - dOut)) / (dOut * 0.8), 0, 1);");
        progLines.push("var eOut = 1 - ((tOut >= 1) ? 1 : (tOut <= 0 ? 0 : 1 - Math.pow(2, -10 * tOut)));");
        progLines.push("s *= eOut;");
    }

    if (shapeType === "brackets") {
        // Real open [  ] HUD Corner Brackets using two open vector paths (constant stroke width, no scaling distortion)
        grpContents.addProperty("ADBE Vector Shape - Group").name = "Left Bracket";
        grpContents.addProperty("ADBE Vector Shape - Group").name = "Right Bracket";
        grpContents.addProperty("ADBE Vector Graphic - Stroke");

        var leftPath = grpContents.property("Left Bracket").property("ADBE Vector Shape");
        var rightPath = grpContents.property("Right Bracket").property("ADBE Vector Shape");
        var bStroke = grpContents.property("ADBE Vector Graphic - Stroke");
        bStroke.property("ADBE Vector Stroke Color").expression = 'try { effect("' + TC_PREFIX_BG + ' Color")(1); } catch(e) { value; }';
        bStroke.property("ADBE Vector Stroke Width").setValue(4);
        bStroke.property("ADBE Vector Stroke Opacity").expression = progLines.concat([
            "clamp(s * 3.5, 0, 1) * 100;",
            "}"
        ]).join("\n");

        var brCommon = progLines.concat([
            "var xL = r.left - padX;",
            "var xR = r.left + r.width + padX;",
            "var yT = r.top - padY;",
            "var yB = r.top + r.height + padY;",
            "var cx = r.left + r.width * 0.5;",
            "var arm = Math.min(22, (xR - xL) * 0.2);",
            "var curL = cx - (cx - xL) * (0.25 + 0.75 * s);",
            "var curR = cx + (xR - cx) * (0.25 + 0.75 * s);"
        ]);

        leftPath.expression = brCommon.concat([
            "createPath([[curL + arm, yT], [curL, yT], [curL, yB], [curL + arm, yB]], [], [], false);",
            "}"
        ]).join("\n");

        rightPath.expression = brCommon.concat([
            "createPath([[curR - arm, yT], [curR, yT], [curR, yB], [curR - arm, yB]], [], [], false);",
            "}"
        ]).join("\n");

        var bTr = grp.property("ADBE Vector Transform Group");
        bTr.property("ADBE Vector Position").setValue([0, 0]);
        bTr.property("ADBE Vector Scale").setValue([100, 100]);

        try {
            shape.selected = false;
            layer.selected = true;
        } catch (e) {}
        return;
    }

    // Add all children first (calling addProperty invalidates prior sibling references in AE)
    grpContents.addProperty("ADBE Vector Shape - Rect");
    grpContents.addProperty("ADBE Vector Graphic - Fill");

    // Re-fetch references cleanly after all addProperty calls
    var rect = grpContents.property("ADBE Vector Shape - Rect");
    var fill = grpContents.property("ADBE Vector Graphic - Fill");
    fill.property("ADBE Vector Fill Color").expression = 'try { effect("' + TC_PREFIX_BG + ' Color")(1); } catch(e) { value; }';
    rect.property("ADBE Vector Rect Roundness").expression = 'try { Math.max(0, effect("' + TC_PREFIX_BG + ' Roundness")(1)); } catch(e) { value; }';

    var rectSize = rect.property("ADBE Vector Rect Size");
    var rectPos = rect.property("ADBE Vector Rect Position");
    var grpTransform = grp.property("ADBE Vector Transform Group");
    var grpPos = grpTransform.property("ADBE Vector Position");
    var grpScale = grpTransform.property("ADBE Vector Scale");

    if (shapeType === "highlighter" || shapeType === "underline" || shapeType === "box" || shapeType === "horizon") {
        // Direct Rect Size + Rect Position wipe: zero corner distortion, pixel-aligned reveal
        var fullW = "(r.width + padX * 2)";
        var hExpr = (shapeType === "underline" || shapeType === "horizon") ? "Math.max(2, padY)" : "(r.height + padY * 2)";
        var yExpr = (shapeType === "underline" || shapeType === "horizon") ? "(r.top + r.height + 16)" : "(r.top + r.height * 0.5)";

        rectSize.expression = progLines.concat([
            "var w = " + fullW + " * s;",
            "[Math.max(0, w), " + hExpr + "];",
            "}"
        ]).join("\n");

        if (shapeType === "horizon") {
            // Draws symmetrically outward from horizontal center
            rectPos.expression = progLines.concat([
                "[r.left + r.width * 0.5, " + yExpr + "];",
                "}"
            ]).join("\n");
        } else {
            rectPos.expression = progLines.concat([
                "var w = " + fullW + " * s;",
                "[r.left - padX + w * 0.5, " + yExpr + "];",
                "}"
            ]).join("\n");
        }

        grpPos.setValue([0, 0]);
        grpScale.setValue([100, 100]);
    } else if (shapeType === "wipeBlock") {
        // Swiss Block Wipe: expands L->R on first half, retracts L->R on second half (supports IN, OUT, BOTH)
        var wbHead = [
            "if (!thisLayer.hasParent) { value; } else {",
            "var p = thisLayer.parent;",
            "var midT = p.inPoint + (p.outPoint - p.inPoint) * 0.5;",
            "var r = p.sourceRectAtTime(midT, false);",
            'var padX = 26; try { padX = effect("' + TC_PREFIX_BG + ' Pad X")(1); } catch(e) {}',
            'var padY = 14; try { padY = effect("' + TC_PREFIX_BG + ' Pad Y")(1); } catch(e) {}',
            "var fullW = r.width + padX * 2;",
            "var leftX = r.left - padX;",
            "var t = 0;"
        ];
        if (useIn) {
            wbHead.push('var dIn = 0.8; try { dIn = Math.max(0.1, p.effect("' + TC_PREFIX_IN + ' Duration (s)")(1)); } catch(e) {}');
            wbHead.push('try { dIn = Math.max(0.1, p.marker.key("In").time - p.inPoint); } catch(e) {}');
            wbHead.push("var tIn = clamp((time - p.inPoint) / dIn, 0, 1);");
            wbHead.push("if (tIn > 0 && tIn < 1) t = tIn;");
        }
        if (useOut) {
            wbHead.push('var dOut = 0.8; try { dOut = Math.max(0.1, p.effect("' + TC_PREFIX_OUT + ' Duration (s)")(1)); } catch(e) {}');
            wbHead.push('try { dOut = Math.max(0.1, p.outPoint - p.marker.key("Out").time); } catch(e) {}');
            wbHead.push("var tOut = clamp((time - (p.outPoint - dOut)) / dOut, 0, 1);");
            wbHead.push("if (tOut > 0 && tOut < 1) t = tOut;");
        }
        wbHead.push("var easeA = t < 0.5 ? (1 - Math.pow(2, -10 * (t * 2))) : 1;");
        wbHead.push("var easeB = t > 0.5 ? (1 - Math.pow(2, -10 * ((t - 0.5) * 2))) : 0;");
        wbHead.push("var x0 = leftX + fullW * easeB;");
        wbHead.push("var x1 = leftX + fullW * easeA;");
        wbHead.push("var w = (t <= 0 || t >= 1) ? 0 : Math.max(0, x1 - x0);");
        rectSize.expression = wbHead.concat(["[w, r.height + padY * 2];", "}"]).join("\n");
        rectPos.expression = wbHead.concat(["[x0 + w * 0.5, r.top + r.height * 0.5];", "}"]).join("\n");
        grpPos.setValue([0, 0]);
        grpScale.setValue([100, 100]);
    } else {
        // Auto-Boxed Title fallback: centered scale-in
        rectSize.expression = [
            "if (!thisLayer.hasParent) { value; } else {",
            "var p = thisLayer.parent;",
            "var midT = p.inPoint + (p.outPoint - p.inPoint) * 0.5;",
            "var r = p.sourceRectAtTime(midT, false);",
            'var padX = 26; try { padX = effect("' + TC_PREFIX_BG + ' Pad X")(1); } catch(e) {}',
            'var padY = 14; try { padY = effect("' + TC_PREFIX_BG + ' Pad Y")(1); } catch(e) {}',
            "[r.width + padX * 2, r.height + padY * 2];",
            "}"
        ].join("\n");
        rectPos.setValue([0, 0]);
        grpPos.expression = [
            "if (!thisLayer.hasParent) { value; } else {",
            "var p = thisLayer.parent;",
            "var midT = p.inPoint + (p.outPoint - p.inPoint) * 0.5;",
            "var r = p.sourceRectAtTime(midT, false);",
            "[r.left + r.width * 0.5, r.top + r.height * 0.5];",
            "}"
        ].join("\n");
        grpScale.expression = progLines.concat([
            "[s * 100, (0.65 + 0.35 * s) * 100];",
            "}"
        ]).join("\n");
    }

    // Keep the Text Layer selected instead of the newly created shape layer
    try {
        shape.selected = false;
        layer.selected = true;
    } catch (e) {}
}

// ==================== NATIVE LAYER EFFECTS (INK, HOLOGRAM, CRT, SHADOW) ====================
function tc_fxCtrlDecl(varName, ctrlName, fallback, wrapperFn) {
    var line = "var " + varName + " = " + fallback + '; try { ' + varName + ' = effect("' + TC_PREFIX_FX + ' ' + ctrlName + '")(1); } catch (e) {}';
    if (wrapperFn) {
        line += "\n" + varName + " = " + wrapperFn + ";";
    }
    return line;
}

function tc_applyLayerEffect(layer, fxType, direction, prefixOverride, hasCustomControls) {
    var efxPrefix = prefixOverride || TC_PREFIX_EFX;
    tc_removeByPrefix(layer, efxPrefix);
    var effects = layer.property("ADBE Effect Parade");
    if (!effects) return;

    try {
        if (fxType === "inkStamp" && effects.canAddProperty("ADBE Roughen Edges")) {
            var re = effects.addProperty("ADBE Roughen Edges");
            re.name = efxPrefix + " Ink Edges";
            try { re.property("ADBE Roughen Edges-0002").setValue(2.5); } catch (e) {} // Border
            try { re.property("ADBE Roughen Edges-0003").setValue(1.5); } catch (e) {} // Edge Sharpness
            try { re.property("ADBE Roughen Edges-0005").setValue(40); } catch (e) {}  // Scale
        } else if (fxType === "hologram") {
            if (effects.canAddProperty("ADBE Venetian Blinds")) {
                var vb = effects.addProperty("ADBE Venetian Blinds");
                vb.name = efxPrefix + " Scanlines";
                try { vb.property("ADBE Venetian Blinds-0001").setValue(22); } catch (e) {} // Transition
                try { vb.property("ADBE Venetian Blinds-0002").setValue(90); } catch (e) {} // Direction
                try { vb.property("ADBE Venetian Blinds-0003").setValue(6); } catch (e) {}  // Width
            }
            if (effects.canAddProperty("ADBE Glo2")) {
                var hg = effects.addProperty("ADBE Glo2");
                hg.name = efxPrefix + " Holo Glow";
                try { hg.property("ADBE Glo2-0002").setValue(55); } catch (e) {}  // Threshold
                try { hg.property("ADBE Glo2-0003").setValue(28); } catch (e) {}  // Radius
                try { hg.property("ADBE Glo2-0004").setValue(1.2); } catch (e) {} // Intensity
            }
        } else if (fxType === "crtGlow" && effects.canAddProperty("ADBE Glo2")) {
            var cg = effects.addProperty("ADBE Glo2");
            cg.name = efxPrefix + " CRT Glow";
            try { cg.property("ADBE Glo2-0002").setValue(50); } catch (e) {}
            try { cg.property("ADBE Glo2-0003").setValue(36); } catch (e) {}
            try {
                if (hasCustomControls) {
                    cg.property("ADBE Glo2-0004").expression = tc_fxCtrlDecl("gInt", "Glow Intensity", 1.3) + "\nMath.max(0, gInt);";
                } else {
                    cg.property("ADBE Glo2-0004").setValue(1.3);
                }
            } catch (e) {}
        } else if (fxType === "hardShadow" && effects.canAddProperty("ADBE Drop Shadow")) {
            var ds = effects.addProperty("ADBE Drop Shadow");
            ds.name = efxPrefix + " Hard Shadow";
            try { (ds.property("Shadow Color") || ds.property(1)).setValue([1.0, 0.16, 0.43, 1]); } catch (e) {} // Hot pink #FF2A6D
            try { (ds.property("Opacity") || ds.property(2)).setValue(255); } catch (e) {}
            try { (ds.property("Direction") || ds.property(3)).setValue(135); } catch (e) {}
            try { (ds.property("Distance") || ds.property(4)).setValue(7); } catch (e) {}
            try { (ds.property("Softness") || ds.property(5)).setValue(0); } catch (e) {}
        } else if (fxType === "vhsTracking" || fxType === "vhsBleed") {
            // 1. Horizontal analog tape tracking distortion (Wave Warp)
            if (effects.canAddProperty("ADBE Wave Warp")) {
                var ww = effects.addProperty("ADBE Wave Warp");
                ww.name = efxPrefix + " VHS Warp";
                var wwType = ww.property("Wave Type") || ww.property(1);
                var wwHeight = ww.property("Wave Height") || ww.property(2);
                var wwWidth = ww.property("Wave Width") || ww.property(3);
                var wwDir = ww.property("Direction") || ww.property(4);
                var wwSpeed = ww.property("Wave Speed") || ww.property(5);
                try { if (wwType) wwType.setValue(2); } catch (e) {} // 2 = Square (tape tear)
                try { if (wwHeight) wwHeight.setValue(fxType === "vhsTracking" ? 6 : 3); } catch (e) {}
                try { if (wwWidth) wwWidth.setValue(140); } catch (e) {}
                try { if (wwDir) wwDir.setValue(0); } catch (e) {} // 0 deg = horizontal scanline tear
                try { if (wwSpeed) wwSpeed.setValue(fxType === "vhsTracking" ? 2.4 : 1.2); } catch (e) {}
            }
            // 2. Subtle CRT/VHS horizontal scanlines
            if (effects.canAddProperty("ADBE Venetian Blinds")) {
                var vhsScan = effects.addProperty("ADBE Venetian Blinds");
                vhsScan.name = efxPrefix + " VHS Scanlines";
                try { vhsScan.property("ADBE Venetian Blinds-0001").setValue(16); } catch (e) {}
                try { vhsScan.property("ADBE Venetian Blinds-0002").setValue(90); } catch (e) {}
                try { vhsScan.property("ADBE Venetian Blinds-0003").setValue(4); } catch (e) {}
            }
            // 3. Continuous retro red/cyan VHS color bleed (matches preview: Red +X right, Cyan -X left)
            if (effects.canAddProperty("ADBE Drop Shadow")) {
                var bleedDist = fxType === "vhsTracking" ? 6 : 5;
                var vhsRed = effects.addProperty("ADBE Drop Shadow");
                vhsRed.name = efxPrefix + " VHS Red Bleed";
                try { (vhsRed.property("Shadow Color") || vhsRed.property(1)).setValue([1.0, 0.14, 0.34, 1]); } catch (e) {}
                try { (vhsRed.property("Opacity") || vhsRed.property(2)).setValue(185); } catch (e) {}
                try { (vhsRed.property("Direction") || vhsRed.property(3)).setValue(90); } catch (e) {}
                try { (vhsRed.property("Distance") || vhsRed.property(4)).setValue(bleedDist); } catch (e) {}
                try { (vhsRed.property("Softness") || vhsRed.property(5)).setValue(4); } catch (e) {}

                var vhsCyan = effects.addProperty("ADBE Drop Shadow");
                vhsCyan.name = efxPrefix + " VHS Cyan Bleed";
                try { (vhsCyan.property("Shadow Color") || vhsCyan.property(1)).setValue([0.04, 0.88, 1.0, 1]); } catch (e) {}
                try { (vhsCyan.property("Opacity") || vhsCyan.property(2)).setValue(185); } catch (e) {}
                try { (vhsCyan.property("Direction") || vhsCyan.property(3)).setValue(270); } catch (e) {}
                try { (vhsCyan.property("Distance") || vhsCyan.property(4)).setValue(bleedDist); } catch (e) {}
                try { (vhsCyan.property("Softness") || vhsCyan.property(5)).setValue(4); } catch (e) {}
            }
        } else if (fxType === "jumpscarePulse") {
            // Brief violent Roughen Edges + Blood Aura ONLY during In/Out impact, settles cleanly to 0
            var useIn = (!direction || direction === "in" || direction === "both");
            var useOut = (direction === "out" || direction === "both");
            var pLines = ["var p = 0;"];
            if (useIn) {
                pLines.push('var dIn = 0.42; try { dIn = Math.max(0.05, effect("' + TC_PREFIX_IN + ' Duration (s)")(1)); } catch(e) {}');
                pLines.push('try { dIn = Math.max(0.05, marker.key("In").time - inPoint); } catch(e) {}');
                pLines.push("var tIn = clamp((time - inPoint) / dIn, 0, 1);");
                pLines.push("if (tIn > 0 && tIn < 0.92) p = Math.max(p, Math.exp(-5.5 * tIn));");
            }
            if (useOut) {
                pLines.push('var dOut = 0.42; try { dOut = Math.max(0.05, effect("' + TC_PREFIX_OUT + ' Duration (s)")(1)); } catch(e) {}');
                pLines.push('try { dOut = Math.max(0.05, outPoint - marker.key("Out").time); } catch(e) {}');
                pLines.push("var tOut = clamp((time - (outPoint - dOut)) / dOut, 0, 1);");
                pLines.push("if (tOut > 0.08 && tOut < 1) p = Math.max(p, Math.exp(-5.5 * (1 - tOut)));");
            }
            if (effects.canAddProperty("ADBE Roughen Edges")) {
                var jr = effects.addProperty("ADBE Roughen Edges");
                jr.name = efxPrefix + " Jumpscare Tear";
                try { (jr.property("Border") || jr.property("ADBE Roughen Edges-0002")).expression = pLines.concat(["p * 7;"]).join("\n"); } catch (e) {}
                try { (jr.property("Scale") || jr.property("ADBE Roughen Edges-0005")).setValue(24); } catch (e) {}
                try { (jr.property("Evolution") || jr.property("ADBE Roughen Edges-0009")).expression = "posterizeTime(14);\ntime * 220;"; } catch (e) {}
            }
            if (effects.canAddProperty("ADBE Drop Shadow")) {
                var ja = effects.addProperty("ADBE Drop Shadow");
                ja.name = efxPrefix + " Jumpscare Flash";
                try { (ja.property("Shadow Color") || ja.property(1)).setValue([0.85, 0.06, 0.12, 1]); } catch (e) {}
                try { (ja.property("Opacity") || ja.property(2)).expression = pLines.concat(["p * 220;"]).join("\n"); } catch (e) {}
                try { (ja.property("Distance") || ja.property(4)).setValue(0); } catch (e) {}
                try { (ja.property("Softness") || ja.property(5)).setValue(18); } catch (e) {}
            }
        } else if (fxType === "rottingInk") {
            if (effects.canAddProperty("ADBE Roughen Edges")) {
                var rot = effects.addProperty("ADBE Roughen Edges");
                rot.name = efxPrefix + " Rotting Edges";
                try { (rot.property("Border") || rot.property("ADBE Roughen Edges-0002")).setValue(4.5); } catch (e) {}
                try { (rot.property("Edge Sharpness") || rot.property("ADBE Roughen Edges-0003")).setValue(1.2); } catch (e) {}
                try { (rot.property("Fractal Influence") || rot.property("ADBE Roughen Edges-0004")).setValue(1.8); } catch (e) {}
                try { (rot.property("Scale") || rot.property("ADBE Roughen Edges-0005")).setValue(26); } catch (e) {}
                try { (rot.property("Evolution") || rot.property("ADBE Roughen Edges-0009")).expression = "posterizeTime(12);\ntime * 180;"; } catch (e) {}
            }
            if (effects.canAddProperty("ADBE Drop Shadow")) {
                var rotAura = effects.addProperty("ADBE Drop Shadow");
                rotAura.name = efxPrefix + " Blood Aura";
                try { (rotAura.property("Shadow Color") || rotAura.property(1)).setValue([0.72, 0.08, 0.08, 1]); } catch (e) {}
                try { (rotAura.property("Opacity") || rotAura.property(2)).setValue(160); } catch (e) {}
                try { (rotAura.property("Distance") || rotAura.property(4)).setValue(0); } catch (e) {}
                try { (rotAura.property("Softness") || rotAura.property(5)).setValue(14); } catch (e) {}
            }
        } else if (fxType === "analogHorror" || fxType === "boilingDecay") {
            if (effects.canAddProperty("ADBE Turbulent Displace")) {
                var td = effects.addProperty("ADBE Turbulent Displace");
                td.name = efxPrefix + " Analog Displace";
                try { (td.property("Amount") || td.property(2)).setValue(fxType === "boilingDecay" ? 14 : 11); } catch (e) {}
                try { (td.property("Size") || td.property(3)).setValue(fxType === "boilingDecay" ? 16 : 18); } catch (e) {}
                try { (td.property("Evolution") || td.property(6)).expression = "posterizeTime(8);\ntime * 150;"; } catch (e) {}
            }
            if (fxType === "analogHorror") {
                if (effects.canAddProperty("ADBE Venetian Blinds")) {
                    var aScan = effects.addProperty("ADBE Venetian Blinds");
                    aScan.name = efxPrefix + " CCTV Scanlines";
                    try { aScan.property("ADBE Venetian Blinds-0001").setValue(20); } catch (e) {}
                    try { aScan.property("ADBE Venetian Blinds-0002").setValue(90); } catch (e) {}
                    try { aScan.property("ADBE Venetian Blinds-0003").setValue(4); } catch (e) {}
                }
                if (effects.canAddProperty("ADBE Drop Shadow")) {
                    var aRed = effects.addProperty("ADBE Drop Shadow");
                    aRed.name = efxPrefix + " Analog Red";
                    try { (aRed.property("Shadow Color") || aRed.property(1)).setValue([1.0, 0.16, 0.28, 1]); } catch (e) {}
                    try { (aRed.property("Opacity") || aRed.property(2)).setValue(150); } catch (e) {}
                    try { (aRed.property("Direction") || aRed.property(3)).setValue(90); } catch (e) {}
                    try { (aRed.property("Distance") || aRed.property(4)).setValue(4); } catch (e) {}
                    try { (aRed.property("Softness") || aRed.property(5)).setValue(2); } catch (e) {}

                    var aCyan = effects.addProperty("ADBE Drop Shadow");
                    aCyan.name = efxPrefix + " Analog Cyan";
                    try { (aCyan.property("Shadow Color") || aCyan.property(1)).setValue([0.2, 0.86, 1.0, 1]); } catch (e) {}
                    try { (aCyan.property("Opacity") || aCyan.property(2)).setValue(150); } catch (e) {}
                    try { (aCyan.property("Direction") || aCyan.property(3)).setValue(270); } catch (e) {}
                    try { (aCyan.property("Distance") || aCyan.property(4)).setValue(4); } catch (e) {}
                    try { (aCyan.property("Softness") || aCyan.property(5)).setValue(2); } catch (e) {}
                }
            }
            if (fxType === "boilingDecay" && effects.canAddProperty("ADBE Roughen Edges")) {
                var bd = effects.addProperty("ADBE Roughen Edges");
                bd.name = efxPrefix + " Decay Edges";
                try { (bd.property("Border") || bd.property("ADBE Roughen Edges-0002")).setValue(3.5); } catch (e) {}
                try { (bd.property("Scale") || bd.property("ADBE Roughen Edges-0005")).setValue(28); } catch (e) {}
                try { (bd.property("Evolution") || bd.property("ADBE Roughen Edges-0009")).expression = "posterizeTime(8);\ntime * 140;"; } catch (e) {}
            }
        } else if (fxType === "sirenGlow" && effects.canAddProperty("ADBE Glo2")) {
            var sg = effects.addProperty("ADBE Glo2");
            sg.name = efxPrefix + " Siren Glow";
            try { sg.property("ADBE Glo2-0002").setValue(55); } catch (e) {}
            try { sg.property("ADBE Glo2-0003").expression = tc_fxCtrlDecl("gRad", "Glow Radius", 30) + "\nMath.max(0, gRad);"; } catch (e) {}
            try { sg.property("ADBE Glo2-0004").expression = tc_fxCtrlDecl("gInt", "Glow Intensity", 1.15) + "\nMath.max(0, gInt);"; } catch (e) {}
        } else if (fxType === "goldGlow" && effects.canAddProperty("ADBE Glo2")) {
            var gg = effects.addProperty("ADBE Glo2");
            gg.name = efxPrefix + " Gold Glow";
            try { gg.property("ADBE Glo2-0002").setValue(45); } catch (e) {}
            try { gg.property("ADBE Glo2-0003").setValue(26); } catch (e) {}
            try { gg.property("ADBE Glo2-0004").expression = tc_fxCtrlDecl("gInt", "Glow Intensity", 0.95) + "\nMath.max(0, gInt);"; } catch (e) {}
        } else if (fxType === "matrixGlow" && effects.canAddProperty("ADBE Glo2")) {
            var mg = effects.addProperty("ADBE Glo2");
            mg.name = efxPrefix + " Matrix Glow";
            try { mg.property("ADBE Glo2-0002").setValue(45); } catch (e) {}
            try { mg.property("ADBE Glo2-0003").setValue(22); } catch (e) {}
            try { mg.property("ADBE Glo2-0004").expression = tc_fxCtrlDecl("gInt", "Glow Intensity", 1.1) + "\nMath.max(0, gInt);"; } catch (e) {}
        } else if (fxType === "rgbPulse" && effects.canAddProperty("ADBE Drop Shadow")) {
            var rpBase = [
                'var spd = 1.4; try { spd = Math.max(0, effect("' + TC_PREFIX_FX + ' Speed")(1)); } catch (e) {}',
                'var inten = 1; try { inten = effect("' + TC_PREFIX_FX + ' Intensity (%)")(1) / 100; } catch (e) {}',
                'var dist = 16; try { dist = Math.max(0, effect("' + TC_PREFIX_FX + ' Split Distance (px)")(1)); } catch (e) {}',
                'var dec = 10; try { dec = Math.max(0.5, effect("' + TC_PREFIX_FX + ' Decay Speed")(1)); } catch (e) {}',
                "var ph = ((time * spd) % 1 + 1) % 1;",
                "var p = ph < 0.35 ? Math.abs(Math.cos(ph * 28)) * Math.exp(-dec * ph) : 0;",
                "var amt = p * dist * inten;"
            ];
            var rpDistExpr = rpBase.concat(["amt;"]).join("\n");
            var rpOpacExpr = rpBase.concat(["amt > 0.5 ? clamp(amt / 10, 0.3, 1) * 235 : 0;"]).join("\n");

            var rpRed = effects.addProperty("ADBE Drop Shadow");
            rpRed.name = efxPrefix + " RGB Red Pulse";
            try { (rpRed.property("Shadow Color") || rpRed.property(1)).setValue([1.0, 0.12, 0.34, 1]); } catch (e) {}
            try { (rpRed.property("Opacity") || rpRed.property(2)).expression = rpOpacExpr; } catch (e) {}
            try { (rpRed.property("Direction") || rpRed.property(3)).setValue(90); } catch (e) {}
            try { (rpRed.property("Distance") || rpRed.property(4)).expression = rpDistExpr; } catch (e) {}
            try { (rpRed.property("Softness") || rpRed.property(5)).setValue(0); } catch (e) {}

            var rpCyan = effects.addProperty("ADBE Drop Shadow");
            rpCyan.name = efxPrefix + " RGB Cyan Pulse";
            try { (rpCyan.property("Shadow Color") || rpCyan.property(1)).setValue([0.0, 0.90, 1.0, 1]); } catch (e) {}
            try { (rpCyan.property("Opacity") || rpCyan.property(2)).expression = rpOpacExpr; } catch (e) {}
            try { (rpCyan.property("Direction") || rpCyan.property(3)).setValue(270); } catch (e) {}
            try { (rpCyan.property("Distance") || rpCyan.property(4)).expression = rpDistExpr; } catch (e) {}
            try { (rpCyan.property("Softness") || rpCyan.property(5)).setValue(0); } catch (e) {}
        } else if (fxType === "digitalSlice") {
            if (effects.canAddProperty("ADBE Wave Warp")) {
                var dsWarp = effects.addProperty("ADBE Wave Warp");
                dsWarp.name = efxPrefix + " Digital Slice";
                var dsType = dsWarp.property("Wave Type") || dsWarp.property(1);
                var dsHeight = dsWarp.property("Wave Height") || dsWarp.property(2);
                var dsWidth = dsWarp.property("Wave Width") || dsWarp.property(3);
                var dsDir = dsWarp.property("Direction") || dsWarp.property(4);
                var dsSpeed = dsWarp.property("Wave Speed") || dsWarp.property(5);
                try { if (dsType) dsType.setValue(2); } catch (e) {}
                try {
                    if (dsHeight) {
                        dsHeight.expression = [
                            'var spd = 6; try { spd = Math.max(0, effect("' + TC_PREFIX_FX + ' Speed")(1)); } catch (e) {}',
                            'var inten = 1; try { inten = effect("' + TC_PREFIX_FX + ' Intensity (%)")(1) / 100; } catch (e) {}',
                            'var tearH = 9; try { tearH = Math.max(0, effect("' + TC_PREFIX_FX + ' Tear Height (px)")(1)); } catch (e) {}',
                            'var chance = 30; try { chance = clamp(effect("' + TC_PREFIX_FX + ' Burst Chance (%)")(1), 0, 100); } catch (e) {}',
                            "var thr = Math.cos(chance / 100 * 3.14159);",
                            "var st = Math.floor(time * spd);",
                            "Math.sin(st * 9.7) > thr ? tearH * inten : 0;"
                        ].join("\n");
                    }
                } catch (e) {}
                try { if (dsWidth) dsWidth.setValue(85); } catch (e) {}
                try { if (dsDir) dsDir.setValue(0); } catch (e) {} // 0 deg = horizontal scanline tear
                try { if (dsSpeed) dsSpeed.setValue(4.5); } catch (e) {}
            }
            if (effects.canAddProperty("ADBE Venetian Blinds")) {
                var dsScan = effects.addProperty("ADBE Venetian Blinds");
                dsScan.name = efxPrefix + " Slice Scanlines";
                try { dsScan.property("ADBE Venetian Blinds-0001").setValue(12); } catch (e) {}
                try { dsScan.property("ADBE Venetian Blinds-0002").setValue(90); } catch (e) {}
                try { dsScan.property("ADBE Venetian Blinds-0003").setValue(4); } catch (e) {}
            }
        } else if (fxType === "underwater") {
            if (effects.canAddProperty("ADBE Turbulent Displace")) {
                var uw = effects.addProperty("ADBE Turbulent Displace");
                uw.name = efxPrefix + " Water Ripple";
                try { (uw.property("Amount") || uw.property(2)).expression = tc_fxCtrlDecl("rAmt", "Ripple Amount", 8) + "\nMath.max(0, rAmt);"; } catch (e) {}
                try { (uw.property("Size") || uw.property(3)).expression = tc_fxCtrlDecl("rSz", "Ripple Size", 48) + "\nMath.max(2, rSz);"; } catch (e) {}
                try {
                    (uw.property("Evolution") || uw.property(6)).expression = [
                        'var spd = 1; try { spd = Math.max(0, effect("' + TC_PREFIX_FX + ' Speed")(1)); } catch (e) {}',
                        "time * spd * 65;"
                    ].join("\n");
                } catch (e) {}
            }
            if (effects.canAddProperty("ADBE Glo2")) {
                var uwg = effects.addProperty("ADBE Glo2");
                uwg.name = efxPrefix + " Aquatic Glow";
                try { uwg.property("ADBE Glo2-0002").setValue(60); } catch (e) {}
                try { uwg.property("ADBE Glo2-0003").setValue(24); } catch (e) {}
                try { uwg.property("ADBE Glo2-0004").setValue(0.75); } catch (e) {}
            }
        } else if (fxType === "heatHaze" && effects.canAddProperty("ADBE Turbulent Displace")) {
            var hh = effects.addProperty("ADBE Turbulent Displace");
            hh.name = efxPrefix + " Heat Mirage";
            try { (hh.property("Amount") || hh.property(2)).expression = tc_fxCtrlDecl("hAmt", "Haze Amount", 7) + "\nMath.max(0, hAmt);"; } catch (e) {}
            try { (hh.property("Size") || hh.property(3)).expression = tc_fxCtrlDecl("hSz", "Haze Size", 22) + "\nMath.max(2, hSz);"; } catch (e) {}
            try {
                (hh.property("Offset (Turbulence)") || hh.property(4)).expression = [
                    'var spd = 2.2; try { spd = Math.max(0, effect("' + TC_PREFIX_FX + ' Speed")(1)); } catch (e) {}',
                    'var rise = 55; try { rise = effect("' + TC_PREFIX_FX + ' Rise Speed")(1); } catch (e) {}',
                    "[value[0], value[1] - time * spd * rise];"
                ].join("\n");
            } catch (e) {}
            try {
                (hh.property("Evolution") || hh.property(6)).expression = [
                    'var spd = 2.2; try { spd = Math.max(0, effect("' + TC_PREFIX_FX + ' Speed")(1)); } catch (e) {}',
                    "time * spd * 90;"
                ].join("\n");
            } catch (e) {}
        } else if (fxType === "filmWarmth" && effects.canAddProperty("ADBE Glo2")) {
            var fw = effects.addProperty("ADBE Glo2");
            fw.name = efxPrefix + " Film Halation";
            try { fw.property("ADBE Glo2-0002").setValue(68); } catch (e) {}
            try { fw.property("ADBE Glo2-0003").setValue(32); } catch (e) {}
            try { fw.property("ADBE Glo2-0004").expression = tc_fxCtrlDecl("fInt", "Halation Intensity", 0.45) + "\nMath.max(0, fInt);"; } catch (e) {}
        }
    } catch (e) {}
}

// ==================== CHROMATIC RGB HIT ====================
function tc_applyRgbHit(layer, direction) {
    tc_removeByPrefix(layer, TC_PREFIX_RGB);
    var effects = layer.property("ADBE Effect Parade");
    if (!effects.canAddProperty("ADBE Drop Shadow")) return;

    var useIn = (direction === "in" || direction === "both");
    var useOut = (direction === "out" || direction === "both");

    // Sharp optical impact shudder: spikes on frame 1, oscillates & decays cleanly to 0
    var distLines = ["var amt = 0;"];
    if (useIn) {
        distLines.push('var dIn = 0.48; try { dIn = Math.max(0.05, effect("' + TC_PREFIX_IN + ' Duration (s)")(1)); } catch(e) {}');
        distLines.push('try { dIn = Math.max(0.05, marker.key("In").time - inPoint); } catch(e) {}');
        distLines.push("var tIn = clamp((time - inPoint) / dIn, 0, 1);");
        distLines.push("if (tIn > 0 && tIn < 0.92) amt = Math.max(amt, Math.abs(Math.cos(tIn * 36) * Math.exp(-6.5 * tIn)) * 18);");
    }
    if (useOut) {
        distLines.push('var dOut = 0.48; try { dOut = Math.max(0.05, effect("' + TC_PREFIX_OUT + ' Duration (s)")(1)); } catch(e) {}');
        distLines.push('try { dOut = Math.max(0.05, outPoint - marker.key("Out").time); } catch(e) {}');
        distLines.push("var tOut = clamp((time - (outPoint - dOut)) / dOut, 0, 1);");
        distLines.push("if (tOut > 0.08 && tOut < 1) amt = Math.max(amt, Math.abs(Math.cos((1 - tOut) * 36) * Math.exp(-6.5 * (1 - tOut))) * 18);");
    }
    var distExpr = distLines.concat(["amt;"]).join("\n");
    var opacExpr = distLines.concat(["amt > 0.5 ? 235 : 0;"]).join("\n");

    try {
        var rgbRed = effects.addProperty("ADBE Drop Shadow");
        rgbRed.name = TC_PREFIX_RGB + " Red Split";
        (rgbRed.property("Shadow Color") || rgbRed.property(1)).setValue([1.0, 0.12, 0.34, 1]);
        (rgbRed.property("Opacity") || rgbRed.property(2)).expression = opacExpr;
        (rgbRed.property("Direction") || rgbRed.property(3)).setValue(90);
        (rgbRed.property("Distance") || rgbRed.property(4)).expression = distExpr;
        (rgbRed.property("Softness") || rgbRed.property(5)).setValue(0);

        var rgbCyan = effects.addProperty("ADBE Drop Shadow");
        rgbCyan.name = TC_PREFIX_RGB + " Cyan Split";
        (rgbCyan.property("Shadow Color") || rgbCyan.property(1)).setValue([0.0, 0.90, 1.0, 1]);
        (rgbCyan.property("Opacity") || rgbCyan.property(2)).expression = opacExpr;
        (rgbCyan.property("Direction") || rgbCyan.property(3)).setValue(270);
        (rgbCyan.property("Distance") || rgbCyan.property(4)).expression = distExpr;
        (rgbCyan.property("Softness") || rgbCyan.property(5)).setValue(0);
    } catch (e) {}
}

// ==================== PER-CHARACTER 3D ====================
function tc_enablePerChar3D(comp, layer) {
    try {
        layer.threeDLayer = true;
        var textProps = layer.property("ADBE Text Properties");
        var animators = textProps.property("ADBE Text Animators");
        // Check first before touching layer selection or executing a menu command
        var testAnim = animators.addProperty("ADBE Text Animator");
        var testProps = testAnim.property("ADBE Text Animator Properties");
        var can3D = testProps.canAddProperty("ADBE Text Rotation X") && testProps.canAddProperty("ADBE Text Rotation Y");
        testAnim.remove();
        if (can3D) return true;

        // 3764 is Adobe AE's internal menu command ID for "Enable Per-character 3D" (fallback for non-English AE)
        var cmdId = app.findMenuCommandId("Enable Per-character 3D") || 3764;
        if (cmdId && cmdId !== 0) {
            var prevSel = [];
            for (var i = 0; i < comp.selectedLayers.length; i++) {
                prevSel.push(comp.selectedLayers[i]);
            }
            for (var j = 0; j < prevSel.length; j++) {
                try { prevSel[j].selected = false; } catch (e) {}
            }
            layer.selected = true;
            try { app.executeCommand(cmdId); } catch (e) {}
            try { layer.selected = false; } catch (e) {}
            for (var k = 0; k < prevSel.length; k++) {
                try { prevSel[k].selected = true; } catch (e) {}
            }
        }
        var verifyAnim = animators.addProperty("ADBE Text Animator");
        var verifyProps = verifyAnim.property("ADBE Text Animator Properties");
        var verified = verifyProps.canAddProperty("ADBE Text Rotation X") && verifyProps.canAddProperty("ADBE Text Rotation Y");
        verifyAnim.remove();
        return verified;
    } catch (e) {
        return false;
    }
}

// ==================== EXPRESSION GENERATOR ====================
function tc_buildSelectorExpression(prefix, isOut, easeType, randomOrder, centerOut, isKaraoke, alternating, isAll) {
    var lines = [];
    lines.push('var dur = 0.8; try { dur = Math.max(0.05, effect("' + prefix + ' Duration (s)")(1)); } catch (e) {}');
    if (isOut) {
        lines.push('try { dur = Math.max(0.05, outPoint - marker.key("Out").time); } catch (e) {}');
    } else {
        lines.push('try { dur = Math.max(0.05, marker.key("In").time - inPoint); } catch (e) {}');
    }
    lines.push('var stag = 0.4; try { stag = clamp(effect("' + prefix + ' Stagger (%)")(1), 0, 100) / 100; } catch (e) {}');
    lines.push('var ovr = 0; try { ovr = Math.max(0, effect("' + prefix + ' Overshoot")(1)) / 100; } catch (e) {}');
    lines.push('var rev = false; try { rev = effect("' + prefix + ' Reverse Order")(1) == 1; } catch (e) {}');
    lines.push("var total = Math.max(1, textTotal);");
    lines.push(isAll ? "var idx = 0;" : "var idx = textIndex - 1;");

    if (isAll) {
        lines.push("var norm = 0;");
    } else if (randomOrder) {
        lines.push("var seed = Math.sin((idx + 1) * 12.9898 + 78.233) * 43758.5453;");
        lines.push("var norm = seed - Math.floor(seed);");
        lines.push("if (rev) norm = 1 - norm;");
    } else if (centerOut) {
        lines.push("var mid = (total - 1) / 2;");
        lines.push("var norm = total > 1 ? Math.abs(idx - mid) / Math.max(0.5, mid) : 0;");
        lines.push("if (rev) norm = 1 - norm;");
    } else {
        lines.push("var norm = total > 1 ? idx / (total - 1) : 0;");
        lines.push("if (rev) norm = 1 - norm;");
    }

    lines.push("var staggerSpan = stag * 0.72;");
    lines.push("var unitDur = Math.max(0.08, 1 - staggerSpan);");

    if (isOut) {
        lines.push("var gT = (time - (outPoint - dur)) / dur;");
        lines.push("var t = clamp((gT - norm * staggerSpan) / unitDur, 0, 1);");
    } else {
        lines.push("var gT = (time - inPoint) / dur;");
        lines.push("var t = clamp((gT - norm * staggerSpan) / unitDur, 0, 1);");
    }

    if (isKaraoke) {
        // Bell-curve pulse per word: pops up & lights up, then settles cleanly back
        lines.push("var p = (t <= 0 || t >= 1) ? 0 : Math.sin(t * Math.PI);");
        lines.push("p * 100;");
        return lines.join("\n");
    }

    if (easeType === "expo") {
        lines.push("var p = (t >= 1) ? 1 : (t <= 0 ? 0 : 1 - Math.pow(2, -10 * t));");
    } else if (easeType === "cubic") {
        lines.push("var p = 1 - Math.pow(1 - t, 3);");
    } else if (easeType === "back") {
        lines.push("var c1 = 1.2 + ovr * 3.2;");
        lines.push("var c3 = c1 + 1;");
        lines.push("var p = (t <= 0) ? 0 : (t >= 1 ? 1 : 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2));");
    } else if (easeType === "elastic") {
        lines.push("var eBase = Math.pow(2, -8 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3.2)) + 1;");
        lines.push("var eEnv = clamp((t - 0.075) / 0.075, 0, 1);");
        lines.push("var p = (t <= 0) ? 0 : (t >= 1 ? 1 : 1 + (eBase - 1) * (1 + ovr * 1.6 * eEnv));");
    } else if (easeType === "step") {
        lines.push("var p = (t >= 0.5) ? 1 : 0;");
    } else if (easeType === "flicker") {
        lines.push("var s = Math.sin(t * 44 + idx * 5) + Math.cos(t * 21 + idx * 3);");
        lines.push("var p = (t <= 0.01) ? 0 : (t >= 0.99 ? 1 : (s > -0.15 ? 1 : 0));");
    } else if (easeType === "glitch") {
        lines.push("var st = Math.floor(t * 6) / 6;");
        lines.push("var jitter = Math.sin(t * 65 + idx * 11) * 0.18 * (1 - t);");
        lines.push("var p = (t <= 0.01) ? 0 : (t >= 0.99 ? 1 : clamp(st + jitter, 0, 1));");
    } else if (easeType === "posterize12") {
        lines.push("var st12 = Math.floor(t * 5) / 5;");
        lines.push("var p = (t <= 0.01) ? 0 : (t >= 0.99 ? 1 : 1 - Math.pow(1 - st12, 2));");
    } else if (easeType === "impact") {
        lines.push("var p = (t <= 0.01) ? 0 : (t >= 0.99 ? 1 : (t < 0.35 ? 1 - Math.pow(1 - (t / 0.35), 3) : 1 + Math.sin((t - 0.35) * 42) * (0.14 + ovr * 0.25) * Math.exp(-8 * (t - 0.35))));");
    } else if (easeType === "strobe") {
        lines.push("var p = (t <= 0.01) ? 0 : (t >= 0.99 ? 1 : (t < 0.45 ? (Math.floor(t * 16) % 2 == 0 ? 1 : 0) : 1));");
    } else if (easeType === "decode") {
        // Rapidly scramble visible characters through random offsets, then lock cleanly to 0
        lines.push("var frameStep = Math.floor(time * 22);");
        lines.push("var rnd = Math.abs(Math.sin((idx + 1) * 19.7 + frameStep * 12.9898));");
        lines.push("var amt = (t <= 0.02 || t >= 0.95) ? 0 : (0.25 + rnd * 0.75) * 100;");
        lines.push("amt;");
        return lines.join("\n");
    } else if (easeType === "twitch") {
        // Erratic bidirectional +/- horror twitch at 14fps, decaying cleanly to 0
        lines.push("var twStep = Math.floor(time * 14);");
        lines.push("var tw = Math.sin((idx + 1) * 17.3 + twStep * 13.7);");
        if (isOut) {
            lines.push("var amt = (t <= 0.02 || t >= 0.96) ? 0 : tw * t * 100;");
        } else {
            lines.push("var amt = (t <= 0.02 || t >= 0.96) ? 0 : tw * (1 - t) * 100;");
        }
        lines.push("amt;");
        return lines.join("\n");
    } else {
        lines.push("var p = t;");
    }

    var altMult = (alternating && !isAll) ? " * ((idx % 2 == 0) ? 1 : -1)" : "";
    if (isOut) {
        lines.push("p * 100" + altMult + ";");
    } else {
        lines.push("(1 - p) * 100" + altMult + ";");
    }

    return lines.join("\n");
}

function tc_populateAnimatorProps(animProps, props, prefix, isMasked, hasAccentColor, colorCtrlName) {
    if (props.position3D) {
        var p3 = animProps.addProperty("ADBE Text Position 3D");
        p3.setValue(props.position3D);
    } else if (props.position) {
        var p2 = animProps.addProperty("ADBE Text Position 3D");
        var is3DPos = p2.value && p2.value.length === 3;
        p2.setValue(is3DPos ? [props.position[0], props.position[1], 0] : [props.position[0], props.position[1]]);
        if (isMasked) {
            // Dynamic offset from sourceRectAtTime so text is 100% hidden outside [TC Mask] at frame 0 for ANY font size
            var dx = props.position[0];
            var dy = props.position[1];
            var xExpr = dx === 0 ? "0" : ((dx > 0 ? 1 : -1) + " * (r.width + 64)");
            var yExpr = dy === 0 ? "0" : ((dy > 0 ? 1 : -1) + " * (r.height + 40)");
            p2.expression = [
                "var midT = inPoint + (outPoint - inPoint) * 0.5;",
                "var r = sourceRectAtTime(midT, false);",
                "value.length === 3 ? [" + xExpr + ", " + yExpr + ", 0] : [" + xExpr + ", " + yExpr + "];"
            ].join("\n");
        }
    }

    if (props.scale) {
        var sc = animProps.addProperty("ADBE Text Scale 3D");
        var is3DScale = sc.value && sc.value.length === 3;
        sc.setValue(is3DScale ? [props.scale[0], props.scale[1], 100] : [props.scale[0], props.scale[1]]);
    }

    if (typeof props.opacity === "number") {
        var op = animProps.addProperty("ADBE Text Opacity");
        op.setValue(props.opacity);
    }

    if (typeof props.rotation === "number") {
        var rot = animProps.addProperty("ADBE Text Rotation");
        rot.setValue(props.rotation);
    }

    if (typeof props.rotationX === "number" && animProps.canAddProperty("ADBE Text Rotation X")) {
        var rx = animProps.addProperty("ADBE Text Rotation X");
        rx.setValue(props.rotationX);
    }

    if (typeof props.rotationY === "number" && animProps.canAddProperty("ADBE Text Rotation Y")) {
        var ry = animProps.addProperty("ADBE Text Rotation Y");
        ry.setValue(props.rotationY);
    }

    if (typeof props.skew === "number") {
        var sk = animProps.addProperty("ADBE Text Skew");
        sk.setValue(props.skew);
    }

    if (typeof props.tracking === "number") {
        var tr = animProps.addProperty("ADBE Text Tracking Amount");
        tr.setValue(props.tracking);
    }

    if (props.blur) {
        var bl = animProps.addProperty("ADBE Text Blur");
        bl.setValue([props.blur[0], props.blur[1]]);
    }

    if (typeof props.charOffset === "number") {
        var co = animProps.addProperty("ADBE Text Character Offset");
        co.setValue(props.charOffset);
    }

    if (props.fillColor) {
        var fc = animProps.addProperty("ADBE Text Fill Color");
        fc.setValue(props.fillColor);
        if ((prefix && hasAccentColor) || colorCtrlName) {
            var ctrlTarget = colorCtrlName || (prefix + " Accent Color");
            fc.expression = 'try { effect("' + ctrlTarget + '")(1); } catch (e) { value; }';
        }
    }

    if (typeof props.fillHue === "number") {
        var fh = animProps.addProperty("ADBE Text Fill Hue");
        fh.setValue(props.fillHue);
    }

    if (typeof props.fillOpacity === "number") {
        var fo = animProps.addProperty("ADBE Text Fill Opacity");
        fo.setValue(props.fillOpacity);
    }

    if (props.strokeColor) {
        var stc = animProps.addProperty("ADBE Text Stroke Color");
        stc.setValue(props.strokeColor);
    }

    if (typeof props.strokeWidth === "number") {
        var stw = animProps.addProperty("ADBE Text Stroke Width");
        stw.setValue(props.strokeWidth);
    }
}

// ==================== APPLY SINGLE DIRECTION (IN / OUT) ====================
function tc_applyDirection(comp, layer, cfg, isOut) {
    var prefix = isOut ? TC_PREFIX_OUT : TC_PREFIX_IN;
    var ae = cfg.ae || {};
    var props = ae.props || {};

    tc_removeByPrefix(layer, prefix);

    var perChar3DFailed = false;
    if (ae.perChar3D) {
        if (!tc_enablePerChar3D(comp, layer)) perChar3DFailed = true;
    }

    tc_ensureControls(layer, prefix, cfg);

    var safeDur = tc_num(cfg.duration, 0.8);
    // Add draggable timeline marker ("In" or "Out")
    if (isOut) {
        tc_ensureMarker(layer, "Out", layer.outPoint - safeDur);
    } else {
        tc_ensureMarker(layer, "In", layer.inPoint + safeDur);
    }

    var textProp = layer.property("ADBE Text Properties");
    var animators = textProp.property("ADBE Text Animators");
    var animator = animators.addProperty("ADBE Text Animator");
    var tags = (ae.mask ? " [M]" : "") + (ae.bgShape ? " [BG]" : "") + (ae.rgbHit ? " [RGB]" : "") + (ae.fxEffect ? " [EFX]" : "");
    animator.name = prefix + " " + cfg.name + tags;

    var animProps = animator.property("ADBE Text Animator Properties");
    tc_populateAnimatorProps(animProps, props, prefix, !!ae.mask, tc_isValidColor(ae.accentColor));

    var selectors = animator.property("ADBE Text Selectors");
    for (var i = selectors.numProperties; i >= 1; i--) {
        selectors.property(i).remove();
    }

    var expSel = selectors.addProperty("ADBE Text Expressible Selector");
    var isAll = (cfg.basedOn === "all");
    var basedOnCode = 1;
    if (cfg.basedOn === "words") basedOnCode = 3;
    else if (cfg.basedOn === "lines" || isAll) basedOnCode = 4;

    var needsCenterPivot = (ae && typeof ae.centerPivot === "boolean") ? ae.centerPivot :
        (cfg.id !== "stretch_vertical" && (!!props.scale || typeof props.rotation === "number" || typeof props.rotationX === "number" || typeof props.rotationY === "number"));
    tc_setAnchorGrouping(layer, cfg.basedOn, needsCenterPivot);
    tc_setExprSelector(
        expSel,
        basedOnCode,
        tc_buildSelectorExpression(
            prefix,
            isOut,
            ae.ease || "expo",
            !!ae.randomOrder,
            !!ae.centerOut,
            cfg.id === "social_karaoke_pop",
            !!ae.alternating,
            isAll
        )
    );

    // Companion visibility/fade gate for Decode, CRT Power-On, and Alternating Slice presets
    if (ae.ease === "decode" || ae.visGate || ae.alternating) {
        var visAnim = animators.addProperty("ADBE Text Animator");
        visAnim.name = prefix + " " + cfg.name + " Visibility";
        var visProps = visAnim.property("ADBE Text Animator Properties");
        visProps.addProperty("ADBE Text Opacity").setValue(0);
        var visSels = visAnim.property("ADBE Text Selectors");
        for (var v = visSels.numProperties; v >= 1; v--) {
            visSels.property(v).remove();
        }
        var visSel = visSels.addProperty("ADBE Text Expressible Selector");
        var visExpr;
        if (ae.alternating) {
            visExpr = tc_buildSelectorExpression(prefix, isOut, "expo", !!ae.randomOrder, !!ae.centerOut, false, false, isAll);
        } else {
            visExpr = tc_buildSelectorExpression(prefix, isOut, "step", !!ae.randomOrder, !!ae.centerOut, false, false, isAll)
                .replace("var p = (t >= 0.5) ? 1 : 0;", isOut ? "var p = (t >= 0.94) ? 1 : 0;" : "var p = (t > 0.02) ? 1 : 0;");
        }
        tc_setExprSelector(visSel, basedOnCode, visExpr);
    }

    if (ae.mask) {
        tc_ensureMask(layer);
    } else if (!tc_hasAnyMaskPreset(layer)) {
        tc_removeMask(layer);
    }
    return { perChar3DFailed: perChar3DFailed };
}

// ==================== APPLY CONTINUOUS LOOP / FX ====================
function tc_addLoopAnimator(animators, name, props, prefix, hasAccentColor, colorCtrlName, basedOnCode, exprStr) {
    var animator = animators.addProperty("ADBE Text Animator");
    animator.name = name;

    var animProps = animator.property("ADBE Text Animator Properties");
    tc_populateAnimatorProps(animProps, props, prefix, false, hasAccentColor, colorCtrlName);

    var selectors = animator.property("ADBE Text Selectors");
    for (var i = selectors.numProperties; i >= 1; i--) {
        selectors.property(i).remove();
    }

    var expSel = selectors.addProperty("ADBE Text Expressible Selector");
    tc_setExprSelector(expSel, basedOnCode, exprStr);
    return animator;
}

function tc_bindAnimatorPropExpr(animators, animName, matchName, exprStr) {
    if (!animators || !animName) return;
    try {
        var animator = animators.property(animName);
        if (!animator) return;
        var prop = animator.property("ADBE Text Animator Properties").property(matchName);
        if (prop) prop.expression = exprStr;
    } catch (e) {}
}

function tc_applyCustomLoopPropBindings(cfg, animators, animNames) {
    var id = cfg.id;
    var n0 = animNames[0];
    var n1 = animNames[1];
    var n2 = animNames[2];

    if (id === "loop_heartbeat_double") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Scale 3D",
            tc_fxCtrlDecl("amt", "Scale Amount (%)", 20) + "\nvar s = 100 + amt;\nvalue.length === 3 ? [s, s, 100] : [s, s];");
    } else if (id === "loop_squash_bounce") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Position 3D",
            tc_fxCtrlDecl("h", "Jump Height (px)", 28) + "\nvalue.length === 3 ? [0, -h, 0] : [0, -h];");
        tc_bindAnimatorPropExpr(animators, n1, "ADBE Text Scale 3D",
            tc_fxCtrlDecl("sq", "Squash Amount (%)", 26) + "\nvar sx = 100 + sq;\nvar sy = Math.max(10, 100 - sq * 0.92);\nvalue.length === 3 ? [sx, sy, 100] : [sx, sy];");
    } else if (id === "loop_orbit_float") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Position 3D",
            tc_fxCtrlDecl("rx", "Radius X (px)", 12) + "\nvalue.length === 3 ? [rx, 0, 0] : [rx, 0];");
        tc_bindAnimatorPropExpr(animators, n1, "ADBE Text Position 3D",
            tc_fxCtrlDecl("ry", "Radius Y (px)", 12) + "\nvalue.length === 3 ? [0, ry, 0] : [0, ry];");
    } else if (id === "loop_figure8_sway") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Position 3D",
            tc_fxCtrlDecl("wx", "Width X (px)", 16) + "\nvalue.length === 3 ? [wx, 0, 0] : [wx, 0];");
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Rotation",
            tc_fxCtrlDecl("ang", "Tilt Angle (deg)", 5) + "\nang;");
        tc_bindAnimatorPropExpr(animators, n1, "ADBE Text Position 3D",
            tc_fxCtrlDecl("hy", "Height Y (px)", 8) + "\nvalue.length === 3 ? [0, hy, 0] : [0, hy];");
    } else if (id === "loop_skew_march") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Skew",
            tc_fxCtrlDecl("sk", "Skew Angle (deg)", 22) + "\nsk;");
    } else if (id === "loop_breathing_track") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Tracking Amount",
            tc_fxCtrlDecl("mn", "Min Tracking", 0) + "\nmn;");
        tc_bindAnimatorPropExpr(animators, n1, "ADBE Text Tracking Amount",
            tc_fxCtrlDecl("mn", "Min Tracking", 0) + "\n" + tc_fxCtrlDecl("mx", "Max Tracking", 180) + "\nmx - mn;");
    } else if (id === "loop_mexican_wave") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Position 3D",
            tc_fxCtrlDecl("h", "Jump Height (px)", 18) + "\nvalue.length === 3 ? [0, -h, 0] : [0, -h];");
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Scale 3D",
            tc_fxCtrlDecl("b", "Scale Boost (%)", 18) + "\nvar sc = 100 + b;\nvalue.length === 3 ? [sc, sc, 100] : [sc, sc];");
    } else if (id === "loop_gold_gleam") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Scale 3D",
            tc_fxCtrlDecl("b", "Scale Boost (%)", 6) + "\nvar sc = 100 + b;\nvalue.length === 3 ? [sc, sc, 100] : [sc, sc];");
    } else if (id === "loop_type_blink") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Opacity",
            tc_fxCtrlDecl("op", "Min Opacity (%)", 20) + "\nclamp(op, 0, 100);");
    } else if (id === "loop_3d_helix") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Rotation X",
            tc_fxCtrlDecl("tx", "Tilt X (deg)", 35) + "\ntx;");
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Position 3D",
            tc_fxCtrlDecl("hy", "Height Y (px)", 14) + "\n" + tc_fxCtrlDecl("dz", "Depth Z (px)", 45) + "\nvalue.length === 3 ? [0, hy, dz] : [0, hy];");
    } else if (id === "loop_3d_turntable") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Rotation Y",
            tc_fxCtrlDecl("fa", "Flip Angle (deg)", 360) + "\nfa;");
    } else if (id === "loop_3d_perspective_tilt") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Rotation Y",
            tc_fxCtrlDecl("ty", "Tilt Y (deg)", 16) + "\nty;");
        tc_bindAnimatorPropExpr(animators, n1, "ADBE Text Rotation X",
            tc_fxCtrlDecl("tx", "Tilt X (deg)", 10) + "\ntx;");
    } else if (id === "loop_cipher_idle") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Character Offset",
            tc_fxCtrlDecl("co", "Char Offset", 18) + "\nMath.round(co);");
    } else if (id === "loop_rgb_split_pulse") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Scale 3D",
            tc_fxCtrlDecl("b", "Scale Punch (%)", 4) + "\nvar sc = 100 + b;\nvalue.length === 3 ? [sc, sc, 100] : [sc, sc];");
    } else if (id === "loop_glitch_slice") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Position 3D",
            tc_fxCtrlDecl("sx", "Shift X (px)", 22) + "\nvalue.length === 3 ? [sx, 0, 0] : [sx, 0];");
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Skew",
            tc_fxCtrlDecl("sk", "Skew Angle (deg)", 26) + "\nsk;");
    } else if (id === "loop_pixel_flicker") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Position 3D",
            tc_fxCtrlDecl("h", "Hop Height (px)", 10) + "\nvalue.length === 3 ? [0, -h, 0] : [0, -h];");
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Scale 3D",
            tc_fxCtrlDecl("b", "Scale Pop (%)", 10) + "\nvar sc = 100 + b;\nvalue.length === 3 ? [sc, sc, 100] : [sc, sc];");
    } else if (id === "loop_underwater_drift") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Position 3D",
            tc_fxCtrlDecl("h", "Bob Height (px)", 10) + "\nvalue.length === 3 ? [0, h, 0] : [0, h];");
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Rotation",
            tc_fxCtrlDecl("ang", "Tilt Angle (deg)", 3) + "\nang;");
    } else if (id === "loop_heat_mirage") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Blur",
            tc_fxCtrlDecl("by", "Blur Y (px)", 5) + "\n[0, Math.max(0, by)];");
    } else if (id === "loop_film_gate_weave") {
        tc_bindAnimatorPropExpr(animators, n0, "ADBE Text Position 3D",
            tc_fxCtrlDecl("jx", "Jitter X (px)", 3) + "\nvalue.length === 3 ? [jx, 0, 0] : [jx, 0];");
        tc_bindAnimatorPropExpr(animators, n1, "ADBE Text Position 3D",
            tc_fxCtrlDecl("jy", "Jitter Y (px)", 2) + "\nvalue.length === 3 ? [0, jy, 0] : [0, jy];");
        tc_bindAnimatorPropExpr(animators, n1, "ADBE Text Rotation",
            tc_fxCtrlDecl("ang", "Tilt Angle (deg)", 0.6) + "\nang;");
        tc_bindAnimatorPropExpr(animators, n2, "ADBE Text Opacity",
            tc_fxCtrlDecl("op", "Flicker Opacity (%)", 82) + "\nclamp(op, 0, 100);");
    }
}

function tc_applyLoopFX(comp, layer, cfg) {
    var ae = cfg.ae || {};
    var props = ae.props || {};
    var mode = ae.loopMode || "wave";
    var defSpd = tc_num(ae.loopSpeed, 2);
    var defInten = tc_num(ae.loopIntensity, 100);
    var hasCustom = !!(ae.controls && ae.controls.length > 0);
    var hasValidAccent = tc_isValidColor(ae.accentColor);
    var hasValidAccent2 = tc_isValidColor(ae.accentColor2);
    var perChar3DFailed = false;

    tc_removeByPrefix(layer, TC_PREFIX_FX);

    if (ae.perChar3D) {
        if (!tc_enablePerChar3D(comp, layer)) perChar3DFailed = true;
    }

    var effects = layer.property("ADBE Effect Parade");
    tc_addSlider(effects, TC_PREFIX_FX + " Speed", defSpd);
    tc_addSlider(effects, TC_PREFIX_FX + " Intensity (%)", defInten);
    if (hasValidAccent) {
        tc_addColor(effects, TC_PREFIX_FX + " Accent Color", ae.accentColor);
    }
    if (hasValidAccent2) {
        tc_addColor(effects, TC_PREFIX_FX + " Alt Color", ae.accentColor2);
    }
    if (hasCustom) {
        for (var ci = 0; ci < ae.controls.length; ci++) {
            var ctrl = ae.controls[ci];
            if (ctrl && ctrl.name) {
                tc_addSlider(effects, TC_PREFIX_FX + " " + ctrl.name, tc_num(ctrl.value, 0));
            }
        }
    }

    var textProp = layer.property("ADBE Text Properties");
    var animators = textProp.property("ADBE Text Animators");

    var isAll = (cfg.basedOn === "all");
    var basedOnCode = 1;
    if (cfg.basedOn === "words") basedOnCode = 3;
    else if (cfg.basedOn === "lines" || isAll) basedOnCode = 4;

    var needsCenterPivot = (ae && typeof ae.centerPivot === "boolean") ? ae.centerPivot :
        (cfg.id !== "stretch_vertical" && (!!props.scale || typeof props.rotation === "number" || typeof props.rotationX === "number" || typeof props.rotationY === "number"));
    tc_setAnchorGrouping(layer, cfg.basedOn, needsCenterPivot);

    var head = [
        'var spd = ' + defSpd + '; try { spd = Math.max(0, effect("' + TC_PREFIX_FX + ' Speed")(1)); } catch (e) {}',
        'var inten = ' + defInten + '; try { inten = effect("' + TC_PREFIX_FX + ' Intensity (%)")(1); } catch (e) {}',
        isAll ? "var idx = 0;" : "var idx = textIndex - 1;"
    ];

    // Special 2-animator range tracking for Breathing Tracking (Min Tracking <-> Max Tracking)
    if (cfg.id === "loop_breathing_track") {
        var btMinName = TC_PREFIX_FX + " " + cfg.name + " Min";
        var btBreathName = TC_PREFIX_FX + " " + cfg.name + " Breath";
        var baseTrkAnim = animators.addProperty("ADBE Text Animator");
        baseTrkAnim.name = btMinName;
        var baseTrkProps = baseTrkAnim.property("ADBE Text Animator Properties");
        baseTrkProps.addProperty("ADBE Text Tracking Amount").setValue(0);
        var baseTrkSels = baseTrkAnim.property("ADBE Text Selectors");
        for (var bs = baseTrkSels.numProperties; bs >= 1; bs--) {
            baseTrkSels.property(bs).remove();
        }
        tc_addLoopAnimator(
            animators,
            btBreathName,
            { tracking: 180 },
            null, false, null, basedOnCode,
            head.concat([
                "((Math.sin(time * spd * 3.14159) + 1) * 0.5) * inten;"
            ]).join("\n")
        );
        tc_applyCustomLoopPropBindings(cfg, animators, [btMinName, btBreathName]);
        return { perChar3DFailed: perChar3DFailed };
    }

    // ---- Multi-animator true dual-axis / dual-color loops ----
    if (mode === "squashBounce") {
        var sqNameA = TC_PREFIX_FX + " " + cfg.name + " Lift";
        var sqNameB = TC_PREFIX_FX + " " + cfg.name + " Squash";
        tc_addLoopAnimator(
            animators,
            sqNameA,
            { position: [0, -28] },
            null, false, null, basedOnCode,
            head.concat([
                'var spr = 0.55; try { spr = effect("' + TC_PREFIX_FX + ' Wave Spread")(1); } catch (e) {}',
                "var s = Math.abs(Math.sin(time * spd * 3.14159 + idx * spr));",
                "s * inten;"
            ]).join("\n")
        );
        tc_addLoopAnimator(
            animators,
            sqNameB,
            { scale: [126, 76] },
            null, false, null, basedOnCode,
            head.concat([
                'var spr = 0.55; try { spr = effect("' + TC_PREFIX_FX + ' Wave Spread")(1); } catch (e) {}',
                "var s = Math.abs(Math.sin(time * spd * 3.14159 + idx * spr));",
                "var sq = Math.pow(1 - s, 3) - 0.65 * Math.sin(s * 3.14159);",
                "sq * inten;"
            ]).join("\n")
        );
        if (hasCustom) tc_applyCustomLoopPropBindings(cfg, animators, [sqNameA, sqNameB]);
        return { perChar3DFailed: perChar3DFailed };
    }

    if (mode === "orbit") {
        var orbNameA = TC_PREFIX_FX + " " + cfg.name + " X";
        var orbNameB = TC_PREFIX_FX + " " + cfg.name + " Y";
        tc_addLoopAnimator(
            animators,
            orbNameA,
            { position: [12, 0] },
            null, false, null, basedOnCode,
            head.concat([
                'var spr = 0.85; try { spr = effect("' + TC_PREFIX_FX + ' Wave Spread")(1); } catch (e) {}',
                "Math.cos(time * spd * 2.0 + idx * spr) * inten;"
            ]).join("\n")
        );
        tc_addLoopAnimator(
            animators,
            orbNameB,
            { position: [0, 12] },
            null, false, null, basedOnCode,
            head.concat([
                'var spr = 0.85; try { spr = effect("' + TC_PREFIX_FX + ' Wave Spread")(1); } catch (e) {}',
                "Math.sin(time * spd * 2.0 + idx * spr) * inten;"
            ]).join("\n")
        );
        if (hasCustom) tc_applyCustomLoopPropBindings(cfg, animators, [orbNameA, orbNameB]);
        return { perChar3DFailed: perChar3DFailed };
    }

    if (mode === "figure8") {
        var f8NameA = TC_PREFIX_FX + " " + cfg.name + " X";
        var f8NameB = TC_PREFIX_FX + " " + cfg.name + " Y";
        tc_addLoopAnimator(
            animators,
            f8NameA,
            { position: [16, 0], rotation: 5 },
            null, false, null, basedOnCode,
            head.concat([
                'var spr = 0.6; try { spr = effect("' + TC_PREFIX_FX + ' Wave Spread")(1); } catch (e) {}',
                "Math.sin(time * spd * 2.0 + idx * spr) * inten;"
            ]).join("\n")
        );
        tc_addLoopAnimator(
            animators,
            f8NameB,
            { position: [0, 8] },
            null, false, null, basedOnCode,
            head.concat([
                'var spr = 0.6; try { spr = effect("' + TC_PREFIX_FX + ' Wave Spread")(1); } catch (e) {}',
                "Math.sin((time * spd * 2.0 + idx * spr) * 2.0) * inten;"
            ]).join("\n")
        );
        if (hasCustom) tc_applyCustomLoopPropBindings(cfg, animators, [f8NameA, f8NameB]);
        return { perChar3DFailed: perChar3DFailed };
    }

    if (mode === "dualColor") {
        tc_addLoopAnimator(
            animators,
            TC_PREFIX_FX + " " + cfg.name + " Primary",
            { fillColor: hasValidAccent ? ae.accentColor : [1.0, 0.16, 0.29, 1] },
            TC_PREFIX_FX, hasValidAccent, TC_PREFIX_FX + " Accent Color", basedOnCode,
            head.concat([
                "var v = Math.sin(time * spd * 3.14159);",
                "(v > 0 ? v : 0) * inten;"
            ]).join("\n")
        );
        tc_addLoopAnimator(
            animators,
            TC_PREFIX_FX + " " + cfg.name + " Alt",
            { fillColor: hasValidAccent2 ? ae.accentColor2 : [0.18, 0.55, 1.0, 1] },
            TC_PREFIX_FX, hasValidAccent2, TC_PREFIX_FX + " Alt Color", basedOnCode,
            head.concat([
                "var v = Math.sin(time * spd * 3.14159);",
                "(v < 0 ? -v : 0) * inten;"
            ]).join("\n")
        );
        return { perChar3DFailed: perChar3DFailed };
    }

    if (mode === "tilt3D") {
        var tNameA = TC_PREFIX_FX + " " + cfg.name + " Y";
        var tNameB = TC_PREFIX_FX + " " + cfg.name + " X";
        tc_addLoopAnimator(
            animators,
            tNameA,
            { rotationY: 16 },
            null, false, null, basedOnCode,
            head.concat([
                "Math.sin(time * spd * 1.4) * inten;"
            ]).join("\n")
        );
        tc_addLoopAnimator(
            animators,
            tNameB,
            { rotationX: 10 },
            null, false, null, basedOnCode,
            head.concat([
                "Math.cos(time * spd * 0.95) * inten;"
            ]).join("\n")
        );
        if (hasCustom) tc_applyCustomLoopPropBindings(cfg, animators, [tNameA, tNameB]);
        return { perChar3DFailed: perChar3DFailed };
    }

    if (mode === "gateWeave") {
        var gwNameA = TC_PREFIX_FX + " " + cfg.name + " X";
        var gwNameB = TC_PREFIX_FX + " " + cfg.name + " Y";
        var gwNameC = TC_PREFIX_FX + " " + cfg.name + " Exposure";
        tc_addLoopAnimator(
            animators,
            gwNameA,
            { position: [3, 0] },
            null, false, null, basedOnCode,
            head.concat([
                "var st = Math.floor(time * spd);",
                "Math.sin(st * 19.3) * inten;"
            ]).join("\n")
        );
        tc_addLoopAnimator(
            animators,
            gwNameB,
            { position: [0, 2], rotation: 0.6 },
            null, false, null, basedOnCode,
            head.concat([
                "var st = Math.floor(time * spd);",
                "Math.cos(st * 23.7) * inten;"
            ]).join("\n")
        );
        tc_addLoopAnimator(
            animators,
            gwNameC,
            { opacity: 82 },
            null, false, null, basedOnCode,
            head.concat([
                "var st = Math.floor(time * spd);",
                "(Math.sin(st * 7.9) > 0.68 ? 1 : 0) * inten;"
            ]).join("\n")
        );
        if (hasCustom) tc_applyCustomLoopPropBindings(cfg, animators, [gwNameA, gwNameB, gwNameC]);
        return { perChar3DFailed: perChar3DFailed };
    }

    // For Neon Hue Cycle: apply a saturated base fill so white/gray/black text actually shifts color
    if (mode === "hue") {
        var baseAnim = animators.addProperty("ADBE Text Animator");
        baseAnim.name = TC_PREFIX_FX + " Neon Base Fill";
        var baseProps = baseAnim.property("ADBE Text Animator Properties");
        if (baseProps.canAddProperty("ADBE Text Fill Color")) {
            baseProps.addProperty("ADBE Text Fill Color").setValue([1.0, 0.2, 0.45, 1]);
        }
    }

    var lines = head.slice(0);

    if (mode === "wiggle") {
        lines.push("var stepT = Math.floor(time * spd);");
        lines.push("var s = Math.sin((idx + 1) * 19.37 + stepT * 12.9898);");
        lines.push("s * inten;");
    } else if (mode === "wave") {
        if (hasCustom) {
            lines.push('var spr = 0.7; try { spr = effect("' + TC_PREFIX_FX + ' Wave Spread")(1); } catch (e) {}');
            lines.push("Math.sin(time * spd * 3.14159 + idx * spr) * inten;");
        } else {
            lines.push("Math.sin(time * spd * 3.14159 + idx * 0.7) * inten;");
        }
    } else if (mode === "drift") {
        lines.push("var prog = clamp((time - inPoint) / Math.max(0.1, outPoint - inPoint), 0, 1);");
        lines.push("prog * spd * inten;");
    } else if (mode === "pulse" || mode === "shimmerBlur") {
        lines.push("((Math.sin(time * spd * 3.14159) + 1) * 0.5) * inten;");
    } else if (mode === "hue") {
        lines.push("(((time * spd * 0.5 + idx * 0.14) % 1) + 1) % 1 * inten;");
    } else if (mode === "vhs") {
        lines.push("var gl = Math.sin(time * spd * 9.3) > 0.92 ? 1.8 : 0.45;");
        lines.push("Math.sin(time * spd * 2.1 + idx * 0.4) * gl * inten;");
    } else if (mode === "neonFlicker") {
        lines.push("var n = Math.sin(time * spd * 3.1 + idx * 4.7) + Math.cos(time * spd * 1.9 + idx * 2.3);");
        lines.push("(n < -1.15 ? 0.85 : 0) * inten;");
    } else if (mode === "shimmer") {
        lines.push("var tot = Math.max(1, textTotal - 1);");
        lines.push("var ph = (((time * spd * 0.7) % 1.8) + 1.8) % 1.8 - 0.4;");
        lines.push("var d = Math.abs((idx / tot) - ph);");
        if (cfg.id === "loop_mexican_wave") {
            lines.push('var w = 3.5; try { w = Math.max(0.5, effect("' + TC_PREFIX_FX + ' Wave Width")(1)); } catch (e) {}');
            lines.push("Math.max(0, 1 - d * w) * inten;");
        } else if (cfg.id === "loop_gold_gleam") {
            lines.push('var w = 3.5; try { w = Math.max(0.5, effect("' + TC_PREFIX_FX + ' Sweep Width")(1)); } catch (e) {}');
            lines.push("Math.max(0, 1 - d * w) * inten;");
        } else {
            lines.push("Math.max(0, 1 - d * 3.5) * inten;");
        }
    } else if (mode === "ripple") {
        lines.push("((Math.sin(time * spd * 3.14159 + idx * 0.7) + 1) * 0.5) * inten;");
    } else if (mode === "rumble") {
        lines.push("Math.sin(time * spd * 3.7) * Math.cos(time * spd * 2.3) * inten;");
    } else if (mode === "convulse") {
        lines.push("var stepT = Math.floor(time * spd);");
        lines.push("var spike = Math.sin((idx + 1) * 23.1 + stepT * 17.3) * Math.cos((idx + 1) * 11.7 + stepT * 9.1);");
        lines.push("spike * inten;");
    } else if (mode === "fluorescent") {
        lines.push("var fl = Math.sin(time * spd * 2.7) + Math.sin(time * spd * 6.9) * 0.7;");
        lines.push("(fl < -1.05 ? 0.88 : 0) * inten;");
    } else if (mode === "heartbeat") {
        lines.push('var sec = 58; try { sec = Math.max(0, effect("' + TC_PREFIX_FX + ' Second Beat (%)")(1)); } catch (e) {}');
        lines.push("var ph = ((time * spd) % 1 + 1) % 1;");
        lines.push("var b1 = Math.exp(-Math.pow((ph - 0.12) / 0.045, 2));");
        lines.push("var b2 = (sec / 100) * Math.exp(-Math.pow((ph - 0.30) / 0.055, 2));");
        lines.push("clamp(b1 + b2, 0, 1) * inten;");
    } else if (mode === "marqueeOpacity") {
        lines.push('var spr = 0.65; try { spr = effect("' + TC_PREFIX_FX + ' Wave Spread")(1); } catch (e) {}');
        lines.push("var band = Math.max(0, Math.sin(time * spd * 3.14159 - idx * spr));");
        lines.push("(1 - band) * inten;");
    } else if (mode === "spinCycle") {
        lines.push('var dly = 0.08; try { dly = effect("' + TC_PREFIX_FX + ' Letter Delay")(1); } catch (e) {}');
        lines.push("(((time * spd * 0.6 + idx * dly) % 1) + 1) % 1 * inten;");
    } else if (mode === "cipherLoop") {
        lines.push('var rate = 24; try { rate = clamp(effect("' + TC_PREFIX_FX + ' Scramble Rate (%)")(1), 0, 100); } catch (e) {}');
        lines.push("var thr = Math.cos(rate / 100 * 3.14159);");
        lines.push("var st = Math.floor(time * spd);");
        lines.push("var h = Math.sin(st * 13.7 + (idx + 1) * 17.3);");
        lines.push("(h > thr ? 1 : 0) * inten;");
    } else if (mode === "chromaPulse") {
        lines.push('var dec = 10; try { dec = Math.max(0.5, effect("' + TC_PREFIX_FX + ' Decay Speed")(1)); } catch (e) {}');
        lines.push("var ph = ((time * spd) % 1 + 1) % 1;");
        lines.push("var p = ph < 0.35 ? Math.abs(Math.cos(ph * 28)) * Math.exp(-dec * ph) : 0;");
        lines.push("p * inten;");
    } else if (mode === "glitchBurst") {
        lines.push('var chance = 30; try { chance = clamp(effect("' + TC_PREFIX_FX + ' Burst Chance (%)")(1), 0, 100); } catch (e) {}');
        lines.push("var thr = Math.cos(chance / 100 * 3.14159);");
        lines.push("var st = Math.floor(time * spd);");
        lines.push("var burst = Math.sin(st * 9.7) > thr ? 1 : 0;");
        lines.push("burst * Math.sin(st * 21.3 + (idx + 1) * 7.1) * inten;");
    } else if (mode === "arcadeBounce") {
        lines.push("var st = Math.floor(time * spd);");
        lines.push("(((Math.abs(st) + idx) % 2) == 0 ? 1 : 0) * inten;");
    } else {
        lines.push("Math.sin(time * spd * 3.14159) * inten;");
    }

    var mainAnimName = TC_PREFIX_FX + " " + cfg.name;
    tc_addLoopAnimator(
        animators,
        mainAnimName,
        props,
        TC_PREFIX_FX,
        hasValidAccent,
        null,
        basedOnCode,
        lines.join("\n")
    );
    if (hasCustom) tc_applyCustomLoopPropBindings(cfg, animators, [mainAnimName]);
    return { perChar3DFailed: perChar3DFailed };
}

// ==================== APPLY NUMBER COUNTER ====================
function tc_parseCounterText(rawText) {
    var s = String(rawText || "");
    var re = /-?\d[\d,\.]*|\.\d+/g;
    var m;
    while ((m = re.exec(s)) !== null) {
        var tok = m[0];
        var idx = m.index;
        // Do not treat hyphen inside alphanumeric label (e.g. "COVID-19") as a negative sign
        if (tok.charAt(0) === "-" && idx > 0 && /[A-Za-z0-9]/.test(s.charAt(idx - 1))) {
            tok = tok.slice(1);
            idx += 1;
        }
        // Preserve trailing non-digit punctuation in suffix (e.g. "$10,000." -> num "10,000", suffix ".")
        var endTrim = tok.replace(/[^0-9]+$/, "");
        if (!endTrim || !/\d/.test(endTrim)) continue;

        var prefix = s.slice(0, idx);
        var suffix = s.slice(idx + endTrim.length);
        var rawNum = endTrim;
        var sepMode = "none";
        var numStr;

        if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(rawNum)) {
            sepMode = "dot";
            numStr = rawNum.replace(/\./g, "").replace(",", ".");
        } else if (/^-?\d+,\d{1,2}$/.test(rawNum)) {
            sepMode = "none";
            numStr = rawNum.replace(",", ".");
        } else if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(rawNum)) {
            sepMode = "comma";
            numStr = rawNum.replace(/,/g, "");
        } else {
            // Reject multi-dot non-thousands (e.g. "v1.8.0", "1.2.3", "1..2") and malformed comma tokens
            if (rawNum.indexOf(",") !== -1) continue;
            if ((rawNum.match(/\./g) || []).length > 1) continue;
            numStr = rawNum;
            if (/^-?\d+$/.test(numStr) && Math.abs(parseFloat(numStr)) >= 1000) {
                sepMode = "comma";
            } else {
                sepMode = "none";
            }
        }

        var val = parseFloat(numStr);
        if (!isFinite(val)) continue;
        var dotIdx = numStr.indexOf(".");
        var decimals = (dotIdx !== -1) ? Math.min(6, numStr.length - dotIdx - 1) : 0;
        return {
            prefix: prefix,
            suffix: suffix,
            value: val,
            decimals: decimals,
            separator: sepMode
        };
    }
    return null;
}

function tc_readPreExprText(layer, srcProp) {
    if (srcProp.expressionEnabled) {
        if (layer.locked) {
            return { ok: false, locked: true, text: "" };
        }
        var text = "";
        try {
            srcProp.expressionEnabled = false;
            var preVal = srcProp.value;
            text = String(preVal && preVal.text ? preVal.text : "");
        } finally {
            try { srcProp.expressionEnabled = true; } catch (eRestore) {}
        }
        return { ok: true, locked: false, text: text };
    }
    var curVal = srcProp.value;
    return { ok: true, locked: false, text: String(curVal && curVal.text ? curVal.text : "") };
}

function tc_applyCounter(layer, cfg) {
    var textProp = layer.property("ADBE Text Properties");
    var srcProp = textProp.property("ADBE Text Document");
    var rawText = "";
    try {
        var rRes = tc_readPreExprText(layer, srcProp);
        rawText = rRes.ok ? rRes.text : "";
    } catch (e) {
        rawText = "";
    }

    var custom = (cfg && cfg.counter && cfg.counter.useCustom) ? cfg.counter : null;
    var prefix = "";
    var suffix = "";
    var startVal = 0;
    var targetVal = 1000;
    var decimals = 0;
    var sepMode = "comma"; // "comma" | "dot" | "none"

    if (custom) {
        prefix = (typeof custom.prefix === "string") ? custom.prefix : "";
        suffix = (typeof custom.suffix === "string") ? custom.suffix : "";
        startVal = Number(custom.start);
        targetVal = Number(custom.end);
        if (!isFinite(startVal)) startVal = 0;
        if (!isFinite(targetVal)) targetVal = 1000;
        decimals = parseInt(custom.decimals, 10);
        if (isNaN(decimals) || decimals < 0) decimals = 0;
        if (decimals > 6) decimals = 6;
        if (custom.separator === "dot" || custom.separator === "none" || custom.separator === "comma") {
            sepMode = custom.separator;
        }
    } else {
        var parsed = tc_parseCounterText(rawText);
        if (!parsed) {
            // Preserve original text untouched when no numeric value exists
            return { noNumber: true, directNums: false };
        }
        prefix = parsed.prefix;
        suffix = parsed.suffix;
        targetVal = parsed.value;
        decimals = parsed.decimals;
        sepMode = parsed.separator;
    }

    tc_clearCounter(layer);

    var useSepDefault = (sepMode !== "none");
    var sepChar = (sepMode === "dot") ? "." : ",";
    var decChar = (sepMode === "dot") ? "," : ".";
    // AE Slider Control clamps to [-1,000,000, 1,000,000].
    // Auto-scale with a live Multiplier (x) slider so values up to 1 trillion stay editable in Effect Controls.
    var maxAbs = Math.max(Math.abs(startVal), Math.abs(targetVal));
    var mult = 1;
    while (maxAbs / mult > 1000000 && mult < 1000000) {
        mult *= 10;
    }
    var scaledStart = startVal / mult;
    var scaledEnd = targetVal / mult;
    var directNums = (Math.abs(scaledStart) > 1000000 || Math.abs(scaledEnd) > 1000000);

    var safeDur = tc_num(cfg.duration, 1.5);
    var effects = layer.property("ADBE Effect Parade");
    tc_addSlider(effects, TC_PREFIX_NUM + " Duration (s)", safeDur);
    tc_addSlider(effects, TC_PREFIX_NUM + " Start Value", Math.max(-1000000, Math.min(1000000, scaledStart)));
    tc_addSlider(effects, TC_PREFIX_NUM + " End Value", Math.max(-1000000, Math.min(1000000, scaledEnd)));
    tc_addSlider(effects, TC_PREFIX_NUM + " Multiplier (x)", mult);
    tc_addSlider(effects, TC_PREFIX_NUM + " Decimals", decimals);
    tc_addCheckbox(effects, TC_PREFIX_NUM + " Commas", useSepDefault);
    tc_ensureMarker(layer, "In", layer.inPoint + safeDur);

    var safePre = tc_escapeStr(prefix);
    var safeSuf = tc_escapeStr(suffix);
    var v0Expr = directNums
        ? ("var v0 = " + startVal + ";")
        : ('var v0 = ' + startVal + '; try { v0 = effect("' + TC_PREFIX_NUM + ' Start Value")(1) * mult; } catch (e) {}');
    var v1Expr = directNums
        ? ("var v1 = " + targetVal + ";")
        : ('var v1 = ' + targetVal + '; try { v1 = effect("' + TC_PREFIX_NUM + ' End Value")(1) * mult; } catch (e) {}');

    var expr = [
        "/*TC_COUNTER*/",
        'var prefix = "' + safePre + '";',
        'var suffix = "' + safeSuf + '";',
        'var sepChar = "' + sepChar + '";',
        'var decChar = "' + decChar + '";',
        'var dur = 1.5; try { dur = Math.max(0.05, effect("' + TC_PREFIX_NUM + ' Duration (s)")(1)); } catch (e) {}',
        'try { dur = Math.max(0.05, marker.key("In").time - inPoint); } catch (e) {}',
        'var mult = ' + mult + '; try { mult = effect("' + TC_PREFIX_NUM + ' Multiplier (x)")(1); } catch (e) {}',
        v0Expr,
        v1Expr,
        'var dec = ' + decimals + '; try { dec = clamp(Math.round(effect("' + TC_PREFIX_NUM + ' Decimals")(1)), 0, 6); } catch (e) {}',
        'var useCommas = ' + (useSepDefault ? "true" : "false") + '; try { useCommas = effect("' + TC_PREFIX_NUM + ' Commas")(1) == 1; } catch (e) {}',
        "var t = clamp((time - inPoint) / dur, 0, 1);",
        "var e = (t >= 1) ? 1 : (t <= 0 ? 0 : 1 - Math.pow(2, -10 * t));",
        "var val = v0 + (v1 - v0) * e;",
        "var fixed = Math.abs(val) >= 1e21 ? String(val) : val.toFixed(dec);",
        "if (/^-0(?:\\.0+)?$/.test(fixed)) fixed = fixed.slice(1);",
        'if (fixed.indexOf("e") === -1 && fixed.indexOf("E") === -1) {',
        '  var parts = fixed.split(".");',
        "  if (useCommas) {",
        '    parts[0] = parts[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, sepChar);',
        "  }",
        "  fixed = parts.join(decChar);",
        "}",
        "prefix + fixed + suffix;"
    ].join("\n");

    srcProp.expression = expr;
    return { directNums: directNums, noNumber: false };
}

function TextComposer_readSelectedText() {
    var comp = app.project ? app.project.activeItem : null;
    if (!comp || !(comp instanceof CompItem)) {
        return tc_jsonResponse(false, "Open a Composition first.");
    }
    var selected = comp.selectedLayers;
    if (!selected || selected.length === 0) {
        return tc_jsonResponse(false, "Select a Text Layer first.");
    }
    for (var i = 0; i < selected.length; i++) {
        if (selected[i] instanceof TextLayer) {
            try {
                var srcProp = selected[i].property("ADBE Text Properties").property("ADBE Text Document");
                var rRes = tc_readPreExprText(selected[i], srcProp);
                if (!rRes.ok && rRes.locked) {
                    return tc_jsonResponse(false, "Selected Text Layer is locked. Unlock first.");
                }
                return tc_jsonResponse(true, rRes.text);
            } catch (e) {
                return tc_jsonResponse(false, "Could not read layer text.");
            }
        }
    }
    return tc_jsonResponse(false, "Select a Text Layer first.");
}

// ==================== APPLY TERMINAL CURSOR TYPEWRITER ====================
function tc_applyTerminal(layer, cfg) {
    tc_clearCounter(layer);

    var safeDur = tc_num(cfg.duration, 1.2);
    var textProp = layer.property("ADBE Text Properties");
    var srcProp = textProp.property("ADBE Text Document");
    var effects = layer.property("ADBE Effect Parade");
    tc_addSlider(effects, TC_PREFIX_TERM + " Duration (s)", safeDur);
    tc_addSlider(effects, TC_PREFIX_TERM + " Blink Speed (Hz)", 2.5);
    tc_ensureMarker(layer, "In", layer.inPoint + safeDur);

    var cursor = (cfg.ae && cfg.ae.cursorChar) ? tc_escapeStr(cfg.ae.cursorChar) : "_";

    var expr = [
        "/*TC_TERMINAL*/",
        'var dur = 1.2; try { dur = Math.max(0.05, effect("' + TC_PREFIX_TERM + ' Duration (s)")(1)); } catch (e) {}',
        'try { dur = Math.max(0.05, marker.key("In").time - inPoint); } catch (e) {}',
        'var blinkHz = 2.5; try { blinkHz = Math.max(0.2, effect("' + TC_PREFIX_TERM + ' Blink Speed (Hz)")(1)); } catch (e) {}',
        "var full = String(value);",
        "var chars = [];",
        "for (var i = 0; i < full.length; i++) {",
        "  var c = full.charCodeAt(i);",
        "  if (c >= 0xD800 && c <= 0xDBFF && i + 1 < full.length) {",
        "    chars.push(full.slice(i, i + 2));",
        "    i++;",
        "  } else {",
        "    chars.push(full.charAt(i));",
        "  }",
        "}",
        "var t = clamp((time - inPoint) / dur, 0, 1);",
        "var count = Math.floor(t * chars.length);",
        "var showCur = (Math.abs(Math.floor((time - inPoint) * blinkHz * 2)) % 2) == 0;",
        'chars.slice(0, count).join("") + (showCur ? "' + cursor + '" : " ");'
    ].join("\n");

    srcProp.expression = expr;
}

// ==================== PUBLIC ENTRYPOINTS ====================
function TextComposer_applyPreset(jsonStr) {
    var comp = app.project ? app.project.activeItem : null;
    if (!comp || !(comp instanceof CompItem)) {
        return tc_jsonResponse(false, "Open a Composition first.");
    }

    var selected = comp.selectedLayers;
    if (!selected || selected.length === 0) {
        return tc_jsonResponse(false, "Select at least one Text Layer.");
    }

    var cfg;
    try {
        cfg = tc_parseJSON(jsonStr);
        if (!cfg || typeof cfg !== "object" || (cfg instanceof Array)) {
            return tc_jsonResponse(false, "Invalid preset payload: expected JSON object.");
        }
    } catch (e) {
        return tc_jsonResponse(false, "Invalid preset payload: " + e.toString());
    }

    var presetName = cfg.name ? String(cfg.name) : "Preset";
    var direction = cfg.direction ? String(cfg.direction) : "in";
    if (direction !== "in" && direction !== "out" && direction !== "both" &&
        direction !== "fx" && direction !== "counter" && direction !== "terminal") {
        return tc_jsonResponse(false, "Invalid animation direction: " + direction);
    }
    cfg.name = presetName;
    cfg.direction = direction;

    var textLayers = [];
    var skippedLocked = 0;
    for (var i = 0; i < selected.length; i++) {
        if (selected[i] instanceof TextLayer) {
            if (selected[i].locked) {
                skippedLocked++;
            } else {
                textLayers.push(selected[i]);
            }
        }
    }

    if (textLayers.length === 0) {
        if (skippedLocked > 0) {
            return tc_jsonResponse(false, "Selected Text Layer" + (skippedLocked > 1 ? "s are" : " is") + " locked. Unlock first.");
        }
        return tc_jsonResponse(false, "No Text Layers selected. Select a Text Layer and try again.");
    }

    app.beginUndoGroup("Text Composer: " + presetName + " (" + direction.toUpperCase() + ")");
    var counterDirectNote = false;
    var counterSkippedNoNum = 0;
    var perChar3DUnavailable = false;
    try {
        for (var j = 0; j < textLayers.length; j++) {
            var layer = textLayers[j];
            var ae = cfg.ae || {};

            if (direction === "fx") {
                var fxRes = tc_applyLoopFX(comp, layer, cfg);
                if (fxRes && fxRes.perChar3DFailed) perChar3DUnavailable = true;
                if (ae.fxEffect) {
                    tc_applyLayerEffect(layer, ae.fxEffect, direction, TC_PREFIX_FX_EFX, !!(ae.controls && ae.controls.length > 0));
                } else {
                    tc_removeByPrefix(layer, TC_PREFIX_FX_EFX);
                }
            } else if (direction === "counter") {
                var cRes = tc_applyCounter(layer, cfg);
                if (cRes && cRes.directNums) counterDirectNote = true;
                if (cRes && cRes.noNumber) counterSkippedNoNum++;
            } else if (direction === "terminal") {
                tc_applyTerminal(layer, cfg);
            } else {
                if (direction === "in" || direction === "both") {
                    var inRes = tc_applyDirection(comp, layer, cfg, false);
                    if (inRes && inRes.perChar3DFailed) perChar3DUnavailable = true;
                }
                if (direction === "out" || direction === "both") {
                    var outRes = tc_applyDirection(comp, layer, cfg, true);
                    if (outRes && outRes.perChar3DFailed) perChar3DUnavailable = true;
                }
                if (ae.bgShape) {
                    tc_ensureBgShape(comp, layer, ae.bgShape, ae.bgColor, direction);
                } else if (!tc_hasAnimatorTag(layer, "[BG]")) {
                    tc_removeLinkedBg(comp, layer);
                } else {
                    tc_syncLinkedBg3D(comp, layer);
                }
                if (ae.rgbHit) {
                    tc_applyRgbHit(layer, direction);
                } else if (!tc_hasAnimatorTag(layer, "[RGB]")) {
                    tc_removeByPrefix(layer, TC_PREFIX_RGB);
                }
                if (ae.fxEffect) {
                    tc_applyLayerEffect(layer, ae.fxEffect, direction, TC_PREFIX_EFX);
                } else if (!tc_hasAnimatorTag(layer, "[EFX]")) {
                    tc_removeByPrefix(layer, TC_PREFIX_EFX);
                }
            }
        }
        // Keep all processed text layers selected (e.g. after addShape() deselects layers)
        for (var tl = 0; tl < textLayers.length; tl++) {
            try { textLayers[tl].selected = true; } catch (eSel) {}
        }
        var appliedCount = textLayers.length - counterSkippedNoNum;
        if (direction === "counter" && appliedCount === 0) {
            return tc_jsonResponse(
                false,
                "No numeric value found in selected text layer" + (textLayers.length > 1 ? "s" : "") + ". Use Counter settings or add a number."
            );
        }
        var lockNote = skippedLocked > 0 ? " (skipped " + skippedLocked + " locked)" : "";
        var noNumNote = counterSkippedNoNum > 0 ? " (skipped " + counterSkippedNoNum + " without number)" : "";
        var bigNumNote = counterDirectNote ? " (values >1T: edit in panel)" : "";
        var p3dNote = perChar3DUnavailable ? " (per-char 3D unavailable on this renderer)" : "";
        return tc_jsonResponse(
            true,
            "Applied '" + presetName + "' (" + direction.toUpperCase() + ") to " +
            appliedCount + " text layer" + (appliedCount > 1 ? "s" : "") + "." + lockNote + noNumNote + bigNumNote + p3dNote
        );
    } catch (err) {
        var lineInfo = err.line ? " (line " + err.line + ")" : "";
        return tc_jsonResponse(false, "Error applying preset" + lineInfo + ": " + err.toString());
    } finally {
        app.endUndoGroup();
    }
}

function TextComposer_clearSelected() {
    var comp = app.project ? app.project.activeItem : null;
    if (!comp || !(comp instanceof CompItem)) {
        return tc_jsonResponse(false, "Open a Composition first.");
    }

    var selected = comp.selectedLayers;
    if (!selected || selected.length === 0) {
        return tc_jsonResponse(false, "Select at least one Text Layer to clear.");
    }

    var count = 0;
    var skippedLocked = 0;
    var clearedLayers = [];
    app.beginUndoGroup("Text Composer: Clear Animations");
    try {
        for (var i = 0; i < selected.length; i++) {
            if (selected[i] instanceof TextLayer) {
                if (selected[i].locked) {
                    skippedLocked++;
                    continue;
                }
                clearedLayers.push(selected[i]);
                tc_removeByPrefix(selected[i], TC_PREFIX_IN);
                tc_removeByPrefix(selected[i], TC_PREFIX_OUT);
                tc_removeByPrefix(selected[i], TC_PREFIX_FX);
                tc_removeByPrefix(selected[i], TC_PREFIX_FX_EFX);
                tc_removeByPrefix(selected[i], TC_PREFIX_EFX);
                tc_removeByPrefix(selected[i], TC_PREFIX_RGB);
                tc_removeMask(selected[i]);
                tc_removeMarker(selected[i], "In");
                tc_removeMarker(selected[i], "Out");
                tc_removeLinkedBg(comp, selected[i]);
                tc_clearCounter(selected[i]);
                count++;
            }
        }
        // Keep cleared text layers selected so user can immediately apply another preset
        for (var cl = 0; cl < clearedLayers.length; cl++) {
            try { clearedLayers[cl].selected = true; } catch (eSel) {}
        }
        if (count === 0) {
            if (skippedLocked > 0) {
                return tc_jsonResponse(false, "Selected Text Layer" + (skippedLocked > 1 ? "s are" : " is") + " locked. Unlock first.");
            }
            return tc_jsonResponse(false, "No Text Layers selected.");
        }
        var lockNote = skippedLocked > 0 ? " (skipped " + skippedLocked + " locked)" : "";
        return tc_jsonResponse(
            true,
            "Cleared Text Composer animations from " + count + " text layer" + (count > 1 ? "s" : "") + "." + lockNote
        );
    } catch (err) {
        return tc_jsonResponse(false, "Error clearing layer: " + err.toString());
    } finally {
        app.endUndoGroup();
    }
}
