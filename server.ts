import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const DATA_DIR = path.resolve(__dirname, '.data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const UPLOADED_APK_PATH = path.join(UPLOADS_DIR, 'current.apk');
const STORE_PATH = path.join(DATA_DIR, 'gateapk-store.json');

interface AccessKeyRecord {
  id: string;
  key: string;
  label: string;
  status: 'active' | 'disabled';
  maxUses: number;
  usedCount: number;
  boundDevices: string[];
  expiresAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

interface VerificationLogRecord {
  id: string;
  timestamp: string;
  appId: string;
  packageName: string;
  keyMasked: string;
  deviceId: string;
  mode: 'offline' | 'online';
  valid: boolean;
  reason: string;
}

interface ApkRecord {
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

interface GateConfigRecord {
  popupMode: 'key' | 'channel' | 'both';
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
  layout: 'dialog' | 'bottom-sheet' | 'fullscreen';
  theme: 'light' | 'dark' | 'obsidian';
  accentColor: string;
  borderRadius: number;
  backdropBlur: boolean;
  showAppIcon: boolean;
  blockBackButton: boolean;
  rememberKey: boolean;
  caseSensitive: boolean;
  verificationMode: 'offline' | 'online';
  targetActivity: string;
  apiBaseUrl: string;
}

interface StoreData {
  apk: ApkRecord | null;
  config: GateConfigRecord;
  keys: AccessKeyRecord[];
  logs: VerificationLogRecord[];
}

function createInitialConfig(): GateConfigRecord {
  return {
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
    channelSubtitle:
      'Join our official channel for updates, announcements, and new releases before opening the app.',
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
}

function createInitialStore(): StoreData {
  return {
    apk: null,
    config: createInitialConfig(),
    keys: [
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
    ],
    logs: [],
  };
}

function loadStore(): StoreData {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      if (parsed && parsed.config && Array.isArray(parsed.keys)) {
        const hasBinary = fs.existsSync(UPLOADED_APK_PATH);
        const apkRecord =
          parsed.apk && parsed.apk.fileName && parsed.apk.hasUploadedBinary !== false
            ? {
                ...parsed.apk,
                activities: Array.isArray(parsed.apk.activities) ? parsed.apk.activities : [],
                permissions: Array.isArray(parsed.apk.permissions) ? parsed.apk.permissions : [],
                hasUploadedBinary: hasBinary,
                downloadUrl: hasBinary ? '/api/apk/download' : null,
              }
            : null;
        return {
          apk: apkRecord,
          config: { ...createInitialConfig(), ...parsed.config },
          keys: parsed.keys,
          logs: Array.isArray(parsed.logs) ? parsed.logs : [],
        };
      }
    }
  } catch {
    // Fall back to fresh store if unreadable
  }
  const initial = createInitialStore();
  saveStore(initial);
  return initial;
}

function saveStore(data: StoreData): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function maskKeyValue(raw: string): string {
  const val = raw.trim();
  if (val.length <= 6) return '***';
  return `${val.slice(0, 4)}••••${val.slice(-3)}`;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const dt = new Date(`${expiresAt}T23:59:59.999Z`);
  if (Number.isNaN(dt.getTime())) return false;
  return Date.now() > dt.getTime();
}

function generateKey(prefix = 'APP'): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const cleanPrefix = prefix.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const parts: string[] = cleanPrefix ? [cleanPrefix] : [];
  for (let s = 0; s < 2; s++) {
    let chunk = '';
    for (let i = 0; i < 4; i++) {
      chunk += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    parts.push(chunk);
  }
  return parts.join('-');
}

function sanitizeDownloadFileName(fileName: string): string {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'uploaded-app.apk';
}

let store = loadStore();

async function startServer() {
  const app = express();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'GateAPK' });
  });

  // Real binary APK upload (raw stream up to 250 MB)
  app.post(
    '/api/apk/upload',
    express.raw({ type: ['application/vnd.android.package-archive', 'application/octet-stream', 'application/zip', '*/*'], limit: '250mb' }),
    (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'No APK file data received.' });
        return;
      }
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(UPLOADED_APK_PATH, req.body);
      res.json({
        stored: true,
        sizeBytes: req.body.length,
        downloadUrl: '/api/apk/download',
      });
    },
  );

  // Download exact uploaded APK binary
  app.get('/api/apk/download', (_req, res) => {
    if (!fs.existsSync(UPLOADED_APK_PATH)) {
      res.status(404).json({ error: 'No uploaded APK found on server.' });
      return;
    }
    const fileName = sanitizeDownloadFileName(store.apk?.fileName || 'uploaded-app.apk');
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    fs.createReadStream(UPLOADED_APK_PATH).pipe(res);
  });

  app.use(express.json({ limit: '10mb' }));

  app.get('/api/workspace', (_req, res) => {
    res.json(store);
  });

  app.put('/api/workspace/config', (req, res) => {
    const incoming = req.body as Partial<GateConfigRecord>;
    if (!incoming || typeof incoming !== 'object') {
      res.status(400).json({ error: 'Invalid configuration payload.' });
      return;
    }
    store.config = {
      ...store.config,
      ...incoming,
      borderRadius: Math.max(0, Math.min(32, Number(incoming.borderRadius ?? store.config.borderRadius))),
      channelCountdownSec: Math.max(
        0,
        Math.min(30, Math.floor(Number(incoming.channelCountdownSec ?? store.config.channelCountdownSec))),
      ),
    };
    saveStore(store);
    res.json({ config: store.config });
  });

  app.put('/api/workspace/apk', (req, res) => {
    const { apk, launcherActivity } = req.body as { apk?: ApkRecord; launcherActivity?: string };
    if (!apk || !apk.fileName || !apk.packageName) {
      res.status(400).json({ error: 'Invalid APK metadata payload.' });
      return;
    }
    const hasBinary = fs.existsSync(UPLOADED_APK_PATH);
    store.apk = {
      ...apk,
      activities: Array.isArray(apk.activities) ? apk.activities : [],
      permissions: Array.isArray(apk.permissions) ? apk.permissions : [],
      hasUploadedBinary: hasBinary,
      downloadUrl: hasBinary ? '/api/apk/download' : null,
    };
    if (launcherActivity && typeof launcherActivity === 'string') {
      store.config.targetActivity = launcherActivity;
    }
    saveStore(store);
    res.json({ apk: store.apk, config: store.config });
  });

  app.delete('/api/apk', (_req, res) => {
    try {
      if (fs.existsSync(UPLOADED_APK_PATH)) {
        fs.unlinkSync(UPLOADED_APK_PATH);
      }
    } catch {
      // Ignore unlink error
    }
    store.apk = null;
    store.config.targetActivity = '';
    saveStore(store);
    res.json({ removed: true });
  });

  app.get('/api/keys', (_req, res) => {
    res.json({ keys: store.keys });
  });

  app.post('/api/keys', (req, res) => {
    const body = req.body as Partial<AccessKeyRecord> & { prefix?: string };
    const rawKey = (body.key ?? '').trim() || generateKey(body.prefix || 'APP');
    const normalized = store.config.caseSensitive ? rawKey : rawKey.toUpperCase();

    const duplicate = store.keys.some((item) => {
      const candidate = store.config.caseSensitive ? item.key.trim() : item.key.trim().toUpperCase();
      return candidate === normalized;
    });
    if (duplicate) {
      res.status(409).json({ error: 'This key already exists.' });
      return;
    }

    const maxUsesRaw = Number(body.maxUses ?? 0);
    const created: AccessKeyRecord = {
      id: makeId('key'),
      key: normalized,
      label: (body.label ?? '').trim() || 'App User',
      status: body.status === 'disabled' ? 'disabled' : 'active',
      maxUses: Number.isFinite(maxUsesRaw) && maxUsesRaw > 0 ? Math.floor(maxUsesRaw) : 0,
      usedCount: 0,
      boundDevices: [],
      expiresAt: body.expiresAt && /^\d{4}-\d{2}-\d{2}$/.test(body.expiresAt) ? body.expiresAt : null,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };

    store.keys.unshift(created);
    saveStore(store);
    res.status(201).json({ key: created });
  });

  app.post('/api/keys/bulk', (req, res) => {
    const { count = 5, prefix = 'APP', maxUses = 1, expiresAt = null, label = 'Batch Key' } = req.body as {
      count?: number;
      prefix?: string;
      maxUses?: number;
      expiresAt?: string | null;
      label?: string;
    };
    const safeCount = Math.max(1, Math.min(50, Math.floor(Number(count) || 5)));
    const safeMaxUses = Math.max(0, Math.floor(Number(maxUses) || 0));
    const safeExpiry = expiresAt && /^\d{4}-\d{2}-\d{2}$/.test(expiresAt) ? expiresAt : null;
    const existingSet = new Set(store.keys.map((k) => k.key.toUpperCase()));
    const created: AccessKeyRecord[] = [];

    for (let i = 0; i < safeCount; i++) {
      let candidate = generateKey(prefix);
      let guard = 0;
      while (existingSet.has(candidate.toUpperCase()) && guard < 20) {
        candidate = generateKey(prefix);
        guard++;
      }
      existingSet.add(candidate.toUpperCase());
      const entry: AccessKeyRecord = {
        id: makeId('key'),
        key: candidate,
        label: `${(label || 'Batch Key').trim()} #${i + 1}`,
        status: 'active',
        maxUses: safeMaxUses,
        usedCount: 0,
        boundDevices: [],
        expiresAt: safeExpiry,
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
      };
      created.push(entry);
    }

    store.keys = [...created, ...store.keys];
    saveStore(store);
    res.status(201).json({ keys: created });
  });

  app.patch('/api/keys/:id', (req, res) => {
    const idx = store.keys.findIndex((item) => item.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Key not found.' });
      return;
    }
    const patch = req.body as Partial<AccessKeyRecord>;
    const current = store.keys[idx];
    const updated: AccessKeyRecord = {
      ...current,
      label: typeof patch.label === 'string' ? patch.label.trim() || current.label : current.label,
      status: patch.status === 'disabled' || patch.status === 'active' ? patch.status : current.status,
      maxUses:
        typeof patch.maxUses === 'number' && Number.isFinite(patch.maxUses)
          ? Math.max(0, Math.floor(patch.maxUses))
          : current.maxUses,
      expiresAt:
        patch.expiresAt === null
          ? null
          : typeof patch.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(patch.expiresAt)
            ? patch.expiresAt
            : current.expiresAt,
    };
    store.keys[idx] = updated;
    saveStore(store);
    res.json({ key: updated });
  });

  app.post('/api/keys/:id/reset', (req, res) => {
    const idx = store.keys.findIndex((item) => item.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Key not found.' });
      return;
    }
    store.keys[idx] = {
      ...store.keys[idx],
      usedCount: 0,
      boundDevices: [],
    };
    saveStore(store);
    res.json({ key: store.keys[idx] });
  });

  app.delete('/api/keys/:id', (req, res) => {
    const prevLen = store.keys.length;
    store.keys = store.keys.filter((item) => item.id !== req.params.id);
    if (store.keys.length === prevLen) {
      res.status(404).json({ error: 'Key not found.' });
      return;
    }
    saveStore(store);
    res.json({ deleted: true });
  });

  app.post('/api/verify', (req, res) => {
    const body = req.body as {
      key?: string;
      deviceId?: string;
      appId?: string;
      mode?: 'offline' | 'online';
    };
    const inputKey = String(body.key ?? '').trim();
    const deviceId = String(body.deviceId ?? 'android-device').trim() || 'android-device';
    const mode = body.mode === 'offline' ? 'offline' : 'online';
    const nowIso = new Date().toISOString();

    const recordLog = (valid: boolean, reason: string) => {
      const entry: VerificationLogRecord = {
        id: makeId('log'),
        timestamp: nowIso,
        appId: body.appId || store.apk?.id || 'no-apk',
        packageName: store.apk?.packageName || 'not-uploaded',
        keyMasked: maskKeyValue(inputKey),
        deviceId,
        mode,
        valid,
        reason,
      };
      store.logs.unshift(entry);
      if (store.logs.length > 80) store.logs = store.logs.slice(0, 80);
      return entry;
    };

    if (!inputKey) {
      const log = recordLog(false, 'empty_key');
      saveStore(store);
      res.status(400).json({
        valid: false,
        reason: 'empty_key',
        message: 'Please enter an access key to continue.',
        log,
      });
      return;
    }

    const norm = (v: string) => (store.config.caseSensitive ? v.trim() : v.trim().toUpperCase());
    const idx = store.keys.findIndex((item) => norm(item.key) === norm(inputKey));
    if (idx === -1) {
      const log = recordLog(false, 'not_found');
      saveStore(store);
      res.status(401).json({
        valid: false,
        reason: 'not_found',
        message: store.config.errorMessage || 'Invalid access key.',
        log,
      });
      return;
    }

    const keyRecord = store.keys[idx];
    if (keyRecord.status === 'disabled') {
      const log = recordLog(false, 'disabled');
      saveStore(store);
      res.status(403).json({
        valid: false,
        reason: 'disabled',
        message: 'This key has been disabled by the app owner.',
        log,
      });
      return;
    }

    if (isExpired(keyRecord.expiresAt)) {
      const log = recordLog(false, 'expired');
      saveStore(store);
      res.status(403).json({
        valid: false,
        reason: 'expired',
        message: `This key expired on ${keyRecord.expiresAt}.`,
        log,
      });
      return;
    }

    const alreadyBound = keyRecord.boundDevices.includes(deviceId);
    if (!alreadyBound && keyRecord.maxUses > 0 && keyRecord.usedCount >= keyRecord.maxUses) {
      const log = recordLog(false, 'max_uses_reached');
      saveStore(store);
      res.status(403).json({
        valid: false,
        reason: 'max_uses_reached',
        message: `Device limit reached (${keyRecord.usedCount}/${keyRecord.maxUses} used).`,
        log,
      });
      return;
    }

    if (!alreadyBound) {
      keyRecord.usedCount += 1;
      keyRecord.boundDevices.push(deviceId);
    }
    keyRecord.lastUsedAt = nowIso;
    store.keys[idx] = keyRecord;

    const reason = alreadyBound ? 'valid_existing_device' : 'valid';
    const log = recordLog(true, reason);
    saveStore(store);

    res.json({
      valid: true,
      reason,
      message: 'Access key verified. Opening app...',
      app: store.apk
        ? {
            name: store.apk.appName,
            packageName: store.apk.packageName,
          }
        : null,
      expiresAt: keyRecord.expiresAt,
      remainingUses: keyRecord.maxUses > 0 ? Math.max(0, keyRecord.maxUses - keyRecord.usedCount) : null,
      key: keyRecord,
      log,
    });
  });

  app.get('/api/logs', (_req, res) => {
    res.json({ logs: store.logs });
  });

  app.delete('/api/logs', (_req, res) => {
    store.logs = [];
    saveStore(store);
    res.json({ cleared: true });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GateAPK running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GateAPK server:', err);
  process.exit(1);
});
