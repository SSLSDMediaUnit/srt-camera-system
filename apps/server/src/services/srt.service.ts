import crypto from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { cameras, events, srtPorts, type DrizzleDB } from '@srt/database';
import {
  DEFAULT_SRT_LATENCY_MS,
  type CameraConnectionDetailsDTO,
  type NetworkMode,
  type PortAllocationDTO
} from '@srt/shared';
import { conflict } from '../utils/errors.js';
import type { NetworkService } from './network.service.js';
import type { LogService } from './log.service.js';

export interface SrtUrlOptions {
  host: string;
  port: number;
  mode: 'caller' | 'listener';
  latencyMs?: number;
  passphrase: string;
  pbkeylen?: 16 | 24 | 32;
}

/**
 * Pure SRT URL builder following OBS/FFmpeg libsrt syntax.
 * Always accepts an explicit destination host (never assumes LAN).
 */
export function buildSrtUrl(opts: SrtUrlOptions): string {
  const latencyUs = Math.round((opts.latencyMs ?? DEFAULT_SRT_LATENCY_MS) * 1000);
  const pbkeylen = opts.pbkeylen ?? 32;
  const hostFormatted =
    opts.host.includes(':') && !opts.host.startsWith('[') ? `[${opts.host}]` : opts.host;
  const bindHost = opts.mode === 'listener' ? '0.0.0.0' : hostFormatted;

  const params = new URLSearchParams({
    mode: opts.mode,
    latency: String(latencyUs),
    transtype: 'live',
    pbkeylen: String(pbkeylen),
    passphrase: opts.passphrase
  });

  if (opts.mode === 'listener') {
    params.set('timeout', '5000000');
  }

  return `srt://${bindHost}:${opts.port}?${params.toString()}`;
}

export class SRTService {
  constructor(
    private readonly db: DrizzleDB,
    private readonly network: NetworkService,
    private readonly log: LogService
  ) {}

  async listAllocations(): Promise<PortAllocationDTO[]> {
    const rows = this.db.select().from(srtPorts).orderBy(asc(srtPorts.port)).all();
    const camMap = new Map(
      this.db.select({ id: cameras.id, code: cameras.cameraCode }).from(cameras).all().map((c) => [c.id, c.code])
    );
    const eventMap = new Map(
      this.db.select({ id: events.id, name: events.name }).from(events).all().map((e) => [e.id, e.name])
    );

    const activeUniquePorts = [...new Set(rows.filter((r) => r.status !== 'released').map((r) => r.port))];
    const localChecks = await Promise.all(
      activeUniquePorts.map(async (p) => [p, !(await this.network.checkUdpPortAvailable(p)).available] as const)
    );
    const inUseMap = new Map<number, boolean>(localChecks);

    return rows.map((r) => ({
      id: r.id,
      port: r.port,
      cameraId: r.cameraId,
      cameraCode: camMap.get(r.cameraId) ?? null,
      eventId: r.eventId,
      eventName: r.eventId ? (eventMap.get(r.eventId) ?? null) : null,
      status: r.status as 'allocated' | 'active' | 'released',
      inUseLocally: inUseMap.get(r.port) ?? false,
      allocatedAt: r.allocatedAt,
      releasedAt: r.releasedAt
    }));
  }

  allocatePort(options: {
    cameraId: string;
    eventId?: string | null;
    preferredPort?: number | null;
    rangeStart?: number;
    rangeEnd?: number;
  }): number {
    const cfg = this.network.getConfiguration();
    const start = options.rangeStart ?? cfg.portRangeStart;
    const end = options.rangeEnd ?? cfg.portRangeEnd;

    // Reuse existing non-released port for same event+camera if already allocated
    if (options.eventId) {
      const existing = this.db
        .select()
        .from(srtPorts)
        .where(
          and(
            eq(srtPorts.eventId, options.eventId),
            eq(srtPorts.cameraId, options.cameraId),
            inArray(srtPorts.status, ['allocated', 'active'])
          )
        )
        .get();

      if (existing) {
        if (!options.preferredPort || existing.port === options.preferredPort) {
          return existing.port;
        }
        // Release previous before reallocating preferred port
        this.db
          .update(srtPorts)
          .set({ status: 'released', releasedAt: new Date().toISOString() })
          .where(eq(srtPorts.id, existing.id))
          .run();
      }
    }

    const activeRows = this.db
      .select()
      .from(srtPorts)
      .where(inArray(srtPorts.status, ['allocated', 'active']))
      .all();

    const usedPorts = new Set(activeRows.map((r) => r.port));

    let chosenPort: number | null = null;
    if (options.preferredPort) {
      if (usedPorts.has(options.preferredPort)) {
        throw conflict(`SRT UDP port ${options.preferredPort} is already allocated to another camera.`);
      }
      chosenPort = options.preferredPort;
    } else {
      for (let p = start; p <= end; p++) {
        if (!usedPorts.has(p)) {
          chosenPort = p;
          break;
        }
      }
    }

    if (chosenPort === null) {
      throw conflict(`No free SRT UDP ports available in range ${start}-${end}.`);
    }

    this.db
      .insert(srtPorts)
      .values({
        id: crypto.randomUUID(),
        port: chosenPort,
        cameraId: options.cameraId,
        eventId: options.eventId ?? null,
        status: 'allocated',
        allocatedAt: new Date().toISOString(),
        releasedAt: null
      })
      .run();

    this.log.info('srt', 'Allocated SRT UDP port', {
      port: chosenPort,
      cameraId: options.cameraId,
      eventId: options.eventId ?? null
    });
    return chosenPort;
  }

  markEventPortsActive(eventId: string): void {
    this.db
      .update(srtPorts)
      .set({ status: 'active' })
      .where(and(eq(srtPorts.eventId, eventId), eq(srtPorts.status, 'allocated')))
      .run();
  }

  releaseEventPorts(eventId: string): number {
    const now = new Date().toISOString();
    const res = this.db
      .update(srtPorts)
      .set({ status: 'released', releasedAt: now })
      .where(and(eq(srtPorts.eventId, eventId), inArray(srtPorts.status, ['allocated', 'active'])))
      .run();

    if (res.changes > 0) {
      this.log.info('srt', 'Released SRT UDP ports for event', {
        eventId,
        count: res.changes
      });
    }
    return res.changes;
  }

  buildConnectionDetails(params: {
    cameraId: string;
    cameraCode: string;
    cameraName: string;
    username: string;
    networkMode: NetworkMode;
    destination: string;
    port: number;
    latencyMs: number;
    passphrase: string;
    pbkeylen: 16 | 24 | 32;
    warnings?: string[];
  }): CameraConnectionDetailsDTO {
    this.log.registerSecret(params.passphrase);

    const senderUrl = buildSrtUrl({
      host: params.destination,
      port: params.port,
      mode: 'caller',
      latencyMs: params.latencyMs,
      passphrase: params.passphrase,
      pbkeylen: params.pbkeylen
    });

    const listenerUrl = buildSrtUrl({
      host: params.destination,
      port: params.port,
      mode: 'listener',
      latencyMs: params.latencyMs,
      passphrase: params.passphrase,
      pbkeylen: params.pbkeylen
    });

    const obsInstructions = [
      `On the ${params.cameraName} (${params.cameraCode}) laptop, open OBS Studio.`,
      'Go to Settings → Stream → Service: Custom…',
      'Paste the generated SRT Sender URL (mode=caller) into the Server field (leave Stream Key empty).',
      'Alternatively, use Settings → Output → Recording/Streaming (Custom Output FFmpeg, format: mpegts) with the same SRT URL if your OBS build prefers FFmpeg output.',
      'Confirm encryption (pbkeylen + passphrase) matches the production PC listener exactly.',
      `Ensure outbound UDP traffic to ${params.destination}:${params.port} is permitted.`,
      'Click Start Streaming and verify the feed appears in the production dashboard.'
    ];

    const warnings = [
      ...(params.warnings ?? []),
      'Validate SRT URL query parameters against your installed OBS/FFmpeg build before going live.',
      'Keep this passphrase confidential; OBS may store SRT URLs on disk in its profile directory.'
    ];

    if (params.networkMode === 'public_internet') {
      warnings.push(
        `Public Internet mode requires router UDP port forwarding: External UDP ${params.port} → Production PC UDP ${params.port}.`
      );
    }
    if (params.networkMode === 'tailscale') {
      warnings.push(
        'Tailscale mode requires both devices to be authorised on the same tailnet. SRT encryption remains enabled independently.'
      );
    }

    return {
      cameraId: params.cameraId,
      cameraCode: params.cameraCode,
      cameraName: params.cameraName,
      username: params.username,
      networkMode: params.networkMode,
      destination: params.destination,
      port: params.port,
      latencyMs: params.latencyMs,
      protocol: 'SRT',
      senderMode: 'caller',
      receiverMode: 'listener',
      encryptionEnabled: true,
      pbkeylen: params.pbkeylen,
      passphrase: params.passphrase,
      senderUrl,
      listenerUrl,
      obsInstructions,
      warnings
    };
  }
}
