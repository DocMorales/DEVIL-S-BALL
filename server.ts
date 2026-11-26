import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { RoomManager } from './src/server/roomManager.ts';
import type { CurveType, DevilPowerType } from './src/game/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  // Gestione connessioni WebSocket per il multiplayer online (stessa porta 3000!)
  const clients = new Map<string, WebSocket>();
  let clientSeq = 1;

  const roomManager = new RoomManager({
    sendToClient: (clientId, message) => {
      const ws = clients.get(clientId);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(message));
      }
    },
  });

  // Endpoint REST leggero per elenco stanze pubbliche
  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: roomManager.getPublicRooms() });
  });

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    const clientId = `c_${Date.now().toString(36)}_${clientSeq++}`;
    clients.set(clientId, ws);

    ws.send(
      JSON.stringify({
        type: 'welcome',
        clientId,
        serverTimeMs: Date.now(),
      })
    );

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'ping') {
          ws.send(
            JSON.stringify({
              type: 'pong',
              clientTimeMs: Number(msg.clientTimeMs) || 0,
              serverTimeMs: Date.now(),
            })
          );
          return;
        }

        if (type === 'list_rooms') {
          ws.send(JSON.stringify({ type: 'rooms_list', rooms: roomManager.getPublicRooms() }));
          return;
        }

        if (type === 'create_room') {
          roomManager.createRoom(clientId, {
            name: String(msg.name ?? 'ROCCO'),
            presetId: Number(msg.presetId ?? 0),
            config: (msg.config as Record<string, unknown>) ?? {},
          });
          return;
        }

        if (type === 'join_room') {
          roomManager.joinRoom(clientId, String(msg.roomCode ?? ''), {
            name: String(msg.name ?? 'ROCCO'),
            presetId: Number(msg.presetId ?? 0),
          });
          return;
        }

        if (type === 'update_profile') {
          roomManager.updateProfile(clientId, String(msg.name ?? ''), Number(msg.presetId ?? 0));
          return;
        }

        if (type === 'update_room_config') {
          roomManager.updateRoomConfig(clientId, (msg.config as Record<string, unknown>) ?? {});
          return;
        }

        if (type === 'set_ready') {
          roomManager.setReady(clientId, Boolean(msg.isReady));
          return;
        }

        if (type === 'start_match') {
          roomManager.startMatch(clientId);
          return;
        }

        if (type === 'return_lobby') {
          roomManager.returnToLobby(clientId);
          return;
        }

        if (type === 'leave_room') {
          roomManager.leaveRoom(clientId);
          return;
        }

        if (type === 'player_pos') {
          const x = Number(msg.x);
          const y = Number(msg.y);
          if (Number.isFinite(x) && Number.isFinite(y)) {
            roomManager.handlePlayerPos(clientId, { x, y });
          }
          return;
        }

        if (type === 'kick_intent') {
          const pp = msg.playerPos as { x?: number; y?: number } | undefined;
          const ap = msg.aimPos as { x?: number; y?: number } | undefined;
          const curve = (msg.curve === 'left' || msg.curve === 'right' ? msg.curve : 'straight') as CurveType;
          if (
            pp &&
            ap &&
            Number.isFinite(Number(pp.x)) &&
            Number.isFinite(Number(pp.y)) &&
            Number.isFinite(Number(ap.x)) &&
            Number.isFinite(Number(ap.y))
          ) {
            roomManager.handleKickIntent(clientId, {
              playerPos: { x: Number(pp.x), y: Number(pp.y) },
              aimPos: { x: Number(ap.x), y: Number(ap.y) },
              curve,
            });
          }
          return;
        }

        if (type === 'devil_power') {
          const p = msg.power;
          if (p === 'wind' || p === 'flame' || p === 'fog' || p === 'bounce') {
            roomManager.handleDevilPower(clientId, p as DevilPowerType);
          }
          return;
        }

        if (type === 'emote') {
          roomManager.handleEmote(clientId, String(msg.label ?? ''));
        }
      } catch {
        // Ignora messaggi malformati senza abbattere la connessione
      }
    });

    ws.on('close', () => {
      clients.delete(clientId);
      roomManager.leaveRoom(clientId);
    });

    ws.on('error', () => {
      clients.delete(clientId);
      roomManager.leaveRoom(clientId);
    });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Devil's Ball server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
