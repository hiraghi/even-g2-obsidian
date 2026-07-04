import path from "node:path";
import { mkdir, open, readdir, readFile as fsReadFile, rm, stat, unlink, writeFile as fsWriteFile } from "node:fs/promises";
import { ConflictError, NotFoundError, ValidationError, throwNormalizedFsError } from "./errors.js";
import { assertExistingPathInsideVault, assertParentInsideVault, isMarkdown, resolveSafe, toVaultPath } from "./paths.js";

export interface VaultEntry {
  name: string;
  path: string;
  type: "file" | "dir";
  mtime: number;
  size: number;
}

export interface FileReadResult {
  path: string;
  content: string;
  mtime: number;
  size: number;
}

export interface FileWriteResult {
  path: string;
  mtime: number;
  size: number;
}

const EXCLUDED_RECENT_DIRS = new Set([".obsidian", ".trash", ".git"]);

export async function listDir(vaultRoot: string, relPath: string): Promise<{ path: string; entries: VaultEntry[] }> {
  const target = resolveSafe(vaultRoot, relPath);
  await assertExistingPathInsideVault(vaultRoot, target);

  let targetStat;
  try {
    targetStat = await stat(target);
  } catch (error) {
    throwNormalizedFsError(error);
  }

  if (!targetStat.isDirectory()) {
    throw new ValidationError("not a directory");
  }

  try {
    const dirents = await readdir(target, { withFileTypes: true });
    const entries = await Promise.all(
      dirents.map(async (dirent) => {
        const absolute = path.join(target, dirent.name);
        const entryStat = await stat(absolute);
        return {
          name: dirent.name,
          path: toVaultPath(vaultRoot, absolute),
          type: dirent.isDirectory() ? "dir" as const : "file" as const,
          mtime: entryStat.mtimeMs,
          size: entryStat.size,
        };
      }),
    );

    entries.sort(compareEntries);
    return { path: toVaultPath(vaultRoot, target), entries };
  } catch (error) {
    throwNormalizedFsError(error);
  }
}

export async function readVaultFile(vaultRoot: string, relPath: string): Promise<FileReadResult> {
  const target = resolveSafe(vaultRoot, relPath);
  assertMarkdownTarget(target);
  await assertExistingPathInsideVault(vaultRoot, target);

  try {
    const targetStat = await stat(target);
    if (!targetStat.isFile()) {
      throw new ValidationError("not a file");
    }

    return {
      path: toVaultPath(vaultRoot, target),
      content: await fsReadFile(target, "utf8"),
      mtime: targetStat.mtimeMs,
      size: targetStat.size,
    };
  } catch (error) {
    throwNormalizedFsError(error);
  }
}

export async function writeVaultFile(
  vaultRoot: string,
  relPath: string,
  content: string,
  baseMtime?: number,
): Promise<FileWriteResult> {
  const target = resolveSafe(vaultRoot, relPath);
  assertMarkdownTarget(target);
  await assertExistingPathInsideVault(vaultRoot, target);

  try {
    const currentStat = await stat(target);
    if (!currentStat.isFile()) {
      throw new ValidationError("not a file");
    }
    if (baseMtime !== undefined && currentStat.mtimeMs !== baseMtime) {
      throw new ConflictError("baseMtime conflict");
    }

    await fsWriteFile(target, content, "utf8");
    const updatedStat = await stat(target);
    return {
      path: toVaultPath(vaultRoot, target),
      mtime: updatedStat.mtimeMs,
      size: updatedStat.size,
    };
  } catch (error) {
    throwNormalizedFsError(error);
  }
}

export async function createVaultFile(
  vaultRoot: string,
  relPath: string,
  content: string,
): Promise<FileWriteResult> {
  const target = resolveSafe(vaultRoot, relPath);
  assertMarkdownTarget(target);

  try {
    await mkdir(path.dirname(target), { recursive: true });
    await assertParentInsideVault(vaultRoot, target);

    const handle = await open(target, "wx");
    try {
      await handle.writeFile(content, "utf8");
    } finally {
      await handle.close();
    }

    await assertExistingPathInsideVault(vaultRoot, target);
    const targetStat = await stat(target);
    return {
      path: toVaultPath(vaultRoot, target),
      mtime: targetStat.mtimeMs,
      size: targetStat.size,
    };
  } catch (error) {
    throwNormalizedFsError(error);
  }
}

export async function deleteVaultFile(vaultRoot: string, relPath: string): Promise<void> {
  const target = resolveSafe(vaultRoot, relPath);
  await assertExistingPathInsideVault(vaultRoot, target);

  try {
    const targetStat = await stat(target);
    if (!targetStat.isFile()) {
      throw new ValidationError("not a file");
    }
    await unlink(target);
  } catch (error) {
    throwNormalizedFsError(error);
  }
}

export async function recentMarkdown(vaultRoot: string, limit: number, sinceMs?: number): Promise<VaultEntry[]> {
  const root = resolveSafe(vaultRoot, "");
  await assertExistingPathInsideVault(vaultRoot, root);

  const entries: VaultEntry[] = [];
  await collectRecent(vaultRoot, root, entries, sinceMs);
  entries.sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path));
  return entries.slice(0, limit);
}

function assertMarkdownTarget(target: string): void {
  if (!isMarkdown(target)) {
    throw new ValidationError("path must end with .md");
  }
}

async function collectRecent(vaultRoot: string, dir: string, entries: VaultEntry[], sinceMs?: number): Promise<void> {
  let dirents;
  try {
    dirents = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    throwNormalizedFsError(error);
  }

  for (const dirent of dirents) {
    if (dirent.isDirectory() && EXCLUDED_RECENT_DIRS.has(dirent.name)) {
      continue;
    }

    const absolute = path.join(dir, dirent.name);
    await assertExistingPathInsideVault(vaultRoot, absolute);

    if (dirent.isDirectory()) {
      await collectRecent(vaultRoot, absolute, entries, sinceMs);
      continue;
    }

    if (!dirent.isFile() || !isMarkdown(absolute)) {
      continue;
    }

    try {
      const fileStat = await stat(absolute);
      if (sinceMs !== undefined && fileStat.mtimeMs < sinceMs) {
        continue;
      }
      entries.push({
        name: dirent.name,
        path: toVaultPath(vaultRoot, absolute),
        type: "file",
        mtime: fileStat.mtimeMs,
        size: fileStat.size,
      });
    } catch (error) {
      throwNormalizedFsError(error);
    }
  }
}

function compareEntries(a: VaultEntry, b: VaultEntry): number {
  if (a.type !== b.type) {
    return a.type === "dir" ? -1 : 1;
  }
  return a.name.localeCompare(b.name);
}
