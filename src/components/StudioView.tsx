import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  FileArchive,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ApkMetadata,
  GateConfig,
  PopupLayout,
  PopupMode,
  PopupTheme,
  VerificationResult,
} from '../types';
import { ACCENT_SWATCHES } from '../types';
import { formatBytes } from '../utils/gateLogic';
import { parseApkBuffer } from '../utils/apkParser';
import { PhoneSimulator } from './PhoneSimulator';

interface StudioViewProps {
  apk: ApkMetadata | null;
  config: GateConfig;
  demoKeyHint: string;
  activeKeyCount: number;
  onApkUploaded: (file: File, apk: ApkMetadata, launcherActivity: string) => Promise<void>;
  onApkRemoved: () => Promise<void>;
  onConfigChange: (patch: Partial<GateConfig>) => void;
  onAttemptUnlock: (inputKey: string, deviceId: string) => Promise<VerificationResult>;
}

type EditorTab = 'channel' | 'key' | 'appearance' | 'behavior';

export function StudioView({
  apk,
  config,
  demoKeyHint,
  activeKeyCount,
  onApkUploaded,
  onApkRemoved,
  onConfigChange,
  onAttemptUnlock,
}: StudioViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [editorTab, setEditorTab] = useState<EditorTab>(
    config.popupMode === 'key' ? 'key' : 'channel',
  );
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [iconError, setIconError] = useState(false);

  const processFile = async (file: File) => {
    setUploadError(null);
    setUploading(true);
    try {
      const buffer = await file.arrayBuffer();
      const { metadata, launcherActivity } = await parseApkBuffer(buffer, file.name);
      setIconError(false);
      await onApkUploaded(file, metadata, launcherActivity);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to parse this APK file.');
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleModeChange = (mode: PopupMode) => {
    onConfigChange({ popupMode: mode });
    if (mode === 'channel' && editorTab === 'key') setEditorTab('channel');
    if (mode === 'key' && editorTab === 'channel') setEditorTab('key');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left Workspace Column */}
      <div className="lg:col-span-7 space-y-6">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-[#111827] leading-tight [text-wrap:balance]">
            APK Join Channel &amp; Key Gate
          </h1>
          <p className="mt-1.5 text-[15px] text-[#4B5563] max-w-[62ch]">
            Upload your real Android <span className="font-mono text-[#111827]">.apk</span> file and
            add a Join Channel popup, Welcome key gate, or both before your app opens.
          </p>
        </div>

        {/* Real APK Upload & Inspector */}
        <section
          aria-label="Real APK upload and inspection"
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`rounded-xl bg-white border transition-colors p-5 ${
            dragActive
              ? 'border-[#2563EB] bg-[#EFF6FF]/40'
              : apk
                ? 'border-[#E4E7EC]'
                : 'border-dashed border-[#CBD5E1]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".apk"
            onChange={handleFileChange}
            className="sr-only"
            aria-label="Upload real APK file"
          />

          {!apk ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-2">
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-[#F3F4F6] flex items-center justify-center text-[#111827] shrink-0">
                  <Upload className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold text-[#111827]">Upload your real APK file</h2>
                  <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">
                    Drop your <span className="font-mono text-[#374151]">.apk</span> here. We store the real binary on the server,
                    extract its package name, icon, activities, and permissions, and wire your popup directly to it.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#111827] hover:bg-[#1F2937] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                {uploading ? 'Uploading...' : 'Select APK'}
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  {apk.iconDataUrl && !iconError ? (
                    <img
                      src={apk.iconDataUrl}
                      alt={`${apk.appName} icon`}
                      referrerPolicy="no-referrer"
                      onError={() => setIconError(true)}
                      className="w-12 h-12 rounded-xl object-cover border border-black/10 shrink-0"
                    />
                  ) : (
                    <div
                      className="w-12 h-12 rounded-xl flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: config.accentColor }}
                    >
                      <FileArchive className="w-5 h-5" aria-hidden="true" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="text-[15px] font-semibold text-[#111827] truncate">{apk.appName}</h2>
                      <span className="text-xs font-medium text-[#059669] whitespace-nowrap shrink-0">
                        · Real APK uploaded
                      </span>
                    </div>
                    <p className="text-xs font-mono text-[#4B5563] truncate tabular-nums mt-0.5">
                      {apk.packageName} · v{apk.versionName} · {formatBytes(apk.sizeBytes)} · {apk.dexCount} DEX
                    </p>
                    <p className="text-[11px] font-mono text-[#6B7280] truncate mt-0.5">
                      {apk.fileName} · {apk.activities.length} activities · {apk.permissions.length} permissions
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {apk.downloadUrl && (
                    <a
                      href={apk.downloadUrl}
                      download={apk.fileName}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#374151] hover:text-[#111827] border border-[#D1D5DB] hover:bg-[#F9FAFB] rounded-lg whitespace-nowrap shrink-0"
                      title="Download your uploaded APK"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      Download
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#111827] hover:bg-[#1F2937] disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {uploading ? 'Uploading...' : 'Replace'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onApkRemoved()}
                    aria-label="Remove uploaded APK"
                    title="Remove uploaded APK"
                    className="p-2 text-[#6B7280] hover:text-[#DC2626] border border-[#E4E7EC] hover:border-[#FCA5A5] rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-[#F3F4F6] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#6B7280]">
                <span className="font-mono truncate">SHA-256: {apk.sha256.slice(0, 24)}…</span>
                {apk.abis.length > 0 && (
                  <span className="whitespace-nowrap">
                    ABIs: <span className="font-mono text-[#374151]">{apk.abis.join(', ')}</span>
                  </span>
                )}
              </div>
            </>
          )}

          {uploadError && (
            <div role="alert" className="mt-3 flex items-center gap-2 text-xs text-[#DC2626] font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{uploadError}</span>
            </div>
          )}
        </section>

        {/* Popup Mode Selector */}
        <section
          aria-label="Popup mode"
          className="rounded-xl bg-white border border-[#E4E7EC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div>
            <div className="text-sm font-semibold text-[#111827]">Popup Flow Before App Opens</div>
            <p className="text-xs text-[#6B7280] mt-0.5">
              Choose whether users see Join Channel, Welcome Key, or both popups first.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg shrink-0">
            {([
              { id: 'channel', label: 'Join Channel' },
              { id: 'key', label: 'Key Only' },
              { id: 'both', label: 'Channel + Key' },
            ] as { id: PopupMode; label: string }[]).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => handleModeChange(m.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  config.popupMode === m.id
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </section>

        {/* Popup Customizer Panel */}
        <section
          aria-label="Popup customization"
          className="rounded-xl bg-white border border-[#E4E7EC] overflow-hidden"
        >
          <div className="flex items-center justify-between gap-4 px-5 pt-4 pb-3 border-b border-[#E4E7EC] overflow-x-auto">
            <div className="flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg shrink-0" role="tablist" aria-label="Customizer sections">
              {([
                { id: 'channel', label: 'Join Channel' },
                { id: 'key', label: 'Welcome Key' },
                { id: 'appearance', label: 'Appearance' },
                { id: 'behavior', label: 'Behavior' },
              ] as const).map((tab) => {
                const active = editorTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setEditorTab(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <span className="hidden sm:inline text-xs text-[#6B7280] tabular-nums whitespace-nowrap shrink-0">
              {activeKeyCount} active key{activeKeyCount === 1 ? '' : 's'}
            </span>
          </div>

          <div className="p-5 space-y-5">
            {editorTab === 'channel' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="ch-title" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Channel Popup Title
                    </label>
                    <input
                      id="ch-title"
                      type="text"
                      value={config.channelTitle}
                      onChange={(e) => onConfigChange({ channelTitle: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label htmlFor="ch-name" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Channel Handle / Name
                    </label>
                    <input
                      id="ch-name"
                      type="text"
                      value={config.channelName}
                      onChange={(e) => onConfigChange({ channelName: e.target.value })}
                      placeholder="@your_channel"
                      className="w-full px-3 py-2 text-sm font-mono text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="ch-url" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Channel URL (Telegram / WhatsApp / YouTube)
                    </label>
                    <input
                      id="ch-url"
                      type="url"
                      value={config.channelUrl}
                      onChange={(e) => onConfigChange({ channelUrl: e.target.value })}
                      placeholder="https://t.me/your_channel"
                      className="w-full px-3 py-2 text-sm font-mono text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="ch-subtitle" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Channel Popup Message
                    </label>
                    <textarea
                      id="ch-subtitle"
                      rows={2}
                      value={config.channelSubtitle}
                      onChange={(e) => onConfigChange({ channelSubtitle: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB] resize-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="ch-join-btn" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Join Button Text
                    </label>
                    <input
                      id="ch-join-btn"
                      type="text"
                      value={config.channelJoinButtonText}
                      onChange={(e) => onConfigChange({ channelJoinButtonText: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label htmlFor="ch-cont-btn" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Continue Button Text
                    </label>
                    <input
                      id="ch-cont-btn"
                      type="text"
                      value={config.channelContinueText}
                      onChange={(e) => onConfigChange({ channelContinueText: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-[#F3F4F6] space-y-4">
                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div>
                      <span className="text-sm font-medium text-[#111827]">Require tap on Join Channel first</span>
                      <p className="text-xs text-[#6B7280]">Keeps Continue disabled until the user taps the channel link</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.channelRequireTap}
                      onChange={(e) => onConfigChange({ channelRequireTap: e.target.checked })}
                      className="w-4 h-4 accent-[#2563EB]"
                    />
                  </label>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="ch-wait" className="text-xs font-medium text-[#374151]">
                        Wait countdown after tapping Join
                      </label>
                      <span className="text-xs font-mono tabular-nums text-[#6B7280]">
                        {config.channelCountdownSec}s
                      </span>
                    </div>
                    <input
                      id="ch-wait"
                      type="range"
                      min={0}
                      max={15}
                      step={1}
                      value={config.channelCountdownSec}
                      onChange={(e) => onConfigChange({ channelCountdownSec: Number(e.target.value) })}
                      className="w-full accent-[#2563EB]"
                    />
                  </div>
                </div>
              </div>
            )}

            {editorTab === 'key' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="popup-title" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Popup Title
                    </label>
                    <input
                      id="popup-title"
                      type="text"
                      value={config.title}
                      onChange={(e) => onConfigChange({ title: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="popup-subtitle" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Popup Message
                    </label>
                    <textarea
                      id="popup-subtitle"
                      rows={2}
                      value={config.subtitle}
                      onChange={(e) => onConfigChange({ subtitle: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB] resize-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="popup-placeholder" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Key Input Placeholder
                    </label>
                    <input
                      id="popup-placeholder"
                      type="text"
                      value={config.inputPlaceholder}
                      onChange={(e) => onConfigChange({ inputPlaceholder: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label htmlFor="popup-button" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Unlock Button Text
                    </label>
                    <input
                      id="popup-button"
                      type="text"
                      value={config.unlockButtonText}
                      onChange={(e) => onConfigChange({ unlockButtonText: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="popup-error" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Wrong Key Error Message
                    </label>
                    <input
                      id="popup-error"
                      type="text"
                      value={config.errorMessage}
                      onChange={(e) => onConfigChange({ errorMessage: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label htmlFor="popup-hint" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Key Format Hint
                    </label>
                    <input
                      id="popup-hint"
                      type="text"
                      value={config.formatHint}
                      onChange={(e) => onConfigChange({ formatHint: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label htmlFor="popup-footer" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Footer Note
                    </label>
                    <input
                      id="popup-footer"
                      type="text"
                      value={config.footerNote}
                      onChange={(e) => onConfigChange({ footerNote: e.target.value })}
                      className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-[#F3F4F6] space-y-3">
                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div>
                      <span className="text-sm font-medium text-[#111827]">Show “Get key” link</span>
                      <p className="text-xs text-[#6B7280]">Lets users open your Telegram, WhatsApp, or website link</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.showSupportButton}
                      onChange={(e) => onConfigChange({ showSupportButton: e.target.checked })}
                      className="w-4 h-4 accent-[#2563EB]"
                    />
                  </label>
                  {config.showSupportButton && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="support-label" className="block text-xs font-medium text-[#374151] mb-1.5">
                          Link Label
                        </label>
                        <input
                          id="support-label"
                          type="text"
                          value={config.supportButtonText}
                          onChange={(e) => onConfigChange({ supportButtonText: e.target.value })}
                          className="w-full px-3 py-2 text-sm text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                        />
                      </div>
                      <div>
                        <label htmlFor="support-url" className="block text-xs font-medium text-[#374151] mb-1.5">
                          Support URL (https://)
                        </label>
                        <input
                          id="support-url"
                          type="url"
                          value={config.supportUrl}
                          onChange={(e) => onConfigChange({ supportUrl: e.target.value })}
                          className="w-full px-3 py-2 text-sm font-mono text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {editorTab === 'appearance' && (
              <div className="space-y-5">
                <div>
                  <span className="block text-xs font-medium text-[#374151] mb-2">Popup Layout</span>
                  <div className="grid grid-cols-3 gap-2.5">
                    {([
                      { id: 'dialog', label: 'Dialog Card', desc: 'Centered modal' },
                      { id: 'bottom-sheet', label: 'Bottom Sheet', desc: 'Slides up from bottom' },
                      { id: 'fullscreen', label: 'Full Screen', desc: 'Full launch lock' },
                    ] as { id: PopupLayout; label: string; desc: string }[]).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onConfigChange({ layout: opt.id })}
                        className={`text-left p-3 rounded-lg border transition-colors ${
                          config.layout === opt.id
                            ? 'border-[#2563EB] bg-[#EFF6FF]/60 text-[#111827]'
                            : 'border-[#E4E7EC] hover:border-[#CBD5E1] text-[#374151]'
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[11px] text-[#6B7280] mt-0.5">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#374151] mb-2">Popup Theme</span>
                  <div className="grid grid-cols-3 gap-2.5">
                    {([
                      { id: 'light', label: 'Clean Light', swatch: '#FFFFFF' },
                      { id: 'dark', label: 'Midnight Dark', swatch: '#111827' },
                      { id: 'obsidian', label: 'Obsidian', swatch: '#09090B' },
                    ] as { id: PopupTheme; label: string; swatch: string }[]).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onConfigChange({ theme: opt.id })}
                        className={`flex items-center gap-2.5 p-3 rounded-lg border transition-colors ${
                          config.theme === opt.id
                            ? 'border-[#2563EB] bg-[#EFF6FF]/60 text-[#111827]'
                            : 'border-[#E4E7EC] hover:border-[#CBD5E1] text-[#374151]'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                          style={{ backgroundColor: opt.swatch }}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-medium whitespace-nowrap truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#374151] mb-2">Accent Color</span>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {ACCENT_SWATCHES.map((swatch) => {
                      const active = config.accentColor.toLowerCase() === swatch.value.toLowerCase();
                      return (
                        <button
                          key={swatch.value}
                          type="button"
                          onClick={() => onConfigChange({ accentColor: swatch.value })}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium ${
                            active
                              ? 'border-[#111827] text-[#111827] bg-[#F9FAFB]'
                              : 'border-[#E4E7EC] text-[#4B5563] hover:border-[#CBD5E1]'
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full flex items-center justify-center"
                            style={{ backgroundColor: swatch.value }}
                            aria-hidden="true"
                          >
                            {active && <Check className="w-2.5 h-2.5 text-white" />}
                          </span>
                          {swatch.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="border-radius" className="text-xs font-medium text-[#374151]">
                      Corner Radius
                    </label>
                    <span className="text-xs font-mono tabular-nums text-[#6B7280]">{config.borderRadius}px</span>
                  </div>
                  <input
                    id="border-radius"
                    type="range"
                    min={0}
                    max={28}
                    step={2}
                    value={config.borderRadius}
                    onChange={(e) => onConfigChange({ borderRadius: Number(e.target.value) })}
                    className="w-full accent-[#2563EB]"
                  />
                </div>
              </div>
            )}

            {editorTab === 'behavior' && (
              <div className="space-y-5">
                <div>
                  <label htmlFor="target-activity" className="block text-xs font-medium text-[#374151] mb-1.5">
                    Real APK Launcher Activity (opens after popup)
                  </label>
                  {apk && apk.activities.length > 0 ? (
                    <select
                      id="target-activity"
                      value={config.targetActivity || apk.activities[0]}
                      onChange={(e) => onConfigChange({ targetActivity: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    >
                      {apk.activities.map((act) => (
                        <option key={act} value={act}>
                          {act}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="target-activity"
                      type="text"
                      value={config.targetActivity}
                      onChange={(e) => onConfigChange({ targetActivity: e.target.value })}
                      placeholder="Upload an APK to auto-detect activities"
                      className="w-full px-3 py-2 text-sm font-mono text-[#111827] bg-white border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                    />
                  )}
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#374151] mb-2">Key Verification Mode</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {([
                      {
                        id: 'offline',
                        title: 'Offline SHA-256 Keys',
                        desc: 'Works with no internet. Key hashes bundled inside the Android gate code.',
                      },
                      {
                        id: 'online',
                        title: 'Online Live API',
                        desc: 'Validates live against /api/verify with expiry, revoke, and device limits.',
                      },
                    ] as const).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onConfigChange({ verificationMode: opt.id })}
                        className={`text-left p-3.5 rounded-lg border ${
                          config.verificationMode === opt.id
                            ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                            : 'border-[#E4E7EC] hover:border-[#CBD5E1]'
                        }`}
                      >
                        <div className="text-xs font-semibold text-[#111827]">{opt.title}</div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#6B7280]">{opt.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-4 border-t border-[#F3F4F6] space-y-3">
                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div>
                      <span className="text-sm font-medium text-[#111827]">Block back button &amp; outside tap</span>
                      <p className="text-xs text-[#6B7280]">Prevents bypassing popups before passing them</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.blockBackButton}
                      onChange={(e) => onConfigChange({ blockBackButton: e.target.checked })}
                      className="w-4 h-4 accent-[#2563EB]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div>
                      <span className="text-sm font-medium text-[#111827]">Remember joined/unlocked state</span>
                      <p className="text-xs text-[#6B7280]">Saves completion in SharedPreferences on the device</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.rememberKey}
                      onChange={(e) => onConfigChange({ rememberKey: e.target.checked })}
                      className="w-4 h-4 accent-[#2563EB]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div>
                      <span className="text-sm font-medium text-[#111827]">Case-sensitive keys</span>
                      <p className="text-xs text-[#6B7280]">Require exact uppercase/lowercase match</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.caseSensitive}
                      onChange={(e) => onConfigChange({ caseSensitive: e.target.checked })}
                      className="w-4 h-4 accent-[#2563EB]"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Right Sticky Live Phone Simulator */}
      <aside className="lg:col-span-5 lg:sticky lg:top-24 flex justify-center">
        <PhoneSimulator
          apk={apk}
          config={config}
          demoKeyHint={demoKeyHint}
          onRequestUpload={() => fileInputRef.current?.click()}
          onAttemptUnlock={onAttemptUnlock}
        />
      </aside>
    </div>
  );
}
