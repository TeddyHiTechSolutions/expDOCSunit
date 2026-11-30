import { Edit3, Landmark, Plus, Trash2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { useAuthStore } from '../../store/useAuthStore';
import type { BankAccount, CurrencyItem } from '../../types/domain';
import { Button, Checkbox, ConfirmDialog, Dialog, DialogContent, Input, Label, Select } from '../ui/primitives';
import { BulkSelectionBar } from '../ui/BulkSelectionBar';

const EMPTY_BANK = {
  accountName: '',
  accountNumber: '',
  bankName: '',
  bankAddress: '',
  iban: '',
  swiftBic: '',
  currency: 'USD',
  status: 'Active' as 'Active' | 'Inactive',
};

export function BankAccountsView() {
  const can = useAuthStore((s) => s.can);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BankAccount | null>(null);
  const [form, setForm] = useState(EMPTY_BANK);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BankAccount | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const canDelete = can('BankAccounts', 'Delete');

  const load = async () => {
    setLoading(true);
    try {
      const [b, lk] = await Promise.all([
        apiRequest<BankAccount[]>('/api/bank-accounts'),
        apiRequest<{ currencies: CurrencyItem[] }>('/api/lookups'),
      ]);
      setAccounts(b);
      const validIds = new Set(b.map((item) => item.id));
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set<number>();
        prev.forEach((id) => {
          if (validIds.has(id)) next.add(id);
        });
        return next;
      });
      setCurrencies(lk.currencies);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openNew = () => {
    setEditing(null);
    setForm({
      ...EMPTY_BANK,
      currency: currencies[0]?.code || 'USD',
    });
    setModalOpen(true);
  };

  const openEdit = (b: BankAccount) => {
    setEditing(b);
    setForm({
      accountName: b.accountName,
      accountNumber: b.accountNumber,
      bankName: b.bankName,
      bankAddress: b.bankAddress,
      iban: b.iban || '',
      swiftBic: b.swiftBic || '',
      currency: b.currency,
      status: b.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        accountName: form.accountName.trim(),
        accountNumber: form.accountNumber.trim(),
        bankName: form.bankName.trim(),
        bankAddress: form.bankAddress.trim(),
        iban: form.iban.trim(),
        swiftBic: form.swiftBic.trim(),
        currency: form.currency,
        status: form.status,
      };
      if (editing) {
        await apiRequest(`/api/bank-accounts/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast.success(`Updated ${payload.bankName}`);
      } else {
        await apiRequest('/api/bank-accounts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success(`Added ${payload.bankName}`);
      }
      setModalOpen(false);
      load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/bank-accounts/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Bank account deleted');
      load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const toggleSelect = (id: number, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(accounts.map((a) => a.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleBulkDelete = async () => {
    const ids = accounts.filter((a) => selectedIds.has(a.id)).map((a) => a.id);
    if (ids.length === 0) return;
    try {
      const res = await apiRequest<{
        deletedCount: number;
        skipped?: Array<{ id: number; name: string; reason: string }>;
      }>('/api/bank-accounts/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });
      if (res.deletedCount > 0) {
        toast.success(`Deleted ${res.deletedCount} bank account${res.deletedCount === 1 ? '' : 's'}`);
      }
      if (res.skipped && res.skipped.length > 0) {
        toast.warning(`Skipped ${res.skipped.length} bank account(s) that could not be deleted.`);
      }
      setSelectedIds(new Set());
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete selected bank accounts');
    }
  };

  return (
    <div className="p-3 sm:p-6 max-w-[1440px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900">Beneficiary Bank Accounts</h1>
        {can('BankAccounts', 'Add') && (
          <Button variant="primary" size="sm" onClick={openNew}>
            <Plus className="h-3.5 w-3.5" />
            <span>Add Bank Account</span>
          </Button>
        )}
      </div>

      {canDelete && (
        <BulkSelectionBar
          selectedCount={selectedIds.size}
          totalCount={accounts.length}
          itemLabel="bank account"
          onSelectAll={selectAll}
          onClear={clearSelection}
          onDeleteSelected={() => setBulkDeleteOpen(true)}
        />
      )}

      {/* Mobile & Tablet Cards (< lg) */}
      <div className="lg:hidden space-y-3">
        {canDelete && !loading && accounts.length > 0 && selectedIds.size === 0 && (
          <div className="flex items-center justify-between px-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
              <Checkbox
                checked={false}
                onCheckedChange={(checked) => {
                  if (checked) selectAll();
                }}
                ariaLabel="Select all bank accounts"
              />
              <span>Select all ({accounts.length})</span>
            </label>
          </div>
        )}
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-lg py-10 text-center text-xs text-slate-500">
            Loading beneficiary bank accounts...
          </div>
        ) : accounts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg py-10 text-center text-xs text-slate-500">
            No beneficiary bank accounts registered.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {accounts.map((b) => {
            const isSelected = selectedIds.has(b.id);
            return (
              <div
                key={b.id}
                className={`bg-white border rounded-lg p-4 space-y-3 transition-colors ${
                  isSelected ? 'border-blue-400 bg-blue-50/40' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {canDelete && (
                      <div className="pt-1 shrink-0">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => toggleSelect(b.id, checked)}
                          ariaLabel={`Select ${b.accountName}`}
                        />
                      </div>
                    )}
                    <div className="h-9 w-9 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                      <Landmark className="h-4 w-4 text-slate-700" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">{b.accountName}</div>
                      <div className="text-xs text-slate-600 truncate">{b.bankName}</div>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium shrink-0 ${
                      b.status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {b.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-1.5 text-xs border-t border-slate-100 pt-2.5">
                  <div>
                    <span className="text-slate-400">Account Number:</span>{' '}
                    <span className="font-mono font-medium text-slate-800 break-all">{b.accountNumber}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">IBAN Number:</span>{' '}
                    <span className="font-mono text-slate-800 break-all">{b.iban || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">SWIFT Code:</span>{' '}
                    <span className="font-mono font-semibold text-slate-800">{b.swiftBic || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Currency:</span>{' '}
                    <span className="font-mono font-semibold text-slate-800">{b.currency}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Bank Address:</span>{' '}
                    <span className="text-slate-600">{b.bankAddress}</span>
                  </div>
                </div>

                {(can('BankAccounts', 'Edit') || canDelete) && (
                  <div className="flex items-center justify-end gap-1 pt-2 border-t border-slate-100">
                    {can('BankAccounts', 'Edit') && (
                      <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={() => openEdit(b)}>
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs text-rose-600 border-rose-200 hover:bg-rose-50"
                        onClick={() => setDeleteTarget(b)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          </div>
        )}
      </div>

      {/* Desktop Table (lg+) */}
      <div className="hidden lg:block bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                {canDelete && (
                  <th className="py-3 pl-4 pr-1 w-10">
                    <Checkbox
                      checked={accounts.length > 0 && selectedIds.size === accounts.length}
                      indeterminate={selectedIds.size > 0 && selectedIds.size < accounts.length}
                      onCheckedChange={(checked) => {
                        if (checked) selectAll();
                        else clearSelection();
                      }}
                      disabled={accounts.length === 0}
                      ariaLabel="Select all bank accounts"
                    />
                  </th>
                )}
                <th className="py-3 px-4">Account Name</th>
                <th className="py-3 px-3">Account Number</th>
                <th className="py-3 px-3">Beneficiary Bank Name</th>
                <th className="py-3 px-3">Bank Address</th>
                <th className="py-3 px-3">IBAN Number</th>
                <th className="py-3 px-3">SWIFT Code</th>
                <th className="py-3 px-3">Currency</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={canDelete ? 10 : 9} className="py-10 text-center text-xs text-slate-500">
                    Loading beneficiary bank accounts...
                  </td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 10 : 9} className="py-10 text-center text-xs text-slate-500">
                    No beneficiary bank accounts registered.
                  </td>
                </tr>
              ) : (
                accounts.map((b) => {
                  const isSelected = selectedIds.has(b.id);
                  return (
                    <tr
                      key={b.id}
                      className={`transition-colors ${
                        isSelected ? 'bg-blue-50/70 hover:bg-blue-50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {canDelete && (
                        <td className="py-3 pl-4 pr-1 w-10">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) => toggleSelect(b.id, checked)}
                            ariaLabel={`Select ${b.accountName}`}
                          />
                        </td>
                      )}
                      <td className="py-3 px-4 text-xs font-semibold text-slate-900">{b.accountName}</td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-800 whitespace-nowrap">{b.accountNumber}</td>
                      <td className="py-3 px-3 text-xs font-medium text-slate-800">{b.bankName}</td>
                      <td className="py-3 px-3 text-xs text-slate-600">{b.bankAddress}</td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-800 whitespace-nowrap">{b.iban || '—'}</td>
                      <td className="py-3 px-3 font-mono text-xs font-semibold text-slate-800 whitespace-nowrap">{b.swiftBic || '—'}</td>
                      <td className="py-3 px-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {b.currency}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            b.status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {b.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          {can('BankAccounts', 'Edit') && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Edit ${b.accountName}`}
                              onClick={() => openEdit(b)}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {canDelete && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete ${b.accountName}`}
                              onClick={() => setDeleteTarget(b)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent
          title={editing ? 'Edit Beneficiary Bank Account' : 'Add Beneficiary Bank Account'}
          className="max-w-xl"
        >
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label>Account Name *</Label>
                <Input
                  required
                  value={form.accountName}
                  onChange={(e) => setForm({ ...form, accountName: e.target.value })}
                />
              </div>
              <div>
                <Label>Account Number *</Label>
                <Input
                  required
                  value={form.accountNumber}
                  onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                />
              </div>
              <div>
                <Label>Beneficiary Bank Name *</Label>
                <Input
                  required
                  value={form.bankName}
                  onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                />
              </div>
              <div>
                <Label>IBAN Number *</Label>
                <Input
                  required
                  value={form.iban}
                  onChange={(e) => setForm({ ...form, iban: e.target.value })}
                />
              </div>
              <div>
                <Label>SWIFT Code (BIC)</Label>
                <Input
                  value={form.swiftBic}
                  placeholder="e.g. ABCDEF12"
                  onChange={(e) => setForm({ ...form, swiftBic: e.target.value })}
                />
              </div>
              <div>
                <Label>Currency *</Label>
                <Select
                  required
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} – {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label>Bank Address *</Label>
                <Input
                  required
                  value={form.bankAddress}
                  onChange={(e) => setForm({ ...form, bankAddress: e.target.value })}
                />
              </div>
              <div>
                <Label>Status *</Label>
                <Select
                  required
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as 'Active' | 'Inactive' })}
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </Select>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                Save Account
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Bank Account"
        message={`Remove ${deleteTarget?.bankName} (${deleteTarget?.accountNumber})? Existing finalized documents preserve their historical bank details.`}
        confirmLabel="Delete"
        destructive
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title="Delete Selected Bank Accounts"
        message={`Remove ${selectedIds.size} selected beneficiary bank account${selectedIds.size === 1 ? '' : 's'}? Existing finalized documents preserve their historical bank details.`}
        confirmLabel={`Delete ${selectedIds.size} Account${selectedIds.size === 1 ? '' : 's'}`}
        destructive
        onConfirm={handleBulkDelete}
      />
    </div>
  );
}
