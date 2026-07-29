/* SpotlightAI - Live Camera Detection & Real-Time FPS Tracker */

import { enhanceImage, DEFAULT_ENHANCE_PARAMS } from './enhance.js';
import { detectFaces } from './detection.js';
import { runPipeline } from './upload.js';

let stream = null;
let isStreaming = false;
let animationFrameId = null;

let frameCount = 0;
let lastFpsUpdate = performance.now();
let currentFps = 0;

export function initCameraModule(navigateToResultsCallback) {
  const btnStart = document.getElementById('btn-start-camera');
  const btnStop = document.getElementById('btn-stop-camera');
  const btnCapture = document.getElementById('btn-capture-camera');
  const liveEnhanceToggle = document.getElementById('toggle-live-enhance');

  if (btnStart) {
    btnStart.addEventListener('click', () => startCamera());
  }

  if (btnStop) {
    btnStop.addEventListener('click', () => stopCamera());
  }

  if (btnCapture) {
    btnCapture.addEventListener('click', () => {
      const video = document.getElementById('camera-video');
      if (video && isStreaming) {
        runPipeline(video, navigateToResultsCallback, true);
        stopCamera();
      }
    });
  }
}

export async function startCamera() {
  const video = document.getElementById('camera-video');
  const btnStart = document.getElementById('btn-start-camera');
  const btnStop = document.getElementById('btn-stop-camera');
  const btnCapture = document.getElementById('btn-capture-camera');

  if (!video) return;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        facingMode: 'user'
      },
      audio: false
    });

    video.srcObject = stream;
    await video.play();

    isStreaming = true;

    if (btnStart) btnStart.style.display = 'none';
    if (btnStop) btnStop.style.display = 'inline-flex';
    if (btnCapture) btnCapture.disabled = false;

    if (window.showToast) window.showToast('Webcam started in real-time mode.', 'success');

    startLiveDetectionLoop();
  } catch (err) {
    console.error("Camera access error:", err);
    if (window.showToast) window.showToast('Camera access denied or unequipped: ' + err.message, 'error');
  }
}

export function stopCamera() {
  isStreaming = false;
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }

  if (stream) {
    stream.getTracks().forEach(track => track.stop());
    stream = null;
  }

  const video = document.getElementById('camera-video');
  if (video) video.srcObject = null;

  const btnStart = document.getElementById('btn-start-camera');
  const btnStop = document.getElementById('btn-stop-camera');
  const btnCapture = document.getElementById('btn-capture-camera');

  if (btnStart) btnStart.style.display = 'inline-flex';
  if (btnStop) btnStop.style.display = 'none';
  if (btnCapture) btnCapture.disabled = true;

  const fpsDisplay = document.getElementById('fps-counter');
  if (fpsDisplay) fpsDisplay.textContent = 'FPS: --';
}

function startLiveDetectionLoop() {
  const video = document.getElementById('camera-video');
  const overlayCanvas = document.getElementById('camera-canvas');
  const tempEnhanceCanvas = document.createElement('canvas');
  const liveEnhanceToggle = document.getElementById('toggle-live-enhance');

  if (!video || !overlayCanvas) return;

  async function frameLoop() {
    if (!isStreaming) return;

    // Calculate FPS
    const now = performance.now();
    frameCount++;
    if (now - lastFpsUpdate >= 1000) {
      currentFps = Math.round((frameCount * 1000) / (now - lastFpsUpdate));
      frameCount = 0;
      lastFpsUpdate = now;
      const fpsDisplay = document.getElementById('fps-counter');
      if (fpsDisplay) fpsDisplay.textContent = `FPS: ${currentFps}`;
    }

    const w = video.videoWidth;
    const h = video.videoHeight;

    if (w && h) {
      overlayCanvas.width = w;
      overlayCanvas.height = h;

      const isEnhanceEnabled = liveEnhanceToggle ? liveEnhanceToggle.checked : true;
      let targetForDetection = video;

      if (isEnhanceEnabled) {
        enhanceImage(video, tempEnhanceCanvas, DEFAULT_ENHANCE_PARAMS);
        targetForDetection = tempEnhanceCanvas;
      }

      await detectFaces(targetForDetection, overlayCanvas, { drawHeatmap: false });
    }

    animationFrameId = requestAnimationFrame(frameLoop);
  }

  animationFrameId = requestAnimationFrame(frameLoop);
}
