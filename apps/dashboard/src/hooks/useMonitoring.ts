import { useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { MonitoringOverviewDTO } from '@srt/shared';
import { apiRequest } from '@/services/api';

export function useMonitoring(enabled: boolean) {
  const [overview, setOverview] = useState<MonitoringOverviewDTO | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    void apiRequest<MonitoringOverviewDTO>('/api/monitoring/status')
      .then((data) => {
        if (!cancelled) setOverview(data);
      })
      .catch(() => {
        // ignore initial error
      });

    const socket: Socket = io({
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));
    socket.on('monitoring:update', (snapshot: MonitoringOverviewDTO) => {
      if (!cancelled) setOverview(snapshot);
    });

    return () => {
      cancelled = true;
      socket.disconnect();
    };
  }, [enabled]);

  return { overview, socketConnected, setOverview };
}
