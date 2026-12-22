import { useEffect, useState } from 'react';
import { Globe, Network, RefreshCw, Shield, Wifi } from 'lucide-react';
import type {
  NetworkInterfaceInfo,
  NetworkMode,
  PortAllocationDTO,
  PublicNetworkStatusDTO,
  TailscaleStatusDTO
} from '@srt/shared';
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select, StatusDot } from '@/components/ui';
import { apiRequest } from '@/services/api';

interface NetworkConfigState {
  defaultMode: NetworkMode;
  selectedInterface: string | null;
  lanHost: string | null;
  tailscaleManualHost: string | null;
  tailscaleUseMagicDns: boolean;
  publicIp: string | null;
  publicHostname: string | null;
  customDefaultHost: string | null;
  portRangeStart: number;
  portRangeEnd: number;
  defaultLatencyMs: number;
  externalIpDiscoveryEnabled: boolean;
}

interface NetworkStatusPayload {
  config: NetworkConfigState;
  recommendedLan: { host: string; interfaceName: string | null };
  tailscale: TailscaleStatusDTO;
  firewall: { windows: string; macos: string; notes: string[] };
}

export function NetworkPage() {
  const [tab, setTab] = useState<'general' | 'lan' | 'tailscale' | 'public' | 'custom'>('general');
  const [status, setStatus] = useState<NetworkStatusPayload | null>(null);
  const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [ports, setPorts] = useState<PortAllocationDTO[]>([]);
  const [publicStatus, setPublicStatus] = useState<PublicNetworkStatusDTO | null>(null);
  const [cfg, setCfg] = useState<NetworkConfigState | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    mode: string;
    destination: string;
    source: string;
    warnings: string[];
    localPortChecks: Array<{ port: number; available: boolean; error: string | null }>;
    note: string;
  } | null>(null);

  const load = async () => {
    try {
      const [st, ifaces, allocs, pub] = await Promise.all([
        apiRequest<NetworkStatusPayload>('/api/network/status'),
        apiRequest<NetworkInterfaceInfo[]>('/api/network/interfaces'),
        apiRequest<PortAllocationDTO[]>('/api/network/ports'),
        apiRequest<PublicNetworkStatusDTO>('/api/network/public/address')
      ]);
      setStatus(st);
      setCfg(st.config);
      setInterfaces(ifaces);
      setPorts(allocs);
      setPublicStatus(pub);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load network diagnostics.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const saveConfig = async () => {
    if (!cfg) return;
    setFeedback(null);
    setError(null);
    try {
      const saved = await apiRequest<NetworkConfigState>('/api/network/configuration', {
        method: 'POST',
        body: JSON.stringify(cfg)
      });
      setCfg(saved);
      setFeedback('Saved network configuration.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration.');
    }
  };

  const runTailscaleDiagnostics = async () => {
    const res = await apiRequest<TailscaleStatusDTO>('/api/network/tailscale/diagnostics', {
      method: 'POST'
    });
    setStatus((prev) => (prev ? { ...prev, tailscale: res } : prev));
    setFeedback('Refreshed Tailscale diagnostics.');
  };

  const runPublicTest = async () => {
    const res = await apiRequest<PublicNetworkStatusDTO>('/api/network/public/test', {
      method: 'POST'
    });
    setPublicStatus(res);
    setFeedback('Checked local UDP port availability and public configuration.');
  };

  const runModeTest = async (mode: NetworkMode) => {
    setError(null);
    const res = await apiRequest<{
      mode: string;
      destination: string;
      source: string;
      warnings: string[];
      localPortChecks: Array<{ port: number; available: boolean; error: string | null }>;
      note: string;
    }>('/api/network/test', {
      method: 'POST',
      body: JSON.stringify({ mode })
    });
    setTestResult(res);
    setFeedback(`Completed local UDP diagnostics for ${mode.toUpperCase()}.`);
  };

  const tabs = [
    { id: 'general', label: 'General & Ports' },
    { id: 'lan', label: 'Local LAN' },
    { id: 'tailscale', label: 'Tailscale' },
    { id: 'public', label: 'Public Internet' },
    { id: 'custom', label: 'Custom' }
  ] as const;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Network Management</h2>
          <p className="text-sm text-muted-foreground">
            First-class Version 1.0 support for Local LAN, Tailscale private network, and Public Internet SRT streaming.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void runModeTest(cfg?.defaultMode ?? 'lan')}>
            Test Local UDP Ports
          </Button>
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" onClick={saveConfig} disabled={!cfg}>
            Save Network Settings
          </Button>
        </div>
      </div>

      {error && <Alert variant="danger">{error}</Alert>}
      {feedback && <Alert variant="success">{feedback}</Alert>}
      {testResult && (
        <Card className="border-primary/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Local Port Test — {testResult.mode.toUpperCase()} ({testResult.destination})</CardTitle>
            <CardDescription>{testResult.note}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 text-xs">
            {testResult.localPortChecks.map((p) => (
              <Badge key={p.port} variant={p.available ? 'success' : 'danger'}>
                UDP {p.port}: {p.available ? 'Available' : p.error ?? 'Occupied'}
              </Badge>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {tabs.map((t) => (
          <Button
            key={t.id}
            size="sm"
            variant={tab === t.id ? 'default' : 'ghost'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {tab === 'general' && cfg && status && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Network className="h-4 w-4 text-primary" />
                Default Network Mode &amp; SRT Port Pool
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-4">
              <div className="space-y-1">
                <Label>Default Mode</Label>
                <Select
                  value={cfg.defaultMode}
                  onChange={(e) => setCfg({ ...cfg, defaultMode: e.target.value as NetworkMode })}
                >
                  <option value="lan">Local Network (LAN)</option>
                  <option value="tailscale">Tailscale</option>
                  <option value="public_internet">Public Internet</option>
                  <option value="custom">Custom</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Port Range Start</Label>
                <Input
                  type="number"
                  value={cfg.portRangeStart}
                  onChange={(e) => setCfg({ ...cfg, portRangeStart: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1">
                <Label>Port Range End</Label>
                <Input
                  type="number"
                  value={cfg.portRangeEnd}
                  onChange={(e) => setCfg({ ...cfg, portRangeEnd: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1">
                <Label>Default SRT Latency (ms)</Label>
                <Input
                  type="number"
                  value={cfg.defaultLatencyMs}
                  onChange={(e) => setCfg({ ...cfg, defaultLatencyMs: Number(e.target.value) })}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-primary" />
                Firewall Guidance (UDP Required)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div>
                <div className="mb-1 font-medium text-muted-foreground">Windows PowerShell (Run as Admin)</div>
                <pre className="overflow-x-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px]">
                  {status.firewall.windows}
                </pre>
              </div>
              <div>
                <div className="mb-1 font-medium text-muted-foreground">macOS</div>
                <pre className="overflow-x-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px]">
                  {status.firewall.macos}
                </pre>
              </div>
              {status.firewall.notes.map((n, i) => (
                <Alert key={i} variant="info">{n}</Alert>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>SRT Port Allocations ({ports.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {ports.length === 0 ? (
                <p className="text-xs text-muted-foreground">No ports allocated yet. Start an event to allocate UDP ports.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3">UDP Port</th>
                        <th className="py-2 pr-3">Camera</th>
                        <th className="py-2 pr-3">Event</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Local Socket</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {ports.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2 pr-3 font-mono">{p.port}</td>
                          <td className="py-2 pr-3">{p.cameraCode ?? p.cameraId}</td>
                          <td className="py-2 pr-3">{p.eventName ?? '—'}</td>
                          <td className="py-2 pr-3">
                            <Badge variant={p.status === 'active' ? 'success' : p.status === 'allocated' ? 'default' : 'muted'}>
                              {p.status}
                            </Badge>
                          </td>
                          <td className="py-2">{p.inUseLocally ? 'In use locally' : 'Available'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'lan' && cfg && status && (
        <div className="space-y-4">
          <Alert variant="info">
            LAN mode works completely offline without internet or Tailscale. Recommended: production PC on Ethernet, camera laptops on 5 GHz Wi-Fi with wireless client isolation disabled.
          </Alert>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wifi className="h-4 w-4 text-primary" />
                LAN Interface &amp; Address
              </CardTitle>
              <CardDescription>
                Recommended IP: <code>{status.recommendedLan.host}</code> ({status.recommendedLan.interfaceName ?? 'auto'})
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label>Preferred Network Interface</Label>
                <Select
                  value={cfg.selectedInterface ?? ''}
                  onChange={(e) => setCfg({ ...cfg, selectedInterface: e.target.value || null })}
                >
                  <option value="">Auto-detect recommended LAN</option>
                  {interfaces
                    .filter((i) => !i.internal && i.family === 'IPv4' && !i.isTailscale)
                    .map((i) => (
                      <option key={`${i.name}-${i.address}`} value={i.name}>
                        {i.name} — {i.address}
                      </option>
                    ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Manual LAN IP Override (optional)</Label>
                <Input
                  value={cfg.lanHost ?? ''}
                  onChange={(e) => setCfg({ ...cfg, lanHost: e.target.value || null })}
                  placeholder={status.recommendedLan.host}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Detected Network Interfaces</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Interface</th>
                      <th className="py-2 pr-3">Address</th>
                      <th className="py-2 pr-3">Family</th>
                      <th className="py-2">Classification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {interfaces.map((iface, idx) => (
                      <tr key={idx}>
                        <td className="py-2 pr-3 font-medium">{iface.name}</td>
                        <td className="py-2 pr-3 font-mono">{iface.address}</td>
                        <td className="py-2 pr-3">{iface.family}</td>
                        <td className="py-2">
                          {iface.isRecommendedLan ? (
                            <Badge variant="success">Recommended LAN</Badge>
                          ) : iface.isTailscale ? (
                            <Badge variant="tailscale">Tailscale</Badge>
                          ) : iface.internal ? (
                            <Badge variant="muted">Loopback</Badge>
                          ) : (
                            <Badge variant="muted">Other</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'tailscale' && cfg && status && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <Badge variant={status.tailscale.running ? 'success' : 'warning'}>
              {status.tailscale.installed
                ? status.tailscale.running
                  ? 'Tailscale Running'
                  : `Tailscale: ${status.tailscale.backendState}`
                : 'Tailscale Not Installed'}
            </Badge>
            <Button size="sm" variant="outline" onClick={runTailscaleDiagnostics}>
              <RefreshCw className="h-3.5 w-3.5" /> Run Tailscale Diagnostics
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2"><CardDescription>Installed</CardDescription><CardTitle>{status.tailscale.installed ? 'Yes' : 'No'}</CardTitle></CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardDescription>Service State</CardDescription><CardTitle className="flex items-center gap-2"><StatusDot color={status.tailscale.running ? 'green' : 'amber'} />{status.tailscale.running ? 'Running' : 'Stopped'}</CardTitle></CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardDescription>Tailscale IPv4</CardDescription><CardTitle className="font-mono text-base">{status.tailscale.ipv4 ?? 'Not detected'}</CardTitle></CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardDescription>Device Hostname</CardDescription><CardTitle className="text-base">{status.tailscale.hostname ?? '—'}</CardTitle></CardHeader>
              <CardContent className="text-[11px] font-mono text-muted-foreground">
                IPv6: {status.tailscale.ipv6 ?? '—'}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Tailscale Configuration</CardTitle>
              <CardDescription>
                Tailscale provides a private encrypted network layer. SRT encryption remains enabled independently. No tailnet admin API key is required.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label>Manual Tailscale IP / Hostname Fallback</Label>
                <Input
                  value={cfg.tailscaleManualHost ?? ''}
                  onChange={(e) => setCfg({ ...cfg, tailscaleManualHost: e.target.value || null })}
                  placeholder="100.x.x.x or production-pc.tailnet.ts.net"
                />
              </div>
              <div className="flex items-end gap-2 pb-2">
                <input
                  id="magicdns"
                  type="checkbox"
                  checked={cfg.tailscaleUseMagicDns}
                  onChange={(e) => setCfg({ ...cfg, tailscaleUseMagicDns: e.target.checked })}
                  className="h-4 w-4 rounded border-border"
                />
                <Label htmlFor="magicdns" className="text-foreground">
                  Prefer MagicDNS hostname ({status.tailscale.dnsName ?? 'none detected'})
                </Label>
              </div>
            </CardContent>
          </Card>

          {status.tailscale.peers.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Tailnet Peers ({status.tailscale.onlinePeerCount}/{status.tailscale.peerCount} online)</CardTitle>
                <CardDescription>Direct vs Relayed is only displayed when explicitly reported by Tailscale CLI; otherwise Unknown.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3">Device</th>
                        <th className="py-2 pr-3">Tailscale IP</th>
                        <th className="py-2 pr-3">Online</th>
                        <th className="py-2">Connectivity Type</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {status.tailscale.peers.map((peer, idx) => (
                        <tr key={idx}>
                          <td className="py-2 pr-3 font-medium">{peer.hostName}</td>
                          <td className="py-2 pr-3 font-mono">{peer.tailscaleIps[0] ?? '—'}</td>
                          <td className="py-2 pr-3">{peer.online ? 'Yes' : 'No'}</td>
                          <td className="py-2">
                            <Badge variant={peer.connectionType === 'direct' ? 'success' : peer.connectionType === 'relayed' ? 'warning' : 'muted'}>
                              {peer.connectionType === 'unknown' ? 'Unknown' : peer.connectionType}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {status.tailscale.warnings.map((w, i) => (
            <Alert key={i} variant="warning">{w}</Alert>
          ))}
          {status.tailscale.setupInstructions.length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-sm">Tailscale Setup Instructions</CardTitle></CardHeader>
              <CardContent>
                <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
                  {status.tailscale.setupInstructions.map((s, i) => <li key={i}>{s}</li>)}
                </ol>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {tab === 'public' && cfg && publicStatus && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Globe className="h-4 w-4 text-primary" />
                    Public Internet Configuration
                  </CardTitle>
                  <CardDescription>Requires UDP port forwarding on your router. Never forward OBS WebSocket (port 4455).</CardDescription>
                </div>
                <Button size="sm" variant="outline" onClick={runPublicTest}>
                  Check Local Ports &amp; Status
                </Button>
              </div>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label>Public IP Address (manual)</Label>
                <Input
                  value={cfg.publicIp ?? ''}
                  onChange={(e) => setCfg({ ...cfg, publicIp: e.target.value || null })}
                  placeholder="203.0.113.10"
                />
              </div>
              <div className="space-y-1">
                <Label>Public DNS / DDNS Hostname (optional)</Label>
                <Input
                  value={cfg.publicHostname ?? ''}
                  onChange={(e) => setCfg({ ...cfg, publicHostname: e.target.value || null })}
                  placeholder="stream.example.com"
                />
              </div>
              <div className="flex items-center gap-2 md:col-span-2">
                <input
                  id="ext-ip"
                  type="checkbox"
                  checked={cfg.externalIpDiscoveryEnabled}
                  onChange={(e) => setCfg({ ...cfg, externalIpDiscoveryEnabled: e.target.checked })}
                  className="h-4 w-4 rounded border-border"
                />
                <Label htmlFor="ext-ip" className="text-foreground">
                  Enable optional external public-IP discovery (disabled by default for offline safety)
                </Label>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card><CardHeader className="pb-2"><CardDescription>Local UDP Port</CardDescription><CardTitle className="text-base uppercase">{publicStatus.localPortStatus}</CardTitle></CardHeader></Card>
            <Card><CardHeader className="pb-2"><CardDescription>Local Firewall</CardDescription><CardTitle className="text-base uppercase">{publicStatus.localFirewallStatus}</CardTitle></CardHeader></Card>
            <Card><CardHeader className="pb-2"><CardDescription>CGNAT Risk</CardDescription><CardTitle className="text-base uppercase">{publicStatus.cgnatRisk}</CardTitle></CardHeader></Card>
            <Card><CardHeader className="pb-2"><CardDescription>External Reachability</CardDescription><CardTitle className="text-base uppercase">{publicStatus.externallyVerifiedReachability}</CardTitle></CardHeader></Card>
          </div>

          {publicStatus.portForwardingRules.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Router UDP Port Forwarding Rules</CardTitle></CardHeader>
              <CardContent>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Camera / Slot</th>
                      <th className="py-2 pr-3">Protocol</th>
                      <th className="py-2 pr-3">External Port</th>
                      <th className="py-2">Forward To</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {publicStatus.portForwardingRules.map((rule, i) => (
                      <tr key={i}>
                        <td className="py-2 pr-3 font-mono">{rule.cameraCode}</td>
                        <td className="py-2 pr-3">UDP</td>
                        <td className="py-2 pr-3 font-mono">{rule.externalPort}</td>
                        <td className="py-2 font-mono">{rule.internalHost}:{rule.internalPort}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}

          {publicStatus.warnings.map((w, i) => (
            <Alert key={i} variant="warning">{w}</Alert>
          ))}
        </div>
      )}

      {tab === 'custom' && cfg && (
        <Card>
          <CardHeader>
            <CardTitle>Custom Destination Mode</CardTitle>
            <CardDescription>Specify any custom destination IP or hostname for camera SRT senders.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="max-w-md space-y-1">
              <Label>Default Custom Host / IP</Label>
              <Input
                value={cfg.customDefaultHost ?? ''}
                onChange={(e) => setCfg({ ...cfg, customDefaultHost: e.target.value || null })}
                placeholder="srt-ingest.internal"
              />
            </div>
            <Alert variant="info">
              Individual cameras can also override the event network mode inside Event settings without affecting other cameras.
            </Alert>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
