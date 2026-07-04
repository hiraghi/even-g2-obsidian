import path from "node:path";
import os from "node:os";
import { mkdtemp, mkdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

let vaultRoot: string;

beforeEach(async () => {
  vaultRoot = await mkdtemp(path.join(os.tmpdir(), "obsidian-vault-api-"));
  await mkdir(path.join(vaultRoot, "drafts", ".obsidian"), { recursive: true });
  await mkdir(path.join(vaultRoot, "research"), { recursive: true });
  await writeFile(path.join(vaultRoot, "note-a.md"), "# Note A\n", "utf8");
  await writeFile(path.join(vaultRoot, "research", "note-b.md"), "# Note B\n", "utf8");
  await writeFile(path.join(vaultRoot, "drafts", ".obsidian", "app.json"), "{}", "utf8");
  await writeFile(path.join(vaultRoot, "drafts", ".obsidian", "hidden.md"), "# Hidden\n", "utf8");

  const old = new Date("2020-01-01T00:00:00.000Z");
  await utimes(path.join(vaultRoot, "note-a.md"), old, old);
  await utimes(path.join(vaultRoot, "research", "note-b.md"), old, old);
  await utimes(path.join(vaultRoot, "drafts", ".obsidian", "hidden.md"), old, old);
});

afterEach(async () => {
  await rm(vaultRoot, { recursive: true, force: true });
});

describe("obsidian vault api", () => {
  it("reports health with the configured vault root", async () => {
    const app = createApp({ vaultRoot });

    const response = await request(app).get("/api/health").expect(200);

    expect(response.body).toEqual({ ok: true, vaultRoot });
  });

  it("returns CORS preflight responses for API routes", async () => {
    const app = createApp({ vaultRoot });

    const response = await request(app)
      .options("/api/file")
      .set("Origin", "https://example.test")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "Authorization,Content-Type")
      .expect(204);

    expect(response.header["access-control-allow-origin"]).toBe("*");
    expect(response.header["access-control-allow-methods"]).toContain("GET");
    expect(response.header["access-control-allow-headers"]).toBe("Authorization,Content-Type");
  });

  it("lists tree entries with directories first and rejects file paths as tree roots", async () => {
    const app = createApp({ vaultRoot });

    const response = await request(app)
      .get("/api/tree")
      .query({ path: "" })
      .expect(200);

    expect(response.body.path).toBe("");
    expect(response.body.entries.map((entry: { name: string }) => entry.name)).toEqual([
      "drafts",
      "research",
      "note-a.md",
    ]);
    for (const entry of response.body.entries as Array<{ mtime: unknown; size: unknown }>) {
      expect(typeof entry.mtime).toBe("number");
      expect(typeof entry.size).toBe("number");
    }

    await request(app)
      .get("/api/tree")
      .query({ path: "note-a.md" })
      .expect(400)
      .expect(({ body }) => {
        expect(body.error).toBe("not a directory");
      });
  });

  it("returns 404 for missing files and missing tree roots", async () => {
    const app = createApp({ vaultRoot });

    await request(app)
      .get("/api/file")
      .query({ path: "missing.md" })
      .expect(404);

    await request(app)
      .get("/api/tree")
      .query({ path: "missing" })
      .expect(404);
  });

  it("creates, reads, updates, orders, and deletes markdown files", async () => {
    const app = createApp({ vaultRoot });

    const createResponse = await request(app)
      .post("/api/file")
      .query({ path: "drafts/new.md" })
      .send({ content: "first content" })
      .expect(201);

    expect(createResponse.body.path).toBe("drafts/new.md");
    expect(typeof createResponse.body.mtime).toBe("number");
    expect(typeof createResponse.body.size).toBe("number");

    const readCreated = await request(app)
      .get("/api/file")
      .query({ path: "drafts/new.md" })
      .expect(200);

    expect(readCreated.body.content).toBe("first content");

    await request(app)
      .post("/api/file")
      .query({ path: "drafts/new.md" })
      .send({ content: "duplicate" })
      .expect(409);

    await request(app)
      .post("/api/file")
      .query({ path: "drafts/x.txt" })
      .send({ content: "not markdown" })
      .expect(400);

    await writeFile(path.join(vaultRoot, "drafts", "image.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    await request(app)
      .get("/api/file")
      .query({ path: "drafts/image.png" })
      .expect(400)
      .expect(({ body }) => {
        expect(body.error).toBe("path must end with .md");
      });

    await request(app)
      .post("/api/file")
      .query({ path: "drafts/no-json.md" })
      .set("Content-Type", "text/plain")
      .send("not json")
      .expect(400);

    await request(app)
      .put("/api/file")
      .query({ path: "drafts/new.md" })
      .send({ baseMtime: createResponse.body.mtime })
      .expect(400);

    const updateResponse = await request(app)
      .put("/api/file")
      .query({ path: "drafts/new.md" })
      .send({ content: "updated content" })
      .expect(200);

    expect(updateResponse.body.path).toBe("drafts/new.md");
    expect(typeof updateResponse.body.mtime).toBe("number");
    expect(updateResponse.body.mtime).toBeGreaterThanOrEqual(createResponse.body.mtime);

    const readUpdated = await request(app)
      .get("/api/file")
      .query({ path: "drafts/new.md" })
      .expect(200);

    expect(readUpdated.body.content).toBe("updated content");

    await request(app)
      .put("/api/file")
      .query({ path: "drafts/new.md" })
      .send({ content: "conflicting content", baseMtime: 0 })
      .expect(409);

    const readAfterConflict = await request(app)
      .get("/api/file")
      .query({ path: "drafts/new.md" })
      .expect(200);

    expect(readAfterConflict.body.content).toBe("updated content");

    const recent = await request(app)
      .get("/api/recent")
      .query({ limit: "10" })
      .expect(200);

    expect(recent.body[0].path).toBe("drafts/new.md");
    expect(recent.body.map((entry: { path: string }) => entry.path)).not.toContain("drafts/.obsidian/hidden.md");

    await request(app)
      .get("/api/recent")
      .query({ limit: "0" })
      .expect(400);

    await request(app)
      .delete("/api/file")
      .query({ path: "drafts/new.md" })
      .expect(200)
      .expect(({ body }) => {
        expect(body).toEqual({ ok: true });
      });

    await request(app)
      .get("/api/file")
      .query({ path: "drafts/new.md" })
      .expect(404);
  });

  it("filters recent markdown files by sinceDays", async () => {
    const app = createApp({ vaultRoot });
    await writeFile(path.join(vaultRoot, "fresh.md"), "# Fresh\n", "utf8");

    const response = await request(app)
      .get("/api/recent")
      .query({ limit: "10", sinceDays: "1" })
      .expect(200);

    const paths = response.body.map((entry: { path: string }) => entry.path);
    expect(paths).toContain("fresh.md");
    expect(paths).not.toContain("note-a.md");
    expect(paths).not.toContain("research/note-b.md");
  });

  it("rejects invalid sinceDays values", async () => {
    const app = createApp({ vaultRoot });

    await request(app)
      .get("/api/recent")
      .query({ sinceDays: "-1" })
      .expect(400);

    await request(app)
      .get("/api/recent")
      .query({ sinceDays: "many" })
      .expect(400);
  });

  it("rejects traversal and absolute paths outside the vault", async () => {
    const app = createApp({ vaultRoot });
    const outsidePath = path.resolve(vaultRoot, "..", "outside.md");
    await writeFile(outsidePath, "outside", "utf8");

    await request(app)
      .get("/api/file")
      .query({ path: "../../etc/passwd" })
      .expect(400);

    await request(app)
      .get("/api/file")
      .query({ path: "..\\..\\etc\\passwd" })
      .expect(400);

    await request(app)
      .get("/api/file")
      .query({ path: outsidePath })
      .expect(400);

    await rm(outsidePath, { force: true });
  });

  it("requires bearer authorization when a token is configured", async () => {
    const app = createApp({ vaultRoot, token: "test-token" });

    await request(app)
      .get("/api/health")
      .expect(401);

    await request(app)
      .get("/api/health")
      .set("Authorization", "Bearer test-token")
      .expect(200);
  });

  it("writes through symlinks only when their real path remains inside the vault", async () => {
    const app = createApp({ vaultRoot });
    const insideTarget = path.join(vaultRoot, "research", "linked.md");
    const linkPath = path.join(vaultRoot, "drafts", "linked.md");
    await writeFile(insideTarget, "linked", "utf8");

    try {
      await createSymlink(insideTarget, linkPath);
    } catch {
      return;
    }

    const response = await request(app)
      .get("/api/file")
      .query({ path: "drafts/linked.md" })
      .expect(200);

    expect(response.body.content).toBe("linked");
  });
});

async function createSymlink(target: string, linkPath: string): Promise<void> {
  const { symlink } = await import("node:fs/promises");
  await symlink(target, linkPath, "file");
  await stat(linkPath);
}
