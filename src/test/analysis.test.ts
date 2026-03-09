import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import test from "node:test";

import { collectFilesFromRoots } from "../analysis/fileCollector";
import { buildWorkspaceGraph } from "../analysis/tsGraphBuilder";

test("buildWorkspaceGraph captures import and call edges", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "visual-vibing-"));
  const srcRoot = path.join(tempRoot, "src");
  await fs.mkdir(path.join(srcRoot, "api"), { recursive: true });
  await fs.mkdir(path.join(srcRoot, "services"), { recursive: true });

  await fs.writeFile(
    path.join(srcRoot, "api", "auth.ts"),
    [
      'import { login } from "../services/authService";',
      "",
      "export async function handleAuth(req) {",
      "  return login(req.body);",
      "}"
    ].join("\n")
  );
  await fs.writeFile(
    path.join(srcRoot, "services", "authService.ts"),
    [
      "export async function login(payload) {",
      '  return fetch("/session", { method: "POST", body: JSON.stringify(payload) });',
      "}"
    ].join("\n")
  );

  const collected = await collectFilesFromRoots([tempRoot], {
    maxFiles: 20,
    excludeGlobs: [],
    preferredPaths: [],
    queryTerms: ["auth"]
  });
  const graph = buildWorkspaceGraph(collected.files);

  assert.ok(graph.nodes.some((node) => node.label === "api"));
  assert.ok(graph.nodes.some((node) => node.label === "services"));
  assert.ok(graph.nodes.some((node) => node.displayLabel === "handleAuth"));
  assert.ok(graph.nodes.some((node) => node.displayLabel === "login"));
  assert.ok(graph.edges.some((edge) => edge.kind === "imports"));
  assert.ok(graph.edges.some((edge) => edge.kind === "http"));
});
