import { DiagramIntent } from "../contracts";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "at",
  "be",
  "but",
  "by",
  "does",
  "explain",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "show",
  "that",
  "the",
  "this",
  "to",
  "what",
  "where",
  "which",
  "why"
]);

const DATAFLOW_HINTS = [
  "data flow",
  "dataflow",
  "where does",
  "comes from",
  "come from",
  "propagate",
  "payload",
  "request",
  "response",
  "state",
  "value",
  "passed",
  "flow",
  "moves through"
];

const ARCHITECTURE_HINTS = [
  "architecture",
  "structure",
  "organize",
  "organization",
  "module",
  "modules",
  "layer",
  "layers",
  "component",
  "components",
  "boundary",
  "boundaries"
];

export function classifyIntent(prompt: string, command?: string): DiagramIntent {
  if (command === "architecture") {
    return "architecture";
  }

  if (command === "dataflow") {
    return "dataflow";
  }

  const normalized = prompt.toLowerCase();

  if (DATAFLOW_HINTS.some((hint) => normalized.includes(hint))) {
    return "dataflow";
  }

  if (ARCHITECTURE_HINTS.some((hint) => normalized.includes(hint))) {
    return "architecture";
  }

  return "architecture";
}

export function extractQueryTerms(prompt: string): string[] {
  const normalized = prompt
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^a-z0-9_/.-]+/g, " ");

  const rawTerms = normalized.split(/\s+/).filter(Boolean);
  const scoredTerms = new Set<string>();

  for (const term of rawTerms) {
    if (term.length < 2 || STOP_WORDS.has(term)) {
      continue;
    }

    if (term.includes("/")) {
      for (const part of term.split("/")) {
        if (part.length >= 2 && !STOP_WORDS.has(part)) {
          scoredTerms.add(part);
        }
      }
    }

    scoredTerms.add(term);
  }

  return [...scoredTerms];
}
