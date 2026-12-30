import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Layers,
  Plus,
  Power,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AccessKey, EffectiveKeyStatus } from '../types';
import { generateFormattedKey, getEffectiveKeyStatus } from '../utils/gateLogic';

interface KeysViewProps {
  keys: AccessKey[];
  caseSensitive: boolean;
  onCreateKey: (payload: {
    key: string;
    label: string;
    maxUses: number;
    expiresAt: string | null;
  }) => Promise<{ ok: boolean; error?: string }>;
  onBulkCreate: (payload: {
    count: number;
    prefix: string;
    maxUses: number;
    expiresAt: string | null;
    label: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onToggleKeyStatus: (item: AccessKey) => Promise<void>;
  onResetKeyUses: (item: AccessKey) => Promise<void>;
  onDeleteKey: (item: AccessKey) => Promise<void>;
}

type StatusFilter = 'all' | EffectiveKeyStatus;

export function KeysView({
  keys,
  caseSensitive,
  onCreateKey,
  onBulkCreate,
  onToggleKeyStatus,
  onResetKeyUses,
  onDeleteKey,
}: KeysViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);

  const [newKeyValue, setNewKeyValue] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newMaxUses, setNewMaxUses] = useState('1');
  const [newExpiry, setNewExpiry] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [savingAdd, setSavingAdd] = useState(false);

  const [bulkCount, setBulkCount] = useState('5');
  const [bulkPrefix, setBulkPrefix] = useState('APP');
  const [bulkLabel, setBulkLabel] = useState('Batch User');
  const [bulkMaxUses, setBulkMaxUses] = useState('1');
  const [bulkExpiry, setBulkExpiry] = useState('');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [savingBulk, setSavingBulk] = useState(false);

  const counts = useMemo(() => {
    const result = { all: keys.length, active: 0, disabled: 0, expired: 0, exhausted: 0 };
    for (const item of keys) {
      result[getEffectiveKeyStatus(item)] += 1;
    }
    return result;
  }, [keys]);

  const filteredKeys = useMemo(() => {
    const q = search.trim().toLowerCase();
    return keys.filter((item) => {
      const eff = getEffectiveKeyStatus(item);
      if (statusFilter !== 'all' && eff !== statusFilter) return false;
      if (!q) return true;
      return item.key.toLowerCase().includes(q) || item.label.toLowerCase().includes(q);
    });
  }, [keys, search, statusFilter]);

  const handleCopy = async (item: AccessKey) => {
    try {
      await navigator.clipboard.writeText(item.key);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1500);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const openAddModal = () => {
    setNewKeyValue(generateFormattedKey('VIP', 2, 4));
    setNewLabel('');
    setNewMaxUses('1');
    setNewExpiry('');
    setAddError(null);
    setShowAddModal(true);
  };

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAddError(null);
    const trimmed = newKeyValue.trim();
    if (!trimmed) {
      setAddError('Please enter a key value or click Generate.');
      return;
    }
    setSavingAdd(true);
    const res = await onCreateKey({
      key: caseSensitive ? trimmed : trimmed.toUpperCase(),
      label: newLabel.trim() || 'App User',
      maxUses: Math.max(0, Math.floor(Number(newMaxUses) || 0)),
      expiresAt: newExpiry || null,
    });
    setSavingAdd(false);
    if (!res.ok) {
      setAddError(res.error || 'Could not save key.');
      return;
    }
    setShowAddModal(false);
  };

  const handleBulkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBulkError(null);
    const countNum = Math.max(1, Math.min(50, Math.floor(Number(bulkCount) || 5)));
    setSavingBulk(true);
    const res = await onBulkCreate({
      count: countNum,
      prefix: bulkPrefix.trim() || 'APP',
      label: bulkLabel.trim() || 'Batch User',
      maxUses: Math.max(0, Math.floor(Number(bulkMaxUses) || 0)),
      expiresAt: bulkExpiry || null,
    });
    setSavingBulk(false);
    if (!res.ok) {
      setBulkError(res.error || 'Bulk generation failed.');
      return;
    }
    setShowBulkModal(false);
  };

  const statusTextClass = (eff: EffectiveKeyStatus) => {
    if (eff === 'active') return 'text-[#16A34A]';
    if (eff === 'exhausted') return 'text-[#D97706]';
    if (eff === 'expired') return 'text-[#DC2626]';
    return 'text-[#6B7280]';
  };

  const statusLabel = (eff: EffectiveKeyStatus) => {
    if (eff === 'active') return 'Active';
    if (eff === 'exhausted') return 'Limit reached';
    if (eff === 'expired') return 'Expired';
    return 'Disabled';
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold tracking-tight text-[#111827]">Access Keys</h1>
          <p className="mt-1 text-[15px] text-[#4B5563]">
            Create, limit, or revoke keys required to unlock the Welcome popup before your app opens.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setBulkError(null);
              setShowBulkModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#374151] hover:text-[#111827] bg-white border border-[#D1D5DB] hover:bg-[#F9FAFB] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            Bulk Generate
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#111827] hover:bg-[#1F2937] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Key
          </button>
        </div>
      </div>

      {/* Summary Metrics Strip (Single flat hairline container) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 bg-white border border-[#E4E7EC] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-[#E4E7EC]">
        <div className="p-4">
          <div className="text-xs text-[#6B7280]">Total Keys</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#111827]">{counts.all}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#6B7280]">Active</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#16A34A]">{counts.active}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#6B7280]">Limit Reached</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#D97706]">{counts.exhausted}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#6B7280]">Expired / Disabled</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#4B5563]">
            {counts.expired + counts.disabled}
          </div>
        </div>
      </div>

      {/* Table Container */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-[#E4E7EC] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative w-full md:max-w-xs">
            <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search key or label..."
              aria-label="Search access keys"
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#F9FAFB] border border-[#D1D5DB] rounded-lg outline-none focus:bg-white focus:border-[#2563EB]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg overflow-x-auto">
            {([
              { id: 'all', label: `All (${counts.all})` },
              { id: 'active', label: `Active (${counts.active})` },
              { id: 'exhausted', label: `Full (${counts.exhausted})` },
              { id: 'expired', label: `Expired (${counts.expired})` },
              { id: 'disabled', label: `Disabled (${counts.disabled})` },
            ] as { id: StatusFilter; label: string }[]).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  statusFilter === tab.id
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* High-density Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-xs font-medium text-[#6B7280]">
                <th className="py-2.5 px-4">Access Key</th>
                <th className="py-2.5 px-4">Label / User</th>
                <th className="py-2.5 px-4 text-right">Uses</th>
                <th className="py-2.5 px-4">Expires</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6] text-sm">
              {filteredKeys.map((item) => {
                const eff = getEffectiveKeyStatus(item);
                return (
                  <tr key={item.id} className="hover:bg-[#F9FAFB]/80 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-[13px] font-medium text-[#111827] whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <span>{item.key}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(item)}
                          aria-label={`Copy key ${item.key}`}
                          className="p-1 text-[#6B7280] hover:text-[#111827] rounded transition-colors"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-[#374151] whitespace-nowrap">{item.label}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-[13px] tabular-nums text-[#374151] whitespace-nowrap">
                      {item.usedCount} / {item.maxUses === 0 ? '∞' : item.maxUses}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[12px] tabular-nums text-[#4B5563] whitespace-nowrap">
                      {item.expiresAt || 'Lifetime'}
                    </td>
                    <td className={`py-2.5 px-4 text-xs font-semibold whitespace-nowrap ${statusTextClass(eff)}`}>
                      {statusLabel(eff)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void onToggleKeyStatus(item)}
                          aria-label={`${item.status === 'active' ? 'Disable' : 'Enable'} key ${item.key}`}
                          title={item.status === 'active' ? 'Disable key' : 'Enable key'}
                          className="p-1.5 text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-md transition-colors"
                        >
                          <Power className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onResetKeyUses(item)}
                          aria-label={`Reset device uses for ${item.key}`}
                          title="Reset device uses"
                          className="p-1.5 text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-md transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteKey(item)}
                          aria-label={`Delete key ${item.key}`}
                          title="Delete key"
                          className="p-1.5 text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEE2E2]/60 rounded-md transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredKeys.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center">
                    <KeyRound className="w-6 h-6 text-[#9CA3AF] mx-auto mb-2" aria-hidden="true" />
                    <div className="text-sm font-medium text-[#111827]">No matching keys found</div>
                    <p className="text-xs text-[#6B7280] mt-1">
                      {search || statusFilter !== 'all'
                        ? 'Try clearing your search or status filter.'
                        : 'Add your first access key to lock the app popup.'}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Key Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-[#090D16]/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-key-title"
        >
          <form
            onSubmit={handleAddSubmit}
            className="w-full max-w-md bg-white border border-[#E4E7EC] rounded-xl shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E4E7EC]">
              <h2 id="add-key-title" className="text-base font-semibold text-[#111827]">
                Add Access Key
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="p-1 text-[#6B7280] hover:text-[#111827] rounded-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="new-key-input" className="text-xs font-medium text-[#374151]">
                    Key String
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewKeyValue(generateFormattedKey('VIP', 2, 4))}
                    className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8]"
                  >
                    Randomize
                  </button>
                </div>
                <input
                  id="new-key-input"
                  type="text"
                  value={newKeyValue}
                  onChange={(e) => setNewKeyValue(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label htmlFor="new-key-label" className="block text-xs font-medium text-[#374151] mb-1.5">
                  Label / User Name
                </label>
                <input
                  id="new-key-label"
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="e.g. Rahul Verma"
                  className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-key-uses" className="block text-xs font-medium text-[#374151] mb-1.5">
                    Max Devices (0 = ∞)
                  </label>
                  <input
                    id="new-key-uses"
                    type="number"
                    min={0}
                    value={newMaxUses}
                    onChange={(e) => setNewMaxUses(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label htmlFor="new-key-expiry" className="block text-xs font-medium text-[#374151] mb-1.5">
                    Expiry Date (optional)
                  </label>
                  <input
                    id="new-key-expiry"
                    type="date"
                    value={newExpiry}
                    onChange={(e) => setNewExpiry(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>
              {addError && <p className="text-xs font-medium text-[#DC2626]" role="alert">{addError}</p>}
            </div>
            <div className="px-5 py-3.5 bg-[#F9FAFB] border-t border-[#E4E7EC] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-3.5 py-2 text-xs font-medium text-[#374151] hover:text-[#111827] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAdd}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#111827] hover:bg-[#1F2937] disabled:opacity-60 rounded-lg"
              >
                {savingAdd ? 'Saving...' : 'Create Key'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Generate Modal */}
      {showBulkModal && (
        <div
          className="fixed inset-0 z-50 bg-[#090D16]/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-key-title"
        >
          <form
            onSubmit={handleBulkSubmit}
            className="w-full max-w-md bg-white border border-[#E4E7EC] rounded-xl shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E4E7EC]">
              <h2 id="bulk-key-title" className="text-base font-semibold text-[#111827]">
                Bulk Generate Keys
              </h2>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                aria-label="Close modal"
                className="p-1 text-[#6B7280] hover:text-[#111827] rounded-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bulk-count" className="block text-xs font-medium text-[#374151] mb-1.5">
                    Quantity (1–50)
                  </label>
                  <input
                    id="bulk-count"
                    type="number"
                    min={1}
                    max={50}
                    value={bulkCount}
                    onChange={(e) => setBulkCount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label htmlFor="bulk-prefix" className="block text-xs font-medium text-[#374151] mb-1.5">
                    Key Prefix
                  </label>
                  <input
                    id="bulk-prefix"
                    type="text"
                    value={bulkPrefix}
                    onChange={(e) => setBulkPrefix(e.target.value)}
                    maxLength={6}
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="bulk-label" className="block text-xs font-medium text-[#374151] mb-1.5">
                  Batch Label
                </label>
                <input
                  id="bulk-label"
                  type="text"
                  value={bulkLabel}
                  onChange={(e) => setBulkLabel(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bulk-uses" className="block text-xs font-medium text-[#374151] mb-1.5">
                    Max Devices / Key
                  </label>
                  <input
                    id="bulk-uses"
                    type="number"
                    min={0}
                    value={bulkMaxUses}
                    onChange={(e) => setBulkMaxUses(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label htmlFor="bulk-expiry" className="block text-xs font-medium text-[#374151] mb-1.5">
                    Expiry Date
                  </label>
                  <input
                    id="bulk-expiry"
                    type="date"
                    value={bulkExpiry}
                    onChange={(e) => setBulkExpiry(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#D1D5DB] rounded-lg outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>
              {bulkError && <p className="text-xs font-medium text-[#DC2626]" role="alert">{bulkError}</p>}
            </div>
            <div className="px-5 py-3.5 bg-[#F9FAFB] border-t border-[#E4E7EC] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="px-3.5 py-2 text-xs font-medium text-[#374151] hover:text-[#111827] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingBulk}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#111827] hover:bg-[#1F2937] disabled:opacity-60 rounded-lg"
              >
                {savingBulk ? 'Generating...' : `Generate ${bulkCount || 0} Keys`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
