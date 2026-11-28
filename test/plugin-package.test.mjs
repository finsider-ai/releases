// Validate the actual published package, without calling the gateway or any provider.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const plugin = path.join(root, "plugins/finsider");
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const manifests = ["plugin.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".cursor-plugin/plugin.json"]
  .map((file) => [file, json(path.join(plugin, file))]);

function localEntry(base, relative, directory = false) {
  assert.equal(typeof relative, "string", "local entry must name a path");
  assert.equal(path.isAbsolute(relative), false, relative);
  const resolved = realpathSync(path.resolve(base, relative));
  assert.ok(resolved.startsWith(realpathSync(base) + path.sep), `${relative} must remain inside its package`);
  const stat = statSync(resolved);
  assert.equal(directory ? stat.isDirectory() : stat.isFile(), true, relative);
  if (!directory) assert.ok(stat.size > 0, `${relative} must not be empty`);
  return resolved;
}

test("every host manifest publishes the same plugin identity and version", () => {
  const portable = manifests[0][1];
  assert.equal(portable.name, "finsider");
  assert.match(portable.version, /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/);
  for (const [file, manifest] of manifests) {
    assert.equal(manifest.name, portable.name, file);
    assert.equal(manifest.version, portable.version, file);
    assert.equal(manifest.license, "MIT", file);
    assert.equal(manifest.repository, "https://github.com/finsider-ai/releases", file);
    localEntry(plugin, manifest.skills, true);
    if (manifest.commands) localEntry(plugin, manifest.commands, true);
  }
});

test("marketplaces resolve the checked-in package and their declared assets", () => {
  for (const file of [".agents/plugins/marketplace.json", ".claude-plugin/marketplace.json", ".cursor-plugin/marketplace.json"]) {
    const marketplace = json(path.join(root, file));
    assert.ok(marketplace.plugins.length > 0, file);
    for (const item of marketplace.plugins) {
      const source = typeof item.source === "string" ? item.source : item.source?.path;
      if (typeof item.source === "object") assert.equal(item.source.source, "local", file);
      const packagePath = localEntry(root, source, true);
      assert.equal(json(path.join(packagePath, "plugin.json")).name, item.name, file);
      if (item.logo) localEntry(root, item.logo);
    }
  }
});

test("each host connects through hosted production MCP without a local command", () => {
  for (const [file, manifest] of manifests) {
    const config = json(localEntry(plugin, manifest.mcpServers));
    assert.deepEqual(Object.keys(config.mcpServers), ["finsider"], file);
    const server = config.mcpServers.finsider;
    assert.ok(["http", "streamable-http"].includes(server.type), file);
    assert.equal(server.url, "https://agents.finsider.ai/mcp", file);
    assert.equal(server.command, undefined, "hosted install must not require a local CLI");
    assert.equal(server.env, undefined, "hosted install must not package credentials");
  }
});

test("declared branding, skills, command and license ship as nonempty package files", () => {
  for (const [, manifest] of manifests) {
    const branding = manifest.interface ?? {};
    for (const entry of [manifest.icon, manifest.logo, branding.logo, branding.logoDark, branding.composerIcon, ...(branding.screenshots ?? [])].filter(Boolean)) {
      localEntry(plugin, entry);
    }
  }
  for (const skill of ["actions", "diligence"]) {
    const text = readFileSync(localEntry(plugin, `skills/${skill}/SKILL.md`), "utf8");
    assert.match(text, /^---\r?\n/);
    assert.match(text, /^name:\s*\S+/m);
    assert.match(text, /^description:\s*\S+/m);
  }
  localEntry(plugin, "commands/work.md");
  localEntry(plugin, "skills/diligence/references/tools.md");
  localEntry(plugin, "LICENSE");
  localEntry(root, "docs/plugin-setup.md");
});
