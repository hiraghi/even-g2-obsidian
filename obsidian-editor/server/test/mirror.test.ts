import { createServer, type Server } from "node:http";
import { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { attachMirrorRelay } from "../src/mirror.js";

let server: Server | null = null;
const sockets = new Set<WebSocket>();

afterEach(async () => {
  for (const socket of sockets) socket.close();
  sockets.clear();
  await closeServer();
});

describe("mirror relay websocket", () => {
  it("broadcasts mirror payloads from input sockets to mirror subscribers", async () => {
    const baseUrl = await startRelay();
    const subscriber = await openSocket(`${baseUrl}/ws/mirror`);
    const input = await openSocket(`${baseUrl}/ws/obsidian-input`);
    const received = nextMessage(subscriber);

    await wait(25);
    await sendMessage(input, JSON.stringify(payload("note.md", "hello", 3, "he")));

    expect(JSON.parse(await received)).toEqual(payload("note.md", "hello", 3, "he"));
    subscriber.close();
    input.close();
  });

  it("sends the latest payload immediately to subscribers that connect after publish", async () => {
    const baseUrl = await startRelay();
    const firstSubscriber = await openSocket(`${baseUrl}/ws/mirror`);
    const input = await openSocket(`${baseUrl}/ws/obsidian-input`);
    const firstReceived = nextMessage(firstSubscriber);

    await wait(25);
    await sendMessage(input, JSON.stringify(payload("later.md", "cached", 6, null)));
    await firstReceived;
    firstSubscriber.close();

    const { socket: subscriber, message } = await openSocketWithPendingMessage(`${baseUrl}/ws/mirror`);
    expect(JSON.parse(await message)).toEqual(payload("later.md", "cached", 6, null));
    subscriber.close();
    input.close();
  });

  it("ignores invalid JSON and keeps the input connection open", async () => {
    const baseUrl = await startRelay();
    const subscriber = await openSocket(`${baseUrl}/ws/mirror`);
    const input = await openSocket(`${baseUrl}/ws/obsidian-input`);
    const received = nextMessage(subscriber);

    await sendMessage(input, "{invalid");
    await wait(25);
    expect(input.readyState).toBe(WebSocket.OPEN);

    await sendMessage(input, JSON.stringify(payload("valid.md", "ok", 2, null)));
    expect(JSON.parse(await received)).toEqual(payload("valid.md", "ok", 2, null));
    subscriber.close();
    input.close();
  });
});

async function startRelay(): Promise<string> {
  server = createServer((_req, res) => {
    res.statusCode = 404;
    res.end();
  });
  attachMirrorRelay(server);
  await new Promise<void>(resolve => server?.listen(0, resolve));
  const address = server.address() as AddressInfo;
  return `ws://127.0.0.1:${address.port}`;
}

function openSocket(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.once("open", () => {
      trackSocket(socket);
      resolve(socket);
    });
    socket.once("error", reject);
  });
}

async function openSocketWithPendingMessage(url: string): Promise<{ socket: WebSocket; message: Promise<string> }> {
  const socket = new WebSocket(url);
  const message = nextMessage(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => {
      trackSocket(socket);
      resolve();
    });
    socket.once("error", reject);
  });
  return { socket, message };
}

function trackSocket(socket: WebSocket): void {
  sockets.add(socket);
  socket.once("close", () => sockets.delete(socket));
}

function nextMessage(socket: WebSocket): Promise<string> {
  return new Promise(resolve => {
    socket.once("message", data => {
      resolve(data.toString("utf8"));
    });
  });
}

function sendMessage(socket: WebSocket, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.send(message, error => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function payload(path: string, text: string, cursorOffset: number, composing: string | null) {
  return { type: "mirror", path, text, cursorOffset, composing, ts: 123 };
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function closeServer(): Promise<void> {
  if (!server) return;
  const closing = server;
  server = null;
  await new Promise<void>((resolve, reject) => {
    closing.close(error => {
      if (error) reject(error);
      else resolve();
    });
  });
}
