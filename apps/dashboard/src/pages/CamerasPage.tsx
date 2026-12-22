import React, { useEffect, useState } from 'react';
import { Copy, History, Pencil, Plus, RefreshCw, ShieldAlert, Trash2, KeyRound, X } from 'lucide-react';
import type { CameraConnectionDetailsDTO, CameraDTO } from '@srt/shared';
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@/components/ui';
import { apiRequest } from '@/services/api';

interface ConnectionHistoryRow {
  id: string;
  networkMode: string;
  destination: string;
  srtPort: number | null;
  status: string;
  message: string | null;
  occurredAt: string;
}

export function CamerasPage() {
  const [cameras, setCameras] = useState<CameraDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [description, setDescription] = useState('');
  const [resolution, setResolution] = useState('1280x720');
  const [fps, setFps] = useState(60);
  const [bitrateKbps, setBitrateKbps] = useState(4000);

  const [editing, setEditing] = useState<CameraDTO | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editRes, setEditRes] = useState('1280x720');
  const [editFps, setEditFps] = useState(60);
  const [editBitrate, setEditBitrate] = useState(4000);

  const [revealDetails, setRevealDetails] = useState<CameraConnectionDetailsDTO | null>(null);
  const [historyCam, setHistoryCam] = useState<CameraDTO | null>(null);
  const [historyRows, setHistoryRows] = useState<ConnectionHistoryRow[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const list = await apiRequest<CameraDTO[]>('/api/cameras');
      setCameras(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load cameras.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const created = await apiRequest<CameraDTO>('/api/cameras', {
        method: 'POST',
        body: JSON.stringify({
          name,
          username,
          description: description || null,
          defaultResolution: resolution,
          defaultFps: Number(fps),
          defaultBitrateKbps: Number(bitrateKbps)
        })
      });
      setFeedback(`Registered ${created.cameraCode} (${created.name}) with a unique encrypted SRT credential.`);
      setName('');
      setUsername('');
      setDescription('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    }
  };

  const openEdit = (cam: CameraDTO) => {
    setEditing(cam);
    setEditName(cam.name);
    setEditUsername(cam.username);
    setEditDesc(cam.description ?? '');
    setEditRes(cam.defaultResolution);
    setEditFps(cam.defaultFps);
    setEditBitrate(cam.defaultBitrateKbps);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    try {
      await apiRequest(`/api/cameras/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName,
          username: editUsername,
          description: editDesc || null,
          defaultResolution: editRes,
          defaultFps: Number(editFps),
          defaultBitrateKbps: Number(editBitrate)
        })
      });
      setFeedback(`Updated ${editing.cameraCode}.`);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleReveal = async (camId: string) => {
    setError(null);
    try {
      const details = await apiRequest<CameraConnectionDetailsDTO>(
        `/api/cameras/${camId}/connection-details`
      );
      setRevealDetails(details);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reveal credentials.');
    }
  };

  const handleHistory = async (cam: CameraDTO) => {
    setHistoryCam(cam);
    try {
      const rows = await apiRequest<ConnectionHistoryRow[]>(`/api/cameras/${cam.id}/history`);
      setHistoryRows(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load history.');
    }
  };

  const handleRotate = async (cam: CameraDTO) => {
    if (!confirm(`Rotate SRT passphrase for ${cam.cameraCode}? Any connected laptop must update its OBS URL.`)) return;
    await apiRequest(`/api/cameras/${cam.id}/rotate-credentials`, { method: 'POST' });
    setFeedback(`Rotated SRT credential for ${cam.cameraCode}.`);
    setRevealDetails(null);
    await load();
  };

  const handleRevoke = async (cam: CameraDTO) => {
    if (!confirm(`Revoke active SRT credential for ${cam.cameraCode}?`)) return;
    await apiRequest(`/api/cameras/${cam.id}/revoke-credentials`, { method: 'POST' });
    setFeedback(`Revoked credentials for ${cam.cameraCode}.`);
    setRevealDetails(null);
    await load();
  };

  const handleToggle = async (cam: CameraDTO) => {
    const next = cam.status === 'enabled' ? 'disabled' : 'enabled';
    await apiRequest(`/api/cameras/${cam.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next })
    });
    await load();
  };

  const updateLatency = async (cam: CameraDTO, patch: { latencyMs?: number; useDefaultLatency?: boolean }) => {
    setError(null);
    try {
      await apiRequest(`/api/cameras/${cam.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update camera latency.');
    }
  };

  const handleDelete = async (cam: CameraDTO) => {
    if (!confirm(`Delete ${cam.cameraCode} (${cam.name}) permanently?`)) return;
    await apiRequest(`/api/cameras/${cam.id}`, { method: 'DELETE' });
    setFeedback(`Deleted ${cam.cameraCode}.`);
    await load();
  };

  const copy = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    setFeedback(`Copied ${label} to clipboard.`);
  };

  const copyAllInstructions = async (d: CameraConnectionDetailsDTO) => {
    const block = [
      `Camera: ${d.cameraCode} (${d.cameraName})`,
      `Username: ${d.username}`,
      `Network Mode: ${d.networkMode.toUpperCase()}`,
      `Destination: ${d.destination}`,
      `UDP Port: ${d.port}`,
      `Latency: ${d.latencyMs} ms`,
      `Encryption: Enabled (AES-${d.pbkeylen * 8})`,
      `Passphrase: ${d.passphrase}`,
      `Sender URL (OBS Caller): ${d.senderUrl}`,
      '',
      'Steps:',
      ...d.obsInstructions.map((s, i) => `${i + 1}. ${s}`)
    ].join('\n');
    await copy(block, 'full operator setup sheet');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Camera Registry</h2>
        <p className="text-sm text-muted-foreground">
          Permanent physical camera identities and encrypted per-camera SRT credentials persist across LAN, Tailscale, and Public Internet modes.
        </p>
      </div>

      {error && <Alert variant="danger">{error}</Alert>}
      {feedback && <Alert variant="success">{feedback}</Alert>}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-primary" />
            Register Physical Camera
          </CardTitle>
          <CardDescription>Assigns a permanent ID (e.g. CAM-0001) and generates a unique encrypted SRT passphrase.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-3 md:grid-cols-6">
            <div className="md:col-span-2 space-y-1">
              <Label>Camera Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Main Football Camera" required />
            </div>
            <div className="md:col-span-2 space-y-1">
              <Label>Application Username</Label>
              <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="football_cam_01" required />
            </div>
            <div className="space-y-1">
              <Label>Resolution</Label>
              <Input value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="1280x720" />
            </div>
            <div className="space-y-1">
              <Label>FPS / Kbps</Label>
              <div className="flex gap-1.5">
                <Input type="number" value={fps} onChange={(e) => setFps(Number(e.target.value))} className="w-16" />
                <Input type="number" value={bitrateKbps} onChange={(e) => setBitrateKbps(Number(e.target.value))} />
              </div>
            </div>
            <div className="md:col-span-5 space-y-1">
              <Label>Description (optional)</Label>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Primary sideline wireless rig" />
            </div>
            <div className="flex items-end">
              <Button type="submit" className="w-full">
                <Plus className="h-4 w-4" />
                Register
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {editing && (
        <Card className="border-primary/40">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Edit {editing.cameraCode}</CardTitle>
              <Button size="icon" variant="ghost" onClick={() => setEditing(null)}><X className="h-4 w-4" /></Button>
            </div>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveEdit} className="grid gap-3 md:grid-cols-6">
              <div className="md:col-span-2 space-y-1">
                <Label>Camera Name</Label>
                <Input value={editName} onChange={(e) => setEditName(e.target.value)} required />
              </div>
              <div className="md:col-span-2 space-y-1">
                <Label>Username</Label>
                <Input value={editUsername} onChange={(e) => setEditUsername(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <Label>Resolution</Label>
                <Input value={editRes} onChange={(e) => setEditRes(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>FPS / Kbps</Label>
                <div className="flex gap-1.5">
                  <Input type="number" value={editFps} onChange={(e) => setEditFps(Number(e.target.value))} className="w-16" />
                  <Input type="number" value={editBitrate} onChange={(e) => setEditBitrate(Number(e.target.value))} />
                </div>
              </div>
              <div className="md:col-span-5 space-y-1">
                <Label>Description</Label>
                <Input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
              </div>
              <div className="flex items-end gap-2">
                <Button type="submit" className="w-full">Save</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Registered Cameras ({cameras.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="py-4 text-sm text-muted-foreground">Loading cameras…</p>
          ) : cameras.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No cameras registered yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">ID</th>
                    <th className="py-2 pr-3">Camera</th>
                    <th className="py-2 pr-3">Defaults</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Credential</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {cameras.map((cam) => (
                    <tr key={cam.id}>
                      <td className="py-3 pr-3 font-mono text-xs text-primary">{cam.cameraCode}</td>
                      <td className="py-3 pr-3">
                        <div className="font-medium">{cam.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">{cam.username}</div>
                      </td>
                      <td className="py-3 pr-3 text-xs text-muted-foreground">
                        <div className="mt-2 space-y-2 text-foreground">
                          <label className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={cam.useDefaultLatency}
                              onChange={(e) => void updateLatency(cam, { useDefaultLatency: e.target.checked })}
                              className="h-4 w-4"
                            />
                            <span>Use system default latency</span>
                          </label>
                          {!cam.useDefaultLatency && (
                            <label className="flex items-center gap-2">
                              <span>Custom latency</span>
                              <Input
                                aria-label={`Custom latency for ${cam.cameraCode} in milliseconds`}
                                type="number"
                                min={20}
                                max={8000}
                                defaultValue={cam.latencyMs}
                                onBlur={(e) => {
                                  const latencyMs = Number(e.currentTarget.value);
                                  if (Number.isInteger(latencyMs) && latencyMs >= 20 && latencyMs <= 8000 && latencyMs !== cam.latencyMs) {
                                    void updateLatency(cam, { latencyMs });
                                  }
                                }}
                                className="h-7 w-24"
                              />
                              <span>ms</span>
                            </label>
                          )}
                        </div>
                        {cam.defaultResolution} @ {cam.defaultFps}fps • {cam.defaultBitrateKbps} Kbps
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={cam.status === 'enabled' ? 'success' : 'muted'}>{cam.status}</Badge>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={cam.hasActiveCredential ? 'default' : 'danger'}>
                          {cam.hasActiveCredential ? 'Encrypted Active' : 'Revoked'}
                        </Badge>
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => handleReveal(cam.id)} disabled={!cam.hasActiveCredential}>
                            <KeyRound className="h-3.5 w-3.5" />
                            Reveal
                          </Button>
                          <Button size="sm" variant="ghost" title="Edit camera" onClick={() => openEdit(cam)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" title="Connection history" onClick={() => handleHistory(cam)}>
                            <History className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" title="Rotate credential" onClick={() => handleRotate(cam)}>
                            <RefreshCw className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="ghost" title="Revoke credential" onClick={() => handleRevoke(cam)}>
                            <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => handleToggle(cam)}>
                            {cam.status === 'enabled' ? 'Disable' : 'Enable'}
                          </Button>
                          <Button size="sm" variant="ghost" title="Delete camera" onClick={() => handleDelete(cam)}>
                            <Trash2 className="h-3.5 w-3.5 text-red-400" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {revealDetails && (
        <Card className="border-primary/40">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-primary" />
                  SRT Connection Details — {revealDetails.cameraCode} ({revealDetails.cameraName})
                </CardTitle>
                <CardDescription>
                  Mode: {revealDetails.networkMode.toUpperCase()} • Destination: {revealDetails.destination}:{revealDetails.port} • Encryption: AES-{revealDetails.pbkeylen * 8}
                </CardDescription>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => copyAllInstructions(revealDetails)}>
                  <Copy className="h-3.5 w-3.5" /> Copy Full Setup Sheet
                </Button>
                <Button size="icon" variant="ghost" onClick={() => setRevealDetails(null)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1">
              <Label>SRT Passphrase (secret)</Label>
              <div className="flex gap-2">
                <Input readOnly value={revealDetails.passphrase} className="font-mono text-xs" />
                <Button variant="outline" size="sm" onClick={() => copy(revealDetails.passphrase, 'passphrase')}>
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Camera Laptop Sender URL (OBS Caller Mode)</Label>
              <div className="flex gap-2">
                <Input readOnly value={revealDetails.senderUrl} className="font-mono text-xs" />
                <Button variant="outline" size="sm" onClick={() => copy(revealDetails.senderUrl, 'sender URL')}>
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Production PC Listener URL (OBS Receiver)</Label>
              <div className="flex gap-2">
                <Input readOnly value={revealDetails.listenerUrl} className="font-mono text-xs" />
                <Button variant="outline" size="sm" onClick={() => copy(revealDetails.listenerUrl, 'listener URL')}>
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <div className="rounded-md border border-border bg-secondary/40 p-3">
              <div className="mb-1.5 text-xs font-semibold">Manual Camera Laptop Setup Instructions</div>
              <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
                {revealDetails.obsInstructions.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
            {revealDetails.warnings.map((w, i) => (
              <Alert key={i} variant="warning">{w}</Alert>
            ))}
          </CardContent>
        </Card>
      )}

      {historyCam && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <History className="h-4 w-4 text-primary" />
                Connection History — {historyCam.cameraCode} ({historyCam.name})
              </CardTitle>
              <Button size="icon" variant="ghost" onClick={() => setHistoryCam(null)}><X className="h-4 w-4" /></Button>
            </div>
          </CardHeader>
          <CardContent>
            {historyRows.length === 0 ? (
              <p className="text-xs text-muted-foreground">No connection events recorded yet for this camera.</p>
            ) : (
              <div className="divide-y divide-border text-xs">
                {historyRows.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <span className="font-mono text-muted-foreground">{new Date(r.occurredAt).toLocaleString()}</span>{' '}
                      • <span className="uppercase">{r.networkMode}</span> • <code>{r.destination}:{r.srtPort ?? '—'}</code>
                      {r.message ? <div className="text-muted-foreground">{r.message}</div> : null}
                    </div>
                    <Badge variant={r.status === 'connected' ? 'success' : r.status === 'error' ? 'danger' : 'muted'}>
                      {r.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
