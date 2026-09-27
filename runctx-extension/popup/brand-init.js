// ============================================================
// BRAND INIT — swap the header logo based on the current plan.
// ============================================================
// Runs after popup/plan-init.js (which hydrates window.__RUNCTX_PLAN__
// from chrome.storage.local.currentPlan) and before any plan-gated UI
// renders, so the header never flashes the wrong logo.
//
// Pro       -> logo with a small amber star at the top-right corner.
// Community -> plain logo (identical to the original brand mark).
//
// Title text is the same on both plans; only the logo differentiates.

(function () {
  function applyBrand(plan) {
    var img = document.getElementById("titleLogo");
    if (!img) return;
    var isPro = plan === "pro";
    img.src = isPro ? "assets/logo-pro.svg" : "assets/logo.svg";
    img.alt = isPro ? "Sonsery Flow Pro" : "Sonsery Flow";
  }

  function run() {
    applyBrand(window.__RUNCTX_PLAN__ || "community");
  }

  if (
    window.__RUNCTX_PLAN_READY__ &&
    typeof window.__RUNCTX_PLAN_READY__.then === "function"
  ) {
    window.__RUNCTX_PLAN_READY__.then(run, run);
  } else {
    run();
  }

  window.__RUNCTX_POPUP__ = window.__RUNCTX_POPUP__ || {};
  window.__RUNCTX_POPUP__.applyBrand = applyBrand;
})();
