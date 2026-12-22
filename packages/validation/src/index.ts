import { z } from 'zod';
import { ADDRESS_FAMILIES, CAMERA_STATUSES, NETWORK_MODES } from '@srt/shared';

export const networkModeSchema = z.enum(NETWORK_MODES);
export const addressFamilySchema = z.enum(ADDRESS_FAMILIES);
export const cameraStatusSchema = z.enum(CAMERA_STATUSES);

const resolutionRegex = /^\d{3,4}x\d{3,4}$/;
const usernameRegex = /^[a-z0-9][a-z0-9_-]{2,47}$/;
const hostRegex = /^[a-zA-Z0-9.-]+$|^[0-9a-fA-F:]+$/;

export const hostSchema = z
  .string()
  .trim()
  .min(1, 'Host or IP address is required')
  .max(255)
  .refine((val) => hostRegex.test(val) && !val.includes('..'), {
    message: 'Enter a valid IPv4 address, IPv6 address, or hostname'
  });

export const portSchema = z.coerce.number().int().min(1024).max(65535);
export const latencySchema = z.coerce.number().int().min(20).max(8000);

// Auth
export const loginSchema = z.object({
  passphrase: z.string().min(1, 'Passphrase is required').max(512)
});

// Cameras
export const createCameraSchema = z.object({
  name: z.string().trim().min(2).max(80),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(usernameRegex, 'Username must be 3-48 chars: lowercase letters, numbers, _ or -'),
  description: z.string().trim().max(400).optional().nullable(),
  defaultResolution: z
    .string()
    .regex(resolutionRegex, 'Resolution must look like 1280x720')
    .default('1280x720'),
  defaultFps: z.coerce.number().int().min(15).max(120).default(60),
  defaultBitrateKbps: z.coerce.number().int().min(250).max(50000).default(4000),
  latencyMs: latencySchema.default(120),
  useDefaultLatency: z.boolean().default(true)
});

export const updateCameraSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(usernameRegex, 'Username must be 3-48 chars: lowercase letters, numbers, _ or -')
      .optional(),
    description: z.string().trim().max(400).nullable().optional(),
    status: cameraStatusSchema.optional(),
    defaultResolution: z.string().regex(resolutionRegex).optional(),
    defaultFps: z.coerce.number().int().min(15).max(120).optional(),
    defaultBitrateKbps: z.coerce.number().int().min(250).max(50000).optional(),
    latencyMs: latencySchema.optional(),
    useDefaultLatency: z.boolean().optional()
  })
  .refine((obj) => Object.keys(obj).length > 0, 'At least one field must be provided');

// Event Profiles
export const profileSlotInputSchema = z.object({
  slotIndex: z.coerce.number().int().min(1).max(64),
  role: z.string().trim().min(1).max(40),
  obsSourceName: z.string().trim().min(1).max(64).optional(),
  defaultCameraId: z.string().uuid().nullable().optional(),
  defaultPort: portSchema.nullable().optional(),
  resolution: z.string().regex(resolutionRegex).default('1280x720'),
  fps: z.coerce.number().int().min(15).max(120).default(60),
  bitrateKbps: z.coerce.number().int().min(250).max(50000).default(4000)
});

export const createProfileSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(400).optional().nullable(),
  sceneNameTemplate: z.string().trim().min(2).max(80).default('EVENT_{NAME}'),
  slots: z.array(profileSlotInputSchema).min(1).max(32)
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(400).nullable().optional(),
  sceneNameTemplate: z.string().trim().min(2).max(80).optional(),
  slots: z.array(profileSlotInputSchema).min(1).max(32).optional()
});

// Events
export const cameraNetworkOverrideSchema = z.object({
  mode: networkModeSchema,
  destination: hostSchema,
  addressFamily: addressFamilySchema.default('ipv4'),
  port: portSchema.nullable().optional(),
  latencyMs: latencySchema.nullable().optional()
});

export const eventCameraAssignmentInputSchema = z.object({
  slotIndex: z.coerce.number().int().min(1).max(64),
  role: z.string().trim().min(1).max(40),
  obsSourceName: z.string().trim().min(1).max(64).optional(),
  cameraId: z.string().uuid().nullable().optional(),
  srtPort: portSchema.nullable().optional(),
  latencyMs: latencySchema.default(120),
  resolution: z.string().regex(resolutionRegex).default('1280x720'),
  fps: z.coerce.number().int().min(15).max(120).default(60),
  bitrateKbps: z.coerce.number().int().min(250).max(50000).default(4000),
  networkOverride: cameraNetworkOverrideSchema.nullable().optional()
});

export const eventNetworkConfigInputSchema = z.object({
  mode: networkModeSchema,
  interfaceName: z.string().trim().max(128).nullable().optional(),
  destinationHost: hostSchema.optional(),
  addressFamily: addressFamilySchema.default('ipv4'),
  portRangeStart: portSchema.optional(),
  portRangeEnd: portSchema.optional(),
  latencyMs: latencySchema.default(120),
  useMagicDns: z.boolean().default(false),
  publicHostname: hostSchema.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional()
});

export const createEventSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().nullable(),
  profileId: z.string().uuid().nullable().optional(),
  sceneName: z.string().trim().min(2).max(80).optional(),
  networkConfig: eventNetworkConfigInputSchema.default({
    mode: 'lan',
    addressFamily: 'ipv4',
    latencyMs: 120,
    useMagicDns: false
  }),
  cameras: z.array(eventCameraAssignmentInputSchema).optional()
});

export const updateEventSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  sceneName: z.string().trim().min(2).max(80).optional(),
  networkConfig: eventNetworkConfigInputSchema.optional(),
  cameras: z.array(eventCameraAssignmentInputSchema).optional()
});

// Network Configuration
export const networkConfigurationSchema = z.object({
  defaultMode: networkModeSchema,
  selectedInterface: z.string().trim().max(128).nullable().optional(),
  lanHost: hostSchema.nullable().optional(),
  tailscaleManualHost: hostSchema.nullable().optional(),
  tailscaleUseMagicDns: z.boolean().optional(),
  publicIp: hostSchema.nullable().optional(),
  publicHostname: hostSchema.nullable().optional(),
  customDefaultHost: hostSchema.nullable().optional(),
  portRangeStart: portSchema.optional(),
  portRangeEnd: portSchema.optional(),
  defaultLatencyMs: latencySchema.optional(),
  externalIpDiscoveryEnabled: z.boolean().optional()
});

export const networkTestSchema = z.object({
  mode: networkModeSchema,
  host: hostSchema.optional(),
  ports: z.array(portSchema).min(1).max(16).optional()
});

// OBS
export const obsConnectSchema = z.object({
  host: hostSchema.optional(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  password: z.string().max(512).optional()
});

// System Backup / Restore
export const restoreBackupSchema = z.object({
  filename: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[a-zA-Z0-9._-]+\.db$/, 'Invalid backup filename')
});

export const settingsUpdateSchema = z.object({
  portRangeStart: portSchema.optional(),
  portRangeEnd: portSchema.optional(),
  defaultLatencyMs: latencySchema.optional(),
  backupRetentionCount: z.coerce.number().int().min(1).max(365).optional(),
  backupScheduleHours: z.coerce.number().int().min(0).max(168).optional(),
  externalIpDiscoveryEnabled: z.boolean().optional()
});
