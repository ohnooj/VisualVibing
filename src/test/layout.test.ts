import assert from "node:assert/strict";
import test from "node:test";

import { DiagramSelection } from "../contracts";
import { buildVisualizationPayload } from "../view/layout";

test("buildVisualizationPayload positions nodes and preserves edges", () => {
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
      },
      {
        id: "http:http-boundary",
        label: "HTTP Boundary",
        displayLabel: "HTTP Boundary",
        kind: "http",
        responsibility: "Network requests."
      }
    ],
    edges: [
      {
        id: "edge-1",
        sourceId: "module:api",
        targetId: "module:service",
        kind: "calls",
        label: "login",
        payload: "req.body",
        evidence: [],
        confidence: "high"
      },
      {
        id: "edge-2",
        sourceId: "module:service",
        targetId: "http:http-boundary",
        kind: "http",
        label: "fetch",
        evidence: [],
        confidence: "medium"
      }
    ],
    matchedTerms: ["auth"],
    reasoning: ["Matched auth modules."],
    truncated: false
  };

  const payload = buildVisualizationPayload(selection, "Auth flows from api into service and then to HTTP.");

  assert.strictEqual(payload.intent, "architecture");
  assert.strictEqual(payload.nodes.length, 3);
  assert.strictEqual(payload.edges.length, 2);
  assert.ok(payload.width >= 900);
  assert.ok(payload.height >= 540);
  assert.ok(payload.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)));
  assert.ok(payload.nodes.every((node) => node.width > 0 && node.height > 0));
  assert.ok(payload.edges.every((edge) => edge.routePoints.length >= 4));
  assert.ok(
    payload.nodes.find((node) => node.id === "module:api")!.y <
      payload.nodes.find((node) => node.id === "module:service")!.y
  );
  assert.ok(
    payload.nodes.find((node) => node.id === "module:service")!.y <
      payload.nodes.find((node) => node.id === "http:http-boundary")!.y
  );
});

test("buildVisualizationPayload adds intermediate route points for long edges", () => {
  const selection: DiagramSelection = {
    intent: "dataflow",
    query: "show the long flow",
    nodes: [
      {
        id: "source",
        label: "source",
        displayLabel: "loadRequest",
        kind: "module",
        responsibility: "Source."
      },
      {
        id: "mid-a",
        label: "mid-a",
        displayLabel: "parseInput",
        kind: "module",
        responsibility: "Parser."
      },
      {
        id: "mid-b",
        label: "mid-b",
        displayLabel: "buildPayload",
        kind: "module",
        responsibility: "Builder."
      },
      {
        id: "sink",
        label: "sink",
        displayLabel: "sendResponse",
        kind: "http",
        responsibility: "Sink."
      }
    ],
    edges: [
      {
        id: "edge-a",
        sourceId: "source",
        targetId: "mid-a",
        kind: "calls",
        label: "parse",
        evidence: [],
        confidence: "high"
      },
      {
        id: "edge-b",
        sourceId: "mid-a",
        targetId: "mid-b",
        kind: "calls",
        label: "build",
        evidence: [],
        confidence: "high"
      },
      {
        id: "edge-c",
        sourceId: "mid-b",
        targetId: "sink",
        kind: "http",
        label: "respond",
        evidence: [],
        confidence: "high"
      },
      {
        id: "edge-long",
        sourceId: "source",
        targetId: "sink",
        kind: "dataflow",
        label: "payload",
        payload: "request payload",
        evidence: [],
        confidence: "medium"
      }
    ],
    matchedTerms: ["flow"],
    reasoning: ["Matched flow."],
    truncated: false
  };

  const payload = buildVisualizationPayload(selection, "The payload flows top to bottom.");
  const longEdge = payload.edges.find((edge) => edge.id === "edge-long");

  assert.ok(longEdge);
  assert.equal(longEdge!.isLongEdge, true);
  assert.ok(longEdge!.routePoints.length > 4);
  assert.ok(
    longEdge!.routePoints.some((point, index) => index > 0 && point.y > longEdge!.routePoints[index - 1].y)
  );
});

test("buildVisualizationPayload reorders siblings by connectivity instead of alphabetical order alone", () => {
  const selection: DiagramSelection = {
    intent: "architecture",
    query: "show crossing reduction",
    nodes: [
      {
        id: "entry-left",
        label: "entry-left",
        displayLabel: "alphaEntry",
        kind: "module",
        responsibility: "Entry."
      },
      {
        id: "entry-right",
        label: "entry-right",
        displayLabel: "zetaEntry",
        kind: "module",
        responsibility: "Entry."
      },
      {
        id: "middle-a",
        label: "middle-a",
        displayLabel: "alphaWorker",
        kind: "module",
        responsibility: "Worker."
      },
      {
        id: "middle-z",
        label: "middle-z",
        displayLabel: "zetaWorker",
        kind: "module",
        responsibility: "Worker."
      },
      {
        id: "sink-left",
        label: "sink-left",
        displayLabel: "aardvarkSink",
        kind: "http",
        responsibility: "Sink."
      },
      {
        id: "sink-right",
        label: "sink-right",
        displayLabel: "zebraSink",
        kind: "http",
        responsibility: "Sink."
      }
    ],
    edges: [
      {
        id: "cross-1",
        sourceId: "entry-left",
        targetId: "middle-z",
        kind: "calls",
        label: "fanout",
        evidence: [],
        confidence: "high"
      },
      {
        id: "cross-2",
        sourceId: "entry-right",
        targetId: "middle-a",
        kind: "calls",
        label: "fanout",
        evidence: [],
        confidence: "high"
      },
      {
        id: "cross-3",
        sourceId: "middle-a",
        targetId: "sink-left",
        kind: "http",
        label: "left",
        evidence: [],
        confidence: "high"
      },
      {
        id: "cross-4",
        sourceId: "middle-z",
        targetId: "sink-right",
        kind: "http",
        label: "right",
        evidence: [],
        confidence: "high"
      }
    ],
    matchedTerms: ["crossing"],
    reasoning: ["Matched crossing."],
    truncated: false
  };

  const payload = buildVisualizationPayload(selection, "The workers are reordered to reduce crossings.");
  const middleA = payload.nodes.find((node) => node.id === "middle-a");
  const middleZ = payload.nodes.find((node) => node.id === "middle-z");

  assert.ok(middleA);
  assert.ok(middleZ);
  assert.equal(middleA!.rank, middleZ!.rank);
  assert.ok(middleA!.x > middleZ!.x);
});
