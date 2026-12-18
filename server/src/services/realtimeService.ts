import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import { URL } from 'url';

interface ClientMeta {
  ws: WebSocket;
  channel: 'staff' | 'table';
  tableId?: string;
}

const clients = new Set<ClientMeta>();

export function initRealtimeServer(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const channel = url.searchParams.get('channel') === 'table' ? 'table' : 'staff';
    const tableId = url.searchParams.get('tableId') || undefined;
    const meta: ClientMeta = { ws, channel, tableId };
    clients.add(meta);

    ws.send(JSON.stringify({ type: 'connected', channel, tableId }));

    ws.on('close', () => {
      clients.delete(meta);
    });
    ws.on('error', () => {
      clients.delete(meta);
    });
  });

  return wss;
}

export function broadcastStaffEvent(type: string, payload: unknown): void {
  const msg = JSON.stringify({ type, payload, ts: new Date().toISOString() });
  for (const client of clients) {
    if (client.channel === 'staff' && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

export function broadcastTableEvent(tableId: string, type: string, payload: unknown): void {
  const msg = JSON.stringify({ type, payload, ts: new Date().toISOString() });
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.channel === 'staff' || (client.channel === 'table' && client.tableId === tableId)) {
      client.ws.send(msg);
    }
  }
}
