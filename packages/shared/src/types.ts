import type {
  AddressFamily,
  CameraStatus,
  EventStatus,
  FeedStatus,
  NetworkMode
} from './constants.js';

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  timestamp: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiFailure {
  ok: false;
  error: ApiErrorBody;
  timestamp: string;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export interface CameraDTO {
  id: string;
  cameraCode: string;
  name: string;
  username: string;
  description: string | null;
  status: CameraStatus;
  defaultResolution: string;
  defaultFps: number;
  defaultBitrateKbps: number;
  latencyMs: number;
  useDefaultLatency: boolean;
  hasActiveCredential: boolean;
  credentialRotatedAt: string | null;
  credentialRevokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CameraConnectionDetailsDTO {
  cameraId: string;
  cameraCode: string;
  cameraName: string;
  username: string;
  networkMode: NetworkMode;
  destination: string;
  port: number;
  latencyMs: number;
  protocol: 'SRT';
  senderMode: 'caller';
  receiverMode: 'listener';
  encryptionEnabled: boolean;
  pbkeylen: 16 | 24 | 32;
  passphrase: string;
  senderUrl: string;
  listenerUrl: string;
  obsInstructions: string[];
  warnings: string[];
}

export interface ProfileCameraSlotDTO {
  id: string;
  profileId: string;
  slotIndex: number;
  role: string;
  obsSourceName: string;
  defaultCameraId: string | null;
  defaultPort: number | null;
  resolution: string;
  fps: number;
  bitrateKbps: number;
}

export interface EventProfileDTO {
  id: string;
  key: string | null;
  name: string;
  description: string | null;
  isBuiltIn: boolean;
  sceneNameTemplate: string;
  slots: ProfileCameraSlotDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface EventCameraAssignmentDTO {
  id: string;
  eventId: string;
  slotIndex: number;
  role: string;
  obsSourceName: string;
  cameraId: string | null;
  cameraCode: string | null;
  cameraName: string | null;
  srtPort: number | null;
  latencyMs: number;
  resolution: string;
  fps: number;
  bitrateKbps: number;
  networkOverride: {
    mode: NetworkMode;
    destination: string;
    addressFamily: AddressFamily;
    port: number | null;
    latencyMs: number | null;
  } | null;
  feedStatus: FeedStatus;
  lastConnectedAt: string | null;
}

export interface EventNetworkConfigDTO {
  id: string;
  eventId: string;
  mode: NetworkMode;
  interfaceName: string | null;
  destinationHost: string;
  addressFamily: AddressFamily;
  portRangeStart: number;
  portRangeEnd: number;
  latencyMs: number;
  useMagicDns: boolean;
  publicHostname: string | null;
  notes: string | null;
  updatedAt: string;
}

export interface EventDTO {
  id: string;
  name: string;
  description: string | null;
  profileId: string | null;
  profileNameSnapshot: string;
  sceneName: string;
  status: EventStatus;
  snapshotJson: Record<string, unknown>;
  networkConfig: EventNetworkConfigDTO | null;
  cameras: EventCameraAssignmentDTO[];
  startedAt: string | null;
  stoppedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkInterfaceInfo {
  name: string;
  address: string;
  netmask: string;
  family: 'IPv4' | 'IPv6';
  internal: boolean;
  cidr: string | null;
  isTailscale: boolean;
  isRecommendedLan: boolean;
}

export interface TailscaleStatusDTO {
  installed: boolean;
  running: boolean;
  backendState: string;
  cliPath: string | null;
  ipv4: string | null;
  ipv6: string | null;
  hostname: string | null;
  dnsName: string | null;
  tailnetName: string | null;
  connectivity: 'available' | 'unavailable';
  peerCount: number;
  onlinePeerCount: number;
  peers: Array<{
    hostName: string;
    dnsName: string | null;
    tailscaleIps: string[];
    online: boolean;
    connectionType: 'direct' | 'relayed' | 'unknown';
    relay: string | null;
  }>;
  warnings: string[];
  setupInstructions: string[];
  checkedAt: string;
}

export interface PublicNetworkStatusDTO {
  configuredIp: string | null;
  configuredHostname: string | null;
  detectedExternalIp: string | null;
  externalDiscoveryEnabled: boolean;
  cgnatRisk: 'low' | 'possible' | 'unknown';
  cgnatReason: string | null;
  localPortStatus: 'available' | 'occupied' | 'unknown';
  localFirewallStatus: 'configured' | 'unverified';
  publicAddressConfigured: boolean;
  externallyVerifiedReachability: 'verified' | 'failed' | 'unverified';
  warnings: string[];
  portForwardingRules: Array<{
    cameraCode: string;
    protocol: 'UDP';
    externalPort: number;
    internalHost: string;
    internalPort: number;
  }>;
  checkedAt: string;
}

export interface PortAllocationDTO {
  id: string;
  port: number;
  cameraId: string;
  cameraCode: string | null;
  eventId: string | null;
  eventName: string | null;
  status: 'allocated' | 'active' | 'released';
  inUseLocally: boolean;
  allocatedAt: string;
  releasedAt: string | null;
}

export interface OBSStatusDTO {
  connected: boolean;
  connecting: boolean;
  host: string;
  port: number;
  obsVersion: string | null;
  obsWebSocketVersion: string | null;
  lastError: string | null;
  lastConnectedAt: string | null;
  managedSourcesCount: number;
}

export interface OBSSceneDTO {
  sceneName: string;
  sceneIndex: number;
  isManaged: boolean;
}

export interface OBSSourceDTO {
  inputName: string;
  inputKind: string;
  inputUuid?: string;
  isManaged: boolean;
  managedCameraId: string | null;
  managedEventId: string | null;
  srtPort: number | null;
  enabled?: boolean;
}

export interface CameraMonitorStateDTO {
  cameraId: string;
  cameraCode: string;
  cameraName: string;
  eventId: string | null;
  eventName: string | null;
  role: string | null;
  obsSourceName: string | null;
  networkMode: NetworkMode | null;
  destination: string | null;
  srtPort: number | null;
  status: FeedStatus;
  reason: string;
  reconnectAttempts: number;
  lastError: string | null;
  lastConnectedAt: string | null;
  checkedAt: string;
}

export interface MonitoringOverviewDTO {
  backendStatus: 'ok' | 'degraded';
  databaseStatus: 'ok' | 'error';
  obs: OBSStatusDTO;
  activeEvent: {
    id: string;
    name: string;
    status: EventStatus;
    networkMode: NetworkMode | null;
    destinationHost: string | null;
  } | null;
  selectedNetworkMode: NetworkMode;
  selectedInterface: string | null;
  tailscaleSummary: {
    installed: boolean;
    running: boolean;
    ipv4: string | null;
    hostname: string | null;
  };
  counts: {
    totalCameras: number;
    enabledCameras: number;
    assignedCameras: number;
    connectedFeeds: number;
    connectingFeeds: number;
    disconnectedFeeds: number;
    errorFeeds: number;
    portConflicts: number;
  };
  cameras: CameraMonitorStateDTO[];
  version: string;
  uptimeSeconds: number;
  checkedAt: string;
}

export interface SystemLogDTO {
  id: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  category: string;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface BackupRecordDTO {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  sha256: string;
  includesConfigMetadata: boolean;
}

export interface SessionInfoDTO {
  authenticated: boolean;
  expiresAt: string | null;
  csrfToken: string | null;
}

export function formatApiSuccess<T>(data: T): ApiSuccess<T> {
  return { ok: true, data, timestamp: new Date().toISOString() };
}

export function formatApiError(
  code: string,
  message: string,
  details?: unknown
): ApiFailure {
  return {
    ok: false,
    error: details === undefined ? { code, message } : { code, message, details },
    timestamp: new Date().toISOString()
  };
}
