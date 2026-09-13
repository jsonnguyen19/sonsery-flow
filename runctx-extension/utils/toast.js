window.RunctxBridge = window.RunctxBridge || {};

window.RunctxBridge.shouldShowToasts = async function () {
  const state = await chrome.storage.local.get(["showToasts"]);
  return state.showToasts !== false;
};

window.RunctxBridge.showToast = function showToast(message, variant = "info") {
  const existing = document.getElementById("runctx-bridge-toast-root");
  const root = existing || document.createElement("div");

  if (!existing) {
    root.id = "runctx-bridge-toast-root";
    root.style.position = "fixed";
    root.style.right = "16px";
    root.style.bottom = "16px";
    root.style.zIndex = "2147483647";
    root.style.display = "grid";
    root.style.gap = "8px";
    root.style.pointerEvents = "none";
    document.body.appendChild(root);
  }

  const toast = document.createElement("div");
  const accent =
    variant === "success"
      ? "#22c55e"
      : variant === "warn"
        ? "#f59e0b"
        : variant === "error"
          ? "#fb7185"
          : "#38bdf8";

  toast.style.minWidth = "220px";
  toast.style.maxWidth = "340px";
  toast.style.padding = "10px 12px";
  toast.style.border = "1px solid rgba(148, 163, 184, 0.22)";
  toast.style.borderLeft = `4px solid ${accent}`;
  toast.style.borderRadius = "12px";
  toast.style.background = "rgba(15, 23, 42, 0.96)";
  toast.style.color = "#e5e7eb";
  toast.style.font =
    '13px/1.35 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  toast.style.boxShadow = "0 14px 38px rgba(0, 0, 0, 0.34)";
  toast.style.backdropFilter = "blur(8px)";
  toast.style.transform = "translateY(8px)";
  toast.style.opacity = "0";
  toast.style.transition = "opacity 160ms ease, transform 160ms ease";

  toast.innerHTML = `<strong style="display:block;margin-bottom:2px;color:#f8fafc;">Sonsery Flow</strong><span style="color:#cbd5e1;">${message}</span>`;
  root.appendChild(toast);

  requestAnimationFrame(() => {
    toast.style.opacity = "1";
    toast.style.transform = "translateY(0)";
  });

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
    setTimeout(() => toast.remove(), 180);
  }, 2400);
};
