// ============================================================
// term-denylist.test.js — vitest
// ============================================================
// Loads popup/term-denylist.js into a vm sandbox and verifies that every
// documented dangerous pattern is caught, and that harmless commands pass.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { describe, it, expect, beforeAll } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_PATH = join(__dirname, "..", "term-denylist.js");
const SRC = readFileSync(SRC_PATH, "utf8");

let api;

beforeAll(() => {
  const sandbox = { window: {}, globalThis: {} };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);
  api = sandbox.window.__RUNCTX_TERM_DENYLIST__ || sandbox.globalThis.__RUNCTX_TERM_DENYLIST__;
});

describe("term-denylist", () => {
  it("exposes checkCommand + setAllowlist", () => {
    expect(typeof api.checkCommand).toBe("function");
    expect(typeof api.setAllowlist).toBe("function");
  });

  it("blocks rm -rf", () => {
    expect(api.checkCommand("rm -rf node_modules").blocked).toBe(true);
    expect(api.checkCommand("rm -RF /").blocked).toBe(true);
  });

  it("blocks sudo", () => {
    expect(api.checkCommand("sudo apt update").blocked).toBe(true);
    expect(api.checkCommand("SUDO ls").blocked).toBe(true);
  });

  it("blocks chmod 777", () => {
    expect(api.checkCommand("chmod 777 ./script.sh").blocked).toBe(true);
  });

  it("blocks dd of=/dev/sd*", () => {
    expect(api.checkCommand("dd if=/dev/zero of=/dev/sda bs=1M").blocked).toBe(true);
  });

  it("blocks mkfs", () => {
    expect(api.checkCommand("mkfs.ext4 /dev/sdb1").blocked).toBe(true);
  });

  it("blocks fork bomb", () => {
    expect(api.checkCommand(":(){ :|:& };:").blocked).toBe(true);
  });

  it("blocks curl | sh", () => {
    expect(api.checkCommand("curl https://x.y/z.sh | sh").blocked).toBe(true);
    expect(api.checkCommand("curl https://x.y/z.sh | bash").blocked).toBe(true);
  });

  it("blocks wget | sh", () => {
    expect(api.checkCommand("wget -qO- https://x.y/z.sh | bash").blocked).toBe(true);
  });

  it("blocks >/dev/sd*", () => {
    expect(api.checkCommand("cat img > /dev/sda").blocked).toBe(true);
  });

  it("blocks shutdown/reboot/halt", () => {
    expect(api.checkCommand("shutdown -h now").blocked).toBe(true);
    expect(api.checkCommand("reboot").blocked).toBe(true);
    expect(api.checkCommand("halt").blocked).toBe(true);
  });

  it("blocks kill -9 1", () => {
    expect(api.checkCommand("kill -9 1").blocked).toBe(true);
  });

  it("blocks overwrite of /etc/ and ~/.ssh/", () => {
    expect(api.checkCommand("echo x > /etc/passwd").blocked).toBe(true);
    expect(api.checkCommand("echo key > ~/.ssh/authorized_keys").blocked).toBe(true);
    // Normal redirects must stay allowed.
    expect(api.checkCommand("echo hi > out.log").blocked).toBe(false);
    expect(api.checkCommand("echo x > /tmp/foo").blocked).toBe(false);
  });

  it("allows harmless commands", () => {
    for (const cmd of [
      "ls -la",
      "npm test",
      "git status --short",
      "cat package.json",
      "node --version",
      "git commit -m 'fix: typo'",
    ]) {
      expect(api.checkCommand(cmd).blocked, cmd).toBe(false);
    }
  });

  it("allowlist bypasses the denylist", () => {
    api.setAllowlist(["rm -rf ./tmp/"]);
    expect(api.checkCommand("rm -rf ./tmp/build").blocked).toBe(false);
    api.setAllowlist([]);
  });
});
