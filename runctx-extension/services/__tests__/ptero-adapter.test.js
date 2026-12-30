import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

const source = readFileSync("runctx-extension/adapters/ptero.js", "utf8");

const PAYLOAD = '{\n  "id": 5,\n  "action": "run_step",\n  "tasks": ["ls"]\n}';
// The closing fence has prose glued to it, then the model repeats the block.
const REPLY = `Em sẽ tìm.\n\`\`\`json\n${PAYLOAD}\n\`\`\`Em sẽ tìm lại.\n\`\`\`json\n${PAYLOAD}\n\`\`\``;

function makeDocument({ prose, hasCard }) {
  const body = {
    cloneNode: () => ({ textContent: prose, querySelectorAll: () => [] }),
  };
  const reply = {
    querySelector: (selector) => {
      if (selector === ".chat-artifact-card") return hasCard ? {} : null;
      return body;
    },
  };
  return { querySelectorAll: () => [reply] };
}

function makeIndexedDB(chats, names = ["mlp_ai_chat_db"]) {
  const succeed = (result) => {
    const request = { result };
    queueMicrotask(() => request.onsuccess());
    return request;
  };
  const db = {
    transaction: () => ({ objectStore: () => ({ getAll: () => succeed(chats) }) }),
    close() {},
  };
  return {
    databases: async () => names.map((name) => ({ name })),
    open: vi.fn(() => succeed(db)),
  };
}

function loadAdapter(document, indexedDB) {
  const window = { __RUNCTX__: {} };
  new Function("window", "document", "indexedDB", source)(window, document, indexedDB);
  return window.__RUNCTX__.AppAdapters.ptero;
}

const chat = (text, updated_at = 1, role = "assistant") => ({
  updated_at,
  messages: [{ role, text }],
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function readBlocks(adapter) {
  adapter.getCodeBlocks();
  await settle();
  return adapter.getCodeBlocks();
}

describe("Ptero adapter getCodeBlocks", () => {
  it("reads fenced blocks from the stored reply behind a file card", async () => {
    const adapter = loadAdapter(
      makeDocument({ prose: "Em sẽ tìm.", hasCard: true }),
      makeIndexedDB([chat("Chat khác.\n```json\n{}\n```", 2), chat(REPLY)])
    );
    expect(await readBlocks(adapter)).toEqual([PAYLOAD, PAYLOAD]);
  });

  it("does not touch storage when the latest reply has no file card", async () => {
    const indexedDB = makeIndexedDB([chat(REPLY)]);
    const adapter = loadAdapter(makeDocument({ prose: "Em sẽ tìm.", hasCard: false }), indexedDB);
    expect(await readBlocks(adapter)).toEqual([]);
    expect(indexedDB.open).not.toHaveBeenCalled();
  });

  it("ignores replies that do not match the page", async () => {
    const adapter = loadAdapter(
      makeDocument({ prose: "Câu khác hẳn.", hasCard: true }),
      makeIndexedDB([chat(REPLY), chat(REPLY, 2, "user")])
    );
    expect(await readBlocks(adapter)).toEqual([]);
  });

  it("does not create the database when it is missing", async () => {
    const indexedDB = makeIndexedDB([], []);
    const adapter = loadAdapter(makeDocument({ prose: "Em sẽ tìm.", hasCard: true }), indexedDB);
    expect(await readBlocks(adapter)).toEqual([]);
    expect(indexedDB.open).not.toHaveBeenCalled();
  });
});
