import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { MirrorHub } from '../src/hub';

let hub: MirrorHub | null = null;
const sockets = new Set<WebSocket>();

afterEach(async () => {
  for (const socket of sockets) socket.close();
  sockets.clear();
  await hub?.close();
  hub = null;
});

describe('MirrorHub', () => {
  it('publishes mirror JSON to subscribers', async () => {
    const baseUrl = await startHub();
    const subscriber = await openSocket(`${baseUrl}/ws/mirror`);
    const received = nextMessage(subscriber);

    hub?.publish(JSON.stringify(payload('note.md', 'hello', 3, 'he')));

    expect(JSON.parse(await received)).toEqual(payload('note.md', 'hello', 3, 'he'));
    subscriber.close();
  });

  it('sends the latest payload immediately to subscribers that connect after publish', async () => {
    const baseUrl = await startHub();
    hub?.publish(JSON.stringify(payload('later.md', 'cached', 6, null)));

    const { socket, message } = await openSocketWithPendingMessage(`${baseUrl}/ws/mirror`);

    expect(JSON.parse(await message)).toEqual(payload('later.md', 'cached', 6, null));
    socket.close();
  });

  it('ignores invalid JSON and keeps subscribers connected', async () => {
    const baseUrl = await startHub();
    const subscriber = await openSocket(`${baseUrl}/ws/mirror`);
    const received = nextMessage(subscriber);

    hub?.publish('{invalid');
    await wait(25);
    expect(subscriber.readyState).toBe(WebSocket.OPEN);

    hub?.publish(JSON.stringify(payload('valid.md', 'ok', 2, null)));
    expect(JSON.parse(await received)).toEqual(payload('valid.md', 'ok', 2, null));
    subscriber.close();
  });

  it('does not broadcast payloads whose type is not mirror', async () => {
    const baseUrl = await startHub();
    const subscriber = await openSocket(`${baseUrl}/ws/mirror`);
    const messages: string[] = [];
    subscriber.on('message', data => {
      messages.push(data.toString());
    });

    hub?.publish(JSON.stringify({ type: 'other', path: 'ignored.md' }));
    await wait(25);

    expect(messages).toEqual([]);
    subscriber.close();
  });
});

async function startHub(): Promise<string> {
  hub = new MirrorHub(0);
  const port = await waitForPort(hub);
  return `ws://127.0.0.1:${port}`;
}

async function waitForPort(activeHub: MirrorHub): Promise<number> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const port = activeHub.port();
    if (port > 0) return port;
    await wait(10);
  }
  throw new Error('MirrorHub did not bind a port');
}

function openSocket(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.once('open', () => {
      trackSocket(socket);
      resolve(socket);
    });
    socket.once('error', reject);
  });
}

async function openSocketWithPendingMessage(url: string): Promise<{ socket: WebSocket; message: Promise<string> }> {
  const socket = new WebSocket(url);
  const message = nextMessage(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => {
      trackSocket(socket);
      resolve();
    });
    socket.once('error', reject);
  });
  return { socket, message };
}

function trackSocket(socket: WebSocket): void {
  sockets.add(socket);
  socket.once('close', () => sockets.delete(socket));
}

function nextMessage(socket: WebSocket): Promise<string> {
  return new Promise(resolve => {
    socket.once('message', data => {
      resolve(data.toString());
    });
  });
}

function payload(path: string, text: string, cursorOffset: number, composing: string | null) {
  return { type: 'mirror', path, text, cursorOffset, composing, ts: 123 };
}

function wait(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
