import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAYLOAD = '{\n  "id": 1,\n  "action": "run_step",\n  "tasks": ["echo ```"]\n}';

let detector;

beforeAll(() => {
  globalThis.window = globalThis.window || globalThis;
  window.__RUNCTX__ = window.__RUNCTX__ || {};
  for (const file of [
    "utils/hash.js",
    "services/payload-schema.js",
    "services/payload-detector.js",
  ]) {
    new Function(readFileSync(join(root, file), "utf8"))();
  }
  detector = window.__RUNCTX__.PayloadDetector;
});

function detect(text) {
  const node = { tagName: "CODE", innerText: text, textContent: text, closest: () => null };
  globalThis.document = {
    querySelectorAll: (selector) => (selector === "pre code, pre" ? [node] : []),
  };
  return detector.getLastPayloadBlock();
}

describe("payload with a leaked closing fence", () => {
  it("drops the prose after the fence", () => {
    expect(detect(`${PAYLOAD}\n\`\`\`Next I will read the diff.`)).toBe(PAYLOAD);
  });

  it("keeps backticks that belong to a JSON string", () => {
    expect(detect(PAYLOAD)).toBe(PAYLOAD);
  });

  it("ignores a block that is still invalid before the fence", () => {
    expect(detect('{"id": 2, "action": "run_step",\n```text')).toBeNull();
  });
});
