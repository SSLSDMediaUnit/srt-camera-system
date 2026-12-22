import { eq } from 'drizzle-orm';
import { cameras, eventCameras, srtPorts, type DrizzleDB } from '@srt/database';
import {
  APP_VERSION,
  type CameraMonitorStateDTO,
  type FeedStatus,
  type MonitoringOverviewDTO
} from '@srt/shared';
import type { EventService } from './event.service.js';
import type { OBSService } from './obs.service.js';
import type { NetworkService } from './network.service.js';
import type { TailscaleService } from './tailscale.service.js';
import type { SRTService } from './srt.service.js';
import type { CredentialService } from './credential.service.js';

export class MonitoringService {
  private readonly startTime = Date.now();
  private timer: NodeJS.Timeout | null = null;
  private onUpdate: ((snapshot: MonitoringOverviewDTO) => void) | null = null;

  constructor(
    private readonly db: DrizzleDB,
    private readonly events: EventService,
    private readonly obs: OBSService,
    private readonly network: NetworkService,
    private readonly tailscale: TailscaleService,
    private readonly srt: SRTService,
    private readonly credentials?: CredentialService
  ) {}

  setPublisher(fn: (snapshot: MonitoringOverviewDTO) => void): void {
    this.onUpdate = fn;
  }

  startPolling(intervalMs = 5000): void {
    this.stopPolling();
    this.timer = setInterval(() => {
      if (!this.onUpdate) return;
      void this.getOverview().then((snapshot) => {
        this.onUpdate?.(snapshot);
      }).catch(() => {
        // swallow transient poll failures
      });
    }, intervalMs);
    this.timer.unref?.();
  }

  stopPolling(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async getCameraStates(): Promise<CameraMonitorStateDTO[]> {
    const allCams = this.db.select().from(cameras).all();
    const activeEvent = this.events.getActiveEvent();
    const obsStatus = this.obs.getStatus();
    const now = new Date().toISOString();
    const detectedSources = obsStatus.connected ? await this.obs.detectSrtMediaSources() : [];
    // A receiver/relay can terminate the camera's encrypted SRT session and
    // expose a second SRT URL to production OBS. Its passphrase can differ,
    // while the UDP port still identifies the camera's configured receiver.
    // Use the latest allocation for each port so an old reassignment cannot
    // incorrectly attribute a source to a previous camera.
    const latestCameraByPort = new Map<number, string>();
    for (const allocation of this.db.select().from(srtPorts).all().sort((a, b) =>
      b.allocatedAt.localeCompare(a.allocatedAt)
    )) {
      if (!latestCameraByPort.has(allocation.port)) {
        latestCameraByPort.set(allocation.port, allocation.cameraId);
      }
    }

    const states: CameraMonitorStateDTO[] = [];

    for (const cam of allCams) {
      const assignment = activeEvent?.cameras.find((c) => c.cameraId === cam.id) ?? null;

      if (!activeEvent || !assignment) {
        // Detect manual OBS SRT sources by camera passphrase or by the
        // configured SRT receiver port (for relay/receiver PC workflows).
        let matched = null as (typeof detectedSources)[number] | null;
        if (this.credentials && detectedSources.length > 0) {
          try {
            const cred = this.credentials.getActiveCredential(cam.id);
            matched = detectedSources.find((src) => src.matchesPassphrase(cred.passphrase)) ?? null;
          } catch {
            // No active credential for this camera
          }
        }
        if (!matched) {
          matched = detectedSources.find((src) =>
            src.srtPort !== null && latestCameraByPort.get(src.srtPort) === cam.id
          ) ?? null;
        }

        if (matched) {
          let manualStatus: FeedStatus = 'connecting';
          let manualReason = `Detected in OBS source '${matched.inputName}' (no active event). Waiting for SRT stream.`;
          let manualError: string | null = null;

          if (matched.mediaState === 'playing') {
            manualStatus = 'connected';
            manualReason = `Receiving live SRT media via OBS source '${matched.inputName}' (manual / no active event).`;
          } else if (matched.mediaState === 'buffering') {
            manualStatus = 'connecting';
            manualReason = `OBS source '${matched.inputName}' is opening or buffering SRT stream (no active event).`;
          } else if (matched.mediaState === 'error') {
            manualStatus = 'error';
            manualReason = `OBS source '${matched.inputName}' reported an SRT input error.`;
            manualError = manualReason;
          }

          states.push({
            cameraId: cam.id,
            cameraCode: cam.cameraCode,
            cameraName: cam.name,
            eventId: null,
            eventName: null,
            role: 'Manual OBS Source',
            obsSourceName: matched.inputName,
            networkMode: this.network.getConfiguration().defaultMode,
            destination: null,
            srtPort: matched.srtPort,
            status: manualStatus,
            reason: manualReason,
            reconnectAttempts: 0,
            lastError: manualError,
            lastConnectedAt: manualStatus === 'connected' ? now : cam.lastUsedAt,
            checkedAt: now
          });
          continue;
        }

        states.push({
          cameraId: cam.id,
          cameraCode: cam.cameraCode,
          cameraName: cam.name,
          eventId: null,
          eventName: null,
          role: null,
          obsSourceName: null,
          networkMode: null,
          destination: null,
          srtPort: null,
          status: 'inactive',
          reason: 'Not assigned to an active event (and no matching SRT Media Source detected in OBS).',
          reconnectAttempts: 0,
          lastError: null,
          lastConnectedAt: cam.lastUsedAt,
          checkedAt: now
        });
        continue;
      }

      let status: FeedStatus = assignment.feedStatus;
      let reason = 'Waiting for camera SRT connection.';
      let lastError: string | null = null;

      if (!obsStatus.connected) {
        status = 'disconnected';
        reason = 'OBS WebSocket is disconnected; feed state cannot be confirmed.';
      } else {
        const mediaState = await this.obs.getMediaInputState(assignment.obsSourceName);
        if (mediaState === 'playing') {
          status = 'connected';
          reason = 'Receiving live SRT media in OBS.';
          this.db
            .update(eventCameras)
            .set({ feedStatus: 'connected', lastConnectedAt: now })
            .where(eq(eventCameras.id, assignment.id))
            .run();
        } else if (mediaState === 'buffering') {
          status = 'connecting';
          reason = 'OBS listener is opening or buffering SRT stream.';
        } else if (mediaState === 'error') {
          status = 'error';
          reason = 'OBS media source reported an SRT input error.';
          lastError = reason;
        } else {
          status = assignment.lastConnectedAt ? 'disconnected' : 'connecting';
          reason = assignment.lastConnectedAt
            ? 'Previously connected camera feed is currently unavailable.'
            : 'OBS listener is ready; camera has not connected yet.';
        }
      }

      const effectiveMode = assignment.networkOverride?.mode ?? activeEvent.networkConfig?.mode ?? null;
      const effectiveDest =
        assignment.networkOverride?.destination ?? activeEvent.networkConfig?.destinationHost ?? null;

      states.push({
        cameraId: cam.id,
        cameraCode: cam.cameraCode,
        cameraName: cam.name,
        eventId: activeEvent.id,
        eventName: activeEvent.name,
        role: assignment.role,
        obsSourceName: assignment.obsSourceName,
        networkMode: effectiveMode,
        destination: effectiveDest,
        srtPort: assignment.srtPort,
        status,
        reason,
        reconnectAttempts: 0,
        lastError,
        lastConnectedAt: assignment.lastConnectedAt,
        checkedAt: now
      });
    }

    return states;
  }

  async getOverview(): Promise<MonitoringOverviewDTO> {
    let databaseStatus: 'ok' | 'error' = 'ok';
    try {
      this.db.select({ id: cameras.id }).from(cameras).limit(1).all();
    } catch {
      databaseStatus = 'error';
    }

    const activeEvent = this.events.getActiveEvent();
    const netCfg = this.network.getConfiguration();
    const obsStatus = this.obs.getStatus();
    const tsStatus = await this.tailscale.getStatus();
    const cameraStates = await this.getCameraStates();
    const allocations = await this.srt.listAllocations();

    const portConflicts = allocations.filter(
      (a) => a.status !== 'released' && a.inUseLocally && !obsStatus.connected
    ).length;

    const enabledCameras = this.db
      .select({ id: cameras.id })
      .from(cameras)
      .where(eq(cameras.status, 'enabled'))
      .all().length;

    return {
      backendStatus: databaseStatus === 'ok' ? 'ok' : 'degraded',
      databaseStatus,
      obs: obsStatus,
      activeEvent: activeEvent
        ? {
            id: activeEvent.id,
            name: activeEvent.name,
            status: activeEvent.status,
            networkMode: activeEvent.networkConfig?.mode ?? null,
            destinationHost: activeEvent.networkConfig?.destinationHost ?? null
          }
        : null,
      selectedNetworkMode: activeEvent?.networkConfig?.mode ?? netCfg.defaultMode,
      selectedInterface: activeEvent?.networkConfig?.interfaceName ?? netCfg.selectedInterface,
      tailscaleSummary: {
        installed: tsStatus.installed,
        running: tsStatus.running,
        ipv4: tsStatus.ipv4,
        hostname: tsStatus.hostname
      },
      counts: {
        totalCameras: cameraStates.length,
        enabledCameras,
        assignedCameras: cameraStates.filter((c) => c.eventId !== null).length,
        connectedFeeds: cameraStates.filter((c) => c.status === 'connected').length,
        connectingFeeds: cameraStates.filter((c) => c.status === 'connecting').length,
        disconnectedFeeds: cameraStates.filter((c) => c.status === 'disconnected').length,
        errorFeeds: cameraStates.filter((c) => c.status === 'error').length,
        portConflicts
      },
      cameras: cameraStates,
      version: APP_VERSION,
      uptimeSeconds: Math.floor((Date.now() - this.startTime) / 1000),
      checkedAt: new Date().toISOString()
    };
  }
}
