import { Server as SocketIOServer } from 'socket.io';
import type { FastifyInstance } from 'fastify';
import { SESSION_COOKIE_NAME } from '@srt/shared';
import type { AuthService } from '../services/auth.service.js';
import type { MonitoringService } from '../services/monitoring.service.js';
import type { LogService } from '../services/log.service.js';

function parseCookieHeader(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

export function attachSocketIO(
  fastify: FastifyInstance,
  auth: AuthService,
  monitoring: MonitoringService,
  log: LogService,
  allowedOrigins: string[]
): SocketIOServer {
  const io = new SocketIOServer(fastify.server, {
    path: '/socket.io',
    cors: {
      origin: allowedOrigins,
      credentials: true
    }
  });

  // Authenticate every Socket.IO connection using the same HTTP-only session cookie
  io.use((socket, next) => {
    const cookies = parseCookieHeader(socket.handshake.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    const session = auth.getSession(token);
    if (!session) {
      log.warn('websocket', 'Rejected unauthenticated Socket.IO connection', {
        ip: socket.handshake.address
      });
      next(new Error('Unauthorized'));
      return;
    }
    socket.data.sessionId = session.id;
    next();
  });

  io.on('connection', (socket) => {
    log.debug('websocket', 'Authenticated dashboard socket connected', { socketId: socket.id });

    void monitoring.getOverview().then((snapshot) => {
      socket.emit('monitoring:update', snapshot);
    }).catch(() => {
      // ignore
    });

    socket.on('monitoring:refresh', () => {
      void monitoring.getOverview().then((snapshot) => {
        socket.emit('monitoring:update', snapshot);
      }).catch(() => {
        // ignore
      });
    });

    socket.on('disconnect', () => {
      log.debug('websocket', 'Dashboard socket disconnected', { socketId: socket.id });
    });
  });

  monitoring.setPublisher((snapshot) => {
    io.emit('monitoring:update', snapshot);
  });

  return io;
}
