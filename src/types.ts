export type PopupMode = 'key' | 'channel' | 'both';
export type PopupLayout = 'dialog' | 'bottom-sheet' | 'fullscreen';
export type PopupTheme = 'light' | 'dark' | 'obsidian';
export type VerificationMode = 'offline' | 'online';
export type KeyStatus = 'active' | 'disabled';
export type EffectiveKeyStatus = 'active' | 'disabled' | 'expired' | 'exhausted';
export type NavTab = 'studio' | 'keys' | 'api' | 'export';

export interface ApkMetadata {
  id: string;
  fileName: string;
  appName: string;
  packageName: string;
  versionName: string;
  sizeBytes: number;
  sha256: string;
  entryCount: number;
  dexCount: number;
  hasManifest: boolean;
  hasResources: boolean;
  abis: string[];
  activities: string[];
  permissions: string[];
  iconDataUrl: string | null;
  uploadedAt: string;
  hasUploadedBinary: boolean;
  downloadUrl: string | null;
  manifestNotes: string[];
}

export interface GateConfig {
  popupMode: PopupMode;
  title: string;
  subtitle: string;
  inputPlaceholder: string;
  unlockButtonText: string;
  errorMessage: string;
  supportButtonText: string;
  supportUrl: string;
  showSupportButton: boolean;
  formatHint: string;
  footerNote: string;
  channelTitle: string;
  channelSubtitle: string;
  channelName: string;
  channelUrl: string;
  channelJoinButtonText: string;
  channelContinueText: string;
  channelRequireTap: boolean;
  channelCountdownSec: number;
  layout: PopupLayout;
  theme: PopupTheme;
  accentColor: string;
  borderRadius: number;
  backdropBlur: boolean;
  showAppIcon: boolean;
  blockBackButton: boolean;
  rememberKey: boolean;
  caseSensitive: boolean;
  verificationMode: VerificationMode;
  targetActivity: string;
  apiBaseUrl: string;
}

export interface AccessKey {
  id: string;
  key: string;
  label: string;
  status: KeyStatus;
  maxUses: number; // 0 = unlimited
  usedCount: number;
  boundDevices: string[];
  expiresAt: string | null; // ISO date string YYYY-MM-DD or null for lifetime
  createdAt: string;
  lastUsedAt: string | null;
}

export interface VerificationLog {
  id: string;
  timestamp: string;
  appId: string;
  packageName: string;
  keyMasked: string;
  deviceId: string;
  mode: VerificationMode;
  valid: boolean;
  reason: string;
}

export interface VerificationResult {
  valid: boolean;
  reason: string;
  message: string;
  matchedKey?: AccessKey;
  expiresAt?: string | null;
  remainingUses?: number | null;
}

export interface WorkspaceState {
  apk: ApkMetadata | null;
  config: GateConfig;
  keys: AccessKey[];
  logs: VerificationLog[];
}

export const ACCENT_SWATCHES = [
  { name: 'Cobalt', value: '#2563EB' },
  { name: 'Emerald', value: '#059669' },
  { name: 'Amber', value: '#D97706' },
  { name: 'Slate', value: '#334155' },
  { name: 'Crimson', value: '#DC2626' },
  { name: 'Teal', value: '#0D9488' },
] as const;
