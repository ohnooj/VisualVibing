import assert from "node:assert/strict";
import test from "node:test";

import { DiagramSelection } from "../contracts";
import { renderMermaid } from "../render/mermaid";

test("renderMermaid emits a flowchart with nodes and labeled edges", () => {
  const selection: DiagramSelection = {
    intent: "architecture",
    query: "show auth architecture",
    nodes: [
      {
        id: "module:api",
        label: "api",
        displayLabel: "handleAuth",
        kind: "module",
        responsibility: "Entry points."
      },
      {
        id: "module:service",
        label: "service",
        displayLabel: "login",
        kind: "module",
        responsibility: "Business logic."
      }
    ],
    edges: [
      {
        id: "edge-1",
        sourceId: "module:api",
        targetId: "module:service",
        kind: "imports",
        label: "authService",
        evidence: [],
        confidence: "high"
      }
    ],
    matchedTerms: ["auth"],
    reasoning: ["Matched auth modules."],
    truncated: false
  };

  const diagram = renderMermaid(selection);
  assert.match(diagram, /flowchart TD/);
  assert.match(diagram, /module_api/);
  assert.match(diagram, /handleAuth/);
  assert.match(diagram, /imports: authService/);
});
