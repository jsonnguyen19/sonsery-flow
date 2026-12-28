// ============================================================
// ROLES POPUP — team member rendering
// ============================================================
// Regression: renderTeamMembers must rebuild when the active tab changes,
// even when two tabs share the same team (same member list).

import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

const rolesCode = readFileSync(new URL("../roles.js", import.meta.url), "utf8");
const registryCode = readFileSync(
  new URL("../../services/role-registry.js", import.meta.url),
  "utf8"
);

function makeButton() {
  const classes = new Set();
  const button = {
    className: "",
    textContent: "",
    title: "",
    disabled: false,
    dataset: {},
    style: { setProperty() {} },
    classList: {
      add: (c) => classes.add(c),
      contains: (c) => classes.has(c),
    },
    addEventListener() {},
  };
  return button;
}

function makeContainer() {
  return {
    dataset: {},
    children: [],
    replaceChildren(...nodes) {
      this.children = nodes;
    },
  };
}

let container;
let renderTeamMembers;

beforeAll(() => {
  globalThis.window = globalThis;
  globalThis.window.__RUNCTX_POPUP__ = globalThis.window.__RUNCTX_POPUP__ || {};
  globalThis.document = {
    createElement: () => makeButton(),
    getElementById: (id) => (id === "teamMembers" ? container : null),
  };
  globalThis.chrome = { runtime: { sendMessage() {} } };
  new Function(registryCode)();
  new Function(rolesCode)();
  renderTeamMembers = globalThis.window.__RUNCTX_POPUP__.renderTeamMembers;
});

const teams = [
  {
    teamId: 1,
    members: [
      { tabId: 1, role: "dev", seat: 1, title: "A" },
      { tabId: 2, role: "reviewer", seat: 1, title: "B" },
    ],
  },
];
const entry = { role: "dev", teamId: 1, seat: 1 };

function currentTabIds() {
  return container.children.filter((b) => b.classList.contains("current")).map((b) => b.title);
}

describe("renderTeamMembers", () => {
  it("moves the 'current' marker when the active tab changes", async () => {
    container = makeContainer();
    await renderTeamMembers(teams, entry, 1);
    expect(currentTabIds()).toEqual(["A"]);
    await renderTeamMembers(teams, entry, 2);
    expect(currentTabIds()).toEqual(["B"]);
    expect(container.children.find((b) => b.title === "B").disabled).toBe(true);
    expect(container.children.find((b) => b.title === "A").disabled).toBe(false);
  });
});
