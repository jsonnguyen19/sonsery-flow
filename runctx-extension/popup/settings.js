// ============================================================
// SETTINGS MANAGEMENT
// ============================================================

const SETTINGS_KEY = "envSettings";

async function getEnvSettings() {
  const data = await chrome.storage.local.get([SETTINGS_KEY]);
  const defaultSettings = {
    shell: "auto",
    techStack: "auto",
    packageManager: "auto",
    autoInject: true,
  };
  if (!data[SETTINGS_KEY]) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: defaultSettings });
    return defaultSettings;
  }
  return { ...defaultSettings, ...data[SETTINGS_KEY] };
}

async function saveEnvSettings(settings) {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

function getShellDisplay(shell) {
  const map = {
    auto: "Auto-detect",
    bash: "Bash",
    zsh: "Zsh",
    powershell: "PowerShell",
    cmd: "CMD",
    gitbash: "Git Bash",
  };
  return map[shell] || shell;
}

function getTechDisplay(tech) {
  const map = {
    auto: "Auto-detect",
    node: "Node.js",
    react: "React",
    vue: "Vue",
    angular: "Angular",
    python: "Python",
    dotnet: ".NET",
    go: "Go",
    rust: "Rust",
    java: "Java",
    php: "PHP",
    ruby: "Ruby",
    other: "Other",
  };
  return map[tech] || tech;
}

function getPmDisplay(pm) {
  const map = {
    auto: "Auto-detect",
    npm: "npm",
    pnpm: "pnpm",
    yarn: "yarn",
    pip: "pip",
    poetry: "poetry",
    pipenv: "pipenv",
    dotnet: "dotnet",
    go: "go mod",
    cargo: "cargo",
    gradle: "gradle",
    maven: "maven",
    composer: "composer",
    bundler: "bundler",
    other: "Other",
  };
  return map[pm] || pm;
}

function buildEnvironmentContext(settings) {
  const parts = [];

  // Only add if NOT auto and value exists
  if (settings?.shell && settings.shell !== "auto") {
    const shellName = getShellDisplay(settings.shell);
    if (shellName) parts.push(`shell=${shellName}`);
  }
  if (settings?.techStack && settings.techStack !== "auto") {
    const techName = getTechDisplay(settings.techStack);
    if (techName) parts.push(`stack=${techName}`);
  }
  if (settings?.packageManager && settings.packageManager !== "auto") {
    const pmName = getPmDisplay(settings.packageManager);
    if (pmName) parts.push(`pm=${pmName}`);
  }

  // Add max response length limit if set (> 0)
  const maxLen = settings?.maxResponseLength || 0;
  if (maxLen > 0) {
    parts.push(`maxResponse=${maxLen}`);
  }

  if (parts.length === 0) return "";
  return `\n\n[ENV: ${parts.join(", ")}]`;
}

async function updateSettingsFromUI() {
  const shellSelect = document.getElementById("shellSelect");
  const techSelect = document.getElementById("techStackSelect");
  const pmSelect = document.getElementById("pmSelect");
  const maxLengthSelect = document.getElementById("maxResponseLength");

  const settings = {
    shell: shellSelect?.value || "auto",
    techStack: techSelect?.value || "auto",
    packageManager: pmSelect?.value || "auto",
    maxResponseLength: parseInt(maxLengthSelect?.value) || 0,
  };

  const existing = await getEnvSettings();
  const merged = { ...existing, ...settings };
  await saveEnvSettings(merged);
}

async function loadSettingsToUI() {
  const settings = await getEnvSettings();

  const shellSelect = document.getElementById("shellSelect");
  const techSelect = document.getElementById("techStackSelect");
  const pmSelect = document.getElementById("pmSelect");
  const maxLengthSelect = document.getElementById("maxResponseLength");
  const speedModeSelect = document.getElementById("speedModeSelect");

  if (shellSelect) {
    shellSelect.value = settings.shell || "auto";
  }
  if (techSelect) {
    techSelect.value = settings.techStack || "auto";
  }
  if (pmSelect) {
    pmSelect.value = settings.packageManager || "auto";
  }
  if (maxLengthSelect) {
    const val = settings.maxResponseLength || 0;
    maxLengthSelect.value = String(val);
    // Force refresh select display
    maxLengthSelect.dispatchEvent(new Event("change", { bubbles: true }));
  }

  if (speedModeSelect) {
    const mode = await getSpeedMode();
    speedModeSelect.value = mode;
  }
}

function setupSettingsAutoSave() {
  const shellSelect = document.getElementById("shellSelect");
  const techSelect = document.getElementById("techStackSelect");
  const pmSelect = document.getElementById("pmSelect");
  const maxLengthSelect = document.getElementById("maxResponseLength");
  const speedModeSelect = document.getElementById("speedModeSelect");

  const saveAndUpdate = async () => {
    await updateSettingsFromUI();
  };

  if (shellSelect) {
    shellSelect.addEventListener("change", saveAndUpdate);
  }
  if (techSelect) {
    techSelect.addEventListener("change", saveAndUpdate);
  }
  if (pmSelect) {
    pmSelect.addEventListener("change", saveAndUpdate);
  }
  if (maxLengthSelect) {
    maxLengthSelect.addEventListener("change", saveAndUpdate);
  }
  if (speedModeSelect) {
    speedModeSelect.addEventListener("change", async () => {
      await saveSpeedMode(speedModeSelect.value);
    });
  }
}

// Expose to window for other scripts
window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
window.__RUNCTX_POPUP__.SETTINGS_KEY = SETTINGS_KEY;
window.__RUNCTX_POPUP__.getEnvSettings = getEnvSettings;
window.__RUNCTX_POPUP__.saveEnvSettings = saveEnvSettings;
window.__RUNCTX_POPUP__.getShellDisplay = getShellDisplay;
window.__RUNCTX_POPUP__.getTechDisplay = getTechDisplay;
window.__RUNCTX_POPUP__.getPmDisplay = getPmDisplay;
window.__RUNCTX_POPUP__.buildEnvironmentContext = buildEnvironmentContext;
window.__RUNCTX_POPUP__.updateSettingsFromUI = updateSettingsFromUI;
window.__RUNCTX_POPUP__.loadSettingsToUI = loadSettingsToUI;
window.__RUNCTX_POPUP__.setupSettingsAutoSave = setupSettingsAutoSave;
