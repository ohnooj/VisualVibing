import * as fs from "node:fs/promises";
import * as path from "node:path";

import * as vscode from "vscode";

type LogLevel = "INFO" | "WARN" | "ERROR";

export class VisualVibingLogger {
  private readonly outputChannel = vscode.window.createOutputChannel("Visual Vibing");
  private readonly logFileUri: vscode.Uri;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly storageUri: vscode.Uri) {
    this.logFileUri = vscode.Uri.joinPath(storageUri, "logs", "visual-vibing.log");
  }

  dispose(): void {
    this.outputChannel.dispose();
  }

  info(event: string, details?: Record<string, unknown>): void {
    this.write("INFO", event, details);
  }

  warn(event: string, details?: Record<string, unknown>): void {
    this.write("WARN", event, details);
  }

  error(event: string, details?: Record<string, unknown>): void {
    this.write("ERROR", event, details);
  }

  getLogFileUri(): vscode.Uri {
    return this.logFileUri;
  }

  async openLogFile(): Promise<void> {
    await this.ensureLogDirectory();

    try {
      await fs.access(this.logFileUri.fsPath);
    } catch {
      await fs.writeFile(this.logFileUri.fsPath, "", "utf8");
    }

    const document = await vscode.workspace.openTextDocument(this.logFileUri);
    await vscode.window.showTextDocument(document, {
      preview: false
    });
  }

  private write(level: LogLevel, event: string, details?: Record<string, unknown>): void {
    const timestamp = new Date().toISOString();
    const serializedDetails = details ? ` ${JSON.stringify(details)}` : "";
    const line = `[${timestamp}] [${level}] ${event}${serializedDetails}`;

    this.outputChannel.appendLine(line);
    this.writeQueue = this.writeQueue.then(async () => {
      await this.ensureLogDirectory();
      await fs.appendFile(this.logFileUri.fsPath, `${line}\n`, "utf8");
    }).catch(() => {
      this.outputChannel.appendLine(
        `[${new Date().toISOString()}] [ERROR] logger.write_failed {"path":"${escapeForJson(
          this.logFileUri.fsPath
        )}"}`
      );
    });
  }

  private async ensureLogDirectory(): Promise<void> {
    await fs.mkdir(path.dirname(this.logFileUri.fsPath), {
      recursive: true
    });
  }
}

function escapeForJson(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
