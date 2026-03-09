import * as vscode from "vscode";

import { DiagramSelection } from "../contracts";

export async function explainSelection(
  request: vscode.ChatRequest,
  context: vscode.ChatContext,
  selection: DiagramSelection,
  token: vscode.CancellationToken
): Promise<string> {
  const messages = buildMessages(request, context, selection);

  try {
    const modelResponse = await request.model.sendRequest(messages, {}, token);
    let text = "";

    for await (const chunk of modelResponse.text) {
      text += chunk;
    }

    return text.trim() || buildFallbackExplanation(selection);
  } catch {
    return buildFallbackExplanation(selection);
  }
}

function buildMessages(
  request: vscode.ChatRequest,
  context: vscode.ChatContext,
  selection: DiagramSelection
): vscode.LanguageModelChatMessage[] {
  const history = context.history.slice(-4).flatMap((turn) => {
    if (turn instanceof vscode.ChatRequestTurn) {
      return [vscode.LanguageModelChatMessage.User(turn.prompt)];
    }

    const text = turn.response
      .map((part) => {
        if (part instanceof vscode.ChatResponseMarkdownPart) {
          return part.value.value;
        }

        return "";
      })
      .join("\n")
      .slice(0, 800);

    return text ? [vscode.LanguageModelChatMessage.Assistant(text)] : [];
  });

  const instructions = [
    "You explain repository architecture and data flow for debugging.",
    "Use only the provided grounded graph and evidence.",
    "Do not invent files, components, or edges that are not present.",
    "Respond in 4 to 7 sentences.",
    "End with one sentence that highlights the most likely debugging boundary or next inspection point."
  ].join(" ");

  const groundedInput = JSON.stringify(
    {
      intent: selection.intent,
      query: selection.query,
      matchedTerms: selection.matchedTerms,
      nodes: selection.nodes,
      edges: selection.edges,
      reasoning: selection.reasoning
    },
    null,
    2
  );

  return [
    vscode.LanguageModelChatMessage.User(instructions),
    ...history,
    vscode.LanguageModelChatMessage.User(
      `User question: ${request.prompt}\n\nGrounded graph:\n${groundedInput}`
    )
  ];
}

function buildFallbackExplanation(selection: DiagramSelection): string {
  if (selection.nodes.length === 0) {
    return "I could not ground the request in any relevant TS or JS files in the current workspace scope, so the next step is to narrow the prompt to a file, feature, or symbol.";
  }

  const primaryNodes = selection.nodes
    .slice(0, 3)
    .map((node) => node.displayLabel)
    .join(", ");
  const primaryEdges = selection.edges
    .slice(0, 2)
    .map(
      (edge) =>
        `${edge.label} from ${edge.sourceId.replace(/^module:/, "")} to ${edge.targetId.replace(/^module:/, "")}`
    )
    .join("; ");

  return `The grounded view centers on ${primaryNodes}. The key interactions I found are ${primaryEdges || "the strongest module-level dependencies in the current scope"}. This view is intended to explain ${selection.intent === "architecture" ? "how the repo is organized" : "how data or control appears to move through the repo"}. The most likely debugging boundary is where the highest-confidence edge hands work to the next module, because that is where assumptions and payload shape tend to diverge.`;
}
