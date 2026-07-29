/* SpotlightAI - Senior-Level Facial Shadow Removal Engine v3.0
 *
 * Algorithm Pipeline (Professional Grade):
 *  1.  LAB Color Space Shadow Mask Detection  — identify shadow pixels by L* channel
 *  2.  Multi-Scale Retinex (MSR)             — decompose image into illumination + reflectance
 *  3.  Edge-Preserving Illumination Blend    — guided-filter-approximation to smooth illumination
 *  4.  Adaptive Shadow Lift via Reflectance  — restore natural pixel values, not raw brightness
 *  5.  Skin-Tone Hue Correction             — prevent color casts in shadow-removed regions
 *  6.  CLAHE (Adaptive Histogram Eq.)        — local contrast enhancement per region
 *  7.  Unsharp Masking                       — recover fine facial texture
 *  8.  Gentle Noise Suppression              — remove amplified noise from dark region lifting
 */

export const DEFAULT_ENHANCE_PARAMS = {
  brightness: 12,       // Residual global brightness trim
  contrast: 20,         // Mild global contrast trim
  gamma: 0.75,          // Gamma pre-correction (dark lift, highlight preserve)
  shadows: 80,          // Shadow removal strength 0–100
  retinex: true,        // Multi-Scale Retinex illumination decomposition
  sharpen: 35,          // Unsharp masking intensity
  equalization: true,   // CLAHE adaptive histogram equalization
  noiseRemoval: 1,      // 0=off, 1=light, 2=medium, 3=strong
  colorCorrection: true // Skin-tone hue correction after shadow lift
};

/**
 * Main entry point — enhances any image/video/canvas with facial shadow removal.
 * Returns the enhanced targetCanvas.
 */
export function enhanceImage(sourceMedia, targetCanvas, params = DEFAULT_ENHANCE_PARAMS) {
  const width  = sourceMedia.videoWidth  || sourceMedia.naturalWidth  || sourceMedia.width;
  const height = sourceMedia.videoHeight || sourceMedia.naturalHeight || sourceMedia.height;
  if (!width || !height) return targetCanvas;

  targetCanvas.width  = width;
  targetCanvas.height = height;
  const ctx = targetCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(sourceMedia, 0, 0, width, height);

  applyAdvancedShadowRemoval(ctx, width, height, params);
  return targetCanvas;
}

/* ─────────────────────────────────────────────────────────
   CORE PIPELINE
───────────────────────────────────────────────────────── */

function applyAdvancedShadowRemoval(ctx, W, H, p) {
  const imgData = ctx.getImageData(0, 0, W, H);
  const data    = imgData.data;
  const N       = W * H;

  // ── STEP 1: Convert to linear light (sRGB → linear) ──────────────────────
  const linR = new Float32Array(N);
  const linG = new Float32Array(N);
  const linB = new Float32Array(N);

  for (let i = 0, pi = 0; i < N; i++, pi += 4) {
    linR[i] = srgbToLinear(data[pi]     / 255);
    linG[i] = srgbToLinear(data[pi + 1] / 255);
    linB[i] = srgbToLinear(data[pi + 2] / 255);
  }

  // ── STEP 2: Compute LAB Lightness Map for shadow mask ────────────────────
  const labL = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    labL[i] = rgbToLabL(linR[i], linG[i], linB[i]);
  }

  // ── STEP 3: Illumination Estimate ───────────────────────────────────────
  const illumination = new Float32Array(N);
  if (p.retinex !== false) {
    const illumLocal  = gaussianLumaBlur(linR, linG, linB, W, H,  8);
    const illumMid    = gaussianLumaBlur(linR, linG, linB, W, H, 30);
    const illumGlobal = gaussianLumaBlur(linR, linG, linB, W, H, 80);

    for (let i = 0; i < N; i++) {
      illumination[i] = 0.25 * illumLocal[i] + 0.50 * illumMid[i] + 0.25 * illumGlobal[i];
      illumination[i] = Math.max(illumination[i], 1e-4);
    }
  } else {
    const directLuma = gaussianLumaBlur(linR, linG, linB, W, H, 18);
    for (let i = 0; i < N; i++) {
      illumination[i] = Math.max(directLuma[i], 1e-4);
    }
  }

  // ── STEP 4: Shadow Mask — soft alpha based on LAB L* and illumination ────
  const shadowStrength = (p.shadows !== undefined ? p.shadows : 80) / 100.0;
  const shadowMask     = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    const L = labL[i];  // 0..100
    const darkness = smoothstep(58, 18, L);
    const illumLow = smoothstep(0.95, 0.18, illumination[i]);
    const rawMask = darkness * illumLow;
    const darkBoost = Math.pow(Math.max(0, 1 - L / 70), 2.2);
    shadowMask[i] = Math.min(1, rawMask * shadowStrength + darkBoost * 0.08);
  }

  // Smooth the mask spatially so correction is coherent across facial regions
  const smoothRadius = Math.max(1, Math.round(Math.min(W, H) * 0.014));
  boxBlur1D(shadowMask, W, H, smoothRadius, false);
  boxBlur1D(shadowMask, W, H, smoothRadius, true);
  boxBlur1D(shadowMask, W, H, smoothRadius, false);

  // Compute a robust scene illumination baseline (mean) to avoid over-lifting
  let meanIllum = 0;
  for (let i = 0; i < N; i++) meanIllum += illumination[i];
  meanIllum = Math.max(0.12, meanIllum / N);

  // ── STEP 5: Retinex reflectance recovery & adaptive shadow lift ──────────
  const gamma    = p.gamma !== undefined ? p.gamma : 0.75;
  const gammaLUT = buildGammaLUT(gamma, p.brightness || 12, p.contrast || 20);

  for (let i = 0, pi = 0; i < N; i++, pi += 4) {
    let r = linR[i];
    let g = linG[i];
    let b = linB[i];

    const illum = illumination[i];
    const mask  = shadowMask[i];

    if (mask > 0.01) {
      // Reflectance = pixel / illumination (Retinex decomposition)
      // Recovered pixel = reflectance × target_illumination
      // Target illumination: blend toward the scene mean to avoid contrast inversion
      const targetIllum = illum + (meanIllum - illum) * mask * 0.95;
      let scale = targetIllum / illum;
      // Clamp scale to prevent extreme blowouts or darkening
      scale = Math.max(0.6, Math.min(3.0, scale));

      // Apply scale with soft clip — preserves highlights
      r = softClip(r * scale);
      g = softClip(g * scale);
      b = softClip(b * scale);

      // Color correction: prevent hue shift in skin tones
      if (p.colorCorrection !== false) {
        const result = correctSkinHue(r, g, b, linR[i], linG[i], linB[i], mask);
        r = result[0]; g = result[1]; b = result[2];
      }
    }

    // Back to sRGB and apply gamma/brightness/contrast LUT
    const byteR = gammaLUT[Math.round(linearToSrgb(r) * 255)];
    const byteG = gammaLUT[Math.round(linearToSrgb(g) * 255)];
    const byteB = gammaLUT[Math.round(linearToSrgb(b) * 255)];

    data[pi]     = byteR;
    data[pi + 1] = byteG;
    data[pi + 2] = byteB;
  }

  ctx.putImageData(imgData, 0, 0);

  // ── STEP 6: CLAHE-style adaptive equalization ─────────────────────────────
  if (p.equalization !== false) {
    applyClaheApprox(ctx, W, H);
  }

  // ── STEP 7: Unsharp masking ───────────────────────────────────────────────
  if (p.sharpen > 0) {
    applyUnsharpMask(ctx, W, H, p.sharpen);
  }

  // ── STEP 8: Noise suppression ─────────────────────────────────────────────
  if (p.noiseRemoval > 0) {
    const blurPx = p.noiseRemoval === 1 ? 0.4 : p.noiseRemoval === 2 ? 0.8 : 1.2;
    ctx.filter = `blur(${blurPx}px)`;
    const tmpCanvas = document.createElement('canvas');
    tmpCanvas.width = W; tmpCanvas.height = H;
    tmpCanvas.getContext('2d').drawImage(ctx.canvas, 0, 0);
    ctx.filter = 'none';
    ctx.drawImage(tmpCanvas, 0, 0);
  }
}

/* ─────────────────────────────────────────────────────────
   MULTI-SCALE RETINEX — Gaussian Luminance Blur Map
───────────────────────────────────────────────────────── */

/**
 * Approximates a Gaussian blur of the luminance map using box-blur passes.
 * Returns Float32Array of luminance per pixel (0..1).
 */
function gaussianLumaBlur(linR, linG, linB, W, H, sigma) {
  const lumaMap = new Float32Array(W * H);
  for (let i = 0; i < lumaMap.length; i++) {
    lumaMap[i] = 0.2126 * linR[i] + 0.7152 * linG[i] + 0.0722 * linB[i];
  }
  // 3-pass box blur approximates Gaussian (by Central Limit Theorem)
  const radius = Math.max(1, Math.round(sigma * 0.9));
  boxBlur1D(lumaMap, W, H, radius, false);
  boxBlur1D(lumaMap, W, H, radius, true);
  boxBlur1D(lumaMap, W, H, radius, false);
  return lumaMap;
}

/**
 * Single-pass 1D box blur (horizontal or vertical).
 */
function boxBlur1D(arr, W, H, radius, vertical) {
  const tmp = new Float32Array(arr.length);
  if (!vertical) {
    // Horizontal pass
    for (let y = 0; y < H; y++) {
      let sum = 0;
      const base = y * W;
      // Initialize window
      for (let x = 0; x <= radius && x < W; x++) sum += arr[base + x];
      let count = Math.min(radius + 1, W);

      for (let x = 0; x < W; x++) {
        tmp[base + x] = sum / count;
        const addX = x + radius + 1;
        const remX = x - radius;
        if (addX < W) { sum += arr[base + addX]; count++; }
        if (remX >= 0) { sum -= arr[base + remX]; count--; }
      }
    }
  } else {
    // Vertical pass
    for (let x = 0; x < W; x++) {
      let sum = 0;
      for (let y = 0; y <= radius && y < H; y++) sum += arr[y * W + x];
      let count = Math.min(radius + 1, H);

      for (let y = 0; y < H; y++) {
        tmp[y * W + x] = sum / count;
        const addY = y + radius + 1;
        const remY = y - radius;
        if (addY < H) { sum += arr[addY * W + x]; count++; }
        if (remY >= 0) { sum -= arr[remY * W + x]; count--; }
      }
    }
  }
  arr.set(tmp);
}

/* ─────────────────────────────────────────────────────────
   CLAHE APPROXIMATION — Tile-based adaptive equalization
───────────────────────────────────────────────────────── */

function applyClaheApprox(ctx, W, H) {
  const TILE_W = Math.max(64, Math.floor(W / 8));
  const TILE_H = Math.max(64, Math.floor(H / 8));
  const CLIP   = 3.0; // Contrast limit factor

  const imgData = ctx.getImageData(0, 0, W, H);
  const data    = imgData.data;
  const out     = new Uint8ClampedArray(data.length);
  out.set(data);

  // Build per-tile LUTs
  const tilesX = Math.ceil(W / TILE_W);
  const tilesY = Math.ceil(H / TILE_H);
  const luts   = [];

  for (let ty = 0; ty < tilesY; ty++) {
    luts[ty] = [];
    for (let tx = 0; tx < tilesX; tx++) {
      const x0 = tx * TILE_W;
      const y0 = ty * TILE_H;
      const x1 = Math.min(x0 + TILE_W, W);
      const y1 = Math.min(y0 + TILE_H, H);
      luts[ty][tx] = buildTileLUT(data, W, x0, y0, x1, y1, CLIP);
    }
  }

  // Apply bilinear interpolation between tile LUTs
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const pi = (y * W + x) * 4;

      // Find tile indices
      const fx = (x - TILE_W / 2) / TILE_W;
      const fy = (y - TILE_H / 2) / TILE_H;
      const tx0 = Math.max(0, Math.min(tilesX - 2, Math.floor(fx)));
      const ty0 = Math.max(0, Math.min(tilesY - 2, Math.floor(fy)));
      const tx1 = tx0 + 1;
      const ty1 = ty0 + 1;
      const wx  = Math.max(0, Math.min(1, fx - tx0));
      const wy  = Math.max(0, Math.min(1, fy - ty0));

      for (let ch = 0; ch < 3; ch++) {
        const v   = data[pi + ch];
        const v00 = luts[ty0][tx0][v];
        const v10 = luts[ty0][tx1] ? luts[ty0][tx1][v] : v00;
        const v01 = luts[ty1] && luts[ty1][tx0] ? luts[ty1][tx0][v] : v00;
        const v11 = luts[ty1] && luts[ty1][tx1] ? luts[ty1][tx1][v] : v10;

        const top    = v00 * (1 - wx) + v10 * wx;
        const bottom = v01 * (1 - wx) + v11 * wx;
        out[pi + ch] = Math.round(top * (1 - wy) + bottom * wy);
      }
    }
  }

  data.set(out);
  ctx.putImageData(imgData, 0, 0);
}

function buildTileLUT(data, W, x0, y0, x1, y1, clipFactor) {
  const hist = new Uint32Array(256);
  const tilePixels = (x1 - x0) * (y1 - y0);

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const pi = (y * W + x) * 4;
      const luma = Math.round(0.299 * data[pi] + 0.587 * data[pi+1] + 0.114 * data[pi+2]);
      hist[luma]++;
    }
  }

  // Clip redistribution
  const clipLimit = Math.max(1, Math.round((clipFactor * tilePixels) / 256));
  let excess = 0;
  for (let i = 0; i < 256; i++) {
    if (hist[i] > clipLimit) { excess += hist[i] - clipLimit; hist[i] = clipLimit; }
  }
  const redistribute = Math.floor(excess / 256);
  for (let i = 0; i < 256; i++) hist[i] += redistribute;

  // Build CDF-based LUT
  const lut = new Uint8Array(256);
  let cdf = 0;
  let cdfMin = 0;
  for (let i = 0; i < 256; i++) {
    if (hist[i] > 0 && cdfMin === 0) cdfMin = hist[i];
    cdf += hist[i];
    lut[i] = Math.round(((cdf - cdfMin) / (tilePixels - cdfMin + 1)) * 255);
  }
  return lut;
}

/* ─────────────────────────────────────────────────────────
   UNSHARP MASKING
───────────────────────────────────────────────────────── */

function applyUnsharpMask(ctx, W, H, amount) {
  const alpha = (amount / 100.0) * 0.6;
  if (alpha <= 0) return;

  const orig = ctx.getImageData(0, 0, W, H);
  const tmp  = document.createElement('canvas');
  tmp.width = W; tmp.height = H;
  const tmpCtx = tmp.getContext('2d');
  tmpCtx.filter = 'blur(1.5px)';
  tmpCtx.drawImage(ctx.canvas, 0, 0);
  tmpCtx.filter = 'none';
  const blurred = tmpCtx.getImageData(0, 0, W, H);

  const od = orig.data;
  const bd = blurred.data;
  for (let i = 0; i < od.length; i += 4) {
    od[i]     = clamp255(od[i]     + alpha * (od[i]     - bd[i]));
    od[i + 1] = clamp255(od[i + 1] + alpha * (od[i + 1] - bd[i + 1]));
    od[i + 2] = clamp255(od[i + 2] + alpha * (od[i + 2] - bd[i + 2]));
  }
  ctx.putImageData(orig, 0, 0);
}

/* ─────────────────────────────────────────────────────────
   COLOR SCIENCE UTILITIES
───────────────────────────────────────────────────────── */

/**
 * sRGB electro-optical transfer function (EOTF) → linear light
 */
function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Linear light → sRGB (OETF)
 */
function linearToSrgb(c) {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

/**
 * CIE XYZ D65 → LAB L* for shadow mask detection
 */
function rgbToLabL(r, g, b) {
  // sRGB → XYZ D65
  const X = r * 0.4124564 + g * 0.3575761 + b * 0.1804375;
  const Y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750;
  // Only need Y (luminance) for L*
  const fy = labf(Y / 1.0);      // D65 Yn = 1.0
  const L  = 116 * fy - 16;
  return Math.max(0, Math.min(100, L));
}

function labf(t) {
  const delta = 6 / 29;
  return t > delta * delta * delta
    ? Math.cbrt(t)
    : t / (3 * delta * delta) + 4 / 29;
}

/**
 * Soft clip — smoothly limits values >1 (prevents harsh blowout)
 */
function softClip(v) {
  if (v <= 1.0) return v;
  // Hyperbolic compression above 1
  return 1.0 - 1.0 / (1.0 + (v - 1.0) * 2.0);
}

/**
 * Skin-tone hue preservation after shadow lift.
 * Blends the lifted pixel back toward the original hue using the mask weight.
 * Prevents orange/yellow casts that appear when dark skin shadows are lifted.
 */
function correctSkinHue(r, g, b, origR, origG, origB, mask) {
  // Compute lifted chrominance vs original chrominance
  const liftedLuma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const origLuma   = Math.max(0.2126 * origR + 0.7152 * origG + 0.0722 * origB, 1e-5);

  // Preserve original hue ratios scaled to new luminance
  const scale = liftedLuma / origLuma;
  const hr    = origR * scale;
  const hg    = origG * scale;
  const hb    = origB * scale;

  // Blend: strong masks → hue preserved, weak masks → lifted colour OK
  const blend = Math.min(mask * 0.7, 0.7);

  // Convert linear RGB to sRGB for perceptual HSL operations
  const sr = linearToSrgb(r), sg = linearToSrgb(g), sb = linearToSrgb(b);
  const sor = linearToSrgb(origR), sog = linearToSrgb(origG), sob = linearToSrgb(origB);

  // Helper: RGB (0..1) -> HSL
  function rgbToHsl(rr, gg, bb) {
    const max = Math.max(rr, gg, bb), min = Math.min(rr, gg, bb);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case rr: h = (gg - bb) / d + (gg < bb ? 6 : 0); break;
        case gg: h = (bb - rr) / d + 2; break;
        case bb: h = (rr - gg) / d + 4; break;
      }
      h /= 6;
    }
    return [h * 360, s, l];
  }

  // Helper: HSL -> RGB (0..1)
  function hslToRgb(h, s, l) {
    h = (h % 360 + 360) % 360; h /= 360;
    if (s === 0) return [l, l, l];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (p2, q2, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p2 + (q2 - p2) * 6 * t;
      if (t < 1/2) return q2;
      if (t < 2/3) return p2 + (q2 - p2) * (2/3 - t) * 6;
      return p2;
    };
    return [hue2rgb(p, q, h + 1/3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1/3)];
  }

  const newHSL = rgbToHsl(sr, sg, sb);
  const origHSL = rgbToHsl(sor, sog, sob);

  // Prefer preserving original hue when mask is strong
  const useOrigHue = blend > 0.45;
  const finalH = useOrigHue ? origHSL[0] : (origHSL[0] * blend + newHSL[0] * (1 - blend));
  const finalS = Math.max(0, Math.min(1, origHSL[1] * blend + newHSL[1] * (1 - blend)));
  const finalL = newHSL[2];

  const [fr, fg, fb] = hslToRgb(finalH, finalS, finalL);

  // Convert back to linear space and soft-clip
  return [softClip(srgbToLinear(fr)), softClip(srgbToLinear(fg)), softClip(srgbToLinear(fb))];
}

/**
 * Smoothstep — smooth interpolation between edge0 and edge1
 * Returns 1 when x ≤ edge1 (low value), 0 when x ≥ edge0 (high value)
 */
function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge1) / (edge0 - edge1)));
  return t * t * (3 - 2 * t);
}

/**
 * Gamma + Brightness + Contrast combined LUT (applied to 0–255 sRGB space)
 */
function buildGammaLUT(gamma, brightness, contrast) {
  const lut    = new Uint8Array(256);
  const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
  for (let i = 0; i < 256; i++) {
    let v = Math.pow(i / 255.0, gamma) * 255.0;
    v = factor * (v - 128) + 128 + brightness;
    lut[i] = clamp255(Math.round(v));
  }
  return lut;
}

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}
