// ESLint flat config cho runctx-extension
// Chay: pnpm lint:js
//
// Luu y: cac script trong runctx-extension dung chung global scope
// (khong dung ES modules), nen can declare tat ca cross-file globals.

import js from "@eslint/js";
import globals from "globals";

// Cac ham/const duoc expose qua window.* va duoc dung cross-file
const runctxGlobals = {
  // popup/prompts.js (auto-gen)
  AGENTCTX_CONTENT: "readonly",
  TODO_TASK_CONTENT: "readonly",
  DEV_CONTENT: "readonly",
  REVIEWER_CONTENT: "readonly",
  PAYLOAD_SKILL_CONTENT: "readonly",
  DEV_SKILL_CONTENT: "readonly",
  REVIEWER_SKILL_CONTENT: "readonly",
  PROJECT_CHECK_SKILL_CONTENT: "readonly",
  TEST_WRITING_SKILL_CONTENT: "readonly",
  REFACTOR_SKILL_CONTENT: "readonly",
  DEBUGGING_SKILL_CONTENT: "readonly",
  E2E_CRUD_SKILL_CONTENT: "readonly",
  E2E_SWITCH_AGENTS_CONTENT: "readonly",
  // popup/tokens.js
  TOKEN_STORAGE_KEY: "readonly",
  estimateTokens: "readonly",
  getDefaultTokenState: "readonly",
  getTokenState: "readonly",
  resetTokenSession: "readonly",
  renderTokenStats: "readonly",
  // popup/settings.js
  SETTINGS_KEY: "readonly",
  getEnvSettings: "readonly",
  saveEnvSettings: "readonly",
  getShellDisplay: "readonly",
  getTechDisplay: "readonly",
  getPmDisplay: "readonly",
  buildEnvironmentContext: "readonly",
  updateSettingsFromUI: "readonly",
  loadSettingsToUI: "readonly",
  setupSettingsAutoSave: "readonly",
  // utils/speed-config.js
  __RUNCTX_SPEED__: "readonly",
  // popup/speed.js
  SPEED_MODE_KEY: "readonly",
  DEFAULT_SPEED_MODE: "readonly",
  SPEED_FACTORS: "readonly",
  normalizeSpeedMode: "readonly",
  getSpeedFactorFromMode: "readonly",
  getSpeedMode: "readonly",
  getSpeedFactor: "readonly",
  saveSpeedMode: "readonly",
  // popup/dom-utils.js (shared by project.js + terminal.js)
  escapeHtml: "readonly",
  escapeRegExp: "readonly",
  // popup/helpers.js
  getActiveTab: "readonly",
  autoCollapseSidebar: "readonly",
  toastInTab: "readonly",
  runInTab: "readonly",
  injectContext: "readonly",
  getCurrentInputContent: "readonly",
  // popup/skills.js
  renderSkills: "readonly",
  // popup/roles.js
  renderRoleStatus: "readonly",
  setTabRole: "readonly",
  // popup/tabs.js
  setupTabs: "readonly",
  renderPinBtn: "readonly",
  updateManualControls: "readonly",
  renderBadge: "readonly",
  render: "readonly",
  // popup/actions.js
  sendStateToTab: "readonly",
  setupRoleButtons: "readonly",
  setupSwitchRoleButton: "readonly",
  setupRefreshSwitchButton: "readonly",
  setupPinButton: "readonly",
  setupManualControls: "readonly",
  setupInjectButton: "readonly",
  setupShowToastsToggle: "readonly",
  loadShowToastsState: "readonly",
  setupPlayResultSoundToggle: "readonly",
  loadPlayResultSoundState: "readonly",
  setupDiffPreviewToggle: "readonly",
  loadDiffPreviewState: "readonly",
  setupResetTokensButton: "readonly",
};

export default [
  {
    ignores: [
      "node_modules/**",
      ".venv/**",
      ".venv-test/**",
      "venv/**",
      "runctx-extension/popup/prompts.js", // AUTO-GEN boi sync-prompts.py
      "**/*.min.js",
    ],
  },
  js.configs.recommended,
  {
    files: ["runctx-extension/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        ...globals.browser,
        // Chrome Extension APIs
        chrome: "readonly",
        // Service worker API (background.js) — self, importScripts
        self: "readonly",
        importScripts: "readonly",
        // Global bridge namespaces
        __RUNCTX__: "writable",
        __RUNCTX_POPUP__: "writable",
        // Cross-file globals
        ...runctxGlobals,
      },
    },
    rules: {
      "no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-cond-assign": "warn",
      eqeqeq: ["warn", "smart"],
      "no-var": "warn",
      "prefer-const": "warn",
      // Cac script khong dung ES modules ma share global scope -> tat no-redeclare
      // cho cac global duoc khai bao o tren (intentional cross-file globals).
      "no-redeclare": ["error", { builtinGlobals: false }],
      // Rule moi cua ESLint 10, qua aggressive voi control flow phuc tap -> tat.
      "no-useless-assignment": "off",
    },
  },
  {
    // Landing page (vanilla JS, no ES modules). Dung browser globals + cac
    // bien cross-file: ICONS (icons.js), setScrollbarVar (main.js).
    files: ["landing/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        ...globals.browser,
        ICONS: "readonly",
      },
    },
    rules: {
      "no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-cond-assign": "warn",
      eqeqeq: ["warn", "smart"],
      "no-var": "warn",
      "prefer-const": "warn",
      "no-redeclare": ["error", { builtinGlobals: false }],
      "no-useless-assignment": "off",
    },
  },
  {
    // Mobile remote web app (vanilla JS, no ES modules). Static assets are
    // served to the phone browser, so they use browser globals directly.
    files: ["mobile/static/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      "no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-cond-assign": "warn",
      eqeqeq: ["warn", "smart"],
      "no-var": "warn",
      "prefer-const": "warn",
      "no-useless-assignment": "off",
    },
  },
  {
    // Test files dung ES modules (vitest) — dat SAU block general de override
    // sourceType: script thanh module.
    files: ["runctx-extension/**/__tests__/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
  },
];
