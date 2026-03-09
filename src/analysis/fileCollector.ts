import * as fs from "node:fs/promises";
import * as path from "node:path";

import { CollectedFile } from "../contracts";

const SUPPORTED_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx"]);

export interface FileCollectionOptions {
  maxFiles: number;
  excludeGlobs: string[];
  preferredPaths: string[];
  queryTerms: string[];
}

interface CandidateFile {
  path: string;
  rootPath: string;
  relativePath: string;
  mtimeMs: number;
  score: number;
}

export async function collectFilesFromRoots(
  rootPaths: string[],
  options: FileCollectionOptions
): Promise<{ files: CollectedFile[]; truncated: boolean }> {
  const candidates: CandidateFile[] = [];

  for (const rootPath of rootPaths) {
    await walkDirectory(rootPath, rootPath, options, candidates);
  }

  candidates.sort((left, right) => right.score - left.score || left.relativePath.localeCompare(right.relativePath));

  const chosen = candidates.slice(0, options.maxFiles);
  const files = await Promise.all(
    chosen.map(async (candidate) => ({
      path: candidate.path,
      rootPath: candidate.rootPath,
      relativePath: candidate.relativePath,
      content: await fs.readFile(candidate.path, "utf8"),
      mtimeMs: candidate.mtimeMs
    }))
  );

  return {
    files,
    truncated: candidates.length > chosen.length
  };
}

async function walkDirectory(
  rootPath: string,
  currentPath: string,
  options: FileCollectionOptions,
  candidates: CandidateFile[]
): Promise<void> {
  const entries = await fs.readdir(currentPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(currentPath, entry.name);
    const relativePath = normalizeRelativePath(path.relative(rootPath, fullPath));

    if (shouldExclude(relativePath, options.excludeGlobs)) {
      continue;
    }

    if (entry.isDirectory()) {
      await walkDirectory(rootPath, fullPath, options, candidates);
      continue;
    }

    if (!entry.isFile() || !SUPPORTED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      continue;
    }

    const stat = await fs.stat(fullPath);
    candidates.push({
      path: fullPath,
      rootPath,
      relativePath,
      mtimeMs: stat.mtimeMs,
      score: scorePath(relativePath, options.preferredPaths, options.queryTerms)
    });
  }
}

function shouldExclude(relativePath: string, excludeGlobs: string[]): boolean {
  return excludeGlobs.some((excludeGlob) => relativePath.includes(excludeGlob.replace(/\\/g, "/")));
}

function scorePath(relativePath: string, preferredPaths: string[], queryTerms: string[]): number {
  const normalized = relativePath.toLowerCase();
  let score = 0;

  for (const preferredPath of preferredPaths) {
    const normalizedPreferred = preferredPath.toLowerCase();
    if (normalized === normalizedPreferred || normalized.endsWith(normalizedPreferred)) {
      score += 200;
    } else if (normalized.includes(normalizedPreferred)) {
      score += 120;
    }
  }

  for (const term of queryTerms) {
    if (normalized.includes(term)) {
      score += 30;
    }
  }

  if (/index|app|main|server|client|api|route|service|store|state|config/.test(normalized)) {
    score += 10;
  }

  return score;
}

function normalizeRelativePath(value: string): string {
  return value.replace(/\\/g, "/");
}
