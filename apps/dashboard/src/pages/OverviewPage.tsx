import { Activity, Calendar, Camera, Database, Network, PlugZap, Radio, Server } from 'lucide-react';
import type { MonitoringOverviewDTO } from '@srt/shared';
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusDot } from '@/components/ui';
import type { NavTab } from '@/layouts/DashboardLayout';
import { apiRequest } from '@/services/api';
import { useState } from 'react';

export function OverviewPage({
  overview,
  onNavigate
}: {
  overview: MonitoringOverviewDTO | null;
  onNavigate: (tab: NavTab) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleConnectObs = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiRequest<{ connected: boolean; lastError: string | null }>('/api/obs/connect', {
        method: 'POST',
        body: JSON.stringify({})
      });
      setMessage(res.connected ? 'Connected to OBS WebSocket v5.' : `OBS unavailable: ${res.lastError ?? 'Check OBS is running.'}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'OBS connection failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEvent = async () => {
    if (!overview?.activeEvent) {
      onNavigate('events');
      return;
    }
    setBusy(true);
    try {
      await apiRequest(`/api/events/${overview.activeEvent.id}/stop`, { method: 'POST' });
      setMessage(`Stopped event '${overview.activeEvent.name}'.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to stop event.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Production Control Overview</h2>
          <p className="text-sm text-muted-foreground">
            Register cameras once → Select an event → Select a network mode → Produce through OBS.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onNavigate('events')}>
            <Calendar className="h-4 w-4" />
            {overview?.activeEvent ? 'Manage Event' : 'Create Event'}
          </Button>
          <Button size="sm" variant="outline" onClick={handleConnectObs} disabled={busy}>
            <PlugZap className="h-4 w-4" />
            {overview?.obs.connected ? 'Reconnect OBS' : 'Connect to OBS'}
          </Button>
          <Button size="sm" variant="outline" onClick={() => onNavigate('network')}>
            <Network className="h-4 w-4" />
            Network Diagnostics
          </Button>
        </div>
      </div>

      {message && <Alert variant="info">{message}</Alert>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Backend &amp; Database</span>
              <Server className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="flex items-center gap-2 text-xl">
              <StatusDot color={overview?.backendStatus === 'ok' ? 'green' : 'red'} />
              {overview?.backendStatus === 'ok' ? 'Healthy' : 'Degraded'}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-2 text-xs text-muted-foreground">
            <Database className="h-3.5 w-3.5" />
            SQLite WAL: {overview?.databaseStatus ?? 'ok'} • v{overview?.version ?? '1.0.0'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>OBS Studio WebSocket</span>
              <Radio className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="flex items-center gap-2 text-xl">
              <StatusDot color={overview?.obs.connected ? 'green' : 'red'} />
              {overview?.obs.connected ? 'Connected' : 'Disconnected'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview?.obs.host ?? '127.0.0.1'}:{overview?.obs.port ?? 4455}
            {overview?.obs.obsVersion ? ` • OBS ${overview.obs.obsVersion}` : ''}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Network Mode</span>
              <Network className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-xl uppercase">
              {overview?.selectedNetworkMode?.replace('_', ' ') ?? 'LAN'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Tailscale:{' '}
            {overview?.tailscaleSummary.running
              ? overview.tailscaleSummary.ipv4 ?? 'Running'
              : overview?.tailscaleSummary.installed
                ? 'Stopped'
                : 'Not installed'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Camera Feeds</span>
              <Camera className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-xl">
              {overview?.counts.connectedFeeds ?? 0} / {overview?.counts.assignedCameras ?? 0} Live
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {overview?.counts.totalCameras ?? 0} registered • {overview?.counts.disconnectedFeeds ?? 0} disconnected
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-primary" />
                Active Event &amp; Feed Status
              </span>
              {overview?.activeEvent && (
                <Button size="sm" variant="destructive" onClick={handleToggleEvent} disabled={busy}>
                  Stop Event
                </Button>
              )}
            </CardTitle>
            <CardDescription>
              {overview?.activeEvent
                ? `${overview.activeEvent.name} • Mode: ${overview.activeEvent.networkMode ?? 'lan'} • Destination: ${overview.activeEvent.destinationHost ?? 'auto'}`
                : 'No event is currently active. Prepare or start an event to allocate SRT ports and configure OBS.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {overview && overview.cameras.length > 0 ? (
              <div className="divide-y divide-border">
                {overview.cameras.slice(0, 8).map((cam) => (
                  <div key={cam.cameraId} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <div className="font-medium">
                        <span className="font-mono text-xs text-primary">{cam.cameraCode}</span>{' '}
                        {cam.cameraName}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {cam.role ? `${cam.role} • UDP ${cam.srtPort ?? '—'} • ${cam.destination ?? '—'}` : cam.reason}
                      </div>
                    </div>
                    <Badge
                      variant={
                        cam.status === 'connected'
                          ? 'success'
                          : cam.status === 'connecting'
                            ? 'warning'
                            : cam.status === 'error'
                              ? 'danger'
                              : 'muted'
                      }
                    >
                      {cam.status}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-6 text-center text-sm text-muted-foreground">
                No physical cameras registered yet.{' '}
                <button className="text-primary underline" onClick={() => onNavigate('cameras')}>
                  Register your first camera
                </button>
                .
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
            <CardDescription>Common Media Unit operator tasks</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <Button variant="secondary" className="w-full justify-start" onClick={() => onNavigate('cameras')}>
              <Camera className="h-4 w-4" />
              Manage Camera Registry
            </Button>
            <Button variant="secondary" className="w-full justify-start" onClick={() => onNavigate('events')}>
              <Calendar className="h-4 w-4" />
              Events &amp; Sport Profiles
            </Button>
            <Button variant="secondary" className="w-full justify-start" onClick={() => onNavigate('network')}>
              <Network className="h-4 w-4" />
              Configure LAN / Tailscale / Internet
            </Button>
            <Button variant="secondary" className="w-full justify-start" onClick={() => onNavigate('monitoring')}>
              <Activity className="h-4 w-4" />
              Live Monitoring &amp; Logs
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
