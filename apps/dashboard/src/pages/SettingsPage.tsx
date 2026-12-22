import { useEffect, useState } from 'react';
import { CheckCircle2, Download, HardDriveDownload, RotateCcw, Settings } from 'lucide-react';
import type { BackupRecordDTO } from '@srt/shared';
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@/components/ui';
import { apiRequest } from '@/services/api';

interface SystemSettingsPayload {
  environment: Record<string, unknown>;
  networkConfig: {
    portRangeStart: number;
    portRangeEnd: number;
    defaultLatencyMs: number;
    externalIpDiscoveryEnabled: boolean;
  };
  databasePath: string;
}

export function SettingsPage() {
  const [settingsData, setSettingsData] = useState<SystemSettingsPayload | null>(null);
  const [backups, setBackups] = useState<BackupRecordDTO[]>([]);
  const [portStart, setPortStart] = useState(9001);
  const [portEnd, setPortEnd] = useState(9099);
  const [latencyMs, setLatencyMs] = useState(120);
  const [backupScheduleHours, setBackupScheduleHours] = useState(0);
  const [extDiscovery, setExtDiscovery] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [s, b] = await Promise.all([
        apiRequest<SystemSettingsPayload>('/api/system/settings'),
        apiRequest<BackupRecordDTO[]>('/api/system/backups')
      ]);
      setSettingsData(s);
      setPortStart(s.networkConfig.portRangeStart);
      setPortEnd(s.networkConfig.portRangeEnd);
      setLatencyMs(s.networkConfig.defaultLatencyMs);
      setExtDiscovery(s.networkConfig.externalIpDiscoveryEnabled);
      setBackups(b);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings.');
    }
  };

  const handleSaveSettings = async () => {
    setError(null);
    await apiRequest('/api/system/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        portRangeStart: Number(portStart),
        portRangeEnd: Number(portEnd),
        defaultLatencyMs: Number(latencyMs),
        backupScheduleHours: Number(backupScheduleHours),
        externalIpDiscoveryEnabled: extDiscovery
      })
    });
    setFeedback('Saved runtime system settings.');
    await load();
  };

  const handleValidateBackup = async (filename: string) => {
    setError(null);
    const res = await apiRequest<{ valid: boolean; sha256: string; reason?: string }>('/api/system/backups/validate', {
      method: 'POST',
      body: JSON.stringify({ filename })
    });
    setFeedback(res.valid ? `Backup '${filename}' verified (SHA-256 valid).` : `Validation failed: ${res.reason}`);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleBackup = async () => {
    setError(null);
    const created = await apiRequest<BackupRecordDTO>('/api/system/backup', { method: 'POST' });
    setFeedback(`Created backup ${created.filename} (${Math.round(created.sizeBytes / 1024)} KB).`);
    await load();
  };

  const handleRestore = async (filename: string) => {
    if (!confirm(`Restore database from ${filename}? A safety pre-restore copy will be saved first. Restart the server afterward.`)) return;
    await apiRequest('/api/system/restore', {
      method: 'POST',
      body: JSON.stringify({ filename })
    });
    setFeedback(`Restored database from ${filename}. Restart the backend server to reload all connections.`);
    await load();
  };

  const handleExportDiagnostics = async () => {
    const data = await apiRequest<Record<string, unknown>>('/api/system/diagnostics-export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `srt-diagnostics-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback('Exported redacted diagnostic snapshot (no secrets included).');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">System Settings &amp; Backups</h2>
          <p className="text-sm text-muted-foreground">SQLite backup management, redacted diagnostics export, and runtime configuration.</p>
        </div>
        <Button variant="outline" size="sm" onClick={handleExportDiagnostics}>
          <Download className="h-3.5 w-3.5" /> Export Redacted Diagnostics
        </Button>
      </div>

      {error && <Alert variant="danger">{error}</Alert>}
      {feedback && <Alert variant="success">{feedback}</Alert>}

      <Alert variant="warning">
        Remember: <strong>CREDENTIAL_ENCRYPTION_KEY</strong> is intentionally excluded from SQLite backups and diagnostic exports. Back up your <code>.env</code> encryption key separately and securely.
      </Alert>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <HardDriveDownload className="h-4 w-4 text-primary" />
                Database Backups
              </CardTitle>
              <CardDescription>SQLite path: <code>{settingsData?.databasePath ?? '—'}</code></CardDescription>
            </div>
            <Button size="sm" onClick={handleBackup}>
              Create Backup Now
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {backups.length === 0 ? (
            <p className="text-xs text-muted-foreground">No backups created yet.</p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {backups.map((b) => (
                <div key={b.filename} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <div className="font-mono font-medium">{b.filename}</div>
                    <div className="text-muted-foreground">
                      {new Date(b.createdAt).toLocaleString()} • {Math.round(b.sizeBytes / 1024)} KB • SHA-256: {b.sha256.slice(0, 12)}…
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => void handleValidateBackup(b.filename)}>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Verify
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => handleRestore(b.filename)}>
                      <RotateCcw className="h-3.5 w-3.5" /> Restore
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Settings className="h-4 w-4 text-primary" />
              Operational Defaults
            </CardTitle>
            <Button size="sm" onClick={() => void handleSaveSettings()}>Save Defaults</Button>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-4">
          <div className="space-y-1">
            <Label>Port Range Start</Label>
            <Input type="number" value={portStart} onChange={(e) => setPortStart(Number(e.target.value))} />
          </div>
          <div className="space-y-1">
            <Label>Port Range End</Label>
            <Input type="number" value={portEnd} onChange={(e) => setPortEnd(Number(e.target.value))} />
          </div>
          <div className="space-y-1">
            <Label>Default Latency (ms)</Label>
            <Input type="number" value={latencyMs} onChange={(e) => setLatencyMs(Number(e.target.value))} />
          </div>
          <div className="space-y-1">
            <Label>Auto-Backup Interval (hours, 0=off)</Label>
            <Input type="number" value={backupScheduleHours} onChange={(e) => setBackupScheduleHours(Number(e.target.value))} />
          </div>
          <div className="flex items-center gap-2 md:col-span-4">
            <input id="ext-sys" type="checkbox" checked={extDiscovery} onChange={(e) => setExtDiscovery(e.target.checked)} className="h-4 w-4" />
            <Label htmlFor="ext-sys" className="text-foreground">Allow optional external public-IP discovery</Label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Runtime Environment Snapshot (Secrets Masked)</CardTitle>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-md border border-border bg-background p-3 font-mono text-xs">
            {JSON.stringify(settingsData?.environment ?? {}, null, 2)}
          </pre>
        </CardContent>
      </Card>
    </div>
  );
}
