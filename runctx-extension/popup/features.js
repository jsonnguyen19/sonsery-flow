// ============================================================
// FEATURE FLAGS
// ============================================================
// Central place to "unplug" features without deleting code.
// Flip a flag to true to re-enable the feature fully.
//
// These are DEV-ONLY feature flags. They are independent from the
// Community/Pro split, which is handled at build time by
// scripts/split-community.sh (the Pro repo IS the Pro product — it
// always ships with every feature enabled at the plan level).

window.__RUNCTX_FLAGS__ = {
  // Chat tab (DeepSeek chat mirror). Unplugged: the tab button and its
  // content are removed from the DOM at startup, and chat polling never
  // starts. Set to true to restore the tab and its background polling.
  chatTab: false,
};
