import { useEffect, useState } from 'react';
import { Activity, PlugZap, RefreshCw, Terminal, Unplug } from 'lucide-react';
import type { MonitoringOverviewDTO, OBSSceneDTO, OBSSourceDTO, SystemLogDTO } from '@srt/shared';
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, StatusDot } from '@/components/ui';
import { apiRequest } from '@/services/api';

export function MonitoringPage({ overview }: { overview: MonitoringOverviewDTO | null }) {
  const [scenes, setScenes] = useState<OBSSceneDTO[]>([]);
  const [sources, setSources] = useState<OBSSourceDTO[]>([]);
  const [logs, setLogs] = useState<SystemLogDTO[]>([]);
  const [obsHost, setObsHost] = useState('127.0.0.1');
  const [obsPort, setObsPort] = useState(4455);
  const [obsPassword, setObsPassword] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadDetails = async () => {
    try {
      const [sc, so, lg] = await Promise.all([
        apiRequest<OBSSceneDTO[]>('/api/obs/scenes'),
        apiRequest<OBSSourceDTO[]>('/api/obs/sources'),
        apiRequest<SystemLogDTO[]>('/api/monitoring/logs?limit=100')
      ]);
      setScenes(sc);
      setSources(so);
      setLogs(lg);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadDetails();
  }, [overview?.obs.connected]);

  const handleConnect = async () => {
    const res = await apiRequest<{ connected: boolean; lastError: string | null }>('/api/obs/connect', {
      method: 'POST',
      body: JSON.stringify({
        host: obsHost,
        port: Number(obsPort),
        password: obsPassword || undefined
      })
    });
    setFeedback(res.connected ? 'Connected to OBS WebSocket v5.' : `OBS error: ${res.lastError ?? 'Connection refused.'}`);
    await loadDetails();
  };

  const handleDisconnect = async () => {
    await apiRequest('/api/obs/disconnect', { method: 'POST' });
    setFeedback('Disconnected from OBS WebSocket.');
    await loadDetails();
  };

  const handleReconcile = async () => {
    const res = await apiRequest<{ checked: number; missingInObs: number }>('/api/obs/reconcile', {
      method: 'POST'
    });
    setFeedback(`Reconciled ${res.checked} managed OBS source(s); ${res.missingInObs} missing in OBS.`);
    await loadDetails();
  };

  const handleToggleSource = async (inputName: string, enabled: boolean) => {
    const res = await apiRequest<{ updated: boolean; reason?: string }>(
      `/api/obs/sources/${encodeURIComponent(inputName)}/enabled`,
      { method: 'POST', body: JSON.stringify({ enabled }) }
    );
    setFeedback(res.updated ? `${enabled ? 'Enabled' : 'Disabled'} ${inputName}.` : `Skipped: ${res.reason ?? 'OBS unavailable'}`);
    await loadDetails();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Live Monitoring &amp; OBS</h2>
          <p className="text-sm text-muted-foreground">Real-time feed availability, OBS WebSocket resource tracking, and redacted diagnostic logs.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleReconcile}>
            Reconcile OBS Sources
          </Button>
          <Button variant="outline" size="sm" onClick={loadDetails}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {feedback && <Alert variant="info">{feedback}</Alert>}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <StatusDot color={overview?.obs.connected ? 'green' : 'red'} />
            OBS WebSocket v5 Connection
          </CardTitle>
          <CardDescription>
            Never expose OBS WebSocket to the public internet or tailnet. Keep bound to 127.0.0.1.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-5">
          <div className="space-y-1">
            <Label>Host</Label>
            <Input value={obsHost} onChange={(e) => setObsHost(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Port</Label>
            <Input type="number" value={obsPort} onChange={(e) => setObsPort(Number(e.target.value))} />
          </div>
          <div className="space-y-1 md:col-span-2">
            <Label>Password (optional override)</Label>
            <Input type="password" value={obsPassword} onChange={(e) => setObsPassword(e.target.value)} placeholder="Uses OBS_PASSWORD from .env if blank" />
          </div>
          <div className="flex items-end gap-2">
            {overview?.obs.connected ? (
              <Button variant="destructive" className="w-full" onClick={handleDisconnect}>
                <Unplug className="h-4 w-4" /> Disconnect
              </Button>
            ) : (
              <Button className="w-full" onClick={handleConnect}>
                <PlugZap className="h-4 w-4" /> Connect
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-primary" />
              Camera Feed States
            </CardTitle>
          </CardHeader>
          <CardContent>
            {overview && overview.cameras.length > 0 ? (
              <div className="divide-y divide-border text-xs">
                {overview.cameras.map((cam) => (
                  <div key={cam.cameraId} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-medium">
                        <span className="font-mono text-primary">{cam.cameraCode}</span> {cam.cameraName}
                      </div>
                      <div className="text-muted-foreground">{cam.reason}</div>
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
              <p className="text-xs text-muted-foreground">No cameras registered.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Managed &amp; Unmanaged OBS Resources</CardTitle>
            <CardDescription>{scenes.length} scenes • {sources.length} inputs detected</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {sources.length === 0 ? (
              <p className="text-muted-foreground">No sources reported yet.</p>
            ) : (
              sources.map((src) => (
                <div key={src.inputName} className="flex items-center justify-between rounded border border-border px-3 py-2">
                  <div>
                    <div className="font-mono font-medium">{src.inputName}</div>
                    <div className="text-muted-foreground">{src.inputKind}{src.srtPort ? ` • UDP ${src.srtPort}` : ''}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant={src.isManaged ? 'default' : 'muted'}>
                      {src.isManaged ? 'App Managed' : 'Unmanaged'}
                    </Badge>
                    {src.isManaged && overview?.obs.connected && (
                      <>
                        <Button size="sm" variant="ghost" className="h-6 px-2 text-[10px]" onClick={() => void handleToggleSource(src.inputName, true)}>On</Button>
                        <Button size="sm" variant="ghost" className="h-6 px-2 text-[10px]" onClick={() => void handleToggleSource(src.inputName, false)}>Off</Button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-primary" />
            Diagnostic Logs (Redacted)
          </CardTitle>
          <CardDescription>All SRT passphrases, dashboard secrets, and passwords are automatically stripped.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="max-h-80 overflow-y-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] space-y-1">
            {logs.length === 0 ? (
              <div className="text-muted-foreground">No logs recorded yet.</div>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="flex gap-2">
                  <span className="shrink-0 text-muted-foreground">{entry.createdAt.slice(11, 19)}</span>
                  <span
                    className={
                      entry.level === 'error'
                        ? 'shrink-0 text-red-400'
                        : entry.level === 'warn'
                          ? 'shrink-0 text-amber-400'
                          : 'shrink-0 text-sky-400'
                    }
                  >
                    [{entry.level.toUpperCase()}]
                  </span>
                  <span className="shrink-0 text-muted-foreground">[{entry.category}]</span>
                  <span className="break-all">{entry.message}</span>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
