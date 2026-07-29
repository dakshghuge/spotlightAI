/* SpotlightAI - Upload, Processing & Pipeline Controller v3.0 */

import { enhanceImage, DEFAULT_ENHANCE_PARAMS } from './enhance.js';
import { detectFaces } from './detection.js';
import { saveLocalDetection, isCloudAvailable, getUserHistoryCollection, clearUserHistory } from './firebase.js';
import { getCurrentUser } from './auth.js';

/* ─── State ────────────────────────────────────────────── */
let currentSourceCanvas = null;   // The raw source as a canvas element
let activeEnhanceParams  = { ...DEFAULT_ENHANCE_PARAMS };
let progressValue        = 0;
let previewTimeout       = null;

/* ─── Public Init ──────────────────────────────────────── */
export function initUploadModule(navigateToResultsCallback) {
  buildSampleGrid(navigateToResultsCallback);
  setupDropzone(navigateToResultsCallback);
  setupSliders(navigateToResultsCallback);
  setupDownloadButtons();
  setupProcessButton(navigateToResultsCallback);
  setupClearHistory();
  initComparisonSlider();
}

/* ─── Sample Canvas Generator ──────────────────────────── */
const SAMPLE_DEFS = [
  { label: 'Deep Shadow',    gen: genDeepShadow   },
  { label: 'Side-Lit',       gen: genSideLit      },
  { label: 'Under-eye',      gen: genUnderEye     },
  { label: 'Night Portrait', gen: genNight        },
  { label: 'Group Dark',     gen: genGroupDark    },
  { label: 'Backlit',        gen: genBacklit      },
];

function buildSampleGrid(onProcessed) {
  const grid = document.getElementById('sample-canvas-grid');
  if (!grid) return;

  SAMPLE_DEFS.forEach(s => {
    const c = s.gen();
    c.style.width  = '100%';
    c.style.height = '100%';
    c.style.objectFit = 'cover';

    const wrap = document.createElement('div');
    wrap.className = 'sample-canvas-thumb';

    const lbl = document.createElement('div');
    lbl.className = 'sample-canvas-label';
    lbl.textContent = s.label;

    wrap.appendChild(c);
    wrap.appendChild(lbl);
    wrap.addEventListener('click', () => {
      document.querySelectorAll('.sample-canvas-thumb').forEach(t => t.classList.remove('active'));
      wrap.classList.add('active');
      loadCanvas(c);
    });
    grid.appendChild(wrap);
  });
}

function loadCanvas(srcCanvas) {
  currentSourceCanvas = srcCanvas;
  const rawC = document.getElementById('canvas-raw');
  if (rawC) {
    rawC.width  = srcCanvas.width;
    rawC.height = srcCanvas.height;
    rawC.getContext('2d').drawImage(srcCanvas, 0, 0);
    document.getElementById('empty-raw').style.display = 'none';
  }
  const processBtn = document.getElementById('btn-process-image');
  if (processBtn) processBtn.disabled = false;

  schedulePreviewUpdate();

  if (window.showToast)
    window.showToast(`Sample loaded (${srcCanvas.width}×${srcCanvas.height}) — use the sliders to preview shadow removal.`, 'info');
}

/* ─── Dropzone ─────────────────────────────────────────── */
function setupDropzone(onProcessed) {
  const dropzone = document.getElementById('upload-dropzone');
  const fileInput = document.getElementById('file-input');
  if (!dropzone || !fileInput) return;

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
  dropzone.addEventListener('drop', e => {
    e.preventDefault(); dropzone.classList.remove('drag-over');
    if (e.dataTransfer.files?.[0]) handleFile(e.dataTransfer.files[0], onProcessed);
  });
  fileInput.addEventListener('change', e => {
    if (e.target.files?.[0]) handleFile(e.target.files[0], onProcessed);
  });
}

function handleFile(file, onProcessed) {
  if (!file.type.startsWith('image/')) {
    if (window.showToast) window.showToast('Please select a valid image file.', 'error');
    return;
  }
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width  = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      document.querySelectorAll('.sample-canvas-thumb').forEach(t => t.classList.remove('active'));
      loadCanvas(c);
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

/* ─── Sliders ──────────────────────────────────────────── */
function setupSliders() {
  const MAP = {
    'slider-shadows':       'val-shadows',
    'slider-gamma':         'val-gamma',
    'slider-brightness':    'val-brightness',
    'slider-contrast':      'val-contrast',
    'slider-sharpen':       'val-sharpen',
    'slider-noiseRemoval':  'val-noiseRemoval',
  };

  Object.entries(MAP).forEach(([sliderId, valId]) => {
    const el  = document.getElementById(sliderId);
    const val = document.getElementById(valId);
    if (!el) return;
    el.addEventListener('input', () => {
      const v = parseFloat(el.value);
      const key = sliderId.replace('slider-', '');
      activeEnhanceParams[key] = v;
      if (val) val.textContent = el.step && parseFloat(el.step) < 1 ? v.toFixed(2) : v;
      schedulePreviewUpdate();
    });
  });

  const eq = document.getElementById('toggle-equalization');
  if (eq) eq.addEventListener('change', e => { activeEnhanceParams.equalization = e.target.checked; schedulePreviewUpdate(); });

  const cc = document.getElementById('toggle-color-correction');
  if (cc) cc.addEventListener('change', e => { activeEnhanceParams.colorCorrection = e.target.checked; schedulePreviewUpdate(); });

  const rx = document.getElementById('toggle-retinex');
  if (rx) rx.addEventListener('change', e => { activeEnhanceParams.retinex = e.target.checked; schedulePreviewUpdate(); });
}

/* ─── Process Button ────────────────────────────────────── */
function setupProcessButton(onProcessed) {
  const btn = document.getElementById('btn-process-image');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const user = getCurrentUser();
    if (isCloudAvailable() && !user) {
      const authModal = document.getElementById('auth-modal');
      if (authModal) authModal.classList.add('active');
      if (window.showToast) window.showToast('Please sign in to save history and proceed.', 'info');
      return;
    }
    if (currentSourceCanvas) {
      runPipeline(currentSourceCanvas, onProcessed, true);
    }
  });
}

/* ─── Download Buttons ──────────────────────────────────── */
function setupDownloadButtons() {
  document.getElementById('btn-dl-enhanced')?.addEventListener('click', () => {
    downloadCanvas(document.getElementById('canvas-enhanced'), 'shadow-removed.png');
  });
  document.getElementById('btn-dl-detected')?.addEventListener('click', () => {
    downloadCanvas(document.getElementById('canvas-detected'), 'faces-detected.png');
  });
  document.getElementById('btn-dl-raw')?.addEventListener('click', () => {
    downloadCanvas(document.getElementById('canvas-raw'), 'original.png');
  });
}

function downloadCanvas(canvas, filename) {
  if (!canvas || !canvas.width) return;
  const a = document.createElement('a');
  a.download = filename;
  a.href = canvas.toDataURL('image/png');
  a.click();
}

/* ─── History Clear Button ──────────────────────────────── */
function setupClearHistory() {
  document.getElementById('btn-clear-history')?.addEventListener('click', async () => {
    const user = getCurrentUser();
    if (isCloudAvailable() && user) {
      try {
        await clearUserHistory(user.uid);
        if (window.showToast) window.showToast('Cloud history cleared for your account.', 'success');
      } catch (err) {
        console.warn('Clear history failed:', err);
        if (window.showToast) window.showToast('Unable to clear cloud history. Try again later.', 'error');
      }
    }
    localStorage.removeItem('spotlightai_local_history');
    renderHistory([]);
    if (window.showToast) window.showToast('History cleared locally.', 'info');
  });
}

/* ─── MAIN PIPELINE ─────────────────────────────────────── */
export async function runPipeline(sourceMedia, onProcessed, navigate = true) {
  const startTime = performance.now();

  // Show status bar
  showResultsStatus('Starting shadow removal pipeline…', 'active');
  setProgress(5);
  showProgress();
  resetSteps();

  if (window.showToast && navigate) {
    window.showToast('Running MSR Retinex shadow removal + BlazeFace detection…', 'info');
  }

  // Friendly generating UI (overlay) instead of alert prompts
  if (window.showGenerating) window.showGenerating(true, 'Generating enhanced image…');

  const rawCanvas      = document.getElementById('canvas-raw');
  const enhancedCanvas = document.getElementById('canvas-enhanced');
  const detectionCanvas = document.getElementById('canvas-detected');

  if (!rawCanvas || !enhancedCanvas || !detectionCanvas) return;

  // Dimension from sourceMedia
  const W = sourceMedia.videoWidth || sourceMedia.naturalWidth || sourceMedia.width  || 800;
  const H = sourceMedia.videoHeight || sourceMedia.naturalHeight || sourceMedia.height || 600;

  // 1. Draw raw
  rawCanvas.width  = W; rawCanvas.height = H;
  rawCanvas.getContext('2d').drawImage(sourceMedia, 0, 0, W, H);
  document.getElementById('empty-raw').style.display = 'none';

  // 2. MSR Retinex shadow removal (async to allow step badges to animate)
  setProgress(15);
  const enhanced = await enhanceImageAsync(sourceMedia, enhancedCanvas, activeEnhanceParams);
  document.getElementById('empty-enhanced').style.display = 'none';
  setProgress(80);

  // 3. BlazeFace Detection on enhanced canvas
  showResultsStatus('Running BlazeFace AI detection…');
  const isHeatmap = document.getElementById('btn-toggle-heatmap')?.classList.contains('active') || false;
  const results = await detectFaces(enhanced, detectionCanvas, { drawHeatmap: isHeatmap });
  document.getElementById('empty-detected').style.display = 'none';

  setProgress(100);
  const elapsed = Math.round(performance.now() - startTime);

  // 4. Update metrics
  const confEl  = document.getElementById('metric-confidence');
  const countEl = document.getElementById('metric-face-count');
  const timeEl  = document.getElementById('metric-time');
  const resEl   = document.getElementById('metric-resolution');
  if (countEl) countEl.textContent = results.faceCount;
  if (confEl)  confEl.textContent  = results.faceCount ? `${results.confidence}%` : '—';
  if (timeEl)  timeEl.textContent  = `${elapsed}ms`;
  if (resEl)   resEl.textContent   = `${W}×${H}`;

  // 5. Comparison slider
  updateComparisonSlider(rawCanvas, enhanced);

  // 6. Download row
  document.getElementById('dl-row')?.classList.add('visible');

  // 7. Status done
  showResultsStatus(`✅ Done — ${results.faceCount} face(s) · ${elapsed}ms · ${W}×${H}`, 'done');

  // 8. Save to history
  saveDetectionRecord(rawCanvas, enhanced, detectionCanvas, results, elapsed);

  // 9. Navigate
  if (navigate && onProcessed) onProcessed();

  if (window.showGenerating) window.showGenerating(false);
  setTimeout(hideProgress, 900);
  if (window.showToast) window.showToast(`Done! ${results.faceCount} face(s) detected in ${elapsed}ms`, 'success');
}

/* Async wrapper that fires step badges */
async function enhanceImageAsync(source, canvas, params) {
  // We run it as a macro-task sequence so the badge animations show
  return new Promise(resolve => {
    setTimeout(async () => {
      activateStep('step-linear');
      await tick();
      activateStep('step-lab');
      await tick();
      activateStep('step-msr');
      await tick();
      activateStep('step-reflectance');
      await tick();
      activateStep('step-skincorr');
      await tick();
      enhanceImage(source, canvas, params);
      activateStep('step-clahe');
      await tick();
      activateStep('step-sharpen');
      resolve(canvas);
    }, 0);
  });
}

function tick() { return new Promise(r => setTimeout(r, 0)); }

function schedulePreviewUpdate() {
  if (!currentSourceCanvas) return;
  if (previewTimeout) window.clearTimeout(previewTimeout);
  previewTimeout = window.setTimeout(() => {
    previewTimeout = null;
    runEnhancementPreview(currentSourceCanvas);
  }, 220);
}

function runEnhancementPreview(sourceCanvas) {
  const enhancedCanvas = document.getElementById('canvas-enhanced');
  if (!enhancedCanvas) return;
  enhanceImage(sourceCanvas, enhancedCanvas, activeEnhanceParams);
  document.getElementById('empty-enhanced').style.display = 'none';
  const rawCanvas = document.getElementById('canvas-raw');
  if (rawCanvas) updateComparisonSlider(rawCanvas, enhancedCanvas);
}

/* ─── Comparison Slider Wiring ──────────────────────────── */
function updateComparisonSlider(rawCanvas, enhancedCanvas) {
  // Use canonical DOM IDs to avoid accidental argument-order bugs.
  const compRaw = document.getElementById('comp-canvas-raw');
  const compEnh = document.getElementById('comp-canvas-enhanced');
  const container = document.getElementById('comp-container');
  const srcRaw = document.getElementById('canvas-raw');
  const srcEnh = document.getElementById('canvas-enhanced');
  if (!compRaw || !compEnh || !container || !srcRaw || !srcEnh) return;

  compRaw.width  = srcRaw.width  || srcRaw.naturalWidth || 800;
  compRaw.height = srcRaw.height || srcRaw.naturalHeight || 600;
  compRaw.getContext('2d').drawImage(srcRaw, 0, 0, compRaw.width, compRaw.height);

  compEnh.width  = srcEnh.width  || srcEnh.naturalWidth || 800;
  compEnh.height = srcEnh.height || srcEnh.naturalHeight || 600;
  compEnh.getContext('2d').drawImage(srcEnh, 0, 0, compEnh.width, compEnh.height);

  container.style.display = 'block';
}

export function initComparisonSlider() {
  const container = document.getElementById('comp-container');
  const afterSide = document.getElementById('comp-after-side');
  const divider   = document.getElementById('comp-divider');
  const handle    = document.getElementById('comp-handle');
  if (!container) return;

  let dragging = false;

  const update = clientX => {
    const r   = container.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
    afterSide.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    divider.style.left       = pct + '%';
    handle.style.left        = pct + '%';
    handle.style.transform   = 'translate(-50%, -50%)';
  };

  container.addEventListener('mousedown', e => { dragging = true; update(e.clientX); });
  window.addEventListener('mousemove', e => { if (dragging) update(e.clientX); });
  window.addEventListener('mouseup', () => dragging = false);
  container.addEventListener('touchstart', e => { dragging = true; update(e.touches[0].clientX); }, { passive: true });
  window.addEventListener('touchmove', e => { if (dragging) update(e.touches[0].clientX); }, { passive: true });
  window.addEventListener('touchend', () => dragging = false);

  // Default 50% (centered)
  afterSide.style.clipPath = 'inset(0 50% 0 0)';
  divider.style.left = '50%';
  handle.style.left = '50%';
  handle.style.transform = 'translate(-50%, -50%)';
}

/* ─── History ───────────────────────────────────────────── */
export function renderHistory(records) {
  const grid     = document.getElementById('history-grid');
  const emptyEl  = document.getElementById('history-empty');
  if (!grid) return;

  if (!records || records.length === 0) {
    grid.style.display   = 'none';
    grid.innerHTML       = '';
    if (emptyEl) emptyEl.style.display = 'block';
    return;
  }

  if (emptyEl) emptyEl.style.display = 'none';
  grid.style.display = 'grid';
  grid.innerHTML = '';

  records.forEach(item => {
    const card = document.createElement('div');
    card.className = 'history-card-new';

    const dateStr = new Date(item.timestamp).toLocaleString();
    const rawSrc  = item.rawImageURL   || item.imageURL || '';
    const enhSrc  = item.enhImageURL   || item.imageURL || '';
    const detSrc  = item.detImageURL   || item.imageURL || '';

    card.innerHTML = `
      <div class="history-card-imgs">
        <div class="hci-label">
          <img src="${rawSrc}" alt="Original" loading="lazy">
          <div class="hci-tag">Original</div>
        </div>
        <div class="hci-label">
          <img src="${enhSrc}" alt="Shadow Removed" loading="lazy">
          <div class="hci-tag" style="background:rgba(16,185,129,0.7);">Shadow Removed</div>
        </div>
      </div>
      <div class="history-card-body">
        <div class="history-card-meta">
          <span><i class="far fa-clock"></i> ${dateStr}</span>
          <span class="badge badge-cyan">${item.processingTime}ms</span>
        </div>
        <div class="history-card-stats">
          <div class="hcs-item"><strong>${item.faceCount}</strong> Faces</div>
          <div class="hcs-item cyan"><strong>${item.confidence}%</strong> Conf.</div>
          <div class="hcs-item"><strong style="color:var(--text-muted)">${item.resolution || '—'}</strong></div>
        </div>
        <div class="history-card-dl">
          <a class="btn btn-outline btn-xs" href="${rawSrc}" download="original.png"><i class="fas fa-download"></i> Original</a>
          <a class="btn btn-outline btn-xs" href="${enhSrc}" download="shadow-removed.png"><i class="fas fa-download"></i> Shadow Removed</a>
          <a class="btn btn-outline btn-xs" href="${detSrc}" download="detected.png"><i class="fas fa-download"></i> Detected</a>
        </div>
      </div>
    `;
    grid.appendChild(card);
  });
}

async function saveDetectionRecord(rawCanvas, enhCanvas, detCanvas, results, elapsed) {
  const user      = getCurrentUser();
  const timestamp = new Date().toISOString();

  const rawURL = rawCanvas.toDataURL('image/jpeg', 0.8);
  const enhURL = enhCanvas.toDataURL('image/jpeg', 0.8);
  const detURL = detCanvas.toDataURL('image/jpeg', 0.85);

  const W = rawCanvas.width;
  const H = rawCanvas.height;

  const record = {
    userId:         user ? user.uid : 'guest',
    userName:       user ? user.name : 'Guest',
    rawImageURL:    rawURL,
    enhImageURL:    enhURL,
    detImageURL:    detURL,
    imageURL:       detURL,    // backward compat
    faceCount:      results.faceCount,
    confidence:     results.confidence,
    processingTime: elapsed,
    resolution:     `${W}×${H}`,
    timestamp,
  };

  if (isCloudAvailable() && user) {
    try {
      const userHistory = getUserHistoryCollection(user.uid);
      await userHistory.add(record);
      return;
    } catch (e) {
      console.warn('Firestore save failed, using localStorage:', e);
    }
  }
  saveLocalDetection(record);
}

/* ─── Progress & Status Helpers ─────────────────────────── */
function setProgress(v) {
  progressValue = v;
  const bar = document.getElementById('progress-bar');
  if (bar) bar.style.width = v + '%';
}

function showProgress() {
  const wrap = document.getElementById('progress-wrap');
  if (wrap) wrap.style.display = 'block';
}

function hideProgress() {
  setProgress(0);
  const wrap = document.getElementById('progress-wrap');
  if (wrap) wrap.style.display = 'none';
}

function showResultsStatus(msg, state = '') {
  const bar = document.getElementById('results-status-bar');
  const dot = document.getElementById('results-status-dot');
  const txt = document.getElementById('results-status-msg');
  if (!bar) return;
  bar.style.display = 'flex';
  if (txt) txt.innerHTML = msg;
  if (dot) {
    dot.classList.toggle('pulse', state === 'active');
    dot.style.background = state === 'done'
      ? 'var(--accent-success)'
      : state === 'error'
      ? 'var(--accent-error, #ef4444)'
      : 'var(--accent-secondary)';
  }
}

function resetSteps() {
  document.querySelectorAll('.algo-step').forEach(s => s.classList.remove('active'));
}

function activateStep(id) {
  document.getElementById(id)?.classList.add('active');
}

/* ─── Canvas-drawn face sample generators ───────────────── */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h; return c;
}

function drawFace(ctx, cx, cy, r, skinH, shadowSide, shadowStr = 0.38) {
  ctx.save();

  // Head
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * 0.60, r * 0.78, 0, 0, Math.PI * 2);
  ctx.fillStyle = `hsl(${skinH},52%,52%)`;
  ctx.fill();

  // Neck
  ctx.fillStyle = `hsl(${skinH},50%,48%)`;
  ctx.fillRect(cx - r * 0.18, cy + r * 0.68, r * 0.36, r * 0.52);

  // Shoulder hint
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 1.28, r * 0.9, r * 0.3, 0, 0, Math.PI);
  ctx.fillStyle = `hsl(${skinH},30%,30%)`;
  ctx.fill();

  // Shadow overlay
  const gradX0 = shadowSide === 'left' ? cx - r * 0.7 : cx + r * 0.7;
  const gradX1 = shadowSide === 'left' ? cx + r * 0.5 : cx - r * 0.5;
  const sg = ctx.createLinearGradient(gradX0, cy, gradX1, cy);
  sg.addColorStop(0, `rgba(0,0,15,${shadowStr})`);
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * 0.62, r * 0.80, 0, 0, Math.PI * 2);
  ctx.fillStyle = sg;
  ctx.fill();

  // Eyes
  const eyeY  = cy - r * 0.1;
  const eyeOX = r * 0.22;
  [-1, 1].forEach(s => {
    const ex = cx + s * eyeOX;
    // White
    ctx.beginPath(); ctx.ellipse(ex, eyeY, r*0.1, r*0.065, 0, 0, Math.PI*2);
    ctx.fillStyle = '#e8e8f0'; ctx.fill();
    // Iris
    ctx.beginPath(); ctx.ellipse(ex, eyeY, r*0.055, r*0.055, 0, 0, Math.PI*2);
    ctx.fillStyle = `hsl(${skinH+60},40%,25%)`; ctx.fill();
    // Pupil
    ctx.beginPath(); ctx.arc(ex, eyeY, r*0.028, 0, Math.PI*2);
    ctx.fillStyle = '#111'; ctx.fill();
    // Highlight
    ctx.beginPath(); ctx.arc(ex + r*0.02, eyeY - r*0.02, r*0.012, 0, Math.PI*2);
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fill();
    // Eyelid/shadow on eye
    const eyeShadow = shadowSide === 'left' ? s === -1 : s === 1;
    if (eyeShadow) {
      ctx.beginPath(); ctx.ellipse(ex, eyeY, r*0.1, r*0.065, 0, 0, Math.PI*2);
      ctx.fillStyle = `rgba(0,0,10,${shadowStr * 0.6})`; ctx.fill();
    }
  });

  // Nose bridge
  ctx.beginPath();
  ctx.moveTo(cx - r*0.04, eyeY + r*0.08);
  ctx.lineTo(cx - r*0.09, eyeY + r*0.22);
  ctx.lineTo(cx + r*0.09, eyeY + r*0.22);
  ctx.strokeStyle = `hsl(${skinH},32%,38%)`; ctx.lineWidth = 1.5; ctx.stroke();

  // Mouth
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.28, r * 0.15, 0.25, Math.PI - 0.25);
  ctx.strokeStyle = `hsl(${skinH},38%,32%)`; ctx.lineWidth = 2.2; ctx.stroke();

  // Eyebrows
  [-1, 1].forEach(s => {
    const bx = cx + s * eyeOX;
    ctx.beginPath();
    ctx.moveTo(bx - r*0.09, eyeY - r*0.13);
    ctx.lineTo(bx + r*0.09, eyeY - r*0.16);
    ctx.strokeStyle = `hsl(${skinH+10},40%,20%)`; ctx.lineWidth = 2; ctx.stroke();
  });

  ctx.restore();
}

function labelCanvas(ctx, text) {
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.font = 'bold 11px Inter,sans-serif';
  ctx.fillText(text, 12, ctx.canvas.height - 12);
}

function genDeepShadow() {
  const c = makeCanvas(600, 450); const ctx = c.getContext('2d');
  ctx.fillStyle = '#050810'; ctx.fillRect(0, 0, 600, 450);
  const bg = ctx.createRadialGradient(120, 200, 0, 120, 200, 280);
  bg.addColorStop(0, 'rgba(30,50,100,0.3)'); bg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 600, 450);
  drawFace(ctx, 300, 220, 130, 20, 'right', 0.68);
  const curt = ctx.createLinearGradient(340, 0, 600, 0);
  curt.addColorStop(0, 'rgba(0,0,0,0)'); curt.addColorStop(1, 'rgba(0,0,15,0.88)');
  ctx.fillStyle = curt; ctx.fillRect(0, 0, 600, 450);
  labelCanvas(ctx, 'Deep Directional Shadow'); return c;
}

function genSideLit() {
  const c = makeCanvas(600, 450); const ctx = c.getContext('2d');
  ctx.fillStyle = '#04060e'; ctx.fillRect(0, 0, 600, 450);
  const bg = ctx.createRadialGradient(60, 200, 0, 60, 200, 340);
  bg.addColorStop(0, 'rgba(240,200,120,0.07)'); bg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 600, 450);
  drawFace(ctx, 300, 220, 128, 28, 'right', 0.55);
  labelCanvas(ctx, 'Side-Lit Portrait'); return c;
}

function genUnderEye() {
  const c = makeCanvas(600, 450); const ctx = c.getContext('2d');
  ctx.fillStyle = '#07090f'; ctx.fillRect(0, 0, 600, 450);
  drawFace(ctx, 300, 225, 122, 15, 'left', 0.28);
  // Under-eye dark circles
  ctx.fillStyle = 'rgba(0,0,12,0.48)';
  ctx.beginPath(); ctx.ellipse(274, 218, 20, 7, 0.15, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(326, 218, 20, 7, -0.15, 0, Math.PI*2); ctx.fill();
  // Forehead shadow
  const fs = ctx.createLinearGradient(300, 100, 300, 195);
  fs.addColorStop(0, 'rgba(0,0,0,0.55)'); fs.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fs; ctx.fillRect(0, 0, 600, 450);
  labelCanvas(ctx, 'Under-eye & Forehead Shadow'); return c;
}

function genNight() {
  const c = makeCanvas(600, 450); const ctx = c.getContext('2d');
  ctx.fillStyle = '#020307'; ctx.fillRect(0, 0, 600, 450);
  for (let i = 0; i < 90; i++) {
    ctx.beginPath();
    ctx.arc(Math.random()*600, Math.random()*200, Math.random()*1.3, 0, Math.PI*2);
    ctx.fillStyle = `rgba(255,255,255,${Math.random()*0.5+0.08})`; ctx.fill();
  }
  drawFace(ctx, 300, 245, 118, 24, 'left', 0.74);
  labelCanvas(ctx, 'Night-time Portrait'); return c;
}

function genGroupDark() {
  const c = makeCanvas(600, 450); const ctx = c.getContext('2d');
  ctx.fillStyle = '#050710'; ctx.fillRect(0, 0, 600, 450);
  drawFace(ctx, 170, 230,  88, 20, 'right', 0.55);
  drawFace(ctx, 300, 218,  92, 28, 'left',  0.40);
  drawFace(ctx, 432, 232,  86, 15, 'right', 0.62);
  const gd = ctx.createLinearGradient(0, 0, 600, 450);
  gd.addColorStop(0, 'rgba(0,0,0,0.38)'); gd.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.fillStyle = gd; ctx.fillRect(0, 0, 600, 450);
  labelCanvas(ctx, 'Group Dark Portrait'); return c;
}

function genBacklit() {
  const c = makeCanvas(600, 450); const ctx = c.getContext('2d');
  ctx.fillStyle = '#09081a'; ctx.fillRect(0, 0, 600, 450);
  const bl = ctx.createRadialGradient(300, 20, 8, 300, 20, 280);
  bl.addColorStop(0, 'rgba(180,210,255,0.28)'); bl.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = bl; ctx.fillRect(0, 0, 600, 450);
  drawFace(ctx, 300, 255, 122, 18, 'left', 0.84);
  labelCanvas(ctx, 'Backlit Silhouette'); return c;
}
