import assert from "node:assert/strict";
import test from "node:test";

import { classifyIntent, extractQueryTerms } from "../chat/intent";

test("classifyIntent prefers explicit commands", () => {
  assert.strictEqual(classifyIntent("show me the repo", "dataflow"), "dataflow");
  assert.strictEqual(classifyIntent("show me the repo", "architecture"), "architecture");
});

test("classifyIntent detects data flow language", () => {
  assert.strictEqual(
    classifyIntent("Where does checkoutTotal come from and how is it passed?"),
    "dataflow"
  );
});

test("extractQueryTerms keeps meaningful identifiers", () => {
  assert.deepStrictEqual(
    extractQueryTerms("Explain the authService checkout flow for token refresh"),
    ["auth", "service", "checkout", "flow", "token", "refresh"]
  );
});
