import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2, FileJson, FileText, Globe, Info, Terminal } from 'lucide-react';
import type { AccessKey, ApkMetadata, GateConfig } from '../types';
import {
  buildOfflineKeyHashes,
  generateGateConfigJson,
  generateGithubActionsWorkflow,
  generateJavaGateActivity,
  generateKotlinGateActivity,
  generateManifestPatchGuide,
  generatePatchScript,
  generateReadme,
  generateStandalonePreviewHtml,
} from '../utils/codeGenerators';
import { getEffectiveKeyStatus } from '../utils/gateLogic';

interface ExportViewProps {
  apk: ApkMetadata | null;
  config: GateConfig;
  keys: AccessKey[];
  downloadingZip: boolean;
  onDownloadZip: () => Promise<void>;
}

type FileTabId = 'workflow' | 'java' | 'kotlin' | 'manifest' | 'json' | 'script' | 'readme';

export function ExportView({ apk, config, keys, downloadingZip, onDownloadZip }: ExportViewProps) {
  const [activeTab, setActiveTab] = useState<FileTabId>('java');
  const [hashedKeys, setHashedKeys] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-server.example.com';
  const activeKeyCount = keys.filter((k) => getEffectiveKeyStatus(k) === 'active').length;
  const apkLabel = apk?.fileName || 'your-app.apk';

  useEffect(() => {
    let cancelled = false;
    void buildOfflineKeyHashes(keys, config.caseSensitive).then((hashes) => {
      if (!cancelled) setHashedKeys(hashes);
    });
    return () => {
      cancelled = true;
    };
  }, [keys, config.caseSensitive]);

  const files: Record<
    FileTabId,
    { label: string; fileName: string; content: string; icon: typeof FileCode2 }
  > = {
    workflow: {
      label: 'Cloud APK Build (.yml)',
      fileName: 'build-gated-apk.yml',
      content: generateGithubActionsWorkflow(apk, config),
      icon: Terminal,
    },
    java: {
      label: 'GateActivity.java',
      fileName: 'GateActivity.java',
      content: generateJavaGateActivity(apk, config, hashedKeys, origin),
      icon: FileCode2,
    },
    kotlin: {
      label: 'GateActivity.kt',
      fileName: 'GateActivity.kt',
      content: generateKotlinGateActivity(apk, config, hashedKeys, origin),
      icon: FileCode2,
    },
    manifest: {
      label: 'Manifest Patch',
      fileName: 'AndroidManifest-patch.xml',
      content: generateManifestPatchGuide(apk, config),
      icon: FileText,
    },
    json: {
      label: 'gate_config.json',
      fileName: 'gate_config.json',
      content: generateGateConfigJson(apk, config, hashedKeys, origin),
      icon: FileJson,
    },
    script: {
      label: 'patch_apk.sh',
      fileName: 'patch_apk.sh',
      content: generatePatchScript(apk, config),
      icon: Terminal,
    },
    readme: {
      label: 'README.md',
      fileName: 'README.md',
      content: generateReadme(apk, config, origin),
      icon: FileText,
    },
  };

  const currentFile = files[activeTab];

  const triggerDownload = (content: string, fileName: string, mime = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadPreviewHtml = () => {
    const html = generateStandalonePreviewHtml(apk, config, hashedKeys);
    const slug = (apk?.appName || 'app').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerDownload(html, `${slug}-gate-preview.html`, 'text/html;charset=utf-8');
  };

  const modeLabel =
    config.popupMode === 'both'
      ? 'Join Channel + Key Gate'
      : config.popupMode === 'channel'
        ? 'Join Channel only'
        : 'Key Gate only';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-[#111827]">Export Integration Kit</h1>
          <p className="mt-1 text-[15px] text-[#4B5563]">
            Download Android launcher code configured for {modeLabel} and your real uploaded APK.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadPreviewHtml}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#374151] hover:text-[#111827] bg-white border border-[#D1D5DB] hover:bg-[#F9FAFB] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
            HTML Preview
          </button>
          <button
            type="button"
            disabled={downloadingZip}
            onClick={() => void onDownloadZip()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {downloadingZip ? 'Packaging...' : 'Download Kit (.zip)'}
          </button>
        </div>
      </div>

      {/* Honest technical note */}
      <div className="rounded-xl bg-white border border-[#E4E7EC] p-4 flex items-start gap-3">
        <Info className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-xs leading-relaxed text-[#4B5563]">
          <strong className="font-semibold text-[#111827]">Why the signed APK is built via GitHub Actions or Termux:</strong>{' '}
          This web container does not include Java (<span className="font-mono text-[#111827]">javac</span>), Android SDK (<span className="font-mono text-[#111827]">d8</span>, <span className="font-mono text-[#111827]">zipalign</span>, <span className="font-mono text-[#111827]">apksigner</span>), or <span className="font-mono text-[#111827]">apktool</span>, so it cannot safely v2-sign an installable <span className="font-mono text-[#111827]">.apk</span> directly. Download the kit and run <span className="font-mono text-[#111827]">build-gated-apk.yml</span> (free GitHub Actions cloud build) or <span className="font-mono text-[#111827]">patch_apk.sh</span> to compile, inject, and sign your real <span className="font-mono text-[#111827]">{apkLabel}</span> ({modeLabel}, {activeKeyCount} active key{activeKeyCount === 1 ? '' : 's'}).
        </p>
      </div>

      {/* Code Inspector */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E4E7EC] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {(Object.keys(files) as FileTabId[]).map((tabId) => {
              const item = files[tabId];
              const active = activeTab === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => {
                    setActiveTab(tabId);
                    setCopied(false);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#111827] text-white'
                      : 'text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#374151] hover:text-[#111827] border border-[#D1D5DB] rounded-md whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => triggerDownload(currentFile.content, currentFile.fileName)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#374151] hover:text-[#111827] border border-[#D1D5DB] rounded-md whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Save file
            </button>
          </div>
        </div>

        <pre className="p-5 bg-[#0F172A] text-[#E2E8F0] font-mono text-xs leading-relaxed overflow-auto max-h-[540px]">
          {currentFile.content}
        </pre>
      </div>
    </div>
  );
}
