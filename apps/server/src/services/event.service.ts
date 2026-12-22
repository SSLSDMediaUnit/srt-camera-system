import crypto from 'node:crypto';
import { asc, desc, eq } from 'drizzle-orm';
import {
  cameraNetworkOverrides,
  cameras,
  eventCameras,
  eventNetworkConfigs,
  events,
  type DrizzleDB
} from '@srt/database';
import {
  EVENT_TRANSITIONS,
  formatObsSourceName,
  type AddressFamily,
  type CameraConnectionDetailsDTO,
  type EventCameraAssignmentDTO,
  type EventDTO,
  type EventNetworkConfigDTO,
  type EventStatus,
  type FeedStatus,
  type NetworkMode
} from '@srt/shared';
import { badRequest, notFound } from '../utils/errors.js';
import type { ProfileService } from './profile.service.js';
import type { CameraService } from './camera.service.js';
import type { CredentialService } from './credential.service.js';
import type { NetworkService } from './network.service.js';
import type { SRTService } from './srt.service.js';
import type { OBSService } from './obs.service.js';
import type { LogService } from './log.service.js';

export interface EventCameraInput {
  slotIndex: number;
  role: string;
  obsSourceName?: string;
  cameraId?: string | null;
  srtPort?: number | null;
  latencyMs?: number;
  resolution?: string;
  fps?: number;
  bitrateKbps?: number;
  networkOverride?: {
    mode: NetworkMode;
    destination: string;
    addressFamily?: AddressFamily;
    port?: number | null;
    latencyMs?: number | null;
  } | null;
}

export interface EventNetworkInput {
  mode: NetworkMode;
  interfaceName?: string | null;
  destinationHost?: string;
  addressFamily?: AddressFamily;
  portRangeStart?: number;
  portRangeEnd?: number;
  latencyMs?: number;
  useMagicDns?: boolean;
  publicHostname?: string | null;
  notes?: string | null;
}

export class EventService {
  constructor(
    private readonly db: DrizzleDB,
    private readonly profiles: ProfileService,
    private readonly cameraService: CameraService,
    private readonly credentials: CredentialService,
    private readonly network: NetworkService,
    private readonly srt: SRTService,
    private readonly obs: OBSService,
    private readonly log: LogService
  ) {}

  private hydrate(row: typeof events.$inferSelect): EventDTO {
    const netRow = this.db
      .select()
      .from(eventNetworkConfigs)
      .where(eq(eventNetworkConfigs.eventId, row.id))
      .get();

    const overrides = this.db
      .select()
      .from(cameraNetworkOverrides)
      .where(eq(cameraNetworkOverrides.eventId, row.id))
      .all();
    const overrideByCam = new Map(overrides.map((o) => [o.cameraId, o]));

    const camRows = this.db
      .select()
      .from(eventCameras)
      .where(eq(eventCameras.eventId, row.id))
      .orderBy(asc(eventCameras.slotIndex))
      .all();

    const allCams = new Map(
      this.db
        .select({ id: cameras.id, code: cameras.cameraCode, name: cameras.name })
        .from(cameras)
        .all()
        .map((c) => [c.id, c])
    );

    const hydratedCameras: EventCameraAssignmentDTO[] = camRows.map((c) => {
      const cam = c.cameraId ? allCams.get(c.cameraId) : undefined;
      const ov = c.cameraId ? overrideByCam.get(c.cameraId) : undefined;
      return {
        id: c.id,
        eventId: c.eventId,
        slotIndex: c.slotIndex,
        role: c.role,
        obsSourceName: c.obsSourceName,
        cameraId: c.cameraId,
        cameraCode: cam?.code ?? null,
        cameraName: cam?.name ?? null,
        srtPort: c.srtPort,
        latencyMs: c.latencyMs,
        resolution: c.resolution,
        fps: c.fps,
        bitrateKbps: c.bitrateKbps,
        networkOverride: ov
          ? {
              mode: ov.mode as NetworkMode,
              destination: ov.destination,
              addressFamily: ov.addressFamily as AddressFamily,
              port: ov.port,
              latencyMs: ov.latencyMs
            }
          : null,
        feedStatus: c.feedStatus as FeedStatus,
        lastConnectedAt: c.lastConnectedAt
      };
    });

    const netConfig: EventNetworkConfigDTO | null = netRow
      ? {
          id: netRow.id,
          eventId: netRow.eventId,
          mode: netRow.mode as NetworkMode,
          interfaceName: netRow.interfaceName,
          destinationHost: netRow.destinationHost,
          addressFamily: netRow.addressFamily as AddressFamily,
          portRangeStart: netRow.portRangeStart,
          portRangeEnd: netRow.portRangeEnd,
          latencyMs: netRow.latencyMs,
          useMagicDns: netRow.useMagicDns,
          publicHostname: netRow.publicHostname,
          notes: netRow.notes,
          updatedAt: netRow.updatedAt
        }
      : null;

    let snapshotJson: Record<string, unknown> = {};
    try {
      snapshotJson = JSON.parse(row.snapshotJson) as Record<string, unknown>;
    } catch {
      snapshotJson = {};
    }

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      profileId: row.profileId,
      profileNameSnapshot: row.profileNameSnapshot,
      sceneName: row.sceneName,
      status: row.status as EventStatus,
      snapshotJson,
      networkConfig: netConfig,
      cameras: hydratedCameras,
      startedAt: row.startedAt,
      stoppedAt: row.stoppedAt,
      archivedAt: row.archivedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt
    };
  }

  list(): EventDTO[] {
    const rows = this.db.select().from(events).orderBy(desc(events.createdAt)).all();
    return rows.map((r) => this.hydrate(r));
  }

  getById(id: string): EventDTO {
    const row = this.db.select().from(events).where(eq(events.id, id)).get();
    if (!row) throw notFound(`Event ${id} not found.`);
    return this.hydrate(row);
  }

  getActiveEvent(): EventDTO | null {
    const row = this.db.select().from(events).where(eq(events.status, 'active')).get();
    return row ? this.hydrate(row) : null;
  }

  async create(input: {
    name: string;
    description?: string | null;
    profileId?: string | null;
    sceneName?: string;
    networkConfig: EventNetworkInput;
    cameras?: EventCameraInput[];
  }): Promise<EventDTO> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const globalNet = this.network.getConfiguration();

    const profile = input.profileId ? this.profiles.getById(input.profileId) : null;
    const profileNameSnapshot = profile?.name ?? 'Custom';
    const sanitizedSlug = input.name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28);
    const sceneName =
      input.sceneName ??
      (profile
        ? profile.sceneNameTemplate.replace('{NAME}', sanitizedSlug || 'LIVE')
        : `EVENT_${sanitizedSlug || 'LIVE'}`);

    const resolvedDest = await this.network.resolveDestinationForMode(input.networkConfig.mode, {
      interfaceName: input.networkConfig.interfaceName,
      manualHost: input.networkConfig.destinationHost,
      useMagicDns: input.networkConfig.useMagicDns,
      publicHostname: input.networkConfig.publicHostname
    });

    const slots: EventCameraInput[] =
      input.cameras && input.cameras.length > 0
        ? input.cameras
        : profile
          ? profile.slots.map((s) => ({
              slotIndex: s.slotIndex,
              role: s.role,
              obsSourceName: s.obsSourceName,
              cameraId: s.defaultCameraId,
              srtPort: s.defaultPort,
              latencyMs: input.networkConfig.latencyMs ?? globalNet.defaultLatencyMs,
              resolution: s.resolution,
              fps: s.fps,
              bitrateKbps: s.bitrateKbps
            }))
          : [
              {
                slotIndex: 1,
                role: 'Main',
                latencyMs: input.networkConfig.latencyMs ?? globalNet.defaultLatencyMs,
                resolution: '1280x720',
                fps: 60,
                bitrateKbps: 4000
              }
            ];

    // Snapshot captures immutable template state at creation time
    const snapshot = {
      profileName: profileNameSnapshot,
      capturedAt: now,
      sceneName,
      networkMode: input.networkConfig.mode,
      slots: slots.map((s) => ({
        slotIndex: s.slotIndex,
        role: s.role,
        obsSourceName: s.obsSourceName ?? formatObsSourceName(s.slotIndex, s.role),
        resolution: s.resolution ?? '1280x720',
        fps: s.fps ?? 60,
        bitrateKbps: s.bitrateKbps ?? 4000
      }))
    };

    const status: EventStatus = slots.some((s) => Boolean(s.cameraId)) ? 'ready' : 'draft';

    this.db
      .insert(events)
      .values({
        id,
        name: input.name,
        description: input.description ?? null,
        profileId: profile?.id ?? null,
        profileNameSnapshot,
        sceneName,
        status,
        snapshotJson: JSON.stringify(snapshot),
        startedAt: null,
        stoppedAt: null,
        archivedAt: null,
        createdAt: now,
        updatedAt: now
      })
      .run();

    this.db
      .insert(eventNetworkConfigs)
      .values({
        id: crypto.randomUUID(),
        eventId: id,
        mode: input.networkConfig.mode,
        interfaceName: input.networkConfig.interfaceName ?? globalNet.selectedInterface,
        destinationHost: input.networkConfig.destinationHost ?? resolvedDest.host,
        addressFamily: input.networkConfig.addressFamily ?? 'ipv4',
        portRangeStart: input.networkConfig.portRangeStart ?? globalNet.portRangeStart,
        portRangeEnd: input.networkConfig.portRangeEnd ?? globalNet.portRangeEnd,
        latencyMs: input.networkConfig.latencyMs ?? globalNet.defaultLatencyMs,
        useMagicDns: Boolean(input.networkConfig.useMagicDns),
        publicHostname: input.networkConfig.publicHostname ?? globalNet.publicHostname,
        notes: input.networkConfig.notes ?? null,
        updatedAt: now
      })
      .run();

    for (const slot of slots) {
      this.db
        .insert(eventCameras)
        .values({
          id: crypto.randomUUID(),
          eventId: id,
          slotIndex: slot.slotIndex,
          role: slot.role,
          obsSourceName: slot.obsSourceName ?? formatObsSourceName(slot.slotIndex, slot.role),
          cameraId: slot.cameraId ?? null,
          srtPort: slot.srtPort ?? null,
          latencyMs: slot.latencyMs ?? globalNet.defaultLatencyMs,
          resolution: slot.resolution ?? '1280x720',
          fps: slot.fps ?? 60,
          bitrateKbps: slot.bitrateKbps ?? 4000,
          feedStatus: 'inactive',
          lastConnectedAt: null
        })
        .run();

      if (slot.cameraId && slot.networkOverride) {
        this.db
          .insert(cameraNetworkOverrides)
          .values({
            id: crypto.randomUUID(),
            eventId: id,
            cameraId: slot.cameraId,
            mode: slot.networkOverride.mode,
            destination: slot.networkOverride.destination,
            addressFamily: slot.networkOverride.addressFamily ?? 'ipv4',
            port: slot.networkOverride.port ?? null,
            latencyMs: slot.networkOverride.latencyMs ?? null,
            updatedAt: now
          })
          .run();
      }
    }

    this.log.info('events', 'Created event with configuration snapshot', {
      eventId: id,
      name: input.name,
      networkMode: input.networkConfig.mode,
      profileName: profileNameSnapshot
    });

    return this.getById(id);
  }

  async update(
    id: string,
    input: {
      name?: string;
      description?: string | null;
      sceneName?: string;
      networkConfig?: EventNetworkInput;
      cameras?: EventCameraInput[];
    }
  ): Promise<EventDTO> {
    const existing = this.db.select().from(events).where(eq(events.id, id)).get();
    if (!existing) throw notFound(`Event ${id} not found.`);
    if (existing.status === 'archived') {
      throw badRequest('Archived events cannot be modified.');
    }

    const now = new Date().toISOString();

    this.db
      .update(events)
      .set({
        name: input.name ?? existing.name,
        description: input.description !== undefined ? input.description : existing.description,
        sceneName: input.sceneName ?? existing.sceneName,
        updatedAt: now
      })
      .where(eq(events.id, id))
      .run();

    // Switching network mode NEVER touches permanent camera records or credentials.
    if (input.networkConfig) {
      const currentNet = this.db
        .select()
        .from(eventNetworkConfigs)
        .where(eq(eventNetworkConfigs.eventId, id))
        .get();

      const resolved = await this.network.resolveDestinationForMode(input.networkConfig.mode, {
        interfaceName: input.networkConfig.interfaceName,
        manualHost: input.networkConfig.destinationHost,
        useMagicDns: input.networkConfig.useMagicDns,
        publicHostname: input.networkConfig.publicHostname
      });

      const nextDestination = input.networkConfig.destinationHost ?? resolved.host;

      if (currentNet) {
        this.db
          .update(eventNetworkConfigs)
          .set({
            mode: input.networkConfig.mode,
            interfaceName:
              input.networkConfig.interfaceName !== undefined
                ? input.networkConfig.interfaceName
                : currentNet.interfaceName,
            destinationHost: nextDestination,
            addressFamily: input.networkConfig.addressFamily ?? currentNet.addressFamily,
            portRangeStart: input.networkConfig.portRangeStart ?? currentNet.portRangeStart,
            portRangeEnd: input.networkConfig.portRangeEnd ?? currentNet.portRangeEnd,
            latencyMs: input.networkConfig.latencyMs ?? currentNet.latencyMs,
            useMagicDns:
              input.networkConfig.useMagicDns !== undefined
                ? input.networkConfig.useMagicDns
                : currentNet.useMagicDns,
            publicHostname:
              input.networkConfig.publicHostname !== undefined
                ? input.networkConfig.publicHostname
                : currentNet.publicHostname,
            notes: input.networkConfig.notes !== undefined ? input.networkConfig.notes : currentNet.notes,
            updatedAt: now
          })
          .where(eq(eventNetworkConfigs.eventId, id))
          .run();
      } else {
        this.db
          .insert(eventNetworkConfigs)
          .values({
            id: crypto.randomUUID(),
            eventId: id,
            mode: input.networkConfig.mode,
            interfaceName: input.networkConfig.interfaceName ?? null,
            destinationHost: nextDestination,
            addressFamily: input.networkConfig.addressFamily ?? 'ipv4',
            portRangeStart: input.networkConfig.portRangeStart ?? 9001,
            portRangeEnd: input.networkConfig.portRangeEnd ?? 9099,
            latencyMs: input.networkConfig.latencyMs ?? 120,
            useMagicDns: Boolean(input.networkConfig.useMagicDns),
            publicHostname: input.networkConfig.publicHostname ?? null,
            notes: input.networkConfig.notes ?? null,
            updatedAt: now
          })
          .run();
      }

      this.log.info('events', 'Updated event network mode/configuration', {
        eventId: id,
        mode: input.networkConfig.mode,
        destination: nextDestination
      });
    }

    if (input.cameras) {
      this.db.delete(eventCameras).where(eq(eventCameras.eventId, id)).run();
      this.db.delete(cameraNetworkOverrides).where(eq(cameraNetworkOverrides.eventId, id)).run();

      for (const slot of input.cameras) {
        this.db
          .insert(eventCameras)
          .values({
            id: crypto.randomUUID(),
            eventId: id,
            slotIndex: slot.slotIndex,
            role: slot.role,
            obsSourceName: slot.obsSourceName ?? formatObsSourceName(slot.slotIndex, slot.role),
            cameraId: slot.cameraId ?? null,
            srtPort: slot.srtPort ?? null,
            latencyMs: slot.latencyMs ?? 120,
            resolution: slot.resolution ?? '1280x720',
            fps: slot.fps ?? 60,
            bitrateKbps: slot.bitrateKbps ?? 4000,
            feedStatus: existing.status === 'active' && slot.cameraId ? 'connecting' : 'inactive',
            lastConnectedAt: null
          })
          .run();

        if (slot.cameraId && slot.networkOverride) {
          this.db
            .insert(cameraNetworkOverrides)
            .values({
              id: crypto.randomUUID(),
              eventId: id,
              cameraId: slot.cameraId,
              mode: slot.networkOverride.mode,
              destination: slot.networkOverride.destination,
              addressFamily: slot.networkOverride.addressFamily ?? 'ipv4',
              port: slot.networkOverride.port ?? null,
              latencyMs: slot.networkOverride.latencyMs ?? null,
              updatedAt: now
            })
            .run();
        }
      }

      if (existing.status === 'draft' && input.cameras.some((c) => Boolean(c.cameraId))) {
        this.db
          .update(events)
          .set({ status: 'ready', updatedAt: now })
          .where(eq(events.id, id))
          .run();
      }
    }

    return this.getById(id);
  }

  private assertTransition(current: EventStatus, target: EventStatus): void {
    if (!EVENT_TRANSITIONS[current].includes(target)) {
      throw badRequest(`Cannot transition event from '${current}' to '${target}'.`);
    }
  }

  async start(id: string): Promise<{
    event: EventDTO;
    obsResults: Array<{ cameraCode: string; sourceName: string; port: number; applied: boolean; reason?: string }>;
  }> {
    const event = this.getById(id);
    if (event.status === 'draft') {
      throw badRequest('Assign at least one camera before starting the event.');
    }
    this.assertTransition(event.status, 'active');

    const net = event.networkConfig;
    if (!net) throw badRequest('Event network configuration is missing.');

    const assignedSlots = event.cameras.filter((c) => Boolean(c.cameraId));
    if (assignedSlots.length === 0) {
      throw badRequest('Assign at least one physical camera to start this event.');
    }

    const allocatedPorts: number[] = [];
    const obsResults: Array<{
      cameraCode: string;
      sourceName: string;
      port: number;
      applied: boolean;
      reason?: string;
    }> = [];

    try {
      for (const slot of assignedSlots) {
        const camera = this.cameraService.getById(slot.cameraId!);
        if (camera.status !== 'enabled') {
          throw badRequest(`Camera ${camera.cameraCode} (${camera.name}) is disabled.`);
        }
        // Fail fast if credentials are missing/revoked
        const cred = this.credentials.getActiveCredential(camera.id);

        const ov = slot.networkOverride;
        const effectiveMode = ov?.mode ?? net.mode;
        const effectiveDest = ov?.destination ?? net.destinationHost;
        const effectiveLatency = ov?.latencyMs ?? (camera.useDefaultLatency
          ? this.network.getConfiguration().defaultLatencyMs
          : camera.latencyMs);

        const port = this.srt.allocatePort({
          cameraId: camera.id,
          eventId: event.id,
          preferredPort: ov?.port ?? slot.srtPort,
          rangeStart: net.portRangeStart,
          rangeEnd: net.portRangeEnd
        });
        allocatedPorts.push(port);

        this.db
          .update(eventCameras)
          .set({ srtPort: port, feedStatus: 'connecting' })
          .where(eq(eventCameras.id, slot.id))
          .run();

        const details = this.srt.buildConnectionDetails({
          cameraId: camera.id,
          cameraCode: camera.cameraCode,
          cameraName: camera.name,
          username: camera.username,
          networkMode: effectiveMode,
          destination: effectiveDest,
          port,
          latencyMs: effectiveLatency,
          passphrase: cred.passphrase,
          pbkeylen: cred.pbkeylen
        });

        const obsRes = await this.obs.configureSrtListenerSource({
          eventId: event.id,
          cameraId: camera.id,
          sceneName: event.sceneName,
          sourceName: slot.obsSourceName,
          listenerUrl: details.listenerUrl,
          srtPort: port
        });

        this.cameraService.markUsed(camera.id);
        this.cameraService.recordHistory({
          cameraId: camera.id,
          eventId: event.id,
          networkMode: effectiveMode,
          destination: effectiveDest,
          srtPort: port,
          status: 'connecting',
          message: obsRes.applied
            ? `OBS source '${slot.obsSourceName}' configured.`
            : `Port allocated; OBS apply skipped (${obsRes.reason ?? 'not connected'}).`
        });

        obsResults.push({
          cameraCode: camera.cameraCode,
          sourceName: slot.obsSourceName,
          port,
          applied: obsRes.applied,
          reason: obsRes.reason
        });
      }

      this.srt.markEventPortsActive(event.id);
      const now = new Date().toISOString();
      this.db
        .update(events)
        .set({ status: 'active', startedAt: now, updatedAt: now })
        .where(eq(events.id, event.id))
        .run();

      this.log.info('events', 'Started event', {
        eventId: event.id,
        name: event.name,
        allocatedPorts
      });

      return { event: this.getById(event.id), obsResults };
    } catch (err) {
      // Rollback managed changes on startup failure
      this.srt.releaseEventPorts(event.id);
      await this.obs.removeManagedSourcesForEvent(event.id);
      for (const slot of assignedSlots) {
        this.db
          .update(eventCameras)
          .set({ feedStatus: 'inactive' })
          .where(eq(eventCameras.id, slot.id))
          .run();
      }
      this.log.error('events', 'Event startup failed and managed changes were rolled back', {
        eventId: event.id,
        error: err instanceof Error ? err.message : String(err)
      });
      throw err;
    }
  }

  async stop(id: string): Promise<EventDTO> {
    const event = this.getById(id);
    this.assertTransition(event.status, 'stopped');

    this.srt.releaseEventPorts(event.id);
    await this.obs.removeManagedSourcesForEvent(event.id);

    const now = new Date().toISOString();
    this.db
      .update(eventCameras)
      .set({ feedStatus: 'inactive' })
      .where(eq(eventCameras.eventId, event.id))
      .run();

    this.db
      .update(events)
      .set({ status: 'stopped', stoppedAt: now, updatedAt: now })
      .where(eq(events.id, event.id))
      .run();

    this.log.info('events', 'Stopped event and released SRT ports', { eventId: event.id });
    return this.getById(id);
  }

  archive(id: string): EventDTO {
    const event = this.getById(id);
    this.assertTransition(event.status, 'archived');

    const now = new Date().toISOString();
    this.srt.releaseEventPorts(event.id);

    this.db
      .update(events)
      .set({ status: 'archived', archivedAt: now, updatedAt: now })
      .where(eq(events.id, event.id))
      .run();

    this.log.info('events', 'Archived event', { eventId: event.id });
    return this.getById(id);
  }

  delete(id: string): void {
    const event = this.getById(id);
    if (event.status === 'active') {
      throw badRequest('Stop an active event before deleting it.');
    }
    this.srt.releaseEventPorts(event.id);
    this.db.delete(events).where(eq(events.id, id)).run();
    this.log.info('events', 'Deleted event', { eventId: id, name: event.name });
  }

  async getConnectionDetailsForCamera(
    cameraId: string,
    eventId?: string
  ): Promise<CameraConnectionDetailsDTO> {
    const camera = this.cameraService.getById(cameraId);
    const cred = this.credentials.getActiveCredential(cameraId);

    let mode: NetworkMode = this.network.getConfiguration().defaultMode;
    let destination = '';
    let port = this.network.getConfiguration().portRangeStart;
    let latencyMs = this.network.getConfiguration().defaultLatencyMs;
    const warnings: string[] = [];

    const targetEvent = eventId ? this.getById(eventId) : this.getActiveEvent();
    if (targetEvent && targetEvent.networkConfig) {
      const assignment = targetEvent.cameras.find((c) => c.cameraId === cameraId);
      const ov = assignment?.networkOverride;
      mode = ov?.mode ?? targetEvent.networkConfig.mode;
      destination = ov?.destination ?? targetEvent.networkConfig.destinationHost;
      port = ov?.port ?? assignment?.srtPort ?? targetEvent.networkConfig.portRangeStart;
      latencyMs = ov?.latencyMs ?? (camera.useDefaultLatency
        ? this.network.getConfiguration().defaultLatencyMs
        : camera.latencyMs);
    } else {
      const resolved = await this.network.resolveDestinationForMode(mode);
      destination = resolved.host;
      warnings.push(...resolved.warnings);
    }

    return this.srt.buildConnectionDetails({
      cameraId: camera.id,
      cameraCode: camera.cameraCode,
      cameraName: camera.name,
      username: camera.username,
      networkMode: mode,
      destination,
      port,
      latencyMs,
      passphrase: cred.passphrase,
      pbkeylen: cred.pbkeylen,
      warnings
    });
  }
}
