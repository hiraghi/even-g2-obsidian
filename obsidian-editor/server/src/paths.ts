import path from "node:path";
import { realpath } from "node:fs/promises";
import { ValidationError, throwNormalizedFsError } from "./errors.js";

export function resolveSafe(vaultRoot: string, rel: string): string {
  if (typeof rel !== "string") {
    throw new ValidationError("path must be a string");
  }

  const root = path.resolve(vaultRoot);
  const normalizedRel = rel.replace(/\\/g, path.sep);
  const resolved = path.resolve(root, normalizedRel);
  assertInsideRoot(root, resolved);
  return resolved;
}

export function isMarkdown(filePath: string): boolean {
  return path.extname(filePath).toLowerCase() === ".md";
}

export function toVaultPath(vaultRoot: string, absolutePath: string): string {
  const rel = path.relative(path.resolve(vaultRoot), absolutePath);
  return rel === "" ? "" : rel.split(path.sep).join("/");
}

export async function assertExistingPathInsideVault(
  vaultRoot: string,
  absolutePath: string,
): Promise<void> {
  try {
    const realRoot = await realpath(vaultRoot);
    const realTarget = await realpath(absolutePath);
    assertInsideRoot(realRoot, realTarget);
  } catch (error) {
    throwNormalizedFsError(error);
  }
}

export async function assertParentInsideVault(
  vaultRoot: string,
  absolutePath: string,
): Promise<void> {
  try {
    const realRoot = await realpath(vaultRoot);
    const realParent = await realpath(path.dirname(absolutePath));
    assertInsideRoot(realRoot, realParent);
  } catch (error) {
    throwNormalizedFsError(error);
  }
}

function assertInsideRoot(root: string, candidate: string): void {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  if (relative === "") {
    return;
  }
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new ValidationError("path escapes vault root");
  }
}
