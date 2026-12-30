import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

const claudeSource = readFileSync("runctx-extension/adapters/claude.js", "utf8");

function loadClaudeAdapter({
  pathname = "/chat/11111111-2222-3333-4444-555555555555",
  cookie = "",
  fetchImpl = null,
  querySelector = () => null,
  querySelectorAll = () => [],
} = {}) {
  const window = {
    __RUNCTX__: {},
    getComputedStyle: () => ({ visibility: "visible", display: "block", overflowY: "auto" }),
  };
  const document = {
    cookie,
    body: {},
    querySelector,
    querySelectorAll,
  };
  const location = { hostname: "claude.ai", pathname };

  new Function("window", "document", "location", "fetch", claudeSource)(
    window,
    document,
    location,
    fetchImpl
  );

  return window.__RUNCTX__.AppAdapters.claude;
}

describe("claude adapter full transcript", () => {
  it("fetches active branch from Claude API using lastActiveOrg cookie", async () => {
    const fetchMock = vi.fn(async (url) => {
      expect(url).toContain("/api/organizations/org-123/chat_conversations/conv-abc");
      return {
        ok: true,
        json: async () => ({
          current_leaf_message_uuid: "m3",
          chat_messages: [
            {
              uuid: "m1",
              parent_message_uuid: null,
              sender: "human",
              content: [{ type: "text", text: "Hello Claude" }],
            },
            {
              uuid: "m2-abandoned",
              parent_message_uuid: "m1",
              sender: "assistant",
              content: [{ type: "text", text: "Old retry" }],
            },
            {
              uuid: "m2",
              parent_message_uuid: "m1",
              sender: "assistant",
              content: [
                { type: "thinking", thinking: "secret" },
                { type: "text", text: "Hi there!" },
              ],
            },
            {
              uuid: "m3",
              parent_message_uuid: "m2",
              sender: "human",
              text: "Follow up",
            },
          ],
        }),
      };
    });

    const adapter = loadClaudeAdapter({
      pathname: "/chat/conv-abc",
      cookie: "foo=bar; lastActiveOrg=org-123",
      fetchImpl: fetchMock,
    });

    const nodes = await adapter.getFullTranscriptNodes();
    expect(nodes).toEqual([
      { role: "user", text: "Hello Claude" },
      { role: "assistant", text: "Hi there!" },
      { role: "user", text: "Follow up" },
    ]);
  });

  it("falls back to /api/organizations when cookie is absent", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === "/api/organizations") {
        return { ok: true, json: async () => [{ uuid: "org-from-api" }] };
      }
      expect(url).toContain("/api/organizations/org-from-api/chat_conversations/conv-xyz");
      return {
        ok: true,
        json: async () => ({
          chat_messages: [
            { index: 1, sender: "assistant", content: [{ type: "text", text: "Second" }] },
            { index: 0, sender: "human", content: [{ type: "text", text: "First" }] },
          ],
        }),
      };
    });

    const adapter = loadClaudeAdapter({
      pathname: "/chat/conv-xyz",
      cookie: "",
      fetchImpl: fetchMock,
    });

    const nodes = await adapter.getFullTranscriptNodes();
    expect(nodes).toEqual([
      { role: "user", text: "First" },
      { role: "assistant", text: "Second" },
    ]);
  });

  it("returns null on API failure so content.js can fall back to DOM nodes", async () => {
    const adapter = loadClaudeAdapter({
      pathname: "/chat/conv-fail",
      cookie: "lastActiveOrg=org-123",
      fetchImpl: vi.fn(async () => ({ ok: false, status: 403 })),
    });

    const nodes = await adapter.getFullTranscriptNodes();
    expect(nodes).toBeNull();
  });
});
