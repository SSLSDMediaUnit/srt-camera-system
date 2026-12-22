import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { TailscaleStatusDTO } from '@srt/shared';
import type { LogService } from './log.service.js';

const execFileAsync = promisify(execFile);

export interface TailscaleRawPeer {
  HostName?: string;
  DNSName?: string;
  TailscaleIPs?: string[];
  Online?: boolean;
  Relay?: string;
  CurAddr?: string;
  Active?: boolean;
}

export interface TailscaleRawStatus {
  BackendState?: string;
  Version?: string;
  Self?: {
    HostName?: string;
    DNSName?: string;
    TailscaleIPs?: string[];
  };
  CurrentTailnet?: {
    Name?: string;
    MagicDNSSuffix?: string;
  };
  Peer?: Record<string, TailscaleRawPeer>;
}

/**
 * Pure parser exposed for deterministic unit testing without calling the CLI.
 */
export function parseTailscaleStatusJson(
  raw: TailscaleRawStatus,
  cliPath: string
): TailscaleStatusDTO {
  const backendState = raw.BackendState ?? 'Unknown';
  const running = backendState === 'Running';
  const selfIps = raw.Self?.TailscaleIPs ?? [];
  const ipv4 = selfIps.find((ip) => ip.includes('.')) ?? null;
  const ipv6 = selfIps.find((ip) => ip.includes(':')) ?? null;
  const hostname = raw.Self?.HostName ?? null;
  const dnsName = raw.Self?.DNSName ? raw.Self.DNSName.replace(/\.$/, '') : null;
  const tailnetName = raw.CurrentTailnet?.Name ?? raw.CurrentTailnet?.MagicDNSSuffix ?? null;

  const peerEntries = Object.values(raw.Peer ?? {});
  const peers = peerEntries.map((p) => {
    let connectionType: 'direct' | 'relayed' | 'unknown' = 'unknown';
    // Only report direct/relayed when the CLI explicitly exposes active path state
    if (p.Active) {
      if (p.CurAddr && p.CurAddr.trim().length > 0) {
        connectionType = 'direct';
      } else if (p.Relay && p.Relay.trim().length > 0) {
        connectionType = 'relayed';
      }
    }
    return {
      hostName: p.HostName ?? 'unknown-device',
      dnsName: p.DNSName ? p.DNSName.replace(/\.$/, '') : null,
      tailscaleIps: p.TailscaleIPs ?? [],
      online: Boolean(p.Online),
      connectionType,
      relay: p.Relay && p.Relay.trim().length > 0 ? p.Relay : null
    };
  });

  const warnings: string[] = [];
  const setupInstructions: string[] = [];

  if (!running) {
    warnings.push(`Tailscale service state is '${backendState}'. Start and sign in to Tailscale.`);
    setupInstructions.push(
      'Open the Tailscale client on the production PC and sign in to your tailnet.',
      'Ensure camera laptops are installed, signed in, and authorised on the same tailnet.',
      'Allow UDP SRT ports (e.g. 9001-9099) in your tailnet ACL/grants and OS firewall.'
    );
  } else if (!ipv4) {
    warnings.push('Tailscale is running but no Tailscale IPv4 address (100.x.x.x) was detected.');
  }

  const relayedActiveCount = peers.filter((p) => p.connectionType === 'relayed').length;
  if (relayedActiveCount > 0) {
    warnings.push(
      `${relayedActiveCount} active peer(s) currently appear to use a DERP relay. Relayed links may add latency and limit multi-camera bitrate.`
    );
  }

  return {
    installed: true,
    running,
    backendState,
    cliPath,
    ipv4,
    ipv6,
    hostname,
    dnsName,
    tailnetName,
    connectivity: running && Boolean(ipv4) ? 'available' : 'unavailable',
    peerCount: peers.length,
    onlinePeerCount: peers.filter((p) => p.online).length,
    peers,
    warnings,
    setupInstructions,
    checkedAt: new Date().toISOString()
  };
}

/**
 * Isolated Tailscale integration service.
 * Never depends on SRTService and never throws when Tailscale is absent.
 * Does NOT require any tailnet administrator API key.
 */
export class TailscaleService {
  private readonly cliCandidates: string[];

  constructor(
    private readonly log: LogService,
    configuredCliPath?: string
  ) {
    this.cliCandidates = [];
    if (configuredCliPath && configuredCliPath.trim().length > 0) {
      this.cliCandidates.push(configuredCliPath.trim());
    }
    this.cliCandidates.push('tailscale');
    if (process.platform === 'win32') {
      this.cliCandidates.push('C:\\Program Files\\Tailscale\\tailscale.exe');
    } else if (process.platform === 'darwin') {
      this.cliCandidates.push(
        '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
        '/opt/homebrew/bin/tailscale',
        '/usr/local/bin/tailscale'
      );
    }
  }

  private async runCli(args: string[]): Promise<{ stdout: string; cliPath: string } | null> {
    for (const candidate of this.cliCandidates) {
      try {
        const { stdout } = await execFileAsync(candidate, args, {
          timeout: 5000,
          windowsHide: true
        });
        return { stdout, cliPath: candidate };
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') {
          continue;
        }
        // Binary exists but returned non-zero (e.g. stopped/logged out)
        const stdout = (err as { stdout?: string }).stdout ?? '';
        if (stdout.trim().startsWith('{')) {
          return { stdout, cliPath: candidate };
        }
        return { stdout: '', cliPath: candidate };
      }
    }
    return null;
  }

  async getStatus(): Promise<TailscaleStatusDTO> {
    const result = await this.runCli(['status', '--json']);
    if (!result) {
      return {
        installed: false,
        running: false,
        backendState: 'NotInstalled',
        cliPath: null,
        ipv4: null,
        ipv6: null,
        hostname: null,
        dnsName: null,
        tailnetName: null,
        connectivity: 'unavailable',
        peerCount: 0,
        onlinePeerCount: 0,
        peers: [],
        warnings: [
          'Tailscale CLI was not detected on this production PC. LAN mode remains fully available.'
        ],
        setupInstructions: [
          'Install Tailscale from https://tailscale.com/download on the production PC and every camera laptop.',
          'Sign all devices into the same tailnet and verify they are authorised.',
          'If Tailscale is installed in a custom path, set TAILSCALE_CLI_PATH in .env.',
          'Alternatively, enter the production PC Tailscale IP manually in Network Management.'
        ],
        checkedAt: new Date().toISOString()
      };
    }

    if (!result.stdout.trim()) {
      return {
        installed: true,
        running: false,
        backendState: 'StoppedOrUnavailable',
        cliPath: result.cliPath,
        ipv4: null,
        ipv6: null,
        hostname: null,
        dnsName: null,
        tailnetName: null,
        connectivity: 'unavailable',
        peerCount: 0,
        onlinePeerCount: 0,
        peers: [],
        warnings: [
          'Tailscale appears to be installed, but local status could not be retrieved. Ensure the Tailscale service is running.'
        ],
        setupInstructions: [
          'Start the Tailscale service / desktop app on this PC.',
          'Verify `tailscale status` runs cleanly in a terminal.'
        ],
        checkedAt: new Date().toISOString()
      };
    }

    try {
      const parsed = JSON.parse(result.stdout) as TailscaleRawStatus;
      return parseTailscaleStatusJson(parsed, result.cliPath);
    } catch (err) {
      this.log.warn('tailscale', 'Failed to parse tailscale status JSON', {
        error: err instanceof Error ? err.message : String(err)
      });
      return {
        installed: true,
        running: false,
        backendState: 'ParseError',
        cliPath: result.cliPath,
        ipv4: null,
        ipv6: null,
        hostname: null,
        dnsName: null,
        tailnetName: null,
        connectivity: 'unavailable',
        peerCount: 0,
        onlinePeerCount: 0,
        peers: [],
        warnings: ['Could not parse Tailscale CLI status output. Enter the address manually if needed.'],
        setupInstructions: ['Verify your Tailscale version supports `tailscale status --json`.'],
        checkedAt: new Date().toISOString()
      };
    }
  }

  async getPreferredAddress(options?: {
    useMagicDns?: boolean;
    manualHost?: string | null;
  }): Promise<{ host: string | null; source: 'magicdns' | 'ipv4' | 'manual' | 'none'; status: TailscaleStatusDTO }> {
    const status = await this.getStatus();
    if (options?.useMagicDns && status.dnsName) {
      return { host: status.dnsName, source: 'magicdns', status };
    }
    if (status.ipv4) {
      return { host: status.ipv4, source: 'ipv4', status };
    }
    if (options?.manualHost) {
      return { host: options.manualHost, source: 'manual', status };
    }
    return { host: null, source: 'none', status };
  }
}
