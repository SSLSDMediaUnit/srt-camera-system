const REDACTED = '[REDACTED]';

const SECRET_KEY_PATTERN =
  /(passphrase|password|secret|token|authorization|cookie|encryption[_-]?key|apikey|api[_-]?key|obs_password|dashboard_passphrase)/i;

const SRT_PASSPHRASE_URL_PATTERN = /(passphrase=)([^&\s"']+)/gi;

export function redactString(input: string, extraSecrets: string[] = []): string {
  let output = input.replace(SRT_PASSPHRASE_URL_PATTERN, `$1${REDACTED}`);
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 4) {
      output = output.split(secret).join(REDACTED);
    }
  }
  return output;
}

export function redactUnknown(
  value: unknown,
  extraSecrets: string[] = [],
  depth = 0
): unknown {
  if (depth > 8 || value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return redactString(value, extraSecrets);
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactUnknown(item, extraSecrets, depth + 1));
  }

  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(key)) {
        result[key] = REDACTED;
      } else {
        result[key] = redactUnknown(val, extraSecrets, depth + 1);
      }
    }
    return result;
  }

  return value;
}

export function formatObsSourceName(slotIndex: number, role: string): string {
  const index = String(slotIndex).padStart(2, '0');
  const sanitizedRole = role
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return `CAM_${index}_${sanitizedRole || 'FEED'}`;
}

export function isPrivateOrCgnatIpv4(ip: string): {
  isPrivate: boolean;
  isCgnat: boolean;
  isLoopback: boolean;
  isValidIpv4: boolean;
} {
  const parts = ip.split('.').map((p) => Number(p));
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255) ||
    !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)
  ) {
    return { isPrivate: false, isCgnat: false, isLoopback: false, isValidIpv4: false };
  }
  const [a, b] = parts;
  const isLoopback = a === 127;
  const isCgnat = a === 100 && b >= 64 && b <= 127;
  const isPrivate =
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254);

  return { isPrivate, isCgnat, isLoopback, isValidIpv4: true };
}
