import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';

/**
 * Built-in WebSocket relay on `/ws-hardware` so the M5 IMU (over Wi-Fi) or
 * `ble_bridge.py` streams live 100Hz IMU packets simultaneously to BOTH
 * `/hardware` (Hardware & Classifier) and `/match` (3D tennis match).
 * Also routes `/match`, `/3d` and `/hardware` cleanly to their pages. `/` is the lobby.
 */
function hardwareAndMultiPagePlugin(): Plugin {
  return {
    name: 'hardware-ws-and-mpa',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url) {
          const cleanPath = req.url.split('?')[0];
          const pages: Record<string, string> = {
            match: 'match', '3d': 'match', hardware: 'hardware', sponsor: 'sponsor',
            'signal-duel': 'signal-duel', 'tile-tactics': 'tile-tactics', 'pulse-tiles': 'pulse-tiles',
            'sky-stack': 'sky-stack',
            'dash-run': 'dash-run',
            'neon-drift': 'neon-drift', 'orb-rush': 'orb-rush', profile: 'profile', create: 'create', made: 'made',
          };
          const page = pages[cleanPath.replace(/^\/|\/$/g, '')];
          if (page) {
            const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
            req.url = `/${page}.html${query}`;
          }
        }
        next();
      });

      if (!server.httpServer) return;
      const wss = new WebSocketServer({ noServer: true });
      const clients = new Set<WebSocket>();

      server.httpServer.on('upgrade', (req, socket, head) => {
        if (req.url && req.url.startsWith('/ws-hardware')) {
          wss.handleUpgrade(req, socket, head, (ws) => {
            wss.emit('connection', ws, req);
          });
        }
      });

      wss.on('connection', (ws) => {
        clients.add(ws);
        ws.on('message', (data) => {
          const text = data.toString();
          for (const peer of clients) {
            if (peer !== ws && peer.readyState === WebSocket.OPEN) {
              peer.send(text);
            }
          }
        });
        ws.on('close', () => {
          clients.delete(ws);
        });
      });
    },
  };
}

export default defineConfig({
  envDir: path.resolve(__dirname, '..'),
  plugins: [react(), hardwareAndMultiPagePlugin()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        profile: path.resolve(__dirname, 'profile.html'),
        sponsor: path.resolve(__dirname, 'sponsor.html'),
        create: path.resolve(__dirname, 'create.html'),
        made: path.resolve(__dirname, 'made.html'),
        match: path.resolve(__dirname, 'match.html'),
        hardware: path.resolve(__dirname, 'hardware.html'),
        signalDuel: path.resolve(__dirname, 'signal-duel.html'),
        pulseTiles: path.resolve(__dirname, 'pulse-tiles.html'),
        tileTactics: path.resolve(__dirname, 'tile-tactics.html'),
        'sky-stack': path.resolve(__dirname, 'sky-stack.html'),
        'dash-run': path.resolve(__dirname, 'dash-run.html'),
        neonDrift: path.resolve(__dirname, 'neon-drift.html'),
        orbRush: path.resolve(__dirname, 'orb-rush.html'),
      },
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [path.resolve(__dirname, '..')],
    },
  },
});
