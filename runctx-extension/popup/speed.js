// ============================================================
// AUTOMATION SPEED (popup side)
// ============================================================
// Speed multiplier for the popup UI (load/save speed mode). The content
// script keeps its own copy in utils/speed.js on purpose for MVP; the two
// maps must stay in sync. normal (1.0) keeps the original timing behaviour.

const SPEED_MODE_KEY = "speedMode";
const DEFAULT_SPEED_MODE = "normal";

const SPEED_FACTORS = {
  slow: 1.5,
  normal: 1.0,
  fast: 0.5,
};

function normalizeSpeedMode(mode) {
  return SPEED_FACTORS[mode] ? mode : DEFAULT_SPEED_MODE;
}

function getSpeedFactorFromMode(mode) {
  return SPEED_FACTORS[normalizeSpeedMode(mode)];
}

async function getSpeedMode() {
  const data = await chrome.storage.local.get([SPEED_MODE_KEY]);
  return normalizeSpeedMode(data[SPEED_MODE_KEY]);
}

async function getSpeedFactor() {
  return getSpeedFactorFromMode(await getSpeedMode());
}

async function saveSpeedMode(mode) {
  const normalized = normalizeSpeedMode(mode);
  await chrome.storage.local.set({ [SPEED_MODE_KEY]: normalized });
  return normalized;
}

// Expose to window for other popup scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.SPEED_MODE_KEY = SPEED_MODE_KEY;
window.__RUNCTX_POPUP__.DEFAULT_SPEED_MODE = DEFAULT_SPEED_MODE;
window.__RUNCTX_POPUP__.SPEED_FACTORS = SPEED_FACTORS;
window.__RUNCTX_POPUP__.normalizeSpeedMode = normalizeSpeedMode;
window.__RUNCTX_POPUP__.getSpeedFactorFromMode = getSpeedFactorFromMode;
window.__RUNCTX_POPUP__.getSpeedMode = getSpeedMode;
window.__RUNCTX_POPUP__.getSpeedFactor = getSpeedFactor;
window.__RUNCTX_POPUP__.saveSpeedMode = saveSpeedMode;
