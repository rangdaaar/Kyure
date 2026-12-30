import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type {
  AccessKey,
  ApkMetadata,
  GateConfig,
  NavTab,
  VerificationLog,
  VerificationResult,
} from './types';
import {
  createSeedKeys,
  DEFAULT_GATE_CONFIG,
  getEffectiveKeyStatus,
  makeSafeId,
  maskKey,
  verifyAccessKey,
} from './utils/gateLogic';
import { createIntegrationZipBlob } from './utils/codeGenerators';
import { StudioView } from './components/StudioView';
import { KeysView } from './components/KeysView';
import { LiveApiView } from './components/LiveApiView';
import { ExportView } from './components/ExportView';

const STORAGE_KEY = 'gateapk_workspace_v2';

interface LocalWorkspaceSnapshot {
  apk: ApkMetadata | null;
  config: GateConfig;
  keys: AccessKey[];
  logs: VerificationLog[];
}

function readLocalFallback(): LocalWorkspaceSnapshot {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalWorkspaceSnapshot>;
      if (parsed.config && Array.isArray(parsed.keys)) {
        return {
          apk: parsed.apk ?? null,
          config: { ...DEFAULT_GATE_CONFIG, ...parsed.config },
          keys: parsed.keys,
          logs: Array.isArray(parsed.logs) ? parsed.logs : [],
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    apk: null,
    config: DEFAULT_GATE_CONFIG,
    keys: createSeedKeys(),
    logs: [],
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('studio');
  const [apk, setApk] = useState<ApkMetadata | null>(null);
  const [config, setConfig] = useState<GateConfig>(DEFAULT_GATE_CONFIG);
  const [keys, setKeys] = useState<AccessKey[]>(() => createSeedKeys());
  const [logs, setLogs] = useState<VerificationLog[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    window.setTimeout(() => {
      setNotice((prev) => (prev === text ? null : prev));
    }, 2600);
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch('/api/workspace');
        if (!res.ok) throw new Error('workspace fetch failed');
        const data = (await res.json()) as LocalWorkspaceSnapshot;
        if (!active) return;
        setApk(data.apk ?? null);
        setConfig({ ...DEFAULT_GATE_CONFIG, ...(data.config || {}) });
        setKeys(Array.isArray(data.keys) ? data.keys : createSeedKeys());
        setLogs(Array.isArray(data.logs) ? data.logs : []);
      } catch {
        if (!active) return;
        const local = readLocalFallback();
        setApk(local.apk);
        setConfig(local.config);
        setKeys(local.keys);
        setLogs(local.logs);
      } finally {
        if (active) setHydrated(true);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const payload: LocalWorkspaceSnapshot = { apk, config, keys, logs };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }, [apk, config, keys, logs, hydrated]);

  const activeKeyCount = useMemo(
    () => keys.filter((k) => getEffectiveKeyStatus(k) === 'active').length,
    [keys],
  );

  const demoKeyHint = useMemo(() => {
    const firstActive = keys.find((k) => getEffectiveKeyStatus(k) === 'active');
    return firstActive?.key || 'DEMO-2026-OPEN';
  }, [keys]);

  const persistConfig = useCallback((nextConfig: GateConfig) => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      void fetch('/api/workspace/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextConfig),
      }).catch(() => {});
    }, 260);
  }, []);

  const handleConfigChange = useCallback(
    (patch: Partial<GateConfig>) => {
      setConfig((prev) => {
        const next = { ...prev, ...patch };
        persistConfig(next);
        return next;
      });
    },
    [persistConfig],
  );

  const handleApkUploaded = useCallback(
    async (file: File, nextApk: ApkMetadata, launcherActivity: string) => {
      // Upload real APK binary bytes to the Express server
      const uploadRes = await fetch('/api/apk/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/vnd.android.package-archive' },
        body: file,
      });

      const finalApk: ApkMetadata = uploadRes.ok
        ? { ...nextApk, hasUploadedBinary: true, downloadUrl: '/api/apk/download' }
        : { ...nextApk, hasUploadedBinary: false, downloadUrl: null };

      setApk(finalApk);
      setConfig((prev) => ({ ...prev, targetActivity: launcherActivity }));
      showNotice(`Uploaded real APK: ${finalApk.fileName}`);

      await fetch('/api/workspace/apk', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apk: finalApk, launcherActivity }),
      }).catch(() => {});
    },
    [showNotice],
  );

  const handleApkRemoved = useCallback(async () => {
    setApk(null);
    setConfig((prev) => ({ ...prev, targetActivity: '' }));
    showNotice('Removed uploaded APK');
    await fetch('/api/apk', { method: 'DELETE' }).catch(() => {});
  }, [showNotice]);

  const refreshLogsAndKeys = useCallback(async () => {
    try {
      const res = await fetch('/api/workspace');
      if (!res.ok) return;
      const data = (await res.json()) as LocalWorkspaceSnapshot;
      if (Array.isArray(data.keys)) setKeys(data.keys);
      if (Array.isArray(data.logs)) setLogs(data.logs);
    } catch {
      // Ignore transient errors
    }
  }, []);

  const handleAttemptUnlock = useCallback(
    async (inputKey: string, deviceId: string): Promise<VerificationResult> => {
      if (config.verificationMode === 'online') {
        try {
          const res = await fetch('/api/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              appId: apk?.id || 'your-app',
              key: inputKey,
              deviceId,
              mode: 'online',
            }),
          });
          const data = await res.json();
          await refreshLogsAndKeys();
          return {
            valid: Boolean(data.valid),
            reason: String(data.reason || 'unknown'),
            message: String(data.message || config.errorMessage),
            matchedKey: data.key,
            expiresAt: data.expiresAt,
            remainingUses: data.remainingUses,
          };
        } catch {
          // Fall through to local verification
        }
      }

      const result = verifyAccessKey({
        keys,
        inputKey,
        deviceId,
        caseSensitive: config.caseSensitive,
        errorMessage: config.errorMessage,
      });

      const logEntry: VerificationLog = {
        id: makeSafeId('log'),
        timestamp: new Date().toISOString(),
        appId: apk?.id || 'your-app',
        packageName: apk?.packageName || 'not-uploaded',
        keyMasked: maskKey(inputKey),
        deviceId,
        mode: 'offline',
        valid: result.valid,
        reason: result.reason,
      };
      setLogs((prev) => [logEntry, ...prev].slice(0, 80));

      if (result.valid && result.matchedKey) {
        const updatedKey = result.matchedKey;
        setKeys((prev) => prev.map((k) => (k.id === updatedKey.id ? updatedKey : k)));
      }
      return result;
    },
    [apk, config.caseSensitive, config.errorMessage, config.verificationMode, keys, refreshLogsAndKeys],
  );

  const handleCreateKey = useCallback(
    async (payload: { key: string; label: string; maxUses: number; expiresAt: string | null }) => {
      try {
        const res = await fetch('/api/keys', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || 'Could not create key.' };
        setKeys((prev) => [data.key as AccessKey, ...prev]);
        showNotice(`Created key ${data.key.key}`);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach server.' };
      }
    },
    [showNotice],
  );

  const handleBulkCreate = useCallback(
    async (payload: {
      count: number;
      prefix: string;
      maxUses: number;
      expiresAt: string | null;
      label: string;
    }) => {
      try {
        const res = await fetch('/api/keys/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) return { ok: false, error: data.error || 'Bulk generation failed.' };
        setKeys((prev) => [...(data.keys as AccessKey[]), ...prev]);
        showNotice(`Generated ${data.keys.length} access keys`);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach server.' };
      }
    },
    [showNotice],
  );

  const handleToggleKeyStatus = useCallback(async (item: AccessKey) => {
    const nextStatus = item.status === 'active' ? 'disabled' : 'active';
    setKeys((prev) => prev.map((k) => (k.id === item.id ? { ...k, status: nextStatus } : k)));
    await fetch(`/api/keys/${encodeURIComponent(item.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    }).catch(() => {});
  }, []);

  const handleResetKeyUses = useCallback(
    async (item: AccessKey) => {
      setKeys((prev) =>
        prev.map((k) => (k.id === item.id ? { ...k, usedCount: 0, boundDevices: [] } : k)),
      );
      showNotice(`Reset uses for ${item.key}`);
      await fetch(`/api/keys/${encodeURIComponent(item.id)}/reset`, { method: 'POST' }).catch(() => {});
    },
    [showNotice],
  );

  const handleDeleteKey = useCallback(
    async (item: AccessKey) => {
      setKeys((prev) => prev.filter((k) => k.id !== item.id));
      showNotice(`Deleted key ${item.key}`);
      await fetch(`/api/keys/${encodeURIComponent(item.id)}`, { method: 'DELETE' }).catch(() => {});
    },
    [showNotice],
  );

  const handleClearLogs = useCallback(async () => {
    setLogs([]);
    await fetch('/api/logs', { method: 'DELETE' }).catch(() => {});
  }, []);

  const handleDownloadZip = useCallback(async () => {
    setDownloadingZip(true);
    try {
      const origin = window.location.origin;
      const blob = await createIntegrationZipBlob(apk, config, keys, origin);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const baseName = (apk?.fileName || 'your-app').replace(/\.apk$/i, '') || 'app';
      a.download = `${baseName}-gateapk-kit.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showNotice('Downloaded GateAPK integration kit');
    } catch {
      showNotice('Failed to build ZIP package');
    } finally {
      setDownloadingZip(false);
    }
  }, [apk, config, keys, showNotice]);

  const navItems: { id: NavTab; label: string }[] = [
    { id: 'studio', label: 'Studio' },
    { id: 'keys', label: 'Keys' },
    { id: 'api', label: 'Live API' },
    { id: 'export', label: 'Export' },
  ];

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-[#111827] flex flex-col">
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-[#E4E7EC]">
        <div className="max-w-[1280px] mx-auto h-16 px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className="text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0"
          >
            GateAPK
          </button>

          <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto" aria-label="Main navigation">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-[#111827]' : 'text-[#4B5563] hover:text-[#111827]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      className="absolute bottom-0 inset-x-0 h-[2px] bg-[#2563EB]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="hidden sm:flex items-center shrink-0">
            <button
              type="button"
              disabled={downloadingZip}
              onClick={() => void handleDownloadZip()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#111827] hover:bg-[#1F2937] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {downloadingZip ? 'Packing...' : 'Download Kit'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-8">
        {activeTab === 'studio' && (
          <StudioView
            apk={apk}
            config={config}
            demoKeyHint={demoKeyHint}
            activeKeyCount={activeKeyCount}
            onApkUploaded={handleApkUploaded}
            onApkRemoved={handleApkRemoved}
            onConfigChange={handleConfigChange}
            onAttemptUnlock={handleAttemptUnlock}
          />
        )}

        {activeTab === 'keys' && (
          <KeysView
            keys={keys}
            caseSensitive={config.caseSensitive}
            onCreateKey={handleCreateKey}
            onBulkCreate={handleBulkCreate}
            onToggleKeyStatus={handleToggleKeyStatus}
            onResetKeyUses={handleResetKeyUses}
            onDeleteKey={handleDeleteKey}
          />
        )}

        {activeTab === 'api' && (
          <LiveApiView
            apk={apk}
            config={config}
            logs={logs}
            defaultKey={demoKeyHint}
            onApiTestComplete={refreshLogsAndKeys}
            onClearLogs={handleClearLogs}
          />
        )}

        {activeTab === 'export' && (
          <ExportView
            apk={apk}
            config={config}
            keys={keys}
            downloadingZip={downloadingZip}
            onDownloadZip={handleDownloadZip}
          />
        )}
      </main>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-[#111827] text-white text-xs font-medium shadow-lg"
        >
          {notice}
        </div>
      )}

      <footer className="border-t border-[#E4E7EC] bg-white">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#6B7280]">
          <span>GateAPK — Join Channel &amp; Key-Popup Studio for Real Android APKs</span>
          <span className="font-mono tabular-nums">{apk?.packageName || 'No APK uploaded'}</span>
        </div>
      </footer>
    </div>
  );
}
