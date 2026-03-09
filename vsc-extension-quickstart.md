# VS Code Extension Quickstart

## What this starter includes

- A TypeScript chat participant registered as `@visualvibing`
- Slash commands: `/architecture` and `/dataflow`
- Deterministic TS/JS repo analysis that feeds Mermaid diagrams
- Grounded explanations using the selected VS Code chat model
- An auto-opening interactive graph panel with hover and click inspection
- A persistent log file plus a command to open it in VS Code
- TypeScript compile and watch scripts
- ESLint setup
- A fast local smoke test plus an optional extension-host test harness
- VS Code launch and task configuration

## Typical workflow

1. Run `npm install`
2. Press `F5` in VS Code
3. Open Chat in the Extension Development Host
4. Ask `@visualvibing /architecture explain this repo`
5. Inspect the `Visual Vibing Graph` panel that opens beside chat
6. The chat reply should be explanation text only, while the panel shows the top-down graph
7. Run `Visual Vibing: Open Log File` if you want to inspect the extension activity log
8. Edit the analysis and rendering pipeline as the extension grows
