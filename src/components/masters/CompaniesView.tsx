import { Building2, Check, Edit3, Image as ImageIcon, Phone, Plus, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { useAuthStore } from '../../store/useAuthStore';
import type { Company, CompanyPhone, CountryItem, CurrencyItem } from '../../types/domain';
import { Button, Checkbox, ConfirmDialog, Dialog, DialogContent, ImageUploadField, Input, Label, Select } from '../ui/primitives';
import { BulkSelectionBar } from '../ui/BulkSelectionBar';

interface CompanyFormState {
  name: string;
  tin: string;
  logoUrl: string | null;
  address: string;
  phoneNumbers: string[];
  city: string;
  country: string;
  email: string;
  website: string;
}

const EMPTY_COMPANY: CompanyFormState = {
  name: '',
  tin: '',
  logoUrl: null,
  address: '',
  phoneNumbers: [''],
  city: '',
  country: '',
  email: '',
  website: '',
};

export function CompaniesView() {
  const can = useAuthStore((s) => s.can);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [countries, setCountries] = useState<CountryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [form, setForm] = useState<CompanyFormState>(EMPTY_COMPANY);
  const [saving, setSaving] = useState(false);

  const [detailCompany, setDetailCompany] = useState<Company | null>(null);
  const [newProfilePhone, setNewProfilePhone] = useState('');
  const [editingPhoneId, setEditingPhoneId] = useState<number | null>(null);
  const [editingPhoneVal, setEditingPhoneVal] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Company | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const canDelete = can('Companies', 'Delete');

  const load = async () => {
    setLoading(true);
    try {
      const [c, lk] = await Promise.all([
        apiRequest<Company[]>('/api/companies'),
        apiRequest<{ countries: CountryItem[] }>('/api/lookups'),
      ]);
      setCompanies(c);
      setCountries(lk.countries);
      const validIds = new Set(c.map((item) => item.id));
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set<number>();
        prev.forEach((id) => {
          if (validIds.has(id)) next.add(id);
        });
        return next;
      });
      if (detailCompany) {
        const refreshed = c.find((item) => item.id === detailCompany.id);
        if (refreshed) setDetailCompany(refreshed);
      }
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const uploadImage = async (file: File): Promise<string> => {
    const fd = new FormData();
    fd.append('file', file);
    const qs = editing ? `entityType=company&entityId=${editing.id}` : 'entityType=company';
    const res = await apiRequest<{ url: string }>(`/api/uploads?${qs}`, { method: 'POST', body: fd });
    return res.url;
  };

  const openProfile = (c: Company) => {
    setDetailCompany(c);
    setNewProfilePhone('');
    setEditingPhoneId(null);
    setEditingPhoneVal('');
  };

  const openNew = () => {
    setEditing(null);
    setForm({
      ...EMPTY_COMPANY,
      phoneNumbers: [''],
    });
    setModalOpen(true);
  };

  const openEdit = (c: Company) => {
    setEditing(c);
    setForm({
      name: c.name,
      tin: c.tin,
      logoUrl: c.logoUrl,
      address: c.address,
      phoneNumbers: c.phoneNumbers.length > 0 ? c.phoneNumbers.map((p) => p.phoneNumber) : [''],
      city: c.city,
      country: c.country,
      email: c.email,
      website: c.website || '',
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
        name: form.name.trim(),
        tin: form.tin.trim(),
        logoUrl: form.logoUrl,
        address: form.address.trim(),
        phoneNumbers: cleanedPhones,
        city: form.city.trim(),
        country: form.country.trim(),
        email: form.email.trim(),
        website: form.website.trim() || null,
      };

      if (editing) {
        await apiRequest(`/api/companies/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success(`Updated ${payload.name}`);
      } else {
        await apiRequest('/api/companies', { method: 'POST', body: JSON.stringify(payload) });
        toast.success(`Registered ${payload.name}`);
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
      await apiRequest(`/api/companies/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`Deleted ${deleteTarget.name}`);
      if (detailCompany?.id === deleteTarget.id) {
        setDetailCompany(null);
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
    setSelectedIds(new Set(companies.map((c) => c.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleBulkDelete = async () => {
    const ids = companies.filter((c) => selectedIds.has(c.id)).map((c) => c.id);
    if (ids.length === 0) return;
    try {
      const res = await apiRequest<{
        deletedCount: number;
        deleted?: Array<{ id: number; name: string }>;
        skipped?: Array<{ id: number; name: string; reason: string }>;
      }>('/api/companies/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });

      if (res.deletedCount > 0) {
        toast.success(`Deleted ${res.deletedCount} exporter ${res.deletedCount === 1 ? 'company' : 'companies'}`);
        if (detailCompany && res.deleted?.some((d) => d.id === detailCompany.id)) {
          setDetailCompany(null);
        }
      }
      if (res.skipped && res.skipped.length > 0) {
        const preview = res.skipped
          .slice(0, 2)
          .map((s) => `${s.name}: ${s.reason}`)
          .join('; ');
        const extra = res.skipped.length > 2 ? ` (+${res.skipped.length - 2} more)` : '';
        toast.warning(`Skipped ${res.skipped.length} protected company(ies) — ${preview}${extra}`);
      }
      setSelectedIds(new Set());
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete selected companies');
    }
  };

  const handleAddProfilePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailCompany) return;
    const trimmed = newProfilePhone.trim();
    if (trimmed.length < 3) {
      toast.error('Telephone number must be at least 3 characters.');
      return;
    }
    // We update company via PUT with existing + new phone
    setPhoneBusy(true);
    try {
      const currentPhones = detailCompany.phoneNumbers.map((p) => p.phoneNumber);
      const updatedPhones = [...currentPhones, trimmed];
      const payload = {
        name: detailCompany.name,
        tin: detailCompany.tin,
        logoUrl: detailCompany.logoUrl,
        address: detailCompany.address,
        phoneNumbers: updatedPhones,
        city: detailCompany.city,
        country: detailCompany.country,
        email: detailCompany.email,
        website: detailCompany.website,
      };
      const res = await apiRequest<Company>(`/api/companies/${detailCompany.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setDetailCompany(res);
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
    if (!detailCompany) return;
    const trimmed = editingPhoneVal.trim();
    if (trimmed.length < 3) {
      toast.error('Telephone number must be at least 3 characters.');
      return;
    }
    setPhoneBusy(true);
    try {
      const updatedPhones = detailCompany.phoneNumbers.map((p) =>
        p.id === phoneId ? trimmed : p.phoneNumber
      );
      const payload = {
        name: detailCompany.name,
        tin: detailCompany.tin,
        logoUrl: detailCompany.logoUrl,
        address: detailCompany.address,
        phoneNumbers: updatedPhones,
        city: detailCompany.city,
        country: detailCompany.country,
        email: detailCompany.email,
        website: detailCompany.website,
      };
      const res = await apiRequest<Company>(`/api/companies/${detailCompany.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setDetailCompany(res);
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
    if (!detailCompany) return;
    if (detailCompany.phoneNumbers.length <= 1) {
      toast.error('An exporter company must keep at least one telephone number.');
      return;
    }
    setPhoneBusy(true);
    try {
      const updatedPhones = detailCompany.phoneNumbers
        .filter((p) => p.id !== phoneId)
        .map((p) => p.phoneNumber);
      const payload = {
        name: detailCompany.name,
        tin: detailCompany.tin,
        logoUrl: detailCompany.logoUrl,
        address: detailCompany.address,
        phoneNumbers: updatedPhones,
        city: detailCompany.city,
        country: detailCompany.country,
        email: detailCompany.email,
        website: detailCompany.website,
      };
      const res = await apiRequest<Company>(`/api/companies/${detailCompany.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setDetailCompany(res);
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
        <h1 className="text-lg sm:text-xl font-bold text-slate-900">Exporter Companies</h1>
        {can('Companies', 'Add') && (
          <Button variant="primary" size="sm" onClick={openNew}>
            <Plus className="h-3.5 w-3.5" />
            <span>Register Company</span>
          </Button>
        )}
      </div>

      {canDelete && (
        <BulkSelectionBar
          selectedCount={selectedIds.size}
          totalCount={companies.length}
          itemLabel="company"
          itemLabelPlural="companies"
          onSelectAll={selectAll}
          onClear={clearSelection}
          onDeleteSelected={() => setBulkDeleteOpen(true)}
        />
      )}

      {canDelete && !loading && companies.length > 0 && selectedIds.size === 0 && (
        <div className="flex items-center justify-between px-1">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
            <Checkbox
              checked={false}
              onCheckedChange={(checked) => {
                if (checked) selectAll();
              }}
              ariaLabel="Select all companies"
            />
            <span>Select all ({companies.length})</span>
          </label>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-slate-500 py-8">Loading exporter companies...</div>
      ) : companies.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg py-12 text-center text-sm text-slate-500">
          No exporter companies registered yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {companies.map((c) => {
            const isSelected = selectedIds.has(c.id);
            return (
              <div
                key={c.id}
                className={`bg-white border rounded-lg p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isSelected ? 'border-blue-400 bg-blue-50/40' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {canDelete && (
                      <div className="pt-1 shrink-0">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => toggleSelect(c.id, checked)}
                          ariaLabel={`Select ${c.name}`}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => openProfile(c)}
                      className="h-14 w-24 sm:w-28 rounded-md border border-slate-200 bg-white flex items-center justify-center shrink-0 overflow-hidden cursor-pointer hover:border-blue-400 transition-colors p-1"
                      title="View Company Profile & Official Header Image"
                    >
                      {c.logoUrl ? (
                        <img src={c.logoUrl} alt={`${c.name} official header`} className="h-full w-full object-contain" referrerPolicy="no-referrer" />
                      ) : (
                        <Building2 className="h-6 w-6 text-slate-400" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openProfile(c)}
                        className="text-base font-bold text-blue-700 hover:underline text-left truncate block cursor-pointer"
                      >
                        {c.name}
                      </button>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">TIN: {c.tin}</div>
                      <p className="text-xs text-slate-600 mt-0.5 truncate">
                        {c.city}, {c.country}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button variant="ghost" size="icon" title="View Profile" onClick={() => openProfile(c)}>
                      <Building2 className="h-3.5 w-3.5 text-slate-600" />
                    </Button>
                    {can('Companies', 'Edit') && (
                      <Button variant="ghost" size="icon" title="Edit Company" onClick={() => openEdit(c)}>
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button variant="ghost" size="icon" title="Delete Company" onClick={() => setDeleteTarget(c)}>
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    )}
                  </div>
                </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-slate-100 pt-3">
                <div>
                  <div className="text-[11px] text-slate-400">Address</div>
                  <div className="text-slate-700 truncate">{c.address}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Email &amp; Website</div>
                  <div className="text-slate-700 truncate">{c.email}</div>
                  {c.website && <div className="text-blue-600 truncate">{c.website}</div>}
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[11px] text-slate-400">Telephone Number(s)</div>
                  <div className="font-mono text-slate-700">
                    {c.phoneNumbers.length > 0 ? c.phoneNumbers.map((p) => p.phoneNumber).join(' · ') : '—'}
                  </div>
                </div>
              </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Exporter Company Modal — Strictly 9 Required Fields */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent
          title={editing ? `Edit Company — ${editing.name}` : 'Register Exporter Company'}
          className="max-w-2xl"
        >
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <Label>Company Name *</Label>
                <Input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Enter exporter company name"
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
                  list="comp-country-list"
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value })}
                  placeholder="Country"
                />
                <datalist id="comp-country-list">
                  {countries.map((c) => (
                    <option key={c.iso2} value={c.name} />
                  ))}
                </datalist>
              </div>

              <div className="md:col-span-2">
                <Label>Address *</Label>
                <Input
                  required
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Street address"
                />
              </div>

              <div>
                <Label>Email Address *</Label>
                <Input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="company@export.com"
                />
              </div>

              <div>
                <Label>Website</Label>
                <Input
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://company.com"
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
                          placeholder={`Telephone number ${idx + 1}`}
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

              <div className="md:col-span-2 pt-2 border-t border-slate-100">
                <ImageUploadField
                  variant="banner"
                  label="Official Full-Width Document Header Image (Stored in database as BLOB)"
                  aspectLabel="PNG or JPG banner up to 5MB — applied as full-width header across PI, CI & Packing List"
                  value={form.logoUrl}
                  onUpload={uploadImage}
                  onChangeUrl={(u) => setForm({ ...form, logoUrl: u })}
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={saving}>
                Save Company
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Company Profile Modal */}
      <Dialog open={Boolean(detailCompany)} onOpenChange={(o) => !o && setDetailCompany(null)}>
        <DialogContent
          title={detailCompany?.name || 'Company Profile'}
          description={`${detailCompany?.city}, ${detailCompany?.country}`}
          className="max-w-2xl"
        >
          {detailCompany && (
            <div className="space-y-5">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 sm:p-4 space-y-3">
                {detailCompany.logoUrl ? (
                  <div className="w-full rounded-md border border-slate-200 bg-white p-2 overflow-hidden">
                    <img
                      src={detailCompany.logoUrl}
                      alt={`${detailCompany.name} official header`}
                      className="w-full max-h-28 object-contain"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                ) : (
                  <div className="h-16 w-16 rounded-md border border-slate-200 bg-white flex items-center justify-center">
                    <Building2 className="h-8 w-8 text-slate-400" />
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">{detailCompany.name}</h3>
                  <div className="text-xs font-mono text-slate-500 mt-0.5">TIN: {detailCompany.tin}</div>
                  <div className="text-xs text-slate-600 mt-0.5 break-all">{detailCompany.email}</div>
                  {detailCompany.logoMimeType && (
                    <div className="text-[10px] font-mono text-slate-400 mt-1">
                      Header Image Blob: {detailCompany.logoMimeType} ({Math.round((detailCompany.logoSizeBytes || 0) / 1024)} KB)
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-white border border-slate-200 rounded-md p-4">
                <div>
                  <span className="text-slate-400">Address:</span> <span className="text-slate-900">{detailCompany.address}</span>
                </div>
                <div>
                  <span className="text-slate-400">City / Country:</span> <span className="text-slate-900">{detailCompany.city}, {detailCompany.country}</span>
                </div>
                {detailCompany.website && (
                  <div className="sm:col-span-2">
                    <span className="text-slate-400">Website:</span> <a href={detailCompany.website} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">{detailCompany.website}</a>
                  </div>
                )}
              </div>

              {/* Manage Telephone Numbers */}
              <div className="border border-slate-200 rounded-md p-4 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Telephone Numbers ({detailCompany.phoneNumbers.length})
                </h4>
                <div className="space-y-2">
                  {detailCompany.phoneNumbers.map((p) => (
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
                              onClick={() => handleSaveProfilePhone(p.id)}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              disabled={phoneBusy}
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
                          {can('Companies', 'Edit') && (
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={phoneBusy}
                                onClick={() => {
                                  setEditingPhoneId(p.id);
                                  setEditingPhoneVal(p.phoneNumber);
                                }}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Button>
                              {detailCompany.phoneNumbers.length > 1 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={phoneBusy}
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

                {can('Companies', 'Edit') && (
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
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Exporter Company"
        message={`Delete ${deleteTarget?.name}? Companies referenced by existing export documents are protected from deletion.`}
        confirmLabel="Delete Company"
        destructive
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title="Delete Selected Companies"
        message={`Delete ${selectedIds.size} selected exporter ${selectedIds.size === 1 ? 'company' : 'companies'}? Companies referenced by active export documents will be safely skipped.`}
        confirmLabel={`Delete ${selectedIds.size} ${selectedIds.size === 1 ? 'Company' : 'Companies'}`}
        destructive
        onConfirm={handleBulkDelete}
      />
    </div>
  );
}
