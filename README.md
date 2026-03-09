# Visual Vibing

This repository contains a Visual Studio Code chat extension that explains repo architecture and
data flow with grounded Mermaid diagrams. It analyzes the local TS/JS workspace, selects the most
relevant modules and boundaries for your prompt, and uses the chat-selected model to explain that
grounded graph. After each successful response, it also opens or refreshes an interactive graph
panel beside the chat view. The extension also writes a persistent log file for the main actions it
performs.

## Prerequisites

- Node.js 20 or newer
- Visual Studio Code 1.109 or newer
- A chat-capable VS Code setup. GitHub Copilot Chat is the intended path for the current build.

## Install and build

1. Open this folder in Visual Studio Code.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Build the extension once:

   ```bash
   npm run compile
   ```

4. Optional: keep TypeScript compiling in watch mode while you work:

   ```bash
   npm run watch
   ```

## Run the extension locally in VS Code

1. Open this repository in Visual Studio Code.
2. Press `F5`, or open the Run and Debug view and select `Run Extension`.
3. A new Extension Development Host window will open.
4. In that new window, open Chat.
5. Ask `@visualvibing /architecture explain this repo`.
6. Ask `@visualvibing /dataflow where does a value come from`.
7. Confirm that the chat response contains the explanation text only.
8. Confirm that a `Visual Vibing Graph` panel opens beside the editor.
9. Confirm that the graph is arranged top-to-bottom with directional arrows.
10. Run `Visual Vibing: Open Log File` from the command palette to inspect the persistent log.

## Useful scripts

- `npm run compile`: compile the TypeScript source into `out/`
- `npm run watch`: rebuild on file changes
- `npm run lint`: run ESLint on the extension source
- `npm test`: run a fast local smoke test over the compiled extension output
- `npm run test:extension`: run the optional VS Code extension-host test harness

## Project layout

- `src/extension.ts`: extension activation and participant registration
- `src/chat/`: chat intent classification and request orchestration
- `src/analysis/`: TS/JS workspace analysis and graph selection
- `src/render/`: Mermaid and legend rendering
- `src/view/`: graph panel payload generation, layout, and webview management
- `src/llm/`: grounded explanation generation using the selected chat model
- `src/logging/`: persistent file-backed extension logging
- `media/`: client-side graph panel assets
- `src/test/`: local smoke and unit tests for the diagram pipeline
- `.vscode/launch.json`: `F5` configuration for the Extension Development Host
- `.vscode/tasks.json`: background TypeScript watch task used by the launch config

## Example prompts

- `@visualvibing /architecture explain the authentication architecture`
- `@visualvibing /dataflow where does checkoutTotal come from`
- `@visualvibing /dataflow show how request data moves through the API layer`
- `@visualvibing explain which boundary is most likely causing this bug`

After each response, the graph panel should open or refresh automatically. If you close it, run
`Visual Vibing: Reopen Last Graph` from the command palette.

The graph window now:

- lays out nodes in top-to-bottom topological order
- shows directional arrows between nodes
- uses the most meaningful function or entity names it can infer for the node labels
- hides the `Why This Scope` section

The chat transcript now shows only the explanation text, not Mermaid or structural graph sections.

## Logging

- The extension writes a persistent log file under the extension host's global storage folder.
- Open it with `Visual Vibing: Open Log File`.
- The log records activation, chat requests, analysis/selection/explanation milestones, panel events,
  evidence navigation, and failures.

## Configuration

Settings exposed by the extension:

- `visualVibing.analysis.maxFiles`
- `visualVibing.analysis.excludeGlobs`
- `visualVibing.diagram.maxNodes`
- `visualVibing.debug.showEvidence`

## Current scope and limitations

- The current analysis engine is optimized for `ts`, `tsx`, `js`, and `jsx`.
- The graph is deterministic and evidence-backed, but still heuristic.
- The extension owns its own chat participant. It does not intercept the built-in Copilot agent.
- The first version emphasizes architecture and data flow.
- The graph panel is a VS Code webview, not a separate desktop window.
- The log file is append-only for the current extension host environment and is intended for debugging.

## Customize the extension

- Improve the path-to-module grouping heuristics in `src/analysis/tsGraphBuilder.ts`
- Extend edge detectors for your framework or runtime conventions
- Change the followup prompts in `src/chat/participant.ts`
- Add sequence-diagram support as a follow-up to the current architecture and data-flow views

## Packaging later

This starter is set up for local development first. When you are ready to package or publish the
extension, install `@vscode/vsce` or `vsce` and create a `.vsix` package from this repo.
