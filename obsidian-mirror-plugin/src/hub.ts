import { WebSocketServer, WebSocket } from 'ws';

export class MirrorHub {
  private wss: WebSocketServer;
  private latest: string | null = null;

  constructor(port: number) {
    this.wss = new WebSocketServer({ port, host: '0.0.0.0' });
    this.wss.on('connection', (socket, req) => {
      const path = (req.url ?? '').split('?')[0];
      if (path !== '/ws/mirror') { socket.close(); return; }
      if (this.latest !== null) socket.send(this.latest);
    });
  }

  publish(raw: string): void {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return; }
    if (typeof parsed !== 'object' || parsed === null || (parsed as { type?: unknown }).type !== 'mirror') return;
    this.latest = raw;
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(raw);
    }
  }

  port(): number {
    const addr = this.wss.address();
    return typeof addr === 'object' && addr !== null ? addr.port : 0;
  }

  close(): Promise<void> {
    return new Promise(resolve => this.wss.close(() => resolve()));
  }
}
