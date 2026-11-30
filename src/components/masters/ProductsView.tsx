import { Check, Edit3, Package, Plus, Ruler, Search, Trash2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { formatCurrency } from '../../lib/tradeUtils';
import { useAuthStore } from '../../store/useAuthStore';
import type { CurrencyItem, Product, ProductCategory, ProductUnit, UnitOfMeasure } from '../../types/domain';
import { UnitManagementModal } from '../settings/UnitManagementModal';
import { Button, Checkbox, ConfirmDialog, Dialog, DialogContent, ImageUploadField, Input, Label, Select, Textarea } from '../ui/primitives';
import { BulkSelectionBar } from '../ui/BulkSelectionBar';

interface ProductUnitDraft {
  unitCode: string;
  unitPrice: number;
  netWeightPerUnit: number;
  grossWeightPerUnit: number;
  packagingType: string;
  isDefault: boolean;
}

const EMPTY_PRODUCT = {
  name: '',
  description: '',
  imageUrl: null as string | null,
  sku: '',
  hsCode: '',
  defaultCurrency: 'USD',
  countryOfOrigin: 'Djubuti',
  brand: '',
  categoryId: null as number | null,
  status: 'Active' as 'Active' | 'Inactive',
  units: [
    {
      unitCode: 'PCS',
      unitPrice: 0,
      netWeightPerUnit: 0,
      grossWeightPerUnit: 0,
      packagingType: '',
      isDefault: true,
    },
  ] as ProductUnitDraft[],
};

export function ProductsView() {
  const can = useAuthStore((s) => s.can);
  const [products, setProducts] = useState<Product[]>([]);
  const [units, setUnits] = useState<UnitOfMeasure[]>([]);
  const [allUnits, setAllUnits] = useState<UnitOfMeasure[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(EMPTY_PRODUCT);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const searchTimerRef = React.useRef<number | null>(null);

  const canDelete = can('Products', 'Delete');

  const load = async (overrideSearch?: string) => {
    setLoading(true);
    try {
      const term = overrideSearch !== undefined ? overrideSearch : search;
      const qs = term.trim() ? `?search=${encodeURIComponent(term.trim())}` : '';
      const [prods, lk] = await Promise.all([
        apiRequest<Product[]>(`/api/products${qs}`),
        apiRequest<{ units: UnitOfMeasure[]; currencies: CurrencyItem[]; categories: ProductCategory[] }>('/api/lookups'),
      ]);
      setProducts(prods);
      const validIds = new Set(prods.map((item) => item.id));
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set<number>();
        prev.forEach((id) => {
          if (validIds.has(id)) next.add(id);
        });
        return next;
      });
      setAllUnits(lk.units);
      setUnits(lk.units.filter((u) => u.isActive));
      setCurrencies(lk.currencies.filter((c) => c.isActive));
      setCategories(lk.categories);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSearchChange = (val: string) => {
    setSearch(val);
    if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
    searchTimerRef.current = window.setTimeout(() => {
      load(val);
    }, 260);
  };

  const uploadImage = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    const qs = editing ? `entityType=product&entityId=${editing.id}` : 'entityType=product';
    const res = await apiRequest<{ url: string }>(`/api/uploads?${qs}`, { method: 'POST', body: fd });
    return res.url;
  };

  const openNew = () => {
    setEditing(null);
    const defaultUnitCode = units[0]?.code || 'PCS';
    setForm({
      ...EMPTY_PRODUCT,
      categoryId: categories[0]?.id || null,
      units: [
        {
          unitCode: defaultUnitCode,
          unitPrice: 0,
          netWeightPerUnit: 0,
          grossWeightPerUnit: 0,
          packagingType: '',
          isDefault: true,
        },
      ],
    });
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    const unitDrafts: ProductUnitDraft[] =
      p.units && p.units.length > 0
        ? p.units.map((u: ProductUnit) => ({
            unitCode: u.unitCode,
            unitPrice: u.unitPrice,
            netWeightPerUnit: u.netWeightPerUnit || 0,
            grossWeightPerUnit: u.grossWeightPerUnit || 0,
            packagingType: u.packagingType || '',
            isDefault: u.isDefault,
          }))
        : [
            {
              unitCode: p.unitCode,
              unitPrice: p.defaultUnitPrice,
              netWeightPerUnit: p.netWeightPerUnit || 0,
              grossWeightPerUnit: p.grossWeightPerUnit || 0,
              packagingType: p.packagingType || '',
              isDefault: true,
            },
          ];

    setForm({
      name: p.name,
      description: p.description,
      imageUrl: p.imageUrl,
      sku: p.sku,
      hsCode: p.hsCode,
      defaultCurrency: p.defaultCurrency,
      countryOfOrigin: p.countryOfOrigin,
      brand: p.brand || '',
      categoryId: p.categoryId,
      status: p.status,
      units: unitDrafts,
    });
    setModalOpen(true);
  };

  const handleAddUnitRow = () => {
    const used = new Set(form.units.map((u) => u.unitCode));
    const nextUnit = units.find((u) => !used.has(u.code));
    if (!nextUnit) {
      toast.error('All active units of measurement are already assigned to this product.');
      return;
    }
    setForm((prev) => ({
      ...prev,
      units: [
        ...prev.units,
        {
          unitCode: nextUnit.code,
          unitPrice: 0,
          netWeightPerUnit: 0,
          grossWeightPerUnit: 0,
          packagingType: '',
          isDefault: false,
        },
      ],
    }));
  };

  const handleUpdateUnitRow = (idx: number, patch: Partial<ProductUnitDraft>) => {
    setForm((prev) => {
      const next = prev.units.map((u, i) => (i === idx ? { ...u, ...patch } : u));
      return { ...prev, units: next };
    });
  };

  const handleSetDefaultUnit = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      units: prev.units.map((u, i) => ({ ...u, isDefault: i === idx })),
    }));
  };

  const handleRemoveUnitRow = (idx: number) => {
    if (form.units.length <= 1) return;
    setForm((prev) => {
      const remaining = prev.units.filter((_, i) => i !== idx);
      if (!remaining.some((u) => u.isDefault) && remaining[0]) {
        remaining[0] = { ...remaining[0], isDefault: true };
      }
      return { ...prev, units: remaining };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const codes = form.units.map((u) => u.unitCode);
    if (new Set(codes).size !== codes.length) {
      toast.error('Each unit of measurement can only appear once per product.');
      return;
    }
    const defaultUnit = form.units.find((u) => u.isDefault) || form.units[0];
    if (!defaultUnit) {
      toast.error('At least one unit of measurement is required.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name,
        description: form.description,
        imageUrl: form.imageUrl,
        sku: form.sku,
        hsCode: form.hsCode,
        unitCode: defaultUnit.unitCode,
        defaultUnitPrice: Number(defaultUnit.unitPrice) || 0,
        defaultCurrency: form.defaultCurrency,
        countryOfOrigin: form.countryOfOrigin,
        brand: form.brand,
        categoryId: form.categoryId ? Number(form.categoryId) : null,
        netWeightPerUnit: Number(defaultUnit.netWeightPerUnit) || null,
        grossWeightPerUnit: Number(defaultUnit.grossWeightPerUnit) || null,
        packagingType: defaultUnit.packagingType || null,
        units: form.units.map((u) => ({
          unitCode: u.unitCode,
          unitPrice: Number(u.unitPrice) || 0,
          netWeightPerUnit: Number(u.netWeightPerUnit) || null,
          grossWeightPerUnit: Number(u.grossWeightPerUnit) || null,
          packagingType: u.packagingType || null,
          isDefault: u.isDefault,
        })),
        status: form.status,
      };
      if (editing) {
        await apiRequest(`/api/products/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success(`Updated ${form.name}`);
      } else {
        await apiRequest('/api/products', { method: 'POST', body: JSON.stringify(payload) });
        toast.success(`Registered ${form.name}`);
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
      await apiRequest(`/api/products/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`Removed ${deleteTarget.name}`);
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
    setSelectedIds(new Set(products.map((p) => p.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleBulkDelete = async () => {
    const ids = products.filter((p) => selectedIds.has(p.id)).map((p) => p.id);
    if (ids.length === 0) return;
    try {
      const res = await apiRequest<{
        deletedCount: number;
        skipped?: Array<{ id: number; name: string; reason: string }>;
      }>('/api/products/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });
      if (res.deletedCount > 0) {
        toast.success(`Removed ${res.deletedCount} product${res.deletedCount === 1 ? '' : 's'} from catalog`);
      }
      if (res.skipped && res.skipped.length > 0) {
        toast.warning(`Skipped ${res.skipped.length} product(s) that could not be removed.`);
      }
      setSelectedIds(new Set());
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to remove selected products');
    }
  };

  return (
    <div className="p-3 sm:p-6 max-w-[1440px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900">Product Catalog</h1>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {can('Settings', 'Edit') && (
            <Button variant="outline" size="sm" onClick={() => setUnitModalOpen(true)} className="flex-1 sm:flex-initial">
              <Ruler className="h-3.5 w-3.5" />
              <span>Manage Units</span>
            </Button>
          )}
          {can('Products', 'Add') && (
            <Button variant="primary" size="sm" onClick={openNew} className="flex-1 sm:flex-initial">
              <Plus className="h-3.5 w-3.5" />
              <span>Add Product</span>
            </Button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative w-full min-w-0 sm:flex-1 sm:max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <Input
            placeholder="Search by product name, SKU, or HS Code..."
            className="pl-9"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
          />
        </div>
        {search.trim() && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch('');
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
          totalCount={products.length}
          itemLabel="product"
          onSelectAll={selectAll}
          onClear={clearSelection}
          onDeleteSelected={() => setBulkDeleteOpen(true)}
        />
      )}

      {/* Mobile & Tablet Cards (< lg) */}
      <div className="lg:hidden space-y-3">
        {canDelete && !loading && products.length > 0 && selectedIds.size === 0 && (
          <div className="flex items-center justify-between px-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
              <Checkbox
                checked={false}
                onCheckedChange={(checked) => {
                  if (checked) selectAll();
                }}
                ariaLabel="Select all products"
              />
              <span>Select all ({products.length})</span>
            </label>
          </div>
        )}
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-lg py-8 text-center text-xs text-slate-500">
            Loading catalog...
          </div>
        ) : products.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg py-10 text-center text-sm text-slate-500">
            No products found.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {products.map((p) => {
            const isSelected = selectedIds.has(p.id);
            return (
              <div
                key={p.id}
                className={`bg-white border rounded-lg p-4 space-y-3 transition-colors ${
                  isSelected ? 'border-blue-400 bg-blue-50/40' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {canDelete && (
                      <div className="shrink-0">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => toggleSelect(p.id, checked)}
                          ariaLabel={`Select ${p.name}`}
                        />
                      </div>
                    )}
                    <div className="h-11 w-11 rounded border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0 overflow-hidden">
                      {p.imageUrl ? (
                        <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        <Package className="h-4 w-4 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 truncate">{p.name}</div>
                      <div className="text-[11px] text-slate-500">{p.categoryName || 'General'} · {p.status}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {can('Products', 'Edit') && (
                      <Button variant="ghost" size="icon" onClick={() => openEdit(p)}>
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(p)}>
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs border-t border-slate-100 pt-2.5">
                  <div><span className="text-slate-400">SKU:</span> <span className="font-mono text-slate-800">{p.sku}</span></div>
                  <div><span className="text-slate-400">HS:</span> <span className="font-mono font-semibold text-blue-700">{p.hsCode}</span></div>
                  <div><span className="text-slate-400">Origin:</span> <span className="text-slate-700">{p.countryOfOrigin}</span></div>
                  <div>
                    <span className="text-slate-400">Units:</span>{' '}
                    <span className="font-mono font-semibold">{p.unitCode}</span>
                    {p.units && p.units.length > 1 && (
                      <span className="text-blue-700 font-mono text-[11px]">
                        {' '}+{p.units.filter((u) => u.unitCode !== p.unitCode).map((u) => u.unitCode).join(', ')}
                      </span>
                    )}
                  </div>
                  <div><span className="text-slate-400">Wt (N/G):</span> <span className="font-mono text-slate-700">{p.netWeightPerUnit ?? '—'} / {p.grossWeightPerUnit ?? '—'} kg</span></div>
                  <div className="text-right font-mono font-semibold text-slate-900">
                    {formatCurrency(p.defaultUnitPrice, p.defaultCurrency)}/{p.unitCode}
                  </div>
                </div>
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
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {canDelete && (
                  <th className="py-3 pl-4 pr-1 w-10">
                    <Checkbox
                      checked={products.length > 0 && selectedIds.size === products.length}
                      indeterminate={selectedIds.size > 0 && selectedIds.size < products.length}
                      onCheckedChange={(checked) => {
                        if (checked) selectAll();
                        else clearSelection();
                      }}
                      disabled={products.length === 0}
                      ariaLabel="Select all products"
                    />
                  </th>
                )}
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-3">SKU</th>
                <th className="py-3 px-3">HS Code</th>
                <th className="py-3 px-3">Origin</th>
                <th className="py-3 px-3">Unit / Pkg</th>
                <th className="py-3 px-3 text-right">Net / Gross (kg)</th>
                <th className="py-3 px-3 text-right">Default Price</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={canDelete ? 9 : 8} className="py-8 text-center text-xs text-slate-500">Loading catalog...</td></tr>
              ) : products.length === 0 ? (
                <tr><td colSpan={canDelete ? 9 : 8} className="py-10 text-center text-sm text-slate-500">No products found.</td></tr>
              ) : (
                products.map((p) => {
                  const isSelected = selectedIds.has(p.id);
                  return (
                    <tr
                      key={p.id}
                      className={`transition-colors ${
                        isSelected ? 'bg-blue-50/70 hover:bg-blue-50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {canDelete && (
                        <td className="py-3 pl-4 pr-1 w-10">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) => toggleSelect(p.id, checked)}
                            ariaLabel={`Select ${p.name}`}
                          />
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0 overflow-hidden">
                            {p.imageUrl ? (
                              <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                            ) : (
                              <Package className="h-4 w-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate max-w-xs">{p.name}</div>
                            <div className="text-[11px] text-slate-500">{p.categoryName || 'General'} · {p.status}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-700 whitespace-nowrap">{p.sku}</td>
                      <td className="py-3 px-3 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">{p.hsCode}</td>
                      <td className="py-3 px-3 text-xs text-slate-700">{p.countryOfOrigin}</td>
                      <td className="py-3 px-3 text-xs text-slate-700">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-mono font-semibold text-slate-900">{p.unitCode}</span>
                          {p.packagingType && <span className="text-slate-400">· {p.packagingType}</span>}
                        </div>
                        {p.units && p.units.length > 1 && (
                          <div className="text-[11px] font-mono text-blue-700 mt-0.5">
                            Also: {p.units.filter((u) => u.unitCode !== p.unitCode).map((u) => `${u.unitCode} (${formatCurrency(u.unitPrice, p.defaultCurrency)})`).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {p.netWeightPerUnit ?? '—'} / {p.grossWeightPerUnit ?? '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(p.defaultUnitPrice, p.defaultCurrency)}
                        <span className="text-[10px] font-normal text-slate-400">/{p.unitCode}</span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex gap-1">
                          {can('Products', 'Edit') && (
                            <Button variant="ghost" size="icon" onClick={() => openEdit(p)}>
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {canDelete && (
                            <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(p)}>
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
        <DialogContent title={editing ? `Edit Product — ${editing.name}` : 'Add Catalog Product'} className="max-w-3xl">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="md:col-span-2">
                <Label>Product Name *</Label>
                <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="md:col-span-2">
                <Label>Description *</Label>
                <Textarea required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>
              <div>
                <Label>SKU / Product Code *</Label>
                <Input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
              </div>
              <div>
                <Label>HS Code *</Label>
                <Input required value={form.hsCode} onChange={(e) => setForm({ ...form, hsCode: e.target.value })} />
              </div>
              <div>
                <Label>Category</Label>
                <Select value={String(form.categoryId || '')} onChange={(e) => setForm({ ...form, categoryId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Uncategorized</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
              <div>
                <Label>Default Currency</Label>
                <Select value={form.defaultCurrency} onChange={(e) => setForm({ ...form, defaultCurrency: e.target.value })}>
                  {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                </Select>
              </div>
              <div>
                <Label>Country of Origin *</Label>
                <Input required value={form.countryOfOrigin} onChange={(e) => setForm({ ...form, countryOfOrigin: e.target.value })} />
              </div>
              <div>
                <Label>Brand</Label>
                <Input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
              </div>
              <div>
                <Label>Status</Label>
                <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as any })}>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </Select>
              </div>

              {/* Multi-Unit Management Section */}
              <div className="md:col-span-2 border border-slate-200 rounded-md p-3.5 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-900">Units &amp; Pricing *</div>
                  <Button type="button" variant="outline" size="sm" onClick={handleAddUnitRow}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Unit</span>
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {form.units.map((u, idx) => (
                    <div
                      key={idx}
                      className={`bg-white border rounded-md p-3 space-y-2.5 ${
                        u.isDefault ? 'border-blue-300 ring-1 ring-blue-100' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleSetDefaultUnit(idx)}
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                            u.isDefault
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {u.isDefault && <Check className="h-3 w-3" />}
                          <span>{u.isDefault ? 'Default Unit' : 'Set as Default'}</span>
                        </button>
                        {form.units.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title="Remove unit"
                            onClick={() => handleRemoveUnitRow(idx)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                          </Button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                        <div>
                          <Label>Unit *</Label>
                          <Select
                            value={u.unitCode}
                            onChange={(e) => handleUpdateUnitRow(idx, { unitCode: e.target.value })}
                          >
                            {units.map((opt) => (
                              <option key={opt.code} value={opt.code}>
                                {opt.code} – {opt.name}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <Label>Unit Price ({form.defaultCurrency}) *</Label>
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            required
                            value={u.unitPrice}
                            onChange={(e) => handleUpdateUnitRow(idx, { unitPrice: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <Label>Net Wt (kg)</Label>
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            value={u.netWeightPerUnit}
                            onChange={(e) => handleUpdateUnitRow(idx, { netWeightPerUnit: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <Label>Gross Wt (kg)</Label>
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            value={u.grossWeightPerUnit}
                            onChange={(e) => handleUpdateUnitRow(idx, { grossWeightPerUnit: Number(e.target.value) })}
                          />
                        </div>
                        <div>
                          <Label>Packaging Type</Label>
                          <Input
                            placeholder="e.g. Box, Crate"
                            value={u.packagingType}
                            onChange={(e) => handleUpdateUnitRow(idx, { packagingType: e.target.value })}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="md:col-span-2">
                <ImageUploadField label="Product Image (Optional)" value={form.imageUrl} onUpload={uploadImage} onChangeUrl={(u) => setForm({ ...form, imageUrl: u })} />
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button type="submit" variant="primary" loading={saving}>Save Product</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Remove Product"
        message={`Remove ${deleteTarget?.name} from the active catalog? Existing documents retain their immutable snapshots.`}
        confirmLabel="Remove"
        destructive
        onConfirm={handleDelete}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title="Remove Selected Products"
        message={`Remove ${selectedIds.size} selected product${selectedIds.size === 1 ? '' : 's'} from the active catalog? Existing documents retain their immutable snapshots.`}
        confirmLabel={`Remove ${selectedIds.size} Product${selectedIds.size === 1 ? '' : 's'}`}
        destructive
        onConfirm={handleBulkDelete}
      />

      <UnitManagementModal
        open={unitModalOpen}
        onOpenChange={setUnitModalOpen}
        units={allUnits}
        onUpdated={load}
      />
    </div>
  );
}
