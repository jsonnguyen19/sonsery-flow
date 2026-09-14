window.RunctxBridge = window.RunctxBridge || {};

// ============================================================
// SPEED MULTIPLIER (content script side)
// ============================================================
// Reads envSettings.speedMode from chrome.storage and turns it into a
// multiplier. normal (1.0) keeps original timing. Live-updates when the
// user changes the setting, so no tab reload is required.

const SPEED_FACTORS = {
  slow: 1.5,
  normal: 1.0,
  fast: 0.5,
};

let currentSpeedFactor = 1.0;

function normalizeSpeedMode(mode) {
  return SPEED_FACTORS[mode] ? mode : "normal";
}

function factorFromMode(mode) {
  return SPEED_FACTORS[normalizeSpeedMode(mode)];
}

async function loadSpeedFactor() {
  try {
    const data = await chrome.storage.local.get(["envSettings", "speedMode"]);
    const mode = data.speedMode || data.envSettings?.speedMode || "normal";
    currentSpeedFactor = factorFromMode(mode);
  } catch {
    currentSpeedFactor = 1.0;
  }
  return currentSpeedFactor;
}

// Kick off initial load (fire-and-forget).
loadSpeedFactor();

// Live update on storage change.
if (chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.speedMode) {
      currentSpeedFactor = factorFromMode(changes.speedMode.newValue);
    } else if (changes.envSettings) {
      const mode = changes.envSettings.newValue?.speedMode || "normal";
      currentSpeedFactor = factorFromMode(mode);
    }
  });
}

window.RunctxBridge.Speed = {
  getFactor: () => currentSpeedFactor,
  scale: (ms) => Math.round(ms * currentSpeedFactor),
  normalizeSpeedMode,
  factorFromMode,
  loadSpeedFactor,
};
