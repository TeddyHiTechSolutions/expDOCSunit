import { ChevronLeft, ChevronRight, Download, Edit3, Plus, RefreshCw, Save, Search, ShieldCheck, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiDownloadBlob, apiRequest, triggerBlobDownload } from '../../lib/api';
import { useAuthStore } from '../../store/useAuthStore';
import type {
  ActivityLogEntry,
  ActivityLogsResponse,
  CountryItem,
  CurrencyItem,
  DocumentSequence,
  PermissionItem,
  RoleSummary,
  SystemSettings,
  UnitOfMeasure,
} from '../../types/domain';
import { Button, Checkbox, ConfirmDialog, Dialog, DialogContent, Input, Label, Select, Switch, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '../ui/primitives';
import { BulkSelectionBar } from '../ui/BulkSelectionBar';
import { UnitManagementModal } from './UnitManagementModal';

type SettingsTabKey = 'general' | 'lookups' | 'rbac' | 'activity';

export function SettingsView({
  activeTab,
  onTabChange,
}: {
  activeTab?: SettingsTabKey;
  onTabChange?: (tab: SettingsTabKey) => void;
}) {
  const can = useAuthStore((s) => s.can);
  const currentUser = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const setSession = useAuthStore((s) => s.setSession);
  const [internalTab, setInternalTab] = useState<SettingsTabKey>(activeTab || 'general');
  const currentTab = activeTab ?? internalTab;
  const handleTabChange = (v: string) => {
    const next = v as SettingsTabKey;
    setInternalTab(next);
    onTabChange?.(next);
  };

  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [sequences, setSequences] = useState<DocumentSequence[]>([]);
  const [units, setUnits] = useState<UnitOfMeasure[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([]);
  const [countries, setCountries] = useState<CountryItem[]>([]);

  const [rbacUsers, setRbacUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [rolePerms, setRolePerms] = useState<Array<{ roleId: number; permissionId: number }>>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<number>(1);
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
  const [activityTotal, setActivityTotal] = useState(0);
  const [activityModules, setActivityModules] = useState<string[]>([]);
  const [activityEntityTypes, setActivityEntityTypes] = useState<string[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activitySearch, setActivitySearch] = useState('');
  const [activityModule, setActivityModule] = useState('ALL');
  const [activityEntityType, setActivityEntityType] = useState('ALL');
  const [activityDateFrom, setActivityDateFrom] = useState('');
  const [activityDateTo, setActivityDateTo] = useState('');
  const [activityPage, setActivityPage] = useState(0);
  const ACTIVITY_PAGE_SIZE = 25;

  const [userModal, setUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [editUserForm, setEditUserForm] = useState({
    fullName: '',
    email: '',
    password: '',
    roleId: 4,
    status: 'Active' as 'Active' | 'Inactive',
  });
  const [savingUser, setSavingUser] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState<any | null>(null);
  const [selectedUserIds, setSelectedUserIds] = useState<Set<number>>(new Set());
  const [bulkDeleteUsersOpen, setBulkDeleteUsersOpen] = useState(false);

  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<UnitOfMeasure | null>(null);
  const [editUnitForm, setEditUnitForm] = useState({ code: '', name: '', description: '', isActive: true });
  const [deleteUnitTarget, setDeleteUnitTarget] = useState<UnitOfMeasure | null>(null);
  const [newUser, setNewUser] = useState({ email: '', fullName: '', password: '', roleId: 4, status: 'Active' });
  const [newUnit, setNewUnit] = useState({ code: '', name: '' });
  const [newCurr, setNewCurr] = useState({ code: '', name: '', symbol: '' });
  const [newCountry, setNewCountry] = useState({ iso2: '', iso3: '', name: '' });

  const loadActivityLogs = useCallback(
    async (pageOverride?: number) => {
      if (!can('AuditLogs', 'View')) return;
      setActivityLoading(true);
      try {
        const page = pageOverride !== undefined ? pageOverride : activityPage;
        const qs = new URLSearchParams();
        if (activitySearch.trim()) qs.set('search', activitySearch.trim());
        if (activityModule !== 'ALL') qs.set('module', activityModule);
        if (activityEntityType !== 'ALL') qs.set('entityType', activityEntityType);
        if (activityDateFrom) qs.set('dateFrom', activityDateFrom);
        if (activityDateTo) qs.set('dateTo', activityDateTo);
        qs.set('limit', String(ACTIVITY_PAGE_SIZE));
        qs.set('offset', String(page * ACTIVITY_PAGE_SIZE));

        const res = await apiRequest<ActivityLogsResponse>(`/api/activity-logs?${qs.toString()}`);
        setActivityLogs(res.items);
        setActivityTotal(res.total);
        setActivityModules(res.modules);
        setActivityEntityTypes(res.entityTypes);
      } catch (err: any) {
        toast.error(err.message);
      } finally {
        setActivityLoading(false);
      }
    },
    [activitySearch, activityModule, activityEntityType, activityDateFrom, activityDateTo, activityPage]
  );

  const loadAll = async () => {
    try {
      const [setRes, lk] = await Promise.all([
        apiRequest<{ settings: SystemSettings; sequences: DocumentSequence[] }>('/api/settings'),
        apiRequest<{ units: UnitOfMeasure[]; currencies: CurrencyItem[]; countries: CountryItem[] }>('/api/lookups'),
      ]);
      setSettings(setRes.settings);
      setSequences(setRes.sequences);
      setUnits(lk.units);
      setCurrencies(lk.currencies);
      setCountries(lk.countries);

      if (can('Users', 'View')) {
        const rbac = await apiRequest<any>('/api/rbac');
        setRbacUsers(rbac.users);
        const deletableIds = new Set(
          rbac.users.filter((u: any) => u.id !== currentUser?.id).map((u: any) => Number(u.id))
        );
        setSelectedUserIds((prev) => {
          if (prev.size === 0) return prev;
          const next = new Set<number>();
          prev.forEach((id) => {
            if (deletableIds.has(id)) next.add(id);
          });
          return next;
        });
        setRoles(rbac.roles);
        setPermissions(rbac.permissions);
        setRolePerms(rbac.rolePermissions);
        if (rbac.roles[0]) setSelectedRoleId(rbac.roles[0].id);
      }
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    loadActivityLogs();
  }, [loadActivityLogs]);

  const saveSettings = async () => {
    if (!settings) return;
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings, sequences }),
      });
      toast.success('System settings and document numbering saved');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const toggleRolePerm = (permId: number) => {
    const exists = rolePerms.some((rp) => rp.roleId === selectedRoleId && rp.permissionId === permId);
    if (exists) {
      setRolePerms(rolePerms.filter((rp) => !(rp.roleId === selectedRoleId && rp.permissionId === permId)));
    } else {
      setRolePerms([...rolePerms, { roleId: selectedRoleId, permissionId: permId }]);
    }
  };

  const saveRolePermissions = async () => {
    const ids = rolePerms.filter((rp) => rp.roleId === selectedRoleId).map((rp) => rp.permissionId);
    try {
      await apiRequest(`/api/roles/${selectedRoleId}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissionIds: ids }),
      });
      toast.success('Updated role permissions');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/users', { method: 'POST', body: JSON.stringify(newUser) });
      toast.success(`User ${newUser.email} created`);
      setUserModal(false);
      setNewUser({ email: '', fullName: '', password: '', roleId: roles[0]?.id || 4, status: 'Active' });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const openEditUser = (u: any) => {
    setEditingUser(u);
    setEditUserForm({
      fullName: u.fullName || '',
      email: u.email || '',
      password: '',
      roleId: Number(u.roleId || roles[0]?.id || 4),
      status: u.status === 'Inactive' ? 'Inactive' : 'Active',
    });
  };

  const saveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUser(true);
    try {
      const payload: Record<string, any> = {
        fullName: editUserForm.fullName.trim(),
        email: editUserForm.email.trim(),
        roleId: Number(editUserForm.roleId),
        status: editUserForm.status,
      };
      if (editUserForm.password.trim()) {
        payload.password = editUserForm.password.trim();
      }
      await apiRequest(`/api/users/${editingUser.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      toast.success(`Updated user account ${payload.fullName}`);
      const editedSelf = editingUser.id === currentUser?.id;
      setEditingUser(null);
      await loadAll();
      if (editedSelf && accessToken) {
        try {
          const me = await apiRequest<{ user: any }>('/api/auth/me');
          if (me.user) setSession({ accessToken, user: me.user });
        } catch {
          // ignore
        }
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to update user account');
    } finally {
      setSavingUser(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteUserTarget) return;
    try {
      await apiRequest(`/api/users/${deleteUserTarget.id}`, { method: 'DELETE' });
      toast.success(`Deleted user account ${deleteUserTarget.fullName}`);
      setSelectedUserIds((prev) => {
        if (!prev.has(deleteUserTarget.id)) return prev;
        const next = new Set(prev);
        next.delete(deleteUserTarget.id);
        return next;
      });
      await loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete user account');
    }
  };

  const deletableUsers = rbacUsers.filter((u) => u.id !== currentUser?.id);
  const canEditUsers = can('Users', 'Edit');
  const canDeleteUsers = can('Users', 'Delete');

  const toggleSelectUser = (id: number, checked: boolean) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const selectAllUsers = () => {
    setSelectedUserIds(new Set(deletableUsers.map((u) => Number(u.id))));
  };

  const clearUserSelection = () => {
    setSelectedUserIds(new Set());
  };

  const handleBulkDeleteUsers = async () => {
    const ids = deletableUsers.filter((u) => selectedUserIds.has(u.id)).map((u) => u.id);
    if (ids.length === 0) return;
    try {
      const res = await apiRequest<{
        deletedCount: number;
        skipped?: Array<{ id: number; name: string; reason: string }>;
      }>('/api/users/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });

      if (res.deletedCount > 0) {
        toast.success(`Deleted ${res.deletedCount} user account${res.deletedCount === 1 ? '' : 's'}`);
      }
      if (res.skipped && res.skipped.length > 0) {
        const preview = res.skipped
          .slice(0, 2)
          .map((s) => `${s.name}: ${s.reason}`)
          .join('; ');
        const extra = res.skipped.length > 2 ? ` (+${res.skipped.length - 2} more)` : '';
        toast.warning(`Skipped ${res.skipped.length} user(s) — ${preview}${extra}`);
      }
      setSelectedUserIds(new Set());
      await loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete selected user accounts');
    }
  };

  const handleBackup = async () => {
    try {
      const blob = await apiDownloadBlob('/api/backup/export');
      triggerBlobDownload(blob, `exportdocs_backup_${new Date().toISOString().slice(0, 10)}.json`);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const groupedPerms = permissions.reduce<Record<string, PermissionItem[]>>((acc, p) => {
    acc[p.module] = acc[p.module] || [];
    acc[p.module].push(p);
    return acc;
  }, {});

  return (
    <div className="p-3 sm:p-6 max-w-[1440px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900">Settings</h1>
        {can('Settings', 'Manage') && (
          <Button variant="outline" size="sm" onClick={handleBackup}>
            <Download className="h-3.5 w-3.5" />
            <span>Export DB Backup</span>
          </Button>
        )}
      </div>

      <Tabs value={currentTab} onValueChange={handleTabChange} className="space-y-4">
        <TabsList>
          <TabsTrigger value="general">Workflow & Numbering</TabsTrigger>
          <TabsTrigger value="lookups">Units, Currencies & Countries</TabsTrigger>
          {can('Users', 'View') && <TabsTrigger value="rbac">Users & RBAC Matrix</TabsTrigger>}
          {can('AuditLogs', 'View') && <TabsTrigger value="activity">Activity Logs</TabsTrigger>}
        </TabsList>

        {/* TAB 1: WORKFLOW & GLOBAL NUMBERING */}
        <TabsContent value="general" className="space-y-4">
          {settings && (
            <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-slate-200 rounded-md p-4 bg-slate-50/70">
                <div className="text-sm font-semibold text-slate-900">Require Document Approval Before Issuance</div>
                <div className="shrink-0">
                  <Switch
                    checked={settings.requireApproval}
                    onCheckedChange={(v) => setSettings({ ...settings, requireApproval: v })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label>Default Date Format</Label>
                  <Select value={settings.defaultDateFormat} onChange={(e) => setSettings({ ...settings, defaultDateFormat: e.target.value })}>
                    <option value="YYYY-MM-DD">YYYY-MM-DD (ISO 8601)</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  </Select>
                </div>
                <div>
                  <Label>Default Currency</Label>
                  <Select value={settings.defaultCurrency} onChange={(e) => setSettings({ ...settings, defaultCurrency: e.target.value })}>
                    {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </Select>
                </div>
                <div>
                  <Label>Default Tax Rate (%)</Label>
                  <Input type="number" min={0} step="any" value={settings.defaultTaxRate} onChange={(e) => setSettings({ ...settings, defaultTaxRate: Number(e.target.value) })} />
                </div>
                <div>
                  <Label>Default Country of Origin</Label>
                  <Input
                    value={settings.defaultCountryOfOrigin ?? 'Djubuti'}
                    onChange={(e) => setSettings({ ...settings, defaultCountryOfOrigin: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Default Country of Destination</Label>
                  <Input
                    value={settings.defaultCountryOfDestination ?? 'Ethiopia'}
                    onChange={(e) => setSettings({ ...settings, defaultCountryOfDestination: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Default Place of Delivery</Label>
                  <Input
                    value={settings.defaultPlaceOfDelivery ?? 'Mojo'}
                    onChange={(e) => setSettings({ ...settings, defaultPlaceOfDelivery: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <Label>Compliance Notice / Template Disclaimer</Label>
                <Textarea value={settings.complianceDisclaimer} onChange={(e) => setSettings({ ...settings, complianceDisclaimer: e.target.value })} />
              </div>

              <div className="border-t border-slate-100 pt-4">
                <h3 className="text-sm font-semibold text-slate-900 mb-3">Global Unified Document Numbering Sequences</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {sequences.map((seq, i) => (
                    <div key={seq.docType} className="border border-slate-200 rounded-md p-3 space-y-2.5">
                      <div className="text-xs font-mono font-bold text-slate-900">{seq.docType} Sequence</div>
                      <div>
                        <Label>Prefix</Label>
                        <Input
                          value={seq.prefix}
                          onChange={(e) => {
                            const next = [...sequences];
                            next[i] = { ...next[i], prefix: e.target.value };
                            setSequences(next);
                          }}
                        />
                      </div>
                      <div>
                        <Label>Format Mask</Label>
                        <Input
                          value={seq.formatMask}
                          onChange={(e) => {
                            const next = [...sequences];
                            next[i] = { ...next[i], formatMask: e.target.value };
                            setSequences(next);
                          }}
                        />
                      </div>
                      <div>
                        <Label>Current Counter</Label>
                        <Input
                          type="number"
                          value={seq.currentSeq}
                          onChange={(e) => {
                            const next = [...sequences];
                            next[i] = { ...next[i], currentSeq: Number(e.target.value) };
                            setSequences(next);
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {can('Settings', 'Edit') && (
                <div className="flex justify-end pt-3 border-t border-slate-100">
                  <Button variant="primary" onClick={saveSettings}>
                    <Save className="h-3.5 w-3.5" />
                    <span>Save System Settings</span>
                  </Button>
                </div>
              )}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: LOOKUPS */}
        <TabsContent value="lookups" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Units of Measurement</h3>
              {can('Settings', 'Edit') && (
                <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" onClick={() => setUnitModalOpen(true)}>
                  Manage All
                </Button>
              )}
            </div>
            <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs">
              {units.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">{u.code}</span>
                    <span className={`truncate ${u.isActive ? 'text-slate-600' : 'text-slate-400 line-through'}`}>
                      {u.name}
                    </span>
                    {!u.isActive && (
                      <span className="text-[10px] text-slate-400">(Inactive)</span>
                    )}
                  </div>
                  {can('Settings', 'Edit') && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        title={`Edit ${u.code}`}
                        onClick={() => {
                          setEditingUnit(u);
                          setEditUnitForm({
                            code: u.code,
                            name: u.name,
                            description: u.description || '',
                            isActive: u.isActive,
                          });
                        }}
                      >
                        <Edit3 className="h-3 w-3 text-slate-600" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        title={`Delete ${u.code}`}
                        onClick={() => setDeleteUnitTarget(u)}
                      >
                        <Trash2 className="h-3 w-3 text-rose-500" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {can('Settings', 'Edit') && (
              <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-2">
                <Input placeholder="Code" className="w-20" value={newUnit.code} onChange={(e) => setNewUnit({ ...newUnit, code: e.target.value.toUpperCase() })} />
                <Input placeholder="Unit Name" className="flex-1 min-w-[120px]" value={newUnit.name} onChange={(e) => setNewUnit({ ...newUnit, name: e.target.value })} />
                <Button
                  size="sm"
                  onClick={async () => {
                    try {
                      await apiRequest('/api/lookups/units', { method: 'POST', body: JSON.stringify(newUnit) });
                      toast.success(`Added unit ${newUnit.code.toUpperCase()}`);
                      setNewUnit({ code: '', name: '' });
                      loadAll();
                    } catch (err: any) { toast.error(err.message); }
                  }}
                >
                  Add
                </Button>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Currencies</h3>
            <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs">
              {currencies.map((c) => (
                <div key={c.id} className="flex justify-between border-b border-slate-100 pb-1">
                  <span className="font-mono font-semibold">{c.code} ({c.symbol})</span>
                  <span className="text-slate-600">{c.name}</span>
                </div>
              ))}
            </div>
            {can('Settings', 'Edit') && (
              <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-2">
                <Input placeholder="Code" className="w-16" value={newCurr.code} onChange={(e) => setNewCurr({ ...newCurr, code: e.target.value })} />
                <Input placeholder="Sym" className="w-14" value={newCurr.symbol} onChange={(e) => setNewCurr({ ...newCurr, symbol: e.target.value })} />
                <Input placeholder="Name" className="flex-1 min-w-[100px]" value={newCurr.name} onChange={(e) => setNewCurr({ ...newCurr, name: e.target.value })} />
                <Button
                  size="sm"
                  onClick={async () => {
                    try {
                      await apiRequest('/api/lookups/currencies', { method: 'POST', body: JSON.stringify(newCurr) });
                      setNewCurr({ code: '', name: '', symbol: '' });
                      loadAll();
                    } catch (err: any) { toast.error(err.message); }
                  }}
                >
                  Add
                </Button>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Countries</h3>
            <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs">
              {countries.map((c) => (
                <div key={c.id} className="flex justify-between border-b border-slate-100 pb-1">
                  <span className="font-mono font-semibold">{c.iso2} / {c.iso3}</span>
                  <span className="text-slate-600">{c.name}</span>
                </div>
              ))}
            </div>
            {can('Settings', 'Edit') && (
              <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-2">
                <Input placeholder="US" className="w-14" value={newCountry.iso2} onChange={(e) => setNewCountry({ ...newCountry, iso2: e.target.value })} />
                <Input placeholder="USA" className="w-16" value={newCountry.iso3} onChange={(e) => setNewCountry({ ...newCountry, iso3: e.target.value })} />
                <Input placeholder="Country" className="flex-1 min-w-[110px]" value={newCountry.name} onChange={(e) => setNewCountry({ ...newCountry, name: e.target.value })} />
                <Button
                  size="sm"
                  onClick={async () => {
                    try {
                      await apiRequest('/api/lookups/countries', { method: 'POST', body: JSON.stringify(newCountry) });
                      setNewCountry({ iso2: '', iso3: '', name: '' });
                      loadAll();
                    } catch (err: any) { toast.error(err.message); }
                  }}
                >
                  Add
                </Button>
              </div>
            )}
          </div>
        </TabsContent>

        {/* TAB 3: USERS & RBAC */}
        {can('Users', 'View') && (
          <TabsContent value="rbac" className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">User Accounts & Role Assignments</h3>
                {can('Users', 'Add') && (
                  <Button variant="primary" size="sm" onClick={() => setUserModal(true)}>
                    <Plus className="h-3.5 w-3.5" /> Add User
                  </Button>
                )}
              </div>
              {canDeleteUsers && (
                <BulkSelectionBar
                  selectedCount={selectedUserIds.size}
                  totalCount={deletableUsers.length}
                  itemLabel="user"
                  onSelectAll={selectAllUsers}
                  onClear={clearUserSelection}
                  onDeleteSelected={() => setBulkDeleteUsersOpen(true)}
                />
              )}

              {/* Mobile Cards for User Accounts */}
              <div className="md:hidden space-y-2.5">
                {rbacUsers.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  const isSelected = selectedUserIds.has(u.id);
                  return (
                    <div
                      key={u.id}
                      className={`border rounded-md p-3 space-y-2.5 transition-colors ${
                        isSelected ? 'border-blue-300 bg-blue-50/60' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {canDeleteUsers && (
                            <div className="pt-0.5 shrink-0">
                              <Checkbox
                                checked={isSelected}
                                disabled={isSelf}
                                onCheckedChange={(checked) => toggleSelectUser(u.id, checked)}
                                ariaLabel={
                                  isSelf ? 'Cannot select your own active account' : `Select ${u.fullName}`
                                }
                              />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-slate-900 truncate">
                              {u.fullName}
                              {isSelf && (
                                <span className="ml-1.5 text-[11px] font-normal text-blue-700">(You)</span>
                              )}
                            </div>
                            <div className="text-xs font-mono text-slate-600 break-all">{u.email}</div>
                          </div>
                        </div>
                        <span
                          className={`text-xs font-medium shrink-0 ${
                            u.status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {u.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="flex-1 min-w-[160px]">
                          <Select
                            className="h-8 w-full text-xs"
                            disabled={!canEditUsers}
                            value={String(u.roleId || '')}
                            onChange={async (e) => {
                              try {
                                await apiRequest(`/api/users/${u.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({
                                    fullName: u.fullName,
                                    email: u.email,
                                    status: u.status,
                                    roleId: Number(e.target.value),
                                  }),
                                });
                                toast.success(`Updated role for ${u.fullName}`);
                                loadAll();
                              } catch (err: any) {
                                toast.error(err.message || 'Failed to update role');
                              }
                            }}
                          >
                            {roles.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </Select>
                        </div>
                        {(canEditUsers || canDeleteUsers) && (
                          <div className="flex items-center gap-1 shrink-0">
                            {canEditUsers && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                title={`Edit ${u.fullName}`}
                                aria-label={`Edit ${u.fullName}`}
                                onClick={() => openEditUser(u)}
                              >
                                <Edit3 className="h-3.5 w-3.5 text-slate-600" />
                              </Button>
                            )}
                            {canDeleteUsers && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={isSelf}
                                title={
                                  isSelf
                                    ? 'You cannot delete your own active account'
                                    : `Delete ${u.fullName}`
                                }
                                aria-label={`Delete ${u.fullName}`}
                                onClick={() => setDeleteUserTarget(u)}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs min-w-[640px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                      {canDeleteUsers && (
                        <th className="py-2.5 pl-3 pr-1 w-9">
                          <Checkbox
                            checked={deletableUsers.length > 0 && selectedUserIds.size === deletableUsers.length}
                            indeterminate={selectedUserIds.size > 0 && selectedUserIds.size < deletableUsers.length}
                            onCheckedChange={(checked) => {
                              if (checked) selectAllUsers();
                              else clearUserSelection();
                            }}
                            disabled={deletableUsers.length === 0}
                            ariaLabel="Select all deletable user accounts"
                          />
                        </th>
                      )}
                      <th className="py-2.5 px-3">Name</th>
                      <th className="py-2.5 px-3">Email</th>
                      <th className="py-2.5 px-3">Assigned Role</th>
                      <th className="py-2.5 px-3">Status</th>
                      {(canEditUsers || canDeleteUsers) && <th className="py-2.5 px-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rbacUsers.map((u) => {
                      const isSelf = u.id === currentUser?.id;
                      const isSelected = selectedUserIds.has(u.id);
                      return (
                        <tr
                          key={u.id}
                          className={`transition-colors ${
                            isSelected ? 'bg-blue-50/70 hover:bg-blue-50' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          {canDeleteUsers && (
                            <td className="py-2.5 pl-3 pr-1 w-9">
                              <Checkbox
                                checked={isSelected}
                                disabled={isSelf}
                                onCheckedChange={(checked) => toggleSelectUser(u.id, checked)}
                                ariaLabel={
                                  isSelf ? 'Cannot select your own active account' : `Select ${u.fullName}`
                                }
                              />
                            </td>
                          )}
                          <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                            <span>{u.fullName}</span>
                            {isSelf && (
                              <span className="ml-1.5 text-[11px] font-normal text-blue-700">(You)</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600">{u.email}</td>
                          <td className="py-2.5 px-3">
                            <Select
                              className="h-8 w-40 sm:w-48 text-xs"
                              disabled={!canEditUsers}
                              value={String(u.roleId || '')}
                              onChange={async (e) => {
                                try {
                                  await apiRequest(`/api/users/${u.id}`, {
                                    method: 'PUT',
                                    body: JSON.stringify({
                                      fullName: u.fullName,
                                      email: u.email,
                                      status: u.status,
                                      roleId: Number(e.target.value),
                                    }),
                                  });
                                  toast.success(`Updated role for ${u.fullName}`);
                                  loadAll();
                                } catch (err: any) {
                                  toast.error(err.message || 'Failed to update role');
                                }
                              }}
                            >
                              {roles.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                            </Select>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`font-medium ${
                                u.status === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {u.status}
                            </span>
                          </td>
                          {(canEditUsers || canDeleteUsers) && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                {canEditUsers && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    title={`Edit ${u.fullName}`}
                                    aria-label={`Edit ${u.fullName}`}
                                    onClick={() => openEditUser(u)}
                                  >
                                    <Edit3 className="h-3.5 w-3.5 text-slate-600" />
                                  </Button>
                                )}
                                {canDeleteUsers && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    disabled={isSelf}
                                    title={
                                      isSelf
                                        ? 'You cannot delete your own active account'
                                        : `Delete ${u.fullName}`
                                    }
                                    aria-label={`Delete ${u.fullName}`}
                                    onClick={() => setDeleteUserTarget(u)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                                  </Button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Granular Permission Matrix */}
            <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-blue-700" />
                  <h3 className="text-sm font-semibold text-slate-900">Granular Role Permission Matrix</h3>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <Select className="w-full sm:w-56" value={String(selectedRoleId)} onChange={(e) => setSelectedRoleId(Number(e.target.value))}>
                    {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </Select>
                  {can('Settings', 'Manage') && (
                    <Button variant="primary" size="sm" onClick={saveRolePermissions}>
                      <Save className="h-3.5 w-3.5" /> Save Matrix
                    </Button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {Object.entries(groupedPerms).map(([mod, perms]) => (
                  <div key={mod} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                    <div className="sm:w-36 font-semibold text-xs text-slate-900 shrink-0">{mod}</div>
                    <div className="flex-1 flex flex-wrap gap-3 sm:gap-4">
                      {perms.map((p) => {
                        const checked = rolePerms.some((rp) => rp.roleId === selectedRoleId && rp.permissionId === p.id);
                        return (
                          <label key={p.id} className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                            <Checkbox checked={checked} onCheckedChange={() => toggleRolePerm(p.id)} />
                            <span>{p.action}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </TabsContent>
        )}

        {/* TAB 4: ACTIVITY LOGS */}
        {can('AuditLogs', 'View') && (
          <TabsContent value="activity" className="space-y-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">User Activity Logs</h3>
                  <p className="text-xs text-slate-500">
                    Real-time log of document creations, edits, status changes, deletions, master data updates, and sign-ins.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => loadActivityLogs()}
                  disabled={activityLoading}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${activityLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
                <div className="relative lg:col-span-2">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    placeholder="Search user, document #, action, details..."
                    className="pl-8 h-8 text-xs"
                    value={activitySearch}
                    onChange={(e) => {
                      setActivitySearch(e.target.value);
                      setActivityPage(0);
                    }}
                  />
                </div>
                <Select
                  className="h-8 text-xs"
                  value={activityModule}
                  onChange={(e) => {
                    setActivityModule(e.target.value);
                    setActivityPage(0);
                  }}
                >
                  <option value="ALL">All Modules</option>
                  {activityModules.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </Select>
                <Select
                  className="h-8 text-xs"
                  value={activityEntityType}
                  onChange={(e) => {
                    setActivityEntityType(e.target.value);
                    setActivityPage(0);
                  }}
                >
                  <option value="ALL">All Entity Types</option>
                  {activityEntityTypes.map((et) => (
                    <option key={et} value={et}>{et}</option>
                  ))}
                </Select>
                <Input
                  type="date"
                  aria-label="Activity from date"
                  className="h-8 text-xs"
                  value={activityDateFrom}
                  onChange={(e) => {
                    setActivityDateFrom(e.target.value);
                    setActivityPage(0);
                  }}
                />
                <div className="flex items-center gap-1.5">
                  <Input
                    type="date"
                    aria-label="Activity to date"
                    className="h-8 text-xs flex-1"
                    value={activityDateTo}
                    onChange={(e) => {
                      setActivityDateTo(e.target.value);
                      setActivityPage(0);
                    }}
                  />
                  {(activitySearch || activityModule !== 'ALL' || activityEntityType !== 'ALL' || activityDateFrom || activityDateTo) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-xs"
                      onClick={() => {
                        setActivitySearch('');
                        setActivityModule('ALL');
                        setActivityEntityType('ALL');
                        setActivityDateFrom('');
                        setActivityDateTo('');
                        setActivityPage(0);
                      }}
                    >
                      Reset
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              {/* Mobile Cards for Activity Logs */}
              <div className="md:hidden divide-y divide-slate-100">
                {activityLogs.length === 0 ? (
                  <div className="py-8 px-4 text-center text-xs text-slate-500">
                    {activityLoading ? 'Loading activity logs...' : 'No matching activity records found.'}
                  </div>
                ) : (
                  activityLogs.map((log) => (
                    <div key={log.id} className="p-3.5 space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-blue-700">{log.action}</span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {String(log.createdAt).replace('T', ' ').slice(0, 19)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                        <span className="font-medium text-slate-900">
                          {log.userName || 'System'}
                          {log.userEmail && (
                            <span className="ml-1 font-mono font-normal text-slate-400 break-all">({log.userEmail})</span>
                          )}
                        </span>
                        <span className="font-mono text-slate-600">{log.module}</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-700 break-words">
                        {log.entityType}
                        {log.entityLabel ? `: ${log.entityLabel}` : ` #${log.entityId}`}
                      </div>
                      {log.description && (
                        <p className="text-slate-600 leading-relaxed break-words">{log.description}</p>
                      )}
                      {log.ipAddress && (
                        <div className="text-[11px] font-mono text-slate-400">IP: {log.ipAddress}</div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs min-w-[780px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-3">User</th>
                      <th className="py-2.5 px-3">Module</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3">Target</th>
                      <th className="py-2.5 px-4">Description</th>
                      <th className="py-2.5 px-3">IP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activityLogs.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-500">
                          {activityLoading ? 'Loading activity logs...' : 'No matching activity records found.'}
                        </td>
                      </tr>
                    ) : (
                      activityLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50">
                          <td className="py-2 px-4 font-mono text-slate-500 whitespace-nowrap">
                            {String(log.createdAt).replace('T', ' ').slice(0, 19)}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <div className="font-medium text-slate-800">{log.userName || 'System'}</div>
                            {log.userEmail && (
                              <div className="text-[10px] font-mono text-slate-400">{log.userEmail}</div>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">{log.module}</td>
                          <td className="py-2 px-3 font-mono font-semibold text-blue-700 whitespace-nowrap">{log.action}</td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span className="font-mono text-slate-700">
                              {log.entityType}
                              {log.entityLabel ? `: ${log.entityLabel}` : ` #${log.entityId}`}
                            </span>
                          </td>
                          <td className="py-2 px-4 text-slate-700">{log.description}</td>
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                            {log.ipAddress || '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600">
                <div>
                  {activityTotal === 0
                    ? '0 entries'
                    : `Showing ${activityPage * ACTIVITY_PAGE_SIZE + 1}–${Math.min(
                        (activityPage + 1) * ACTIVITY_PAGE_SIZE,
                        activityTotal
                      )} of ${activityTotal} entries`}
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2"
                    disabled={activityPage === 0 || activityLoading}
                    onClick={() => setActivityPage((p) => Math.max(0, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>Prev</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2"
                    disabled={(activityPage + 1) * ACTIVITY_PAGE_SIZE >= activityTotal || activityLoading}
                    onClick={() => setActivityPage((p) => p + 1)}
                  >
                    <span>Next</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={userModal} onOpenChange={setUserModal}>
        <DialogContent title="Create User Account" className="max-w-md">
          <form onSubmit={createUser} className="space-y-3">
            <div><Label>Full Name</Label><Input required value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} /></div>
            <div><Label>Email Address</Label><Input type="email" required value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} /></div>
            <div><Label>Password (min 6 chars)</Label><Input type="password" required minLength={6} value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} /></div>
            <div>
              <Label>Role</Label>
              <Select value={String(newUser.roleId)} onChange={(e) => setNewUser({ ...newUser, roleId: Number(e.target.value) })}>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setUserModal(false)}>Cancel</Button>
              <Button type="submit" variant="primary">Create User</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit User Account Modal */}
      <Dialog open={Boolean(editingUser)} onOpenChange={(o) => !o && setEditingUser(null)}>
        <DialogContent title={`Edit User — ${editingUser?.fullName || ''}`} className="max-w-md">
          <form onSubmit={saveEditUser} className="space-y-3">
            <div>
              <Label>Full Name *</Label>
              <Input
                required
                minLength={2}
                value={editUserForm.fullName}
                onChange={(e) => setEditUserForm({ ...editUserForm, fullName: e.target.value })}
              />
            </div>
            <div>
              <Label>Email Address *</Label>
              <Input
                type="email"
                required
                value={editUserForm.email}
                onChange={(e) => setEditUserForm({ ...editUserForm, email: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label>Role *</Label>
                <Select
                  value={String(editUserForm.roleId)}
                  onChange={(e) => setEditUserForm({ ...editUserForm, roleId: Number(e.target.value) })}
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Account Status *</Label>
                <Select
                  value={editUserForm.status}
                  onChange={(e) =>
                    setEditUserForm({
                      ...editUserForm,
                      status: e.target.value as 'Active' | 'Inactive',
                    })
                  }
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </Select>
              </div>
            </div>
            <div>
              <Label>Reset Password (optional)</Label>
              <Input
                type="password"
                minLength={6}
                placeholder="Leave blank to keep current password"
                value={editUserForm.password}
                onChange={(e) => setEditUserForm({ ...editUserForm, password: e.target.value })}
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setEditingUser(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" loading={savingUser}>
                Save Changes
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteUserTarget)}
        onOpenChange={(o) => !o && setDeleteUserTarget(null)}
        title="Delete User Account"
        message={`Delete user account for ${deleteUserTarget?.fullName} (${deleteUserTarget?.email})? They will immediately lose access, while historical audit and document author records remain intact.`}
        confirmLabel="Delete User"
        destructive
        onConfirm={handleDeleteUser}
      />

      <ConfirmDialog
        open={bulkDeleteUsersOpen}
        onOpenChange={setBulkDeleteUsersOpen}
        title="Delete Selected User Accounts"
        message={`Delete ${selectedUserIds.size} selected user account${selectedUserIds.size === 1 ? '' : 's'}? Protected accounts (your own session or the last active Super Admin) will be skipped safely.`}
        confirmLabel={`Delete ${selectedUserIds.size} User${selectedUserIds.size === 1 ? '' : 's'}`}
        destructive
        onConfirm={handleBulkDeleteUsers}
      />

      {/* Edit Unit Modal */}
      <Dialog open={Boolean(editingUnit)} onOpenChange={(o) => !o && setEditingUnit(null)}>
        <DialogContent title={`Edit Unit — ${editingUnit?.code || ''}`} className="max-w-md">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!editingUnit) return;
              try {
                await apiRequest(`/api/lookups/units/${editingUnit.id}`, {
                  method: 'PUT',
                  body: JSON.stringify(editUnitForm),
                });
                toast.success(`Updated unit ${editUnitForm.code.toUpperCase()}`);
                setEditingUnit(null);
                loadAll();
              } catch (err: any) {
                toast.error(err.message);
              }
            }}
            className="space-y-3"
          >
            <div>
              <Label>Unit Code *</Label>
              <Input
                required
                maxLength={20}
                value={editUnitForm.code}
                onChange={(e) => setEditUnitForm({ ...editUnitForm, code: e.target.value.toUpperCase() })}
              />
            </div>
            <div>
              <Label>Unit Name *</Label>
              <Input
                required
                maxLength={80}
                value={editUnitForm.name}
                onChange={(e) => setEditUnitForm({ ...editUnitForm, name: e.target.value })}
              />
            </div>
            <div>
              <Label>Description</Label>
              <Input
                maxLength={160}
                value={editUnitForm.description}
                onChange={(e) => setEditUnitForm({ ...editUnitForm, description: e.target.value })}
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 pt-1">
              <Switch
                checked={editUnitForm.isActive}
                onCheckedChange={(v) => setEditUnitForm({ ...editUnitForm, isActive: v })}
              />
              <span>Active for product &amp; document selection</span>
            </label>
            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
              <Button type="button" variant="outline" onClick={() => setEditingUnit(null)}>Cancel</Button>
              <Button type="submit" variant="primary">Save Unit</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteUnitTarget)}
        onOpenChange={(o) => !o && setDeleteUnitTarget(null)}
        title="Delete Unit of Measurement"
        message={`Delete unit "${deleteUnitTarget?.code} (${deleteUnitTarget?.name})"? Units referenced by active products cannot be deleted unless removed from those products first.`}
        confirmLabel="Delete Unit"
        destructive
        onConfirm={async () => {
          if (!deleteUnitTarget) return;
          try {
            await apiRequest(`/api/lookups/units/${deleteUnitTarget.id}`, { method: 'DELETE' });
            toast.success(`Deleted unit ${deleteUnitTarget.code}`);
            loadAll();
          } catch (err: any) {
            toast.error(err.message);
          }
        }}
      />

      <UnitManagementModal
        open={unitModalOpen}
        onOpenChange={setUnitModalOpen}
        units={units}
        onUpdated={loadAll}
      />
    </div>
  );
}
