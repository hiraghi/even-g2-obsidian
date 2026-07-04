import cors from "cors";
import express, { type ErrorRequestHandler, type NextFunction, type Request, type Response } from "express";
import { ValidationError, isDomainError } from "./errors.js";
import { createVaultFile, deleteVaultFile, listDir, readVaultFile, recentMarkdown, writeVaultFile } from "./vault.js";

export interface CreateAppOptions {
  vaultRoot: string;
  token?: string;
}

interface FileBody {
  content: string;
  baseMtime?: number;
}

export function createApp(options: CreateAppOptions): express.Express {
  const app = express();

  app.use(
    "/api",
    cors({
      origin: "*",
      methods: ["GET", "PUT", "POST", "DELETE", "OPTIONS"],
      allowedHeaders: ["Authorization", "Content-Type"],
      optionsSuccessStatus: 204,
    }),
  );
  app.use("/api", express.json({ type: "application/json" }));
  app.use("/api", authMiddleware(options.token));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, vaultRoot: options.vaultRoot });
  });

  app.get("/api/tree", asyncHandler(async (req, res) => {
    const relPath = optionalQueryPath(req);
    res.json(await listDir(options.vaultRoot, relPath));
  }));

  app.get("/api/recent", asyncHandler(async (req, res) => {
    const limit = parseLimit(req.query.limit);
    const sinceDays = parseSinceDays(req.query.sinceDays);
    const sinceMs = sinceDays === undefined ? undefined : Date.now() - sinceDays * 86_400_000;
    res.json(await recentMarkdown(options.vaultRoot, limit, sinceMs));
  }));

  app.get("/api/file", asyncHandler(async (req, res) => {
    const relPath = requiredQueryPath(req);
    res.json(await readVaultFile(options.vaultRoot, relPath));
  }));

  app.get("/api/ime/candidates", asyncHandler(async (req, res) => {
    const text = requiredQueryString(req, "text");
    const url = `https://www.google.com/transliterate?langpair=ja-Hira|ja&text=${encodeURIComponent(`${text},`)}`;

    let response: globalThis.Response;
    try {
      response = await fetch(url);
    } catch {
      res.status(502).json({ error: "IME upstream request failed" });
      return;
    }

    if (!response.ok) {
      res.status(502).json({ error: "IME upstream request failed" });
      return;
    }

    try {
      const payload = await response.json();
      res.json({ candidates: parseTransliterateCandidates(payload) });
    } catch {
      res.status(502).json({ error: "IME upstream response was invalid" });
    }
  }));

  app.put("/api/file", asyncHandler(async (req, res) => {
    const relPath = requiredQueryPath(req);
    const body = requireFileBody(req);
    res.json(await writeVaultFile(options.vaultRoot, relPath, body.content, body.baseMtime));
  }));

  app.post("/api/file", asyncHandler(async (req, res) => {
    const relPath = requiredQueryPath(req);
    const body = requireFileBody(req);
    res.status(201).json(await createVaultFile(options.vaultRoot, relPath, body.content));
  }));

  app.delete("/api/file", asyncHandler(async (req, res) => {
    const relPath = requiredQueryPath(req);
    await deleteVaultFile(options.vaultRoot, relPath);
    res.json({ ok: true });
  }));

  app.use(errorHandler);
  return app;
}

function authMiddleware(token: string | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === "OPTIONS" || !token) {
      next();
      return;
    }

    if (req.header("authorization") !== `Bearer ${token}`) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }

    next();
  };
}

function asyncHandler(
  handler: (req: Request, res: Response) => Promise<void> | void,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

function optionalQueryPath(req: Request): string {
  const value = req.query.path;
  if (value === undefined) {
    return "";
  }
  if (typeof value !== "string") {
    throw new ValidationError("path must be a string");
  }
  return value;
}

function requiredQueryPath(req: Request): string {
  const value = optionalQueryPath(req);
  if (value.length === 0) {
    throw new ValidationError("path is required");
  }
  return value;
}

function requiredQueryString(req: Request, key: string): string {
  const value = req.query[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new ValidationError(`${key} is required`);
  }
  return value;
}

function parseTransliterateCandidates(payload: unknown): string[] {
  if (!Array.isArray(payload) || payload.length === 0) {
    throw new Error("invalid transliterate payload");
  }

  const first = payload[0];
  if (!Array.isArray(first) || !Array.isArray(first[1])) {
    throw new Error("invalid transliterate payload");
  }

  return first[1].filter((candidate): candidate is string => typeof candidate === "string");
}

function parseLimit(value: unknown): number {
  if (value === undefined) {
    return 10;
  }
  if (typeof value !== "string") {
    throw new ValidationError("limit must be a number");
  }

  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new ValidationError("limit must be an integer between 1 and 100");
  }
  return limit;
}

function parseSinceDays(value: unknown): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new ValidationError("sinceDays must be a number");
  }

  const sinceDays = Number(value);
  if (!Number.isFinite(sinceDays) || sinceDays <= 0 || sinceDays > 3650) {
    throw new ValidationError("sinceDays must be a number between 0 and 3650");
  }
  return sinceDays;
}

function requireFileBody(req: Request): FileBody {
  if (!req.is("application/json")) {
    throw new ValidationError("Content-Type must be application/json");
  }
  if (!isRecord(req.body) || typeof req.body.content !== "string") {
    throw new ValidationError("content must be a string");
  }
  if (req.body.baseMtime !== undefined && (!Number.isFinite(req.body.baseMtime) || typeof req.body.baseMtime !== "number")) {
    throw new ValidationError("baseMtime must be a number");
  }

  return {
    content: req.body.content,
    baseMtime: req.body.baseMtime,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (isJsonParseError(error)) {
    res.status(400).json({ error: "invalid JSON body" });
    return;
  }

  if (isDomainError(error)) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  res.status(500).json({ error: "internal server error" });
};

function isJsonParseError(error: unknown): boolean {
  return (
    error instanceof SyntaxError
    && isRecord(error)
    && error.type === "entity.parse.failed"
  );
}
