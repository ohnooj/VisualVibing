import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("package manifest points at the compiled extension entrypoint", () => {
  const repoRoot = path.resolve(__dirname, "../..");
  const packageJsonPath = path.join(repoRoot, "package.json");
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as {
    main: string;
    activationEvents: string[];
    contributes: {
      chatParticipants: Array<{ id: string; commands: Array<{ name: string }> }>;
      commands: Array<{ command: string }>;
    };
  };

  assert.strictEqual(packageJson.main, "./out/extension.js");
  assert.ok(
    packageJson.activationEvents.includes("onChatParticipant:local-dev.visual-vibing.visualVibing")
  );
  assert.ok(
    packageJson.contributes.chatParticipants.some(
      (participant) =>
        participant.id === "local-dev.visual-vibing.visualVibing" &&
        participant.commands.some((command) => command.name === "architecture")
    )
  );
  assert.ok(
    packageJson.contributes.commands.some(
      (command) => command.command === "visualVibing.reopenLastGraph"
    )
  );
  assert.ok(
    packageJson.contributes.commands.some(
      (command) => command.command === "visualVibing.openLogFile"
    )
  );
  assert.ok(fs.existsSync(path.join(repoRoot, "out", "extension.js")));
  assert.ok(fs.existsSync(path.join(repoRoot, "media", "graphPanel.js")));
  assert.ok(fs.existsSync(path.join(repoRoot, "src", "logging", "logger.ts")));
});
