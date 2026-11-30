import {
  AlertTriangle,
  Anchor,
  ArrowRight,
  BarChart3,
  Building2,
  Database,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Landmark,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Menu,
  Package,
  Plus,
  RefreshCw,
  Settings,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { SignInView } from './components/auth/SignInView';
import { DashboardView } from './components/dashboard/DashboardView';
import { DocumentsListView } from './components/documents/DocumentsListView';
import { DocumentStudioView } from './components/documents/DocumentStudioView';
import { BankAccountsView } from './components/masters/BankAccountsView';
import { BuyersView } from './components/masters/BuyersView';
import { CompaniesView } from './components/masters/CompaniesView';
import { ProductsView } from './components/masters/ProductsView';
import { ReportsView } from './components/reports/ReportsView';
import { SettingsView } from './components/settings/SettingsView';
import { TemplatesView } from './components/templates/TemplatesView';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { PWAInstallButton } from './components/pwa/PWAInstallButton';
import { Button, Dialog, DialogContent } from './components/ui/primitives';
import { apiRequest, checkDatabaseHealth, refreshAuthSession } from './lib/api';
import { getDocTypeLabel } from './lib/tradeUtils';
import { useAuthStore } from './store/useAuthStore';
import type { DocType } from './types/domain';

type NavKey =
  | 'dashboard'
  | 'documents'
  | 'companies'
  | 'buyers'
  | 'products'
  | 'banks'
  | 'templates'
  | 'reports'
  | 'settings';

interface NavItem {
  key: NavKey;
  label: string;
  icon: React.ReactNode;
  module: string;
  group: 'daily' | 'catalog' | 'tools';
}

const DOC_CHOOSER_OPTIONS: Array<{
  docType: DocType;
  title: string;
  badge: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    docType: 'PI',
    title: 'Proforma Invoice',
    badge: 'PI',
    desc: 'Price quote before shipping',
    icon: <FileText className="h-5 w-5 text-blue-700" />,
  },
  {
    docType: 'CI',
    title: 'Commercial Invoice',
    badge: 'CI',
    desc: 'Final bill for customs and payment',
    icon: <FileCheck2 className="h-5 w-5 text-slate-800" />,
  },
  {
    docType: 'PL',
    title: 'Packing List',
    badge: 'PL',
    desc: 'Box counts and cargo weights',
    icon: <FileSpreadsheet className="h-5 w-5 text-teal-700" />,
  },
];

export default function App() {
  const { user, isHydrating, dbError, clearSession, setHydrating, can } = useAuthStore();
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [studioState, setStudioState] = useState<{ docType: DocType; id?: number | null } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newDocModalOpen, setNewDocModalOpen] = useState(false);
  const [retryingDb, setRetryingDb] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'lookups' | 'rbac' | 'activity'>('general');

  useEffect(() => {
    (async () => {
      const ok = await checkDatabaseHealth(false);
      if (ok) {
        await refreshAuthSession();
      }
      setHydrating(false);
    })();
  }, [setHydrating]);

  const handleRetryDbConnection = async () => {
    setRetryingDb(true);
    try {
      const ok = await checkDatabaseHealth(true);
      if (ok) {
        await refreshAuthSession();
        toast.success('Connected to remote MySQL database.');
      } else {
        toast.error('Remote MySQL database is still unavailable.');
      }
    } finally {
      setRetryingDb(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearSession();
    setStudioState(null);
  };

  if (isHydrating) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-4 text-sm text-slate-500 text-center">
        Connecting to remote MySQL workspace...
      </div>
    );
  }

  if (dbError) {
    return (
      <>
        <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-lg bg-white border border-rose-200 rounded-xl shadow-sm p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5 text-rose-600" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-bold text-slate-900">Remote MySQL Database Unavailable</h1>
                <p className="text-xs text-slate-600 mt-1">
                  This application depends exclusively on the configured remote MySQL server and will not switch to any local database.
                </p>
              </div>
            </div>

            {dbError.host && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700 flex items-center gap-2 font-mono">
                <Database className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                <span className="truncate">
                  {dbError.host}:{dbError.port || 3306}/{dbError.database}
                </span>
              </div>
            )}

            <div className="rounded-lg bg-rose-50/70 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 break-words">
              {dbError.message}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button variant="primary" size="sm" onClick={handleRetryDbConnection} loading={retryingDb}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Connection</span>
              </Button>
            </div>
          </div>
        </div>
        <Toaster position="bottom-right" richColors />
      </>
    );
  }

  if (!user) {
    return (
      <>
        <SignInView />
        <OfflineIndicator />
        <Toaster position="bottom-right" richColors />
      </>
    );
  }

  const allNavItems: NavItem[] = [
    { key: 'dashboard', label: 'Home', icon: <LayoutDashboard className="h-4 w-4" />, module: 'Dashboard', group: 'daily' },
    { key: 'documents', label: 'Documents', icon: <FileText className="h-4 w-4" />, module: 'Documents', group: 'daily' },
    { key: 'companies', label: 'Companies', icon: <Building2 className="h-4 w-4" />, module: 'Companies', group: 'catalog' },
    { key: 'buyers', label: 'Buyers', icon: <Users className="h-4 w-4" />, module: 'Buyers', group: 'catalog' },
    { key: 'products', label: 'Products', icon: <Package className="h-4 w-4" />, module: 'Products', group: 'catalog' },
    { key: 'banks', label: 'Bank Accounts', icon: <Landmark className="h-4 w-4" />, module: 'BankAccounts', group: 'catalog' },
    { key: 'templates', label: 'Templates', icon: <LayoutTemplate className="h-4 w-4" />, module: 'Templates', group: 'tools' },
    { key: 'reports', label: 'Reports', icon: <BarChart3 className="h-4 w-4" />, module: 'Reports', group: 'tools' },
    { key: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4" />, module: 'Settings', group: 'tools' },
  ];
  const navItems = allNavItems.filter((item) => can(item.module, 'View'));

  const navGroups: Array<{ id: NavItem['group']; heading: string; items: NavItem[] }> = (
    [
      { id: 'daily', heading: 'Daily Work' },
      { id: 'catalog', heading: 'Saved Profiles' },
      { id: 'tools', heading: 'Tools & Admin' },
    ] as const
  )
    .map((g) => ({
      ...g,
      items: navItems.filter((i) => i.group === g.id),
    }))
    .filter((g) => g.items.length > 0);

  const openStudio = (docType: DocType, id?: number) => {
    setStudioState({ docType, id: id ?? null });
    setMobileMenuOpen(false);
    setNewDocModalOpen(false);
  };

  const activeRoleName = user.roles[0]?.name || 'User';

  return (
    <div className="min-h-[100dvh] bg-slate-50 flex overflow-x-clip">
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/40 lg:hidden no-print"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar (256px) */}
      <aside
        className={`no-print fixed lg:sticky top-0 inset-y-0 left-0 z-50 h-[100dvh] w-64 bg-slate-900 text-slate-200 flex flex-col justify-between transition-transform duration-150 shrink-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex-1 overflow-y-auto">
          <div className="h-14 px-4 sm:px-5 flex items-center justify-between border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-7 w-7 rounded bg-blue-700 flex items-center justify-center shrink-0">
                <Anchor className="h-4 w-4 text-white" />
              </div>
              <span className="font-bold text-base tracking-tight text-white whitespace-nowrap truncate">ExportDocs</span>
            </div>
            <button
              type="button"
              aria-label="Close navigation menu"
              className="lg:hidden p-1.5 -mr-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              onClick={() => setMobileMenuOpen(false)}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="p-3 space-y-5">
            {navGroups.map((group) => (
              <div key={group.id} className="space-y-1">
                <div className="px-3 text-[11px] font-medium text-slate-400">
                  {group.heading}
                </div>
                {group.items.map((item) => {
                  const isActive = !studioState && activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setStudioState(null);
                        if (item.key === 'settings') setSettingsTab('general');
                        setActiveNav(item.key);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-3 shrink-0">
          <div className="text-xs">
            <div className="font-semibold text-white truncate">{user.fullName}</div>
            <div className="text-[11px] text-slate-400 truncate">{activeRoleName}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-1.5 rounded border border-slate-700 text-xs text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Strict 3-Zone Contract) */}
        <header className="no-print sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-2.5 sm:px-5 flex items-center justify-between gap-2 sm:gap-6 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              className="lg:hidden h-9 w-9 flex items-center justify-center rounded border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-slate-500 min-w-0 truncate">
              <span className="font-semibold text-slate-900 whitespace-nowrap">ExportDocs</span>
              <span className="shrink-0">/</span>
              <span className="truncate">
                {studioState
                  ? `${studioState.id ? 'Edit' : 'New'} ${getDocTypeLabel(studioState.docType)}`
                  : navItems.find((n) => n.key === activeNav)?.label || 'Workspace'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap truncate max-w-[220px] lg:max-w-none">
              {user.fullName} · {activeRoleName}
            </span>
            <PWAInstallButton />
            {can('Documents', 'Add') && !studioState && (
              <Button variant="primary" size="sm" onClick={() => setNewDocModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New Document</span>
                <span className="sm:hidden">New</span>
              </Button>
            )}
          </div>
        </header>

        <main className="flex-1 min-w-0">
          {studioState ? (
            <DocumentStudioView
              docType={studioState.docType}
              documentId={studioState.id}
              onBack={() => {
                setStudioState(null);
                setActiveNav('documents');
              }}
              onSaved={(saved) => {
                setStudioState({ docType: saved.docType, id: saved.id });
              }}
              onOpenStudio={openStudio}
            />
          ) : activeNav === 'dashboard' ? (
            <DashboardView
              onOpenStudio={openStudio}
              onNavigate={(tab) => {
                if (tab === 'activity-logs') {
                  setSettingsTab('activity');
                  setActiveNav('settings');
                } else {
                  setActiveNav(tab as NavKey);
                }
              }}
            />
          ) : activeNav === 'documents' ? (
            <DocumentsListView onOpenStudio={openStudio} />
          ) : activeNav === 'companies' ? (
            <CompaniesView />
          ) : activeNav === 'buyers' ? (
            <BuyersView onOpenDocument={(dt, id) => openStudio(dt, id)} />
          ) : activeNav === 'products' ? (
            <ProductsView />
          ) : activeNav === 'banks' ? (
            <BankAccountsView />
          ) : activeNav === 'templates' ? (
            <TemplatesView />
          ) : activeNav === 'reports' ? (
            <ReportsView />
          ) : (
            <SettingsView activeTab={settingsTab} onTabChange={setSettingsTab} />
          )}
        </main>
      </div>

      {/* New Document Chooser */}
      <Dialog open={newDocModalOpen} onOpenChange={setNewDocModalOpen}>
        <DialogContent title="New Document" className="max-w-md">
          <div className="space-y-2.5">
            {DOC_CHOOSER_OPTIONS.map((opt) => (
              <button
                key={opt.docType}
                type="button"
                onClick={() => openStudio(opt.docType)}
                className="w-full text-left border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 rounded-lg p-3.5 flex items-center justify-between gap-4 transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-md bg-slate-100 group-hover:bg-white border border-slate-200 flex items-center justify-center shrink-0">
                    {opt.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <span>{opt.title}</span>
                      <span className="text-xs font-mono text-slate-400">({opt.badge})</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">{opt.desc}</div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-blue-700 shrink-0" />
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <OfflineIndicator />
      <Toaster position="bottom-right" richColors />
    </div>
  );
}
