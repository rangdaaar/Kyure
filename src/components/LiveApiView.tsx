import { useState, type FormEvent } from 'react';
import { Check, Copy, Play, Trash2 } from 'lucide-react';
import type { ApkMetadata, GateConfig, VerificationLog } from '../types';
import { getEffectiveApiUrl } from '../utils/codeGenerators';

interface LiveApiViewProps {
  apk: ApkMetadata | null;
  config: GateConfig;
  logs: VerificationLog[];
  defaultKey: string;
  onApiTestComplete: () => Promise<void>;
  onClearLogs: () => Promise<void>;
}

export function LiveApiView({
  apk,
  config,
  logs,
  defaultKey,
  onApiTestComplete,
  onClearLogs,
}: LiveApiViewProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-server.example.com';
  const endpointUrl = getEffectiveApiUrl(config, origin);

  const [testKey, setTestKey] = useState(defaultKey);
  const [deviceId, setDeviceId] = useState('android-test-device-01');
  const [loading, setLoading] = useState(false);
  const [responseStatus, setResponseStatus] = useState<number | null>(null);
  const [responseBody, setResponseBody] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const requestJson = JSON.stringify(
    {
      appId: apk?.id || 'your-app',
      key: testKey,
      deviceId,
    },
    null,
    2,
  );

  const handleSendTest = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appId: apk?.id || 'your-app',
          key: testKey,
          deviceId,
          mode: 'online',
        }),
      });
      setResponseStatus(res.status);
      const data = await res.json();
      setResponseBody(JSON.stringify(data, null, 2));
      await onApiTestComplete();
    } catch (err) {
      setResponseStatus(0);
      setResponseBody(
        JSON.stringify(
          { valid: false, error: err instanceof Error ? err.message : 'Network error' },
          null,
          2,
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(endpointUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight text-[#111827]">Live Verification API</h1>
        <p className="mt-1 text-[15px] text-[#4B5563]">
          Your Android popup can call this live endpoint to verify keys, bind devices, and enforce expiry remotely.
        </p>
      </div>

      {/* Endpoint Card */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-[#6B7280] mb-1">POST Endpoint</div>
          <code className="block text-sm font-mono text-[#111827] truncate">{endpointUrl}</code>
        </div>
        <button
          type="button"
          onClick={() => void handleCopyEndpoint()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#374151] hover:text-[#111827] border border-[#D1D5DB] hover:bg-[#F9FAFB] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy URL'}
        </button>
      </div>

      {/* Interactive Request Tester */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <form
          onSubmit={handleSendTest}
          className="bg-white border border-[#E4E7EC] rounded-xl p-5 flex flex-col gap-4"
        >
          <h2 className="text-sm font-semibold text-[#111827]">Send Test Verification</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="api-test-key" className="block text-xs font-medium text-[#374151] mb-1.5">
                Access Key
              </label>
              <input
                id="api-test-key"
                type="text"
                value={testKey}
                onChange={(e) => setTestKey(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label htmlFor="api-device-id" className="block text-xs font-medium text-[#374151] mb-1.5">
                Device ID
              </label>
              <input
                id="api-device-id"
                type="text"
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          <div className="flex-1 flex flex-col">
            <span className="text-xs font-medium text-[#6B7280] mb-1.5">Request Body</span>
            <pre className="flex-1 p-3.5 rounded-lg bg-[#0F172A] text-[#E2E8F0] font-mono text-xs overflow-x-auto leading-relaxed">
              {requestJson}
            </pre>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            {loading ? 'Sending...' : 'Send Test Request'}
          </button>
        </form>

        <div className="bg-white border border-[#E4E7EC] rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-[#111827]">Server Response</h2>
            {responseStatus !== null && (
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  responseStatus >= 200 && responseStatus < 300 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                }`}
              >
                HTTP {responseStatus}
              </span>
            )}
          </div>
          <pre className="flex-1 min-h-[200px] p-3.5 rounded-lg bg-[#0F172A] text-[#E2E8F0] font-mono text-xs overflow-auto leading-relaxed">
            {responseBody || 'Click "Send Test Request" to test live key verification.'}
          </pre>
        </div>
      </div>

      {/* Verification Attempts Table */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E4E7EC] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#111827]">Recent Verification Attempts</h2>
            <p className="text-xs text-[#6B7280] mt-0.5 tabular-nums">
              {logs.length} recorded attempt{logs.length === 1 ? '' : 's'}
            </p>
          </div>
          {logs.length > 0 && (
            <button
              type="button"
              onClick={() => void onClearLogs()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#4B5563] hover:text-[#DC2626] rounded-lg hover:bg-[#FEE2E2]/40 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Clear Log
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#6B7280]">
                <th className="py-2.5 px-4">Time</th>
                <th className="py-2.5 px-4">Key</th>
                <th className="py-2.5 px-4">Device ID</th>
                <th className="py-2.5 px-4">Mode</th>
                <th className="py-2.5 px-4">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6] text-xs">
              {logs.slice(0, 20).map((entry) => (
                <tr key={entry.id} className="hover:bg-[#F9FAFB]/80">
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#4B5563] whitespace-nowrap">
                    {new Date(entry.timestamp).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[#111827] whitespace-nowrap">
                    {entry.keyMasked}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[#4B5563] whitespace-nowrap">
                    {entry.deviceId}
                  </td>
                  <td className="py-2.5 px-4 text-[#4B5563] whitespace-nowrap capitalize">
                    {entry.mode}
                  </td>
                  <td
                    className={`py-2.5 px-4 font-semibold whitespace-nowrap ${
                      entry.valid ? 'text-[#16A34A]' : 'text-[#DC2626]'
                    }`}
                  >
                    {entry.valid ? 'Unlocked' : 'Rejected'} ·{' '}
                    <span className="font-mono font-normal text-[#6B7280]">{entry.reason}</span>
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 px-4 text-center text-xs text-[#6B7280]">
                    No verification attempts yet. Test a key in the Studio phone simulator or above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
