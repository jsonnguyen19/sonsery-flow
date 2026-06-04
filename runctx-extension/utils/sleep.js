window.RunctxBridge = window.RunctxBridge || {};

window.RunctxBridge.sleep = function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
};
