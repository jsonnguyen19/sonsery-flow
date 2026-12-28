import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const sharedSource = readFileSync("runctx-extension/adapters/shared.js", "utf8");

const fixtures = [
  {
    name: "duck",
    hostname: "duck.ai",
    inputSelectors: ['textarea[name="user-prompt"]', 'textarea[aria-label="Reply..."]'],
    busySelectors: ['button[aria-label="Stop"]', 'button[aria-label*="Stop"]'],
    sendSelectors: ['button[type="submit"][aria-label="Send"]', 'button[aria-label="Send"]'],
    busyMessage: "Duck.ai is still processing input",
  },
  {
    name: "arena",
    hostname: "arena.ai",
    inputSelectors: ['textarea[name="message"]', 'textarea[placeholder="Ask followup…"]'],
    busySelectors: ['button[aria-label="Stop"]', 'button[aria-label*="Stop"]'],
    sendSelectors: [
      'button[type="submit"][aria-label="Send message"]',
      'button[aria-label="Send message"]',
    ],
    busyMessage: "Arena.ai is still processing input",
  },
  {
    name: "huggingface",
    hostname: "huggingface.co",
    inputSelectors: ['textarea[placeholder="Ask anything"]', 'form textarea[role="combobox"]'],
    busySelectors: ['button[aria-label*="Stop"]', 'button[aria-label*="Cancel"]'],
    sendSelectors: ['button[aria-label="Send"]', 'button[aria-label*="Send"]'],
    busyMessage: "HuggingFace is still processing input",
  },
];

function makeElement({ visible = true, disabled = false, ariaDisabled = null, classes = [] } = {}) {
  return {
    disabled,
    visibility: visible ? "visible" : "hidden",
    display: visible ? "block" : "none",
    getAttribute(name) {
      return name === "aria-disabled" ? ariaDisabled : null;
    },
    getBoundingClientRect() {
      return { width: visible ? 100 : 0, height: visible ? 30 : 0 };
    },
    classList: {
      contains(name) {
        return classes.includes(name);
      },
    },
  };
}

function makeDocument(entries) {
  return {
    querySelectorAll(selector) {
      return entries.filter((entry) => entry.selector === selector).map((entry) => entry.el);
    },
  };
}

function loadAdapter(fixture, entries = []) {
  const window = {
    __RUNCTX__: {},
    getComputedStyle: (el) => ({
      visibility: el.visibility,
      display: el.display,
    }),
  };
  const document = makeDocument(entries);
  const location = { hostname: fixture.hostname, pathname: "/" };
  const adapterSource = readFileSync(`runctx-extension/adapters/${fixture.name}.js`, "utf8");

  new Function("window", "document", "location", `${sharedSource}\n${adapterSource}`)(
    window,
    document,
    location
  );

  return window.__RUNCTX__.AppAdapters[fixture.name];
}

for (const fixture of fixtures) {
  describe(`${fixture.name} shared adapter`, () => {
    it("matches its configured hostname", () => {
      const adapter = loadAdapter(fixture);
      expect(adapter.matches()).toBe(true);
    });

    it("finds the first visible composer in selector priority order", () => {
      const hiddenInput = makeElement({ visible: false });
      const preferredInput = makeElement();
      const fallbackInput = makeElement();
      const adapter = loadAdapter(fixture, [
        { selector: fixture.inputSelectors[0], el: hiddenInput },
        { selector: fixture.inputSelectors[1], el: preferredInput },
        { selector: "textarea", el: fallbackInput },
      ]);

      expect(adapter.getChatInput()).toBe(preferredInput);
    });

    it("reports busy only when a busy control is visible", () => {
      const hiddenStop = makeElement({ visible: false });
      const adapter = loadAdapter(fixture, [
        { selector: fixture.busySelectors[0], el: hiddenStop },
      ]);
      expect(adapter.getBusyReason()).toBe("");

      const visibleStop = makeElement();
      const busyAdapter = loadAdapter(fixture, [
        { selector: fixture.busySelectors[0], el: visibleStop },
      ]);
      expect(busyAdapter.getBusyReason()).toBe(fixture.busyMessage);
    });

    it("skips disabled send controls and uses the next selector", () => {
      const disabledButton = makeElement({ disabled: true });
      const enabledButton = makeElement();
      const fallbackButton = makeElement();
      const adapter = loadAdapter(fixture, [
        { selector: fixture.sendSelectors[0], el: disabledButton },
        { selector: fixture.sendSelectors[1], el: enabledButton },
        { selector: "button[type=submit]", el: fallbackButton },
      ]);

      expect(adapter.getSendButton()).toBe(enabledButton);
    });

    it("keeps sidebar collapse unsupported", () => {
      const adapter = loadAdapter(fixture);
      expect(adapter.collapseSidebar()).toBe(false);
    });
  });
}
