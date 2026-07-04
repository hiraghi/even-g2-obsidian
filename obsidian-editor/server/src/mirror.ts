import type { Server, IncomingMessage } from "node:http";
import { WebSocket, WebSocketServer, type RawData } from "ws";

export interface MirrorPayload {
  type: "mirror";
  path: string;
  text: string;
  cursorOffset: number;
  composing: string | null;
  ts: number;
}

export class MirrorRelay {
  private latest: string | null = null;
  private readonly subscribers = new Set<WebSocket>();

  subscribe(socket: WebSocket): void {
    this.subscribers.add(socket);
    socket.on("close", () => {
      this.subscribers.delete(socket);
    });

    if (this.latest !== null && socket.readyState === WebSocket.OPEN) {
      socket.send(this.latest);
    }
  }

  publish(raw: string): boolean {
    const payload = parseMirrorPayload(raw);
    if (!payload) return false;

    const message = JSON.stringify(payload);
    this.latest = message;
    for (const subscriber of this.subscribers) {
      if (subscriber.readyState === WebSocket.OPEN) subscriber.send(message);
    }
    return true;
  }
}

export function attachMirrorRelay(server: Server, token?: string): void {
  const relay = new MirrorRelay();
  const inputServer = new WebSocketServer({ noServer: true });
  const mirrorServer = new WebSocketServer({ noServer: true });

  inputServer.on("connection", socket => {
    socket.on("message", data => {
      relay.publish(messageToString(data));
    });
  });

  mirrorServer.on("connection", socket => {
    relay.subscribe(socket);
  });

  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname !== "/ws/obsidian-input" && url.pathname !== "/ws/mirror") {
      socket.destroy();
      return;
    }

    if (!isAuthorized(request, token)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const wsServer = url.pathname === "/ws/obsidian-input" ? inputServer : mirrorServer;
    wsServer.handleUpgrade(request, socket, head, ws => {
      wsServer.emit("connection", ws, request);
    });
  });
}

function parseMirrorPayload(raw: string): MirrorPayload | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.type !== "mirror") return null;
    if (typeof parsed.path !== "string") return null;
    if (typeof parsed.text !== "string") return null;
    if (typeof parsed.cursorOffset !== "number" || !Number.isFinite(parsed.cursorOffset)) return null;
    if (parsed.composing !== null && typeof parsed.composing !== "string") return null;
    if (typeof parsed.ts !== "number" || !Number.isFinite(parsed.ts)) return null;

    return {
      type: "mirror",
      path: parsed.path,
      text: parsed.text,
      cursorOffset: parsed.cursorOffset,
      composing: parsed.composing,
      ts: parsed.ts,
    };
  } catch {
    return null;
  }
}

function isAuthorized(request: IncomingMessage, token: string | undefined): boolean {
  if (!token) return true;
  const url = new URL(request.url ?? "/", "http://localhost");
  return url.searchParams.get("token") === token;
}

function messageToString(data: RawData): string {
  if (typeof data === "string") return data;
  if (data instanceof Buffer) return data.toString("utf8");
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  return Buffer.from(data).toString("utf8");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
