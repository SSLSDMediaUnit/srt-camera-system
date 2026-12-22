export const APP_NAME = 'srt-camera-system';
export const APP_VERSION = '1.0.0';

export const NETWORK_MODES = ['lan', 'tailscale', 'public_internet', 'custom'] as const;
export type NetworkMode = (typeof NETWORK_MODES)[number];

export const ADDRESS_FAMILIES = ['ipv4', 'ipv6', 'hostname'] as const;
export type AddressFamily = (typeof ADDRESS_FAMILIES)[number];

export const CAMERA_STATUSES = ['enabled', 'disabled'] as const;
export type CameraStatus = (typeof CAMERA_STATUSES)[number];

export const FEED_STATUSES = [
  'connected',
  'connecting',
  'disconnected',
  'inactive',
  'error'
] as const;
export type FeedStatus = (typeof FEED_STATUSES)[number];

export const EVENT_STATUSES = [
  'draft',
  'ready',
  'active',
  'stopped',
  'archived'
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  draft: ['ready', 'archived'],
  ready: ['active', 'draft', 'archived'],
  active: ['stopped'],
  stopped: ['ready', 'active', 'archived'],
  archived: []
};

export const BUILT_IN_EVENT_PROFILES = [
  { key: 'football', name: 'Football', defaultSlots: 3 },
  { key: 'cricket', name: 'Cricket', defaultSlots: 3 },
  { key: 'volleyball', name: 'Volleyball', defaultSlots: 2 },
  { key: 'basketball', name: 'Basketball', defaultSlots: 2 },
  { key: 'athletics', name: 'Athletics', defaultSlots: 2 }
] as const;

export const NETWORK_MODE_LABELS: Record<NetworkMode, string> = {
  lan: 'Local Network (LAN)',
  tailscale: 'Tailscale',
  public_internet: 'Public Internet',
  custom: 'Custom'
};

export const DEFAULT_SRT_LATENCY_MS = 120;
export const DEFAULT_SRT_PORT_RANGE_START = 9001;
export const DEFAULT_SRT_PORT_RANGE_END = 9099;

export const DEFAULT_CAMERA_VIDEO = {
  resolution: '1280x720',
  fps: 60,
  bitrateKbps: 4000
} as const;

export const SESSION_COOKIE_NAME = 'srt_session';
export const CSRF_COOKIE_NAME = 'srt_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export const OBS_MANAGED_PREFIX = 'SRT_SYS_';
