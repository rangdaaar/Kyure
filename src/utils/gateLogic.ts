import type {
  AccessKey,
  EffectiveKeyStatus,
  GateConfig,
  VerificationResult,
} from '../types';

export const DEFAULT_GATE_CONFIG: GateConfig = {
  popupMode: 'both',
  title: 'Welcome to our app',
  subtitle: 'Enter your access key below to unlock and open this app.',
  inputPlaceholder: 'Enter access key (e.g. DEMO-2026-OPEN)',
  unlockButtonText: 'Unlock App',
  errorMessage: 'Invalid or expired key. Please check and try again.',
  supportButtonText: 'Get an access key',
  supportUrl: 'https://t.me/your_channel',
  showSupportButton: true,
  formatHint: 'Format: XXXX-XXXX-XXXX',
  footerNote: 'Verified once before opening the app.',
  channelTitle: 'Join our channel',
  channelSubtitle: 'Join our official channel for updates, announcements, and new releases before opening the app.',
  channelName: '@your_channel',
  channelUrl: 'https://t.me/your_channel',
  channelJoinButtonText: 'Join Channel',
  channelContinueText: 'I Joined — Continue',
  channelRequireTap: true,
  channelCountdownSec: 3,
  layout: 'dialog',
  theme: 'light',
  accentColor: '#2563EB',
  borderRadius: 16,
  backdropBlur: true,
  showAppIcon: true,
  blockBackButton: true,
  rememberKey: true,
  caseSensitive: false,
  verificationMode: 'offline',
  targetActivity: '',
  apiBaseUrl: '',
};

export function createSeedKeys(): AccessKey[] {
  return [
    {
      id: 'key-demo-1',
      key: 'DEMO-2026-OPEN',
      label: 'Public Demo Key',
      status: 'active',
      maxUses: 0,
      usedCount: 0,
      boundDevices: [],
      expiresAt: null,
      createdAt: '2026-12-28T10:00:00.000Z',
      lastUsedAt: null,
    },
    {
      id: 'key-vip-2',
      key: 'VIP-8K4M-29QZ',
      label: 'VIP Access',
      status: 'active',
      maxUses: 3,
      usedCount: 0,
      boundDevices: [],
      expiresAt: '2027-06-30',
      createdAt: '2026-12-29T12:30:00.000Z',
      lastUsedAt: null,
    },
  ];
}

export function isKeyExpired(key: AccessKey, now: Date = new Date()): boolean {
  if (!key.expiresAt) return false;
  const endOfDay = new Date(`${key.expiresAt}T23:59:59.999Z`);
  if (Number.isNaN(endOfDay.getTime())) return false;
  return now.getTime() > endOfDay.getTime();
}

export function getEffectiveKeyStatus(key: AccessKey, now: Date = new Date()): EffectiveKeyStatus {
  if (key.status === 'disabled') return 'disabled';
  if (isKeyExpired(key, now)) return 'expired';
  if (key.maxUses > 0 && key.usedCount >= key.maxUses) return 'exhausted';
  return 'active';
}

export function normalizeKeyValue(raw: string, caseSensitive: boolean): string {
  const trimmed = raw.trim();
  return caseSensitive ? trimmed : trimmed.toUpperCase();
}

export function maskKey(raw: string): string {
  const value = raw.trim();
  if (value.length <= 6) return '***';
  return `${value.slice(0, 4)}••••${value.slice(-3)}`;
}

export function generateFormattedKey(prefix = 'APP', segments = 2, segmentLength = 4): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const cleanPrefix = prefix
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  const parts: string[] = [];
  if (cleanPrefix) parts.push(cleanPrefix);

  for (let s = 0; s < segments; s++) {
    let chunk = '';
    for (let i = 0; i < segmentLength; i++) {
      const idx = Math.floor(Math.random() * alphabet.length);
      chunk += alphabet[idx];
    }
    parts.push(chunk);
  }
  return parts.join('-');
}

export function verifyAccessKey(params: {
  keys: AccessKey[];
  inputKey: string;
  deviceId: string;
  caseSensitive: boolean;
  errorMessage: string;
  now?: Date;
}): VerificationResult {
  const { keys, inputKey, deviceId, caseSensitive, errorMessage, now = new Date() } = params;
  const trimmedInput = inputKey.trim();

  if (!trimmedInput) {
    return {
      valid: false,
      reason: 'empty_key',
      message: 'Please enter an access key to continue.',
    };
  }

  const normalizedInput = normalizeKeyValue(trimmedInput, caseSensitive);
  const found = keys.find(
    (entry) => normalizeKeyValue(entry.key, caseSensitive) === normalizedInput,
  );

  if (!found) {
    return {
      valid: false,
      reason: 'not_found',
      message: errorMessage || 'Invalid access key.',
    };
  }

  if (found.status === 'disabled') {
    return {
      valid: false,
      reason: 'disabled',
      message: 'This key has been disabled by the app owner.',
      matchedKey: found,
    };
  }

  if (isKeyExpired(found, now)) {
    return {
      valid: false,
      reason: 'expired',
      message: `This key expired on ${found.expiresAt}.`,
      matchedKey: found,
    };
  }

  const cleanDevice = deviceId.trim() || 'preview-device';
  const alreadyBound = found.boundDevices.includes(cleanDevice);
  if (!alreadyBound && found.maxUses > 0 && found.usedCount >= found.maxUses) {
    return {
      valid: false,
      reason: 'max_uses_reached',
      message: `Device limit reached (${found.usedCount}/${found.maxUses} used).`,
      matchedKey: found,
    };
  }

  const nextUsedCount = alreadyBound ? found.usedCount : found.usedCount + 1;
  const nextBound = alreadyBound ? found.boundDevices : [...found.boundDevices, cleanDevice];
  const updatedKey: AccessKey = {
    ...found,
    usedCount: nextUsedCount,
    boundDevices: nextBound,
    lastUsedAt: now.toISOString(),
  };

  return {
    valid: true,
    reason: alreadyBound ? 'valid_existing_device' : 'valid',
    message: 'Access key verified. Opening app...',
    matchedKey: updatedKey,
    expiresAt: updatedKey.expiresAt,
    remainingUses: updatedKey.maxUses > 0 ? Math.max(0, updatedKey.maxUses - updatedKey.usedCount) : null,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function deriveAppNameFromFile(fileName: string): string {
  const withoutExt = fileName.replace(/\.(apk|xapk|zip)$/i, '');
  const cleaned = withoutExt
    .replace(/[-_.]v?\d+(\.\d+)*$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned) return 'Android App';
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export async function sha256Hex(input: string | ArrayBuffer | Uint8Array): Promise<string> {
  let bytes: Uint8Array;
  if (typeof input === 'string') {
    bytes = new TextEncoder().encode(input);
  } else if (input instanceof Uint8Array) {
    bytes = input;
  } else {
    bytes = new Uint8Array(input);
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function sanitizeUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

export function buildAndroidIntentUrl(packageName: string, targetActivity?: string): string {
  const safePkg = packageName.replace(/[^a-zA-Z0-9._]/g, '');
  if (!safePkg) return '';
  const component = targetActivity && targetActivity.includes('.') ? targetActivity : '';
  return component
    ? `intent://#Intent;package=${safePkg};component=${safePkg}/${component};action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end`
    : `intent://#Intent;package=${safePkg};action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end`;
}
