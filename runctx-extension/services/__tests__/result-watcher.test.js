import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync("runctx-extension/services/result-watcher.js", "utf8");
const result = JSON.stringify({ success: true, data: [{ output: "a\nb" }], id: 1 });

// composerAfterDom: what the editor holds once DomTransport has reported false.
async function run(composerAfterDom) {
  const input = { textContent: "" };
  const paste = vi.fn(() => true);
  const window = {
    __RUNCTX__: {
      HttpBridgeTransport: {
        getResult: async () => ({ result, hash: "h" }),
        consumeResult: async () => true,
      },
      HashUtils: { cleanCodeBlock: (s) => s },
      Logger: { info() {}, warn() {}, error() {} },
      DomTransport: {
        inject: (message) => {
          input.textContent = composerAfterDom(message);
          return false;
        },
      },
      AdapterRegistry: {
        getChatInput: () => input,
        pasteTextToChat: paste,
        clickSendButtonWhenReady: async () => true,
      },
      shouldShowToasts: async () => false,
      playResultSound() {},
    },
  };
  const chrome = {
    storage: { local: { set: async () => {} } },
    runtime: { sendMessage() {} },
  };

  new Function("window", "chrome", source)(window, chrome);
  await window.__RUNCTX__.ResultWatcher.pasteResultIfNeeded({
    getState: () => ({ enabled: true, resultCount: 0 }),
  });
  return paste;
}

describe("ResultWatcher fallback paste", () => {
  it("does not paste again when the text already landed with newlines re-wrapped", async () => {
    const paste = await run((message) => message.replace(/\n/g, ""));
    expect(paste).not.toHaveBeenCalled();
  });

  it("still pastes when the editor rejected the DOM write", async () => {
    const paste = await run(() => "");
    expect(paste).toHaveBeenCalledTimes(1);
  });

  it("still pastes when only part of the message is there", async () => {
    const paste = await run((message) => message.slice(0, 40));
    expect(paste).toHaveBeenCalledTimes(1);
  });
});
