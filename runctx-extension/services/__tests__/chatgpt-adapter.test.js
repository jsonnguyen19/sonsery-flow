import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync("runctx-extension/adapters/chatgpt.js", "utf8");

// Minimal DOM: querySelector walks a flat list of {selector, el} matches.
// The adapter tries selectors in order, so we return the first matching
// entry whose selector is in the page.
function makeDocument(entries) {
  return {
    querySelector(selector) {
      const hit = entries.find((e) => e.selector === selector);
      return hit ? hit.el : null;
    },
    getElementById: () => null,
    head: { appendChild() {} },
    documentElement: { appendChild() {} },
    createElement: () => ({ id: "", textContent: "" }),
  };
}

function loadAdapter(entries) {
  const window = { __RUNCTX__: {}, location: { hostname: "chatgpt.com", pathname: "/" } };
  const document = makeDocument(entries);
  new Function("window", "document", source)(window, document);
  return window.__RUNCTX__.AppAdapters.chatgpt;
}

const enabled = () => ({
  disabled: false,
  getAttribute: () => null,
});

const disabled = () => ({
  disabled: true,
  getAttribute: () => "true",
});

describe("ChatGPT adapter getSendButton", () => {
  it("finds the new composer primary-action button", () => {
    const button = enabled();
    const adapter = loadAdapter([{ selector: "button[data-composer-primary-action]", el: button }]);
    expect(adapter.getSendButton()).toBe(button);
  });

  it("finds the Vietnamese 'Gửi' button", () => {
    const button = enabled();
    const adapter = loadAdapter([{ selector: 'button[aria-label="Gửi"]', el: button }]);
    expect(adapter.getSendButton()).toBe(button);
  });

  it("falls back to a submit button in the composer form", () => {
    const button = enabled();
    const adapter = loadAdapter([{ selector: 'form button[type="submit"]', el: button }]);
    expect(adapter.getSendButton()).toBe(button);
  });

  it("skips disabled buttons and returns null when none enabled", () => {
    const adapter = loadAdapter([
      { selector: "button[data-composer-primary-action]", el: disabled() },
      { selector: 'button[aria-label="Gửi"]', el: disabled() },
    ]);
    expect(adapter.getSendButton()).toBeNull();
  });
});
