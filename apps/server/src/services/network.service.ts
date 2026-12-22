import dgram from 'node:dgram';
import os from 'node:os';
import { eq } from 'drizzle-orm';
import { settings, type DrizzleDB } from '@srt/database';
import {
  isPrivateOrCgnatIpv4,
  NETWORK_MODE_LABELS,
  NETWORK_MODES,
  type NetworkInterfaceInfo,
  type NetworkMode,
  type PublicNetworkStatusDTO
} from '@srt/shared';
import type { TailscaleService } from './tailscale.service.js';
import type { LogService } from './log.service.js';

export interface StoredNetworkConfig {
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

const DEFAULT_CONFIG: StoredNetworkConfig = {
  defaultMode: 'lan',
  selectedInterface: null,
  lanHost: null,
  tailscaleManualHost: null,
  tailscaleUseMagicDns: false,
  publicIp: null,
  publicHostname: null,
  customDefaultHost: null,
  portRangeStart: 9001,
  portRangeEnd: 9099,
  defaultLatencyMs: 120,
  externalIpDiscoveryEnabled: false
};

export class NetworkService {
  constructor(
    private readonly db: DrizzleDB,
    private readonly tailscale: TailscaleService,
    private readonly log: LogService,
    private readonly options: {
      externalIpLookupUrl: string;
      envExternalIpDiscovery: boolean;
      defaultPortStart: number;
      defaultPortEnd: number;
      defaultLatencyMs: number;
    }
  ) {}

  getConfiguration(): StoredNetworkConfig {
    const row = this.db
      .select()
      .from(settings)
      .where(eq(settings.key, 'networkConfig'))
      .get();

    const base: StoredNetworkConfig = {
      ...DEFAULT_CONFIG,
      portRangeStart: this.options.defaultPortStart,
      portRangeEnd: this.options.defaultPortEnd,
      defaultLatencyMs: this.options.defaultLatencyMs,
      externalIpDiscoveryEnabled: this.options.envExternalIpDiscovery
    };

    if (!row) return base;
    try {
      const parsed = JSON.parse(row.valueJson) as Partial<StoredNetworkConfig>;
      return { ...base, ...parsed };
    } catch {
      return base;
    }
  }

  saveConfiguration(patch: Partial<StoredNetworkConfig>): StoredNetworkConfig {
    const current = this.getConfiguration();
    const updated: StoredNetworkConfig = { ...current, ...patch };
    if (updated.portRangeStart >= updated.portRangeEnd) {
      throw new Error('portRangeStart must be less than portRangeEnd');
    }

    const now = new Date().toISOString();
    const exists = this.db
      .select()
      .from(settings)
      .where(eq(settings.key, 'networkConfig'))
      .get();

    if (exists) {
      this.db
        .update(settings)
        .set({ valueJson: JSON.stringify(updated), updatedAt: now })
        .where(eq(settings.key, 'networkConfig'))
        .run();
    } else {
      this.db
        .insert(settings)
        .values({ key: 'networkConfig', valueJson: JSON.stringify(updated), updatedAt: now })
        .run();
    }

    this.log.info('network', 'Updated network configuration', {
      defaultMode: updated.defaultMode,
      selectedInterface: updated.selectedInterface,
      portRange: `${updated.portRangeStart}-${updated.portRangeEnd}`
    });
    return updated;
  }

  listInterfaces(): NetworkInterfaceInfo[] {
    const map = os.networkInterfaces();
    const result: NetworkInterfaceInfo[] = [];

    for (const [name, infos] of Object.entries(map)) {
      if (!infos) continue;
      for (const info of infos) {
        const family = info.family === 'IPv6' ? 'IPv6' : 'IPv4';
        const isTailscale =
          name.toLowerCase().includes('tailscale') ||
          (family === 'IPv4' && isPrivateOrCgnatIpv4(info.address).isCgnat);
        const isPrivateLan =
          family === 'IPv4' && !info.internal && !isTailscale && isPrivateOrCgnatIpv4(info.address).isPrivate;

        result.push({
          name,
          address: info.address,
          netmask: info.netmask,
          family,
          internal: info.internal,
          cidr: info.cidr ?? null,
          isTailscale,
          isRecommendedLan: isPrivateLan
        });
      }
    }

    return result.sort((a, b) => {
      if (a.isRecommendedLan !== b.isRecommendedLan) return a.isRecommendedLan ? -1 : 1;
      if (a.internal !== b.internal) return a.internal ? 1 : -1;
      if (a.family !== b.family) return a.family === 'IPv4' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  getRecommendedLanHost(preferredInterface?: string | null): { host: string; interfaceName: string | null } {
    const interfaces = this.listInterfaces();
    if (preferredInterface) {
      const match = interfaces.find(
        (i) => i.name === preferredInterface && i.family === 'IPv4' && !i.internal
      );
      if (match) return { host: match.address, interfaceName: match.name };
    }
    const recommended = interfaces.find((i) => i.isRecommendedLan);
    if (recommended) return { host: recommended.address, interfaceName: recommended.name };

    const anyExternal = interfaces.find((i) => !i.internal && i.family === 'IPv4' && !i.isTailscale);
    if (anyExternal) return { host: anyExternal.address, interfaceName: anyExternal.name };

    return { host: '127.0.0.1', interfaceName: null };
  }

  getModes() {
    return NETWORK_MODES.map((mode) => ({
      id: mode,
      label: NETWORK_MODE_LABELS[mode],
      requiresInternet: mode === 'public_internet' || mode === 'tailscale',
      supportsOffline: mode === 'lan' || mode === 'custom'
    }));
  }

  async resolveDestinationForMode(mode: NetworkMode, overrides?: {
    interfaceName?: string | null;
    manualHost?: string | null;
    useMagicDns?: boolean;
    publicHostname?: string | null;
  }): Promise<{ host: string; source: string; warnings: string[] }> {
    const cfg = this.getConfiguration();
    const warnings: string[] = [];

    if (mode === 'lan') {
      if (overrides?.manualHost) {
        return { host: overrides.manualHost, source: 'override', warnings };
      }
      if (cfg.lanHost) {
        return { host: cfg.lanHost, source: 'configured_lan', warnings };
      }
      const detected = this.getRecommendedLanHost(overrides?.interfaceName ?? cfg.selectedInterface);
      if (detected.host === '127.0.0.1') {
        warnings.push('No active non-loopback LAN IPv4 interface was detected. Connect Ethernet/Wi-Fi or set an IP manually.');
      }
      return { host: detected.host, source: detected.interfaceName ?? 'loopback', warnings };
    }

    if (mode === 'tailscale') {
      const ts = await this.tailscale.getPreferredAddress({
        useMagicDns: overrides?.useMagicDns ?? cfg.tailscaleUseMagicDns,
        manualHost: overrides?.manualHost ?? cfg.tailscaleManualHost
      });
      warnings.push(...ts.status.warnings);
      if (ts.host) {
        return { host: ts.host, source: `tailscale:${ts.source}`, warnings };
      }
      warnings.push('Tailscale address unavailable. Install/start Tailscale or set the 100.x.x.x address manually.');
      return { host: '100.0.0.1', source: 'unconfigured', warnings };
    }

    if (mode === 'public_internet') {
      const host =
        overrides?.publicHostname ??
        overrides?.manualHost ??
        cfg.publicHostname ??
        cfg.publicIp;
      if (host) {
        return { host, source: 'public_config', warnings };
      }
      warnings.push('No public IP or hostname is configured. Enter your public IP or DDNS hostname before sharing sender URLs.');
      return { host: 'stream.example.com', source: 'unconfigured', warnings };
    }

    // custom
    const customHost = overrides?.manualHost ?? cfg.customDefaultHost;
    return {
      host: customHost ?? '127.0.0.1',
      source: customHost ? 'custom' : 'unconfigured',
      warnings: customHost ? warnings : ['No custom destination host is set.']
    };
  }

  async checkUdpPortAvailable(port: number, bindAddress = '0.0.0.0'): Promise<{
    port: number;
    available: boolean;
    error: string | null;
  }> {
    return new Promise((resolve) => {
      const socket = dgram.createSocket('udp4');
      let settled = false;

      const finish = (available: boolean, error: string | null) => {
        if (settled) return;
        settled = true;
        try {
          socket.close();
        } catch {
          // ignore
        }
        resolve({ port, available, error });
      };

      socket.once('error', (err: NodeJS.ErrnoException) => {
        finish(false, err.code === 'EADDRINUSE' ? `UDP port ${port} is already in use.` : err.message);
      });

      try {
        socket.bind(port, bindAddress, () => {
          finish(true, null);
        });
      } catch (err) {
        finish(false, err instanceof Error ? err.message : String(err));
      }
    });
  }

  async discoverExternalIp(): Promise<string | null> {
    const cfg = this.getConfiguration();
    if (!cfg.externalIpDiscoveryEnabled) {
      return null;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(this.options.externalIpLookupUrl, {
        signal: controller.signal,
        headers: { accept: 'application/json, text/plain' }
      });
      clearTimeout(timeout);
      if (!res.ok) return null;
      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const body = (await res.json()) as { ip?: string };
        return body.ip?.trim() ?? null;
      }
      const text = (await res.text()).trim();
      return text.length > 0 && text.length < 64 ? text : null;
    } catch (err) {
      this.log.warn('network', 'External public IP discovery failed', {
        error: err instanceof Error ? err.message : String(err)
      });
      return null;
    }
  }

  async getPublicNetworkStatus(portsToForward: Array<{ cameraCode: string; port: number }> = []): Promise<PublicNetworkStatusDTO> {
    const cfg = this.getConfiguration();
    const detectedExternalIp = cfg.externalIpDiscoveryEnabled
      ? await this.discoverExternalIp()
      : null;

    const lanInfo = this.getRecommendedLanHost(cfg.selectedInterface);
    const warnings: string[] = [];

    let cgnatRisk: 'low' | 'possible' | 'unknown' = 'unknown';
    let cgnatReason: string | null = null;

    const checkIp = cfg.publicIp ?? detectedExternalIp;
    if (checkIp) {
      const cls = isPrivateOrCgnatIpv4(checkIp);
      if (cls.isValidIpv4 && (cls.isCgnat || cls.isPrivate)) {
        cgnatRisk = 'possible';
        cgnatReason = `Configured/detected IP ${checkIp} is in a private or carrier-grade NAT (100.64.0.0/10) range. Inbound router port forwarding will likely fail.`;
        warnings.push(cgnatReason);
      } else if (cls.isValidIpv4) {
        cgnatRisk = 'low';
        cgnatReason = 'Public IPv4 format looks globally routable, but ISP firewalls or double-NAT can still block inbound UDP.';
      }
    } else {
      warnings.push('No public IP or hostname configured. Enter one manually or enable optional external IP discovery.');
    }

    if (cfg.publicIp && detectedExternalIp && cfg.publicIp !== detectedExternalIp) {
      warnings.push(
        `Configured public IP (${cfg.publicIp}) differs from detected external IP (${detectedExternalIp}).`
      );
    }

    warnings.push(
      'Local UDP port checks cannot prove internet reachability. Always test from outside the production PC local network.',
      'SRT requires UDP forwarding (TCP forwarding alone will not work). Never forward OBS WebSocket port 4455.'
    );

    const probePorts = portsToForward.length > 0 ? portsToForward.map((p) => p.port) : [cfg.portRangeStart];
    const portChecks = await Promise.all(probePorts.slice(0, 8).map((p) => this.checkUdpPortAvailable(p)));
    const anyOccupied = portChecks.some((c) => !c.available);

    return {
      configuredIp: cfg.publicIp,
      configuredHostname: cfg.publicHostname,
      detectedExternalIp,
      externalDiscoveryEnabled: cfg.externalIpDiscoveryEnabled,
      cgnatRisk,
      cgnatReason,
      localPortStatus: anyOccupied ? 'occupied' : 'available',
      localFirewallStatus: 'unverified',
      publicAddressConfigured: Boolean(cfg.publicIp || cfg.publicHostname),
      externallyVerifiedReachability: 'unverified',
      warnings,
      portForwardingRules: portsToForward.map((item) => ({
        cameraCode: item.cameraCode,
        protocol: 'UDP' as const,
        externalPort: item.port,
        internalHost: lanInfo.host,
        internalPort: item.port
      })),
      checkedAt: new Date().toISOString()
    };
  }

  getFirewallInstructions(ports: number[]): {
    windows: string;
    macos: string;
    notes: string[];
  } {
    const portList = ports.length > 0 ? ports.join(',') : '9001-9099';
    return {
      windows: `New-NetFirewallRule -DisplayName "SRT Camera System UDP" -Direction Inbound -Action Allow -Protocol UDP -LocalPort ${portList}`,
      macos: '# In System Settings > Network > Firewall, allow OBS Studio incoming connections (or permit UDP ports in pf/firewall config).',
      notes: [
        'SRT uses UDP transport only; TCP rules alone are insufficient.',
        'For LAN Wi-Fi, disable wireless client/AP isolation on the router.',
        'Never expose OBS WebSocket (port 4455) in firewall or router port-forwarding rules.'
      ]
    };
  }
}
