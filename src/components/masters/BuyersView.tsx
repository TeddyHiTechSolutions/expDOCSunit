import { Check, Edit3, FileText, Phone, Plus, Search, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { formatCurrency } from '../../lib/tradeUtils';
import { useAuthStore } from '../../store/useAuthStore';
import type { Buyer, BuyerPhone, CountryItem, DocType } from '../../types/domain';
import { Button, Checkbox, ConfirmDialog, Dialog, DialogContent, Input, Label, Select } from '../ui/primitives';
import { BulkSelectionBar } from '../ui/BulkSelectionBar';

interface BuyerFormState {
  companyName: string;
  tin: string;
  phoneNumbers: string[];
  city: string;
  country: string;
  email: string;
}

const EMPTY_BUYER: BuyerFormState = {
  companyName: '',
  tin: '',
  phoneNumbers: [''],
  city: '',
  country: '',
  email: '',
};

export function BuyersView({ onOpenDocument }: { onOpenDocument?: (docType: DocType, id: number) => void }) {
  const can = useAuthStore((s) => s.can);
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [countries, setCountries] = useState<CountryItem[]>([]);
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Buyer | null>(null);
  const [form, setForm] = useState<BuyerFormState>(EMPTY_BUYER);
  const [saving, setSaving] = useState(false);

  const [detailBuyer, setDetailBuyer] = useState<Buyer | null>(null);
  const [buyerDocs, setBuyerDocs] = useState<any[]>([]);
  const [newProfilePhone, setNewProfilePhone] = useState('');
  const [editingPhoneId, setEditingPhoneId] = useState<number | null>(null);
  const [editingPhoneVal, setEditingPhoneVal] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Buyer | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const searchTimerRef = React.useRef<number | null>(null);

  const canDelete = can('Buyers', 'Delete');

  const load = async (overrideSearch?: string) => {
    setLoading(true);
    try {
      const term = overrideSearch !== undefined ? overrideSearch : search;
      const qs = new URLSearchParams();
      if (term.trim()) qs.set('search', term.trim());
      if (countryFilter !== 'ALL') qs.set('country', countryFilter);
      const [b, lk] = await Promise.all([
        apiRequest<Buyer[]>(`/api/buyers?${qs.toString()}`),
        apiRequest<{ countries: CountryItem[] }>('/api/lookups'),
      ]);
      setBuyers(b);
      setCountries(lk.countries);
      const validIds = new Set(b.map((item) => item.id));
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set<number>();
        prev.forEach((id) => {
          if (validIds.has(id)) next.add(id);
        });
        return next;
      });
      if (detailBuyer) {
        const refreshed = b.find((item) => item.id === detailBuyer.id);
        if (refreshed) setDetailBuyer(refreshed);
      }
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [countryFilter]);

  const handleSearchChange = (val: string) => {
    setSearch(val);
    if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
    searchTimerRef.current = window.setTimeout(() => {
      load(val);
    }, 260);
  };

  const openProfile = async (b: Buyer) => {
    setDetailBuyer(b);
    setNewProfilePhone('');
    setEditingPhoneId(null);
    setEditingPhoneVal('');
    try {
      const docs = await apiRequest<any[]>(`/api/buyers/${b.id}/documents`);
      setBuyerDocs(docs);
    } catch {
      setBuyerDocs([]);
    }
  };

  const openNew = () => {
    setEditing(null);
    setForm({
      ...EMPTY_BUYER,
      phoneNumbers: [''],
    });
    setModalOpen(true);
  };

  const openEdit = (b: Buyer) => {
    setEditing(b);
    setForm({
      companyName: b.companyName,
      tin: b.tin,
      phoneNumbers: b.phoneNumbers.length > 0 ? b.phoneNumbers.map((p) => p.phoneNumber) : [''],
      city: b.city,
      country: b.country,
      email: b.email,
    });
    setModalOpen(true);
  };

  const handlePhoneFieldChange = (index: number, value: string) => {
    setForm((prev) => {
      const next = [...prev.phoneNumbers];
      next[index] = value;
      return { ...prev, phoneNumbers: next };
    });
  };

  const handleAddPhoneField = () => {
    setForm((prev) => ({
      ...prev,
      phoneNumbers: [...prev.phoneNumbers, ''],
    }));
  };

  const handleRemovePhoneField = (index: number) => {
    setForm((prev) => {
      if (prev.phoneNumbers.length <= 1) return prev;
      return {
        ...prev,
        phoneNumbers: prev.phoneNumbers.filter((_, i) => i !== index),
      };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPhones = form.phoneNumbers.map((p) => p.trim()).filter(Boolean);
    if (cleanedPhones.length === 0) {
      toast.error('Please enter at least one telephone number.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        companyName: form.companyName.trim(),
        tin: form.tin.trim(),
        phoneNumbers: cleanedPhones,
        city: form.city.trim(),
        country: form.country.trim(),
        email: form.email.trim(),
      };

      if (editing) {
        await apiRequest(`/api/buyers/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success(`Updated ${payload.companyName}`);
      } else {
        await apiRequest('/api/buyers', { method: 'POST', body: JSON.stringify(payload) });
        toast.success(`Registered ${payload.companyName}`);
      }
      setModalOpen(false);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/buyers/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`Deleted ${deleteTarget.companyName}`);
      if (detailBuyer?.id === deleteTarget.id) {
        setDetailBuyer(null);
      }
      await load();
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
    setSelectedIds(new Set(buyers.map((b) => b.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleBulkDelete = async () => {
    const ids = buyers.filter((b) => selectedIds.has(b.id)).map((b) => b.id);
    if (ids.length === 0) return;
    try {
      const res = await apiRequest<{
        deletedCount: number;
        deleted?: Array<{ id: number; name: string }>;
        skipped?: Array<{ id: number; name: string; reason: string }>;
      }>('/api/buyers/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });

      if (res.deletedCount > 0) {
        toast.success(`Deleted ${res.deletedCount} buyer${res.deletedCount === 1 ? '' : 's'}`);
        if (detailBuyer && res.deleted?.some((d) => d.id === detailBuyer.id)) {
          setDetailBuyer(null);
        }
      }
      if (res.skipped && res.skipped.length > 0) {
        const preview = res.skipped
          .slice(0, 2)
          .map((s) => `${s.name}: ${s.reason}`)
          .join('; ');
        const extra = res.skipped.length > 2 ? ` (+${res.skipped.length - 2} more)` : '';
        toast.warning(`Skipped ${res.skipped.length} protected buyer(s) — ${preview}${extra}`);
      }
      setSelectedIds(new Set());
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete selected buyers');
    }
  };

  const handleAddProfilePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailBuyer) return;
    const trimmed = newProfilePhone.trim();
    if (trimmed.length < 3) {
      toast.error('Telephone number must be at least 3 characters.');
      return;
    }
    setPhoneBusy(true);
    try {
      const added = await apiRequest<BuyerPhone>(`/api/buyers/${detailBuyer.id}/phones`, {
        method: 'POST',
        body: JSON.stringify({ phoneNumber: trimmed }),
      });
      setDetailBuyer((prev) =>
        prev ? { ...prev, phoneNumbers: [...prev.phoneNumbers, added] } : prev
      );
      setNewProfilePhone('');
      toast.success('Telephone number added');
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleSaveProfilePhone = async (phoneId: number) => {
    if (!detailBuyer) return;
    const trimmed = editingPhoneVal.trim();
    if (trimmed.length < 3) {
      toast.error('Telephone number must be at least 3 characters.');
      return;
    }
    setPhoneBusy(true);
    try {
      const updated = await apiRequest<BuyerPhone>(`/api/buyers/${detailBuyer.id}/phones/${phoneId}`, {
        method: 'PUT',
        body: JSON.stringify({ phoneNumber: trimmed }),
      });
      setDetailBuyer((prev) =>
        prev
          ? {
              ...prev,
              phoneNumbers: prev.phoneNumbers.map((p) => (p.id === phoneId ? updated : p)),
            }
          : prev
      );
      setEditingPhoneId(null);
      setEditingPhoneVal('');
      toast.success('Telephone number updated');
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleDeleteProfilePhone = async (phoneId: number) => {
    if (!detailBuyer) return;
    setPhoneBusy(true);
    try {
      await apiRequest(`/api/buyers/${detailBuyer.id}/phones/${phoneId}`, { method: 'DELETE' });
      setDetailBuyer((prev) =>
        prev
          ? {
              ...prev,
              phoneNumbers: prev.phoneNumbers.filter((p) => p.id !== phoneId),
            }
          : prev
      );
      toast.success('Telephone number removed');
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setPhoneBusy(false);
    }
  };

  return (
    <div className="p-3 sm:p-6 max-w-[1440px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900">Buyers &amp; Importers</h1>
        {can('Buyers', 'Add') && (
          <Button variant="primary" size="sm" onClick={openNew}>
            <Plus className="h-3.5 w-3.5" />
            <span>Register Buyer</span>
          </Button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative w-full min-w-0 sm:flex-1 sm:min-w-[200px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <Input
            placeholder="Search by company name, TIN, phone, city, country, or email..."
            className="pl-9"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
          />
        </div>
        <Select className="w-full sm:w-52" value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)}>
          <option value="ALL">All Countries</option>
          {countries.map((c) => (
            <option key={c.iso2} value={c.name}>{c.name}</option>
          ))}
        </Select>
        {(search.trim() || countryFilter !== 'ALL') && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch('');
              setCountryFilter('ALL');
              load('');
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {canDelete && (
        <BulkSelectionBar
          selectedCount={selectedIds.size}
          totalCount={buyers.length}
          itemLabel="buyer"
          onSelectAll={selectAll}
          onClear={clearSelection}
          onDeleteSelected={() => setBulkDeleteOpen(true)}
        />
      )}

      {/* Mobile & Tablet Cards (< lg) */}
      <div className="lg:hidden space-y-3">
        {canDelete && !loading && buyers.length > 0 && selectedIds.size === 0 && (
          <div className="flex items-center justify-between px-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
              <Checkbox
                checked={false}
                onCheckedChange={(checked) => {
                  if (checked) selectAll();
                }}
                ariaLabel="Select all buyers"
              />
              <span>Select all ({buyers.length})</span>
            </label>
          </div>
        )}
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-lg py-8 text-center text-xs text-slate-500">
            Loading buyers...
          </div>
        ) : buyers.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg py-10 text-center text-sm text-slate-500">
            No buyers found.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {buyers.map((b) => {
            const isSelected = selectedIds.has(b.id);
            return (
              <div
                key={b.id}
                className={`bg-white border rounded-lg p-4 space-y-2.5 transition-colors ${
                  isSelected ? 'border-blue-400 bg-blue-50/40' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {canDelete && (
                      <div className="pt-0.5 shrink-0">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => toggleSelect(b.id, checked)}
                          ariaLabel={`Select ${b.companyName}`}
                        />
                      </div>
                    )}
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openProfile(b)}
                        className="font-semibold text-sm text-blue-700 hover:underline text-left cursor-pointer"
                      >
                        {b.companyName}
                      </button>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">TIN: {b.tin}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button variant="ghost" size="icon" title="Profile & Document History" onClick={() => openProfile(b)}>
                      <FileText className="h-3.5 w-3.5 text-slate-600" />
                    </Button>
                    {can('Buyers', 'Edit') && (
                      <Button variant="ghost" size="icon" onClick={() => openEdit(b)}>
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(b)}>
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs border-t border-slate-100 pt-2">
                  <div><span className="text-slate-400">City:</span> <span className="text-slate-700">{b.city}</span></div>
                  <div><span className="text-slate-400">Country:</span> <span className="text-slate-700">{b.country}</span></div>
                  <div className="truncate sm:col-span-2"><span className="text-slate-400">Email:</span> <span className="text-slate-700">{b.email}</span></div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-400">Telephone:</span>{' '}
                    <span className="font-mono text-slate-700">
                      {b.phoneNumbers.map((p) => p.phoneNumber).join(' · ') || '—'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        )}
      </div>

      {/* Desktop Table (lg+) — Displays only the 6 required buyer fields */}
      <div className="hidden lg:block bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {canDelete && (
                  <th className="py-3 pl-4 pr-1 w-10">
                    <Checkbox
                      checked={buyers.length > 0 && selectedIds.size === buyers.length}
                      indeterminate={selectedIds.size > 0 && selectedIds.size < buyers.length}
                      onCheckedChange={(checked) => {
                        if (checked) selectAll();
                        else clearSelection();
                      }}
                      disabled={buyers.length === 0}
                      ariaLabel="Select all buyers"
                    />
                  </th>
                )}
                <th className="py-3 px-4">Company Name</th>
                <th className="py-3 px-3">TIN</th>
                <th className="py-3 px-3">Telephone Number</th>
                <th className="py-3 px-3">City</th>
                <th className="py-3 px-3">Country</th>
                <th className="py-3 px-3">Email Address</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={canDelete ? 8 : 7} className="py-8 text-center text-xs text-slate-500">Loading buyers...</td></tr>
              ) : buyers.length === 0 ? (
                <tr><td colSpan={canDelete ? 8 : 7} className="py-10 text-center text-sm text-slate-500">No buyers found.</td></tr>
              ) : (
                buyers.map((b) => {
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
                            ariaLabel={`Select ${b.companyName}`}
                          />
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => openProfile(b)}
                          className="font-semibold text-blue-700 hover:underline text-left cursor-pointer"
                        >
                          {b.companyName}
                        </button>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-700 whitespace-nowrap">{b.tin}</td>
                      <td className="py-3 px-3 text-xs font-mono text-slate-700">
                        <div className="space-y-0.5">
                          {b.phoneNumbers.length === 0 ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            b.phoneNumbers.map((p) => (
                              <div key={p.id} className="whitespace-nowrap">{p.phoneNumber}</div>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700">{b.city}</td>
                      <td className="py-3 px-3 text-xs text-slate-700">{b.country}</td>
                      <td className="py-3 px-3 text-xs text-slate-700">{b.email}</td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex gap-1">
                          <Button variant="ghost" size="icon" title="Profile & Document History" onClick={() => openProfile(b)}>
                            <FileText className="h-3.5 w-3.5 text-slate-600" />
                          </Button>
                          {can('Buyers', 'Edit') && (
                            <Button variant="ghost" size="icon" onClick={() => openEdit(b)}>
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {canDelete && (
                            <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(b)}>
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

      {/* Add / Edit Buyer Modal — Strictly 6 Required Fields */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent
          title={editing ? `Edit Buyer — ${editing.companyName}` : 'Register International Buyer'}
          className="max-w-2xl"
        >
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <Label>Company Name *</Label>
                <Input
                  required
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  placeholder="Enter buyer company name"
                />
              </div>

              <div>
                <Label>TIN *</Label>
                <Input
                  required
                  value={form.tin}
                  onChange={(e) => setForm({ ...form, tin: e.target.value })}
                  placeholder="Tax Identification Number"
                />
              </div>

              <div>
                <Label>City *</Label>
                <Input
                  required
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="City"
                />
              </div>

              <div>
                <Label>Country *</Label>
                <Input
                  required
                  list="buyer-country-list"
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value })}
                  placeholder="Country"
                />
                <datalist id="buyer-country-list">
                  {countries.map((c) => (
                    <option key={c.iso2} value={c.name} />
                  ))}
                </datalist>
              </div>

              <div className="md:col-span-2">
                <Label>Email Address *</Label>
                <Input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="buyer@company.com"
                />
              </div>

              <div className="md:col-span-2 space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <Label className="mb-0">Telephone Number(s) *</Label>
                  <Button type="button" variant="outline" size="sm" onClick={handleAddPhoneField}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Telephone</span>
                  </Button>
                </div>

                <div className="space-y-2">
                  {form.phoneNumbers.map((phone, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Phone className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                        <Input
                          required
                          className="pl-8 font-mono text-xs"
                          value={phone}
                          onChange={(e) => handlePhoneFieldChange(idx, e.target.value)}
                          placeholder={`Telephone number ${idx + 1} (e.g. +971 4 881 2900)`}
                        />
                      </div>
                      {form.phoneNumbers.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          title="Remove telephone number"
                          onClick={() => handleRemovePhoneField(idx)}
                        >
                          <Trash2 className="h-4 w-4 text-rose-500" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                Save Buyer
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Buyer Profile + Telephone Numbers + Document History Modal */}
      <Dialog open={Boolean(detailBuyer)} onOpenChange={(o) => !o && setDetailBuyer(null)}>
        <DialogContent
          title={detailBuyer?.companyName || 'Buyer Profile'}
          description={`${detailBuyer?.city}, ${detailBuyer?.country}`}
          className="max-w-3xl"
        >
          {detailBuyer && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-md p-4">
                <div>
                  <span className="text-slate-400">Company Name:</span>{' '}
                  <span className="font-semibold text-slate-900">{detailBuyer.companyName}</span>
                </div>
                <div>
                  <span className="text-slate-400">TIN:</span>{' '}
                  <span className="font-mono text-slate-900">{detailBuyer.tin}</span>
                </div>
                <div>
                  <span className="text-slate-400">City:</span>{' '}
                  <span className="text-slate-900">{detailBuyer.city}</span>
                </div>
                <div>
                  <span className="text-slate-400">Country:</span>{' '}
                  <span className="text-slate-900">{detailBuyer.country}</span>
                </div>
                <div className="sm:col-span-2 break-all">
                  <span className="text-slate-400">Email Address:</span>{' '}
                  <span className="font-medium text-slate-900">{detailBuyer.email}</span>
                </div>
              </div>

              {/* Manage Multiple Telephone Numbers */}
              <div className="border border-slate-200 rounded-md p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Telephone Numbers ({detailBuyer.phoneNumbers.length})
                  </h4>
                </div>

                <div className="space-y-2">
                  {detailBuyer.phoneNumbers.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded px-3 py-1.5"
                    >
                      {editingPhoneId === p.id ? (
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 min-w-0">
                          <Input
                            className="h-8 text-xs font-mono flex-1 min-w-0"
                            value={editingPhoneVal}
                            onChange={(e) => setEditingPhoneVal(e.target.value)}
                          />
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              variant="primary"
                              size="icon"
                              disabled={phoneBusy}
                              title="Save number"
                              onClick={() => handleSaveProfilePhone(p.id)}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              disabled={phoneBusy}
                              title="Cancel"
                              onClick={() => {
                                setEditingPhoneId(null);
                                setEditingPhoneVal('');
                              }}
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <span className="font-mono text-xs text-slate-800 break-all">{p.phoneNumber}</span>
                          {can('Buyers', 'Edit') && (
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={phoneBusy}
                                title="Edit telephone number"
                                onClick={() => {
                                  setEditingPhoneId(p.id);
                                  setEditingPhoneVal(p.phoneNumber);
                                }}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Button>
                              {detailBuyer.phoneNumbers.length > 1 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={phoneBusy}
                                  title="Delete telephone number"
                                  onClick={() => handleDeleteProfilePhone(p.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                                </Button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>

                {can('Buyers', 'Edit') && (
                  <form onSubmit={handleAddProfilePhone} className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1">
                    <Input
                      className="h-8 text-xs font-mono flex-1 min-w-0"
                      placeholder="Add another telephone number..."
                      value={newProfilePhone}
                      onChange={(e) => setNewProfilePhone(e.target.value)}
                    />
                    <Button type="submit" variant="outline" size="sm" loading={phoneBusy} className="w-full sm:w-auto">
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </Button>
                  </form>
                )}
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Associated Export Documents ({buyerDocs.length})
                </h4>
                {buyerDocs.length === 0 ? (
                  <p className="text-xs text-slate-500">No export documents associated with this buyer yet.</p>
                ) : (
                  <div className="border border-slate-200 rounded-md overflow-hidden overflow-x-auto">
                    <table className="w-full text-xs text-left min-w-[460px]">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 px-3">Number</th>
                          <th className="py-2 px-3">Type</th>
                          <th className="py-2 px-3">Date</th>
                          <th className="py-2 px-3 text-right">Amount</th>
                          <th className="py-2 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {buyerDocs.map((d) => (
                          <tr key={`${d.docType}-${d.id}`} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                              {onOpenDocument ? (
                                <button
                                  type="button"
                                  className="hover:underline cursor-pointer"
                                  onClick={() => {
                                    setDetailBuyer(null);
                                    onOpenDocument(d.docType, d.id);
                                  }}
                                >
                                  {d.documentNumber}
                                </button>
                              ) : (
                                d.documentNumber
                              )}
                            </td>
                            <td className="py-2 px-3 font-mono">{d.docType}</td>
                            <td className="py-2 px-3 font-mono whitespace-nowrap">{d.issueDate}</td>
                            <td className="py-2 px-3 text-right font-mono whitespace-nowrap">
                              {d.docType === 'PL' ? '—' : formatCurrency(d.grandTotal, d.currency)}
                            </td>
                            <td className="py-2 px-3">{d.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Buyer"
        message={`Delete ${deleteTarget?.companyName}?`}
        confirmLabel="Delete"
        destructive
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title="Delete Selected Buyers"
        message={`Delete ${selectedIds.size} selected buyer${selectedIds.size === 1 ? '' : 's'}? Buyers referenced by active export documents will be safely skipped.`}
        confirmLabel={`Delete ${selectedIds.size} Buyer${selectedIds.size === 1 ? '' : 's'}`}
        destructive
        onConfirm={handleBulkDelete}
      />
    </div>
  );
}
