/* SpotlightAI - Main Application Controller & Router v3.0 */

import { initFirebase, isCloudAvailable, getLocalDetections, getUserHistoryCollection } from './firebase.js';
import { initAuthUI, getCurrentUser } from './auth.js';
import { initUploadModule, runPipeline, renderHistory } from './upload.js';
import { initCameraModule, startCamera } from './camera.js';

let userCountUnsubscribe = null;

document.addEventListener('DOMContentLoaded', () => {
  // Toast system
  window.showToast = showToast;

  // Firebase (graceful fallback when no real keys set)
  initFirebase();

  // Auth UI
  initAuthUI(user => {
    loadDetectionHistory();
    loadUserCount();
  });

  // Router
  initNavigation();

  // Theme
  initThemeSwitcher();

  // Generating overlay helper (used by pipeline instead of alert prompts)
  window.showGenerating = (on = true, msg = 'Processing…') => {
    const ov = document.getElementById('gen-overlay');
    const txt = document.getElementById('gen-msg');
    if (!ov) return;
    if (txt) txt.textContent = msg;
    ov.style.display = on ? 'flex' : 'none';
  };

  // Upload & Camera modules
  initUploadModule(() => navigateToView('view-results'));
  initCameraModule(() => navigateToView('view-results'));

  // Hero button helpers: ensure primary hero buttons also trigger expected actions
  document.querySelectorAll('.hero-actions [data-target]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const t = btn.dataset.target;
      if (!t) return;
      // Small delay to allow navigation to complete and view to paint
      setTimeout(() => {
        if (t === 'view-camera') {
          // Start camera automatically when user clicks Start Live Webcam
          try { startCamera(); } catch (err) { /* no-op */ }
        }
        if (t === 'view-upload') {
          // Open file picker to encourage immediate image selection
          const fi = document.getElementById('file-input');
          if (fi) fi.click();
        }
      }, 220);
    });
  });

  // Heatmap button
  initHeatmapButton();

  // Fallback face detector simulator
  setupFallbackSimulator();

  // Initial history load
  loadDetectionHistory();
});

/* ─── Router ──────────────────────────────────────────── */
export function navigateToView(viewId) {
  document.querySelectorAll('.page-view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));

  const target = document.getElementById(viewId);
  if (target) {
    target.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const link = document.querySelector(`.nav-link[data-target="${viewId}"]`);
  if (link) link.classList.add('active');

  if (viewId === 'view-history') loadDetectionHistory();
}

function initNavigation() {
  const navbar = document.getElementById('site-navbar');
  const toggle = document.getElementById('mobile-nav-toggle');

  const closeMobileMenu = () => {
    if (navbar) navbar.classList.remove('open');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  };

  toggle?.addEventListener('click', () => {
    const isOpen = navbar?.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(Boolean(isOpen)));
  });

  // Prefer direct listeners for existing elements (more reliable),
  // and keep a delegated handler for dynamically-added elements.
  const handler = (e) => {
    try {
      e.preventDefault();
    } catch (err) {}
    const el = e.currentTarget || e.target;
    const t = el.dataset ? el.dataset.target : null;
    if (t) {
      navigateToView(t);
      closeMobileMenu();
    }
  };

  // Attach to all current elements with data-target
  document.querySelectorAll('[data-target]').forEach(el => {
    // Avoid double-binding if already bound
    if (!el.__navBound) {
      el.addEventListener('click', handler);
      el.__navBound = true;
    }
  });

  // Delegated fallback for elements added later or clicks on inner nodes
  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-target]');
    if (!el) return;
    e.preventDefault();
    const t = el.dataset.target;
    if (t) {
      navigateToView(t);
      closeMobileMenu();
    }
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 900) closeMobileMenu();
  });
}

/* ─── Heatmap Button ──────────────────────────────────── */
function initHeatmapButton() {
  const btn = document.getElementById('btn-toggle-heatmap');
  if (!btn) return;
  btn.addEventListener('click', () => {
    btn.classList.toggle('active');
    const on = btn.classList.contains('active');
    btn.classList.toggle('btn-cyan', on);
    btn.classList.toggle('btn-outline', !on);
    showToast(`Confidence heatmap ${on ? 'enabled' : 'disabled'}.`, 'info');
  });
}

/* ─── Theme Switcher ──────────────────────────────────── */
function initThemeSwitcher() {
  const btn   = document.getElementById('btn-theme-toggle');
  const saved = localStorage.getItem('spotlightai_theme') || 'dark';

  document.documentElement.setAttribute('data-theme', saved);
  updateThemeIcon(saved);

  btn?.addEventListener('click', () => {
    const cur  = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('spotlightai_theme', next);
    updateThemeIcon(next);
    showToast(`Switched to ${next} theme.`, 'info');
  });
}

function updateThemeIcon(theme) {
  const icon = document.getElementById('theme-toggle-icon');
  if (icon) icon.className = theme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
}

/* ─── Detection History ───────────────────────────────── */
async function loadDetectionHistory() {
  const user = getCurrentUser();
  let records = [];

  if (isCloudAvailable() && user) {
    try {
      const userHistory = getUserHistoryCollection(user.uid);
      const snap = await userHistory.orderBy('timestamp', 'desc').get();
      snap.forEach(doc => records.push({ id: doc.id, ...doc.data() }));
    } catch (e) {
      console.warn('Firestore history fetch failed, using localStorage:', e);
      records = getLocalDetections();
    }
  } else {
    records = getLocalDetections();
  }

  renderHistory(records);
}


/* ─── Fallback Simulator ──────────────────────────────── */
function setupFallbackSimulator() {
  window.simulateDetectionFallback = (W, H) => {
    if (W > 500 && H > 400) {
      return [
        { topLeft: [W*0.27, H*0.20], bottomRight: [W*0.47, H*0.58], probability: [0.93], landmarks: [] },
        { topLeft: [W*0.56, H*0.22], bottomRight: [W*0.74, H*0.58], probability: [0.88], landmarks: [] },
      ];
    }
    return [
      { topLeft: [W*0.30, H*0.18], bottomRight: [W*0.67, H*0.62], probability: [0.95], landmarks: [] },
    ];
  };
}

/* ─── Toast System ────────────────────────────────────── */
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container') || createToastContainer();
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', info: 'fa-info-circle' };
  toast.innerHTML = `<i class="fas ${icons[type] || icons.info}"></i> <span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity   = '0';
    toast.style.transform = 'translateX(100%)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

function createToastContainer() {
  const el = document.createElement('div');
  el.id = 'toast-container';
  el.className = 'toast-container';
  document.body.appendChild(el);
  return el;
}
