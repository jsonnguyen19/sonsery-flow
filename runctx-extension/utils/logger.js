window.RunctxBridge = window.RunctxBridge || {};

window.RunctxBridge.Logger = {
  debug(...args) {
    console.debug('[Runctx Bridge]', ...args);
  },

  info(...args) {
    console.info('[Runctx Bridge]', ...args);
  },

  warn(...args) {
    console.warn('[Runctx Bridge]', ...args);
  },

  error(...args) {
    console.error('[Runctx Bridge]', ...args);
  },
};
