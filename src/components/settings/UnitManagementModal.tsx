import { Edit3, Plus, Ruler, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import type { UnitOfMeasure } from '../../types/domain';
import { Button, ConfirmDialog, Dialog, DialogContent, Input, Label, Switch } from '../ui/primitives';

interface UnitManagementModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  units: UnitOfMeasure[];
  onUpdated: () => Promise<void> | void;
}

const EMPTY_UNIT_FORM = {
  code: '',
  name: '',
  description: '',
  isActive: true,
};

export function UnitManagementModal({ open, onOpenChange, units, onUpdated }: UnitManagementModalProps) {
  const [editing, setEditing] = useState<UnitOfMeasure | null>(null);
  const [form, setForm] = useState(EMPTY_UNIT_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<UnitOfMeasure | null>(null);

  const resetForm = () => {
    setEditing(null);
    setForm(EMPTY_UNIT_FORM);
  };

  const startEdit = (u: UnitOfMeasure) => {
    setEditing(u);
    setForm({
      code: u.code,
      name: u.name,
      description: u.description || '',
      isActive: u.isActive,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/api/lookups/units/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        toast.success(`Updated unit ${form.code.toUpperCase()}`);
      } else {
        await apiRequest('/api/lookups/units', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        toast.success(`Added unit ${form.code.toUpperCase()}`);
      }
      resetForm();
      await onUpdated();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/lookups/units/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`Deleted unit ${deleteTarget.code}`);
      if (editing?.id === deleteTarget.id) resetForm();
      await onUpdated();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!o) resetForm();
          onOpenChange(o);
        }}
      >
        <DialogContent
          title="Units of Measurement Management"
          description="Add, edit, activate/deactivate, or delete units used across products and export documents."
          className="max-w-2xl"
        >
          <div className="space-y-4">
            <form onSubmit={handleSubmit} className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Ruler className="h-3.5 w-3.5 text-blue-700" />
                  <span>{editing ? `Edit Unit — ${editing.code}` : 'Add New Unit'}</span>
                </div>
                {editing && (
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={resetForm}>
                    Cancel Edit
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-3">
                  <Label>Code *</Label>
                  <Input
                    required
                    maxLength={20}
                    placeholder="e.g. CTN"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="sm:col-span-4">
                  <Label>Name *</Label>
                  <Input
                    required
                    maxLength={80}
                    placeholder="e.g. Cartons"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-5">
                  <Label>Description</Label>
                  <Input
                    maxLength={160}
                    placeholder="Optional packaging note"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                  <Switch checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} />
                  <span>Active for selection</span>
                </label>
                <Button type="submit" variant="primary" size="sm" loading={saving}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>{editing ? 'Update Unit' : 'Add Unit'}</span>
                </Button>
              </div>
            </form>

            <div className="border border-slate-200 rounded-md overflow-hidden">
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {units.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">No units configured.</div>
                ) : (
                  units.map((u) => (
                    <div
                      key={u.id}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs ${
                        editing?.id === u.id ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-slate-900">{u.code}</span>
                          <span className="font-medium text-slate-800">{u.name}</span>
                          {!u.isActive && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                              Inactive
                            </span>
                          )}
                        </div>
                        {u.description && (
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">{u.description}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title={`Edit ${u.code}`}
                          onClick={() => startEdit(u)}
                        >
                          <Edit3 className="h-3.5 w-3.5 text-slate-600" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title={`Delete ${u.code}`}
                          onClick={() => setDeleteTarget(u)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Unit of Measurement"
        message={`Delete unit "${deleteTarget?.code} (${deleteTarget?.name})"? Units referenced by active products cannot be deleted unless removed from those products first.`}
        confirmLabel="Delete Unit"
        destructive
        onConfirm={handleDelete}
      />
    </>
  );
}
