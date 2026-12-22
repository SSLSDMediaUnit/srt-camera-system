import React, { useEffect, useState } from 'react';
import { Archive, Calendar, Copy, Eye, Play, Plus, Sliders, Square, Trash2, X } from 'lucide-react';
import type { CameraDTO, EventCameraAssignmentDTO, EventDTO, EventProfileDTO, NetworkMode } from '@srt/shared';
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from '@/components/ui';
import { apiRequest } from '@/services/api';

export function EventsPage() {
  const [events, setEvents] = useState<EventDTO[]>([]);
  const [profiles, setProfiles] = useState<EventProfileDTO[]>([]);
  const [cameras, setCameras] = useState<CameraDTO[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create event state
  const [eventName, setEventName] = useState('');
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [networkMode, setNetworkMode] = useState<NetworkMode>('lan');

  // Custom profile state
  const [profileName, setProfileName] = useState('');
  const [profileRoles, setProfileRoles] = useState('Main, Side, Wide');

  // Per-camera override modal
  const [overrideTarget, setOverrideTarget] = useState<{ event: EventDTO; slot: EventCameraAssignmentDTO } | null>(null);
  const [ovMode, setOvMode] = useState<NetworkMode>('custom');
  const [ovDest, setOvDest] = useState('');
  const [ovPort, setOvPort] = useState('');
  const [ovLatency, setOvLatency] = useState('');

  // Snapshot viewer
  const [snapshotEvent, setSnapshotEvent] = useState<EventDTO | null>(null);

  const load = async () => {
    try {
      const [ev, pr, cm] = await Promise.all([
        apiRequest<EventDTO[]>('/api/events'),
        apiRequest<EventProfileDTO[]>('/api/profiles'),
        apiRequest<CameraDTO[]>('/api/cameras')
      ]);
      setEvents(ev);
      setProfiles(pr);
      setCameras(cm);
      if (!selectedProfileId && pr.length > 0) setSelectedProfileId(pr[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load events.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/api/events', {
        method: 'POST',
        body: JSON.stringify({
          name: eventName,
          profileId: selectedProfileId || null,
          networkConfig: {
            mode: networkMode,
            addressFamily: 'ipv4',
            latencyMs: 120,
            useMagicDns: false
          }
        })
      });
      setEventName('');
      setFeedback('Event created with immutable configuration snapshot.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event.');
    }
  };

  const handleAssignCamera = async (ev: EventDTO, slotIndex: number, cameraId: string) => {
    const nextCameras = ev.cameras.map((slot) => ({
      slotIndex: slot.slotIndex,
      role: slot.role,
      obsSourceName: slot.obsSourceName,
      cameraId: slot.slotIndex === slotIndex ? (cameraId || null) : slot.cameraId,
      srtPort: slot.srtPort,
      latencyMs: slot.latencyMs,
      resolution: slot.resolution,
      fps: slot.fps,
      bitrateKbps: slot.bitrateKbps,
      networkOverride: slot.networkOverride
    }));
    try {
      await apiRequest(`/api/events/${ev.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ cameras: nextCameras })
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign camera.');
    }
  };

  const openOverride = (ev: EventDTO, slot: EventCameraAssignmentDTO) => {
    setOverrideTarget({ event: ev, slot });
    setOvMode(slot.networkOverride?.mode ?? ev.networkConfig?.mode ?? 'custom');
    setOvDest(slot.networkOverride?.destination ?? ev.networkConfig?.destinationHost ?? '');
    setOvPort(slot.networkOverride?.port ? String(slot.networkOverride.port) : '');
    setOvLatency(slot.networkOverride?.latencyMs ? String(slot.networkOverride.latencyMs) : '');
  };

  const saveOverride = async (clear = false) => {
    if (!overrideTarget) return;
    const { event: ev, slot: targetSlot } = overrideTarget;
    const nextCameras = ev.cameras.map((s) => ({
      slotIndex: s.slotIndex,
      role: s.role,
      obsSourceName: s.obsSourceName,
      cameraId: s.cameraId,
      srtPort: s.srtPort,
      latencyMs: s.latencyMs,
      resolution: s.resolution,
      fps: s.fps,
      bitrateKbps: s.bitrateKbps,
      networkOverride:
        s.slotIndex === targetSlot.slotIndex
          ? clear
            ? null
            : {
                mode: ovMode,
                destination: ovDest,
                addressFamily: 'ipv4',
                port: ovPort ? Number(ovPort) : null,
                latencyMs: ovLatency ? Number(ovLatency) : null
              }
          : s.networkOverride
    }));
    try {
      await apiRequest(`/api/events/${ev.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ cameras: nextCameras })
      });
      setFeedback(clear ? 'Cleared per-camera override.' : `Saved network override for slot ${targetSlot.slotIndex}.`);
      setOverrideTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save override.');
    }
  };

  const handleSwitchMode = async (ev: EventDTO, mode: NetworkMode) => {
    setError(null);
    try {
      await apiRequest(`/api/events/${ev.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          networkConfig: {
            mode,
            addressFamily: ev.networkConfig?.addressFamily ?? 'ipv4',
            latencyMs: ev.networkConfig?.latencyMs ?? 120,
            useMagicDns: ev.networkConfig?.useMagicDns ?? false
          }
        })
      });
      setFeedback(`Switched '${ev.name}' to ${mode.toUpperCase()} mode without changing camera identities or credentials.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch network mode.');
    }
  };

  const handleLifecycle = async (ev: EventDTO, action: 'start' | 'stop' | 'archive') => {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/events/${ev.id}/${action}`, { method: 'POST' });
      setFeedback(`Event '${ev.name}' ${action === 'start' ? 'started' : action === 'stop' ? 'stopped' : 'archived'}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action} event.`);
    }
  };

  const handleDeleteEvent = async (ev: EventDTO) => {
    if (!confirm(`Delete event '${ev.name}'?`)) return;
    await apiRequest(`/api/events/${ev.id}`, { method: 'DELETE' });
    await load();
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const roles = profileRoles.split(',').map((s) => s.trim()).filter(Boolean);
    if (roles.length === 0) return;
    await apiRequest('/api/profiles', {
      method: 'POST',
      body: JSON.stringify({
        name: profileName,
        slots: roles.map((role, idx) => ({
          slotIndex: idx + 1,
          role,
          defaultPort: 9001 + idx,
          resolution: '1280x720',
          fps: 60,
          bitrateKbps: 4000
        }))
      })
    });
    setProfileName('');
    setFeedback('Created custom event profile.');
    await load();
  };

  const handleDuplicateProfile = async (id: string) => {
    await apiRequest(`/api/profiles/${id}/duplicate`, { method: 'POST' });
    setFeedback('Duplicated profile.');
    await load();
  };

  const handleDeleteProfile = async (p: EventProfileDTO) => {
    if (!confirm(`Delete custom profile '${p.name}'?`)) return;
    try {
      await apiRequest(`/api/profiles/${p.id}`, { method: 'DELETE' });
      setFeedback(`Deleted profile '${p.name}'.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot delete profile.');
    }
  };

  const statusVariant = (s: EventDTO['status']) =>
    s === 'active' ? 'success' : s === 'ready' ? 'default' : s === 'stopped' ? 'warning' : 'muted';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Events &amp; Profiles</h2>
        <p className="text-sm text-muted-foreground">
          Built-in sports profiles (Football, Cricket, Volleyball, Basketball, Athletics) and custom layouts. Events keep immutable snapshots and support per-camera network overrides.
        </p>
      </div>

      {error && <Alert variant="danger">{error}</Alert>}
      {feedback && <Alert variant="success">{feedback}</Alert>}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-primary" />
            Create Event
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateEvent} className="grid gap-3 md:grid-cols-5">
            <div className="space-y-1 md:col-span-2">
              <Label>Event Name</Label>
              <Input value={eventName} onChange={(e) => setEventName(e.target.value)} placeholder="Inter-School Football Final" required />
            </div>
            <div className="space-y-1">
              <Label>Profile Template</Label>
              <Select value={selectedProfileId} onChange={(e) => setSelectedProfileId(e.target.value)}>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.slots.length} slots)
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Network Mode</Label>
              <Select value={networkMode} onChange={(e) => setNetworkMode(e.target.value as NetworkMode)}>
                <option value="lan">Local Network (LAN)</option>
                <option value="tailscale">Tailscale</option>
                <option value="public_internet">Public Internet</option>
                <option value="custom">Custom</option>
              </Select>
            </div>
            <div className="flex items-end">
              <Button type="submit" className="w-full">
                <Plus className="h-4 w-4" />
                Create Event
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {overrideTarget && (
        <Card className="border-primary/40">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-primary" />
                Per-Camera Override — {overrideTarget.event.name} / Slot {overrideTarget.slot.slotIndex} ({overrideTarget.slot.role})
              </CardTitle>
              <Button size="icon" variant="ghost" onClick={() => setOverrideTarget(null)}><X className="h-4 w-4" /></Button>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-5">
            <div className="space-y-1">
              <Label>Mode Override</Label>
              <Select value={ovMode} onChange={(e) => setOvMode(e.target.value as NetworkMode)}>
                <option value="lan">LAN</option>
                <option value="tailscale">Tailscale</option>
                <option value="public_internet">Public Internet</option>
                <option value="custom">Custom</option>
              </Select>
            </div>
            <div className="space-y-1 md:col-span-2">
              <Label>Destination IP / Hostname</Label>
              <Input value={ovDest} onChange={(e) => setOvDest(e.target.value)} placeholder="100.x.x.x or custom.example.com" />
            </div>
            <div className="space-y-1">
              <Label>Port (optional)</Label>
              <Input type="number" value={ovPort} onChange={(e) => setOvPort(e.target.value)} placeholder="9001" />
            </div>
            <div className="space-y-1">
              <Label>Latency ms (opt)</Label>
              <Input type="number" value={ovLatency} onChange={(e) => setOvLatency(e.target.value)} placeholder="120" />
            </div>
            <div className="flex gap-2 md:col-span-5">
              <Button size="sm" onClick={() => void saveOverride(false)} disabled={!ovDest}>Save Override</Button>
              <Button size="sm" variant="outline" onClick={() => void saveOverride(true)}>Clear Override</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {snapshotEvent && (
        <Card className="border-sky-500/30">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Immutable Snapshot — {snapshotEvent.name}</CardTitle>
              <Button size="icon" variant="ghost" onClick={() => setSnapshotEvent(null)}><X className="h-4 w-4" /></Button>
            </div>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-md border border-border bg-background p-3 font-mono text-xs">
              {JSON.stringify(snapshotEvent.snapshotJson, null, 2)}
            </pre>
          </CardContent>
        </Card>
      )}

      <div className="space-y-4">
        {events.map((ev) => (
          <Card key={ev.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    {ev.name}
                    <Badge variant={statusVariant(ev.status)}>{ev.status.toUpperCase()}</Badge>
                    <Badge variant={ev.networkConfig?.mode === 'tailscale' ? 'tailscale' : 'muted'}>
                      {ev.networkConfig?.mode?.replace('_', ' ').toUpperCase() ?? 'LAN'}
                    </Badge>
                  </CardTitle>
                  <CardDescription>
                    Profile: {ev.profileNameSnapshot} • Scene: <code>{ev.sceneName}</code> • Destination:{' '}
                    <code>{ev.networkConfig?.destinationHost ?? 'auto'}</code>
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="ghost" title="View snapshot" onClick={() => setSnapshotEvent(ev)}>
                    <Eye className="h-3.5 w-3.5" /> Snapshot
                  </Button>
                  {ev.status !== 'archived' && (
                    <Select
                      className="h-8 w-36 text-xs"
                      value={ev.networkConfig?.mode ?? 'lan'}
                      onChange={(e) => handleSwitchMode(ev, e.target.value as NetworkMode)}
                    >
                      <option value="lan">Switch: LAN</option>
                      <option value="tailscale">Switch: Tailscale</option>
                      <option value="public_internet">Switch: Public</option>
                      <option value="custom">Switch: Custom</option>
                    </Select>
                  )}
                  {(ev.status === 'ready' || ev.status === 'stopped') && (
                    <Button size="sm" onClick={() => handleLifecycle(ev, 'start')}>
                      <Play className="h-3.5 w-3.5" /> Start
                    </Button>
                  )}
                  {ev.status === 'active' && (
                    <Button size="sm" variant="destructive" onClick={() => handleLifecycle(ev, 'stop')}>
                      <Square className="h-3.5 w-3.5" /> Stop
                    </Button>
                  )}
                  {ev.status !== 'active' && ev.status !== 'archived' && (
                    <Button size="sm" variant="outline" onClick={() => handleLifecycle(ev, 'archive')}>
                      <Archive className="h-3.5 w-3.5" /> Archive
                    </Button>
                  )}
                  {ev.status !== 'active' && (
                    <Button size="sm" variant="ghost" onClick={() => handleDeleteEvent(ev)}>
                      <Trash2 className="h-3.5 w-3.5 text-red-400" />
                    </Button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-2 md:grid-cols-3">
                {ev.cameras.map((slot) => (
                  <div key={slot.id} className="rounded-md border border-border bg-secondary/30 p-3 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">Slot {slot.slotIndex}: {slot.role}</span>
                      <span className="font-mono text-muted-foreground">UDP {slot.srtPort ?? 'auto'}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] text-muted-foreground">{slot.obsSourceName}</span>
                      {slot.networkOverride && (
                        <Badge variant="tailscale">{slot.networkOverride.mode.toUpperCase()} Override</Badge>
                      )}
                    </div>
                    <Select
                      className="h-8 text-xs"
                      disabled={ev.status === 'archived' || ev.status === 'active'}
                      value={slot.cameraId ?? ''}
                      onChange={(e) => handleAssignCamera(ev, slot.slotIndex, e.target.value)}
                    >
                      <option value="">Unassigned</option>
                      {cameras.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.cameraCode} — {c.name}
                        </option>
                      ))}
                    </Select>
                    {slot.cameraId && ev.status !== 'archived' && (
                      <Button size="sm" variant="outline" className="w-full h-7 text-[11px]" onClick={() => openOverride(ev, slot)}>
                        <Sliders className="h-3 w-3" />
                        {slot.networkOverride ? `Edit Override (${slot.networkOverride.destination})` : 'Override Network Mode'}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Event Profiles ({profiles.length})</CardTitle>
          <CardDescription>Editing a profile never changes existing event snapshots.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            {profiles.map((p) => (
              <div key={p.id} className="rounded-md border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-sm">{p.name}</span>
                  <Badge variant={p.isBuiltIn ? 'default' : 'muted'}>
                    {p.isBuiltIn ? 'Built-in' : 'Custom'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {p.slots.length} slots: {p.slots.map((s) => s.role).join(', ')}
                </p>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => handleDuplicateProfile(p.id)}>
                    <Copy className="h-3.5 w-3.5" /> Duplicate
                  </Button>
                  {!p.isBuiltIn && (
                    <Button size="sm" variant="ghost" onClick={() => handleDeleteProfile(p)}>
                      <Trash2 className="h-3.5 w-3.5 text-red-400" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateProfile} className="grid gap-3 border-t border-border pt-4 md:grid-cols-4">
            <div className="space-y-1">
              <Label>New Custom Profile Name</Label>
              <Input value={profileName} onChange={(e) => setProfileName(e.target.value)} placeholder="Graduation Ceremony" required />
            </div>
            <div className="space-y-1 md:col-span-2">
              <Label>Camera Slot Roles (comma-separated)</Label>
              <Input value={profileRoles} onChange={(e) => setProfileRoles(e.target.value)} placeholder="Stage, Crowd, Podium, Wide" required />
            </div>
            <div className="flex items-end">
              <Button type="submit" variant="secondary" className="w-full">
                <Plus className="h-4 w-4" /> Add Profile
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
