import path from "node:path";
import os from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";

let vaultRoot: string;

beforeEach(async () => {
  vaultRoot = await mkdtemp(path.join(os.tmpdir(), "obsidian-ime-api-"));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(vaultRoot, { recursive: true, force: true });
});

describe("IME candidates api", () => {
  it("proxies Google transliterate candidates through the API", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse([["かな", ["仮名", "かな"]]]));
    const app = createApp({ vaultRoot, token: "test-token" });

    const response = await request(app)
      .get("/api/ime/candidates")
      .query({ text: "かな" })
      .set("Authorization", "Bearer test-token")
      .expect(200);

    expect(response.body).toEqual({ candidates: ["仮名", "かな"] });
    expect(fetchMock).toHaveBeenCalledWith("https://www.google.com/transliterate?langpair=ja-Hira|ja&text=%E3%81%8B%E3%81%AA%2C");
  });

  it("rejects missing text", async () => {
    const app = createApp({ vaultRoot });

    await request(app)
      .get("/api/ime/candidates")
      .expect(400)
      .expect(({ body }) => {
        expect(body.error).toBe("text is required");
      });
  });

  it("returns 502 when the upstream request fails or has invalid JSON shape", async () => {
    const app = createApp({ vaultRoot });

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("network"));
    await request(app)
      .get("/api/ime/candidates")
      .query({ text: "かな" })
      .expect(502);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ invalid: true }));
    await request(app)
      .get("/api/ime/candidates")
      .query({ text: "かな" })
      .expect(502);
  });
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === 200 ? "OK" : "Bad Gateway",
    headers: { "Content-Type": "application/json" },
  });
}
