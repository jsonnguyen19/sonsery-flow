window.__RUNCTX__ = window.__RUNCTX__ || {};

// Shared DOM helpers for adapters loaded by the content-script manifest.
// Keep selector ordering and visibility semantics consistent across sites.
(() => {
  const isVisible = (el) => {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return (
      rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none"
    );
  };

  const isEnabled = (el) =>
    Boolean(
      el &&
      !el.disabled &&
      el.getAttribute("aria-disabled") !== "true" &&
      !el.classList.contains("disabled")
    );

  const findVisibleBySelectors = (selectors) =>
    selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(Boolean);

  const findEnabledBySelectors = (selectors) =>
    selectors
      .map((selector) => Array.from(document.querySelectorAll(selector)).find(isVisible))
      .find(isEnabled);

  const hasVisibleMatch = (selectors) =>
    selectors.some((selector) => Array.from(document.querySelectorAll(selector)).some(isVisible));

  // Config-driven adapter for sites that only need standard DOM selectors.
  // Sites with custom editors, send logic, transcript, or sidebar behavior
  // should keep their specialized adapter implementation.
  const createSelectorAdapter = ({
    hostname,
    inputSelectors = [],
    busySelectors = [],
    sendSelectors = [],
    busyMessage,
  }) => {
    if (!hostname) {
      throw new Error("createSelectorAdapter requires a hostname");
    }

    return {
      matches: () => location.hostname.includes(hostname),

      getChatInput: () => findVisibleBySelectors(inputSelectors),

      getBusyReason: () =>
        hasVisibleMatch(busySelectors)
          ? `${busyMessage || hostname} is still processing input`
          : "",

      getSendButton: () => findEnabledBySelectors(sendSelectors),

      collapseSidebar: () => false,
    };
  };

  window.__RUNCTX__.AdapterHelpers = {
    isVisible,
    isEnabled,
    findVisibleBySelectors,
    findEnabledBySelectors,
    hasVisibleMatch,
    createSelectorAdapter,
  };
})();
