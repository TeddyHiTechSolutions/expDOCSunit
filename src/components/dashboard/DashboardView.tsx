import {
  ArrowUpRight,
  CalendarDays,
  Clock,
  FilePlus2,
  Package,
  Users,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { formatCurrency, formatNumber, getDocTypeLabel, getStatusAccent } from '../../lib/tradeUtils';
import { useAuthStore } from '../../store/useAuthStore';
import type { Company, DocType } from '../../types/domain';
import { Button, Input, Select } from '../ui/primitives';
import { type CalendarDocumentItem, DashboardCalendar } from './DashboardCalendar';

interface DashboardData {
  kpis: {
    totalDocs: number;
    totalPI: number;
    totalCI: number;
    totalPL: number;
    pendingApproval: number;
    approvedDocs: number;
    docsThisMonth: number;
    activeBuyers: number;
  };
  recentDocuments: any[];
  calendarDocuments: CalendarDocumentItem[];
  recentActivities: any[];
  topBuyers: Array<{ buyerId: number; buyerName: string; country: string; count: number; totalValue: number }>;
  topProducts: Array<{ productName: string; hsCode: string; usageCount: number; totalQty: number }>;
}

export function DashboardView({
  onOpenStudio,
  onNavigate,
}: {
  onOpenStudio: (docType: DocType, id?: number) => void;
  onNavigate: (tab: string) => void;
}) {
  const can = useAuthStore((s) => s.can);
  const [data, setData] = useState<DashboardData | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (companyId !== 'ALL') qs.set('companyId', companyId);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const [dash, comps] = await Promise.all([
        apiRequest<DashboardData>(`/api/dashboard?${qs.toString()}`),
        companies.length ? Promise.resolve(companies) : apiRequest<Company[]>('/api/companies'),
      ]);
      setData(dash);
      if (!companies.length) setCompanies(comps);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [companyId, dateFrom, dateTo]);

  return (
    <div className="p-3 sm:p-6 max-w-[1440px] mx-auto space-y-5 sm:space-y-6">
      {/* Header & Quick Create */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900">Home</h1>

        {can('Documents', 'Add') && (
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button variant="outline" size="sm" onClick={() => onOpenStudio('PI')} className="w-full sm:w-auto">
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>Proforma Invoice</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => onOpenStudio('CI')} className="w-full sm:w-auto">
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>Commercial Invoice</span>
            </Button>
            <Button variant="accent" size="sm" onClick={() => onOpenStudio('PL')} className="w-full sm:w-auto">
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>Packing List</span>
            </Button>
          </div>
        )}
      </div>

      {/* Summary Stats Cards */}
      <section aria-label="Monthly and Operational Summary Stats" className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('documents')}
          className="text-left bg-white border border-slate-200 rounded-lg p-5 hover:border-blue-300 transition-colors cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500">Documents This Month</div>
              <div className="text-3xl font-mono font-bold tabular-nums text-slate-900 mt-2">
                {loading ? '—' : data?.kpis.docsThisMonth ?? 0}
              </div>
            </div>
            <div className="h-9 w-9 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <CalendarDays className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>{new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</span>
            <span className="font-medium text-blue-700 flex items-center gap-0.5">
              <span>Documents</span>
              <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('documents')}
          className="text-left bg-white border border-slate-200 rounded-lg p-5 hover:border-amber-300 transition-colors cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500">Pending Approvals</div>
              <div
                className={`text-3xl font-mono font-bold tabular-nums mt-2 ${
                  (data?.kpis.pendingApproval ?? 0) > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {loading ? '—' : data?.kpis.pendingApproval ?? 0}
              </div>
            </div>
            <div className="h-9 w-9 rounded-md bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Approval Queue</span>
            <span className="font-medium text-amber-700 flex items-center gap-0.5">
              <span>Review</span>
              <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('buyers')}
          className="text-left bg-white border border-slate-200 rounded-lg p-5 hover:border-teal-300 transition-colors cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500">Active Buyers</div>
              <div className="text-3xl font-mono font-bold tabular-nums text-teal-700 mt-2">
                {loading ? '—' : data?.kpis.activeBuyers ?? 0}
              </div>
            </div>
            <div className="h-9 w-9 rounded-md bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Buyers</span>
            <span className="font-medium text-teal-700 flex items-center gap-0.5">
              <span>Manage</span>
              <ArrowUpRight className="h-3 w-3" />
            </span>
          </div>
        </button>
      </section>

      {/* Compact Breakdown & Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 sm:px-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-2 text-xs">
          <div className="text-slate-500">
            Total:{' '}
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {loading ? '—' : data?.kpis.totalDocs ?? 0}
            </span>
          </div>
          <div className="text-slate-500">
            PI:{' '}
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {loading ? '—' : data?.kpis.totalPI ?? 0}
            </span>
          </div>
          <div className="text-slate-500">
            CI:{' '}
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {loading ? '—' : data?.kpis.totalCI ?? 0}
            </span>
          </div>
          <div className="text-slate-500">
            PL:{' '}
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {loading ? '—' : data?.kpis.totalPL ?? 0}
            </span>
          </div>
          <div className="text-slate-500">
            Approved / Issued:{' '}
            <span className="font-mono font-semibold tabular-nums text-teal-700">
              {loading ? '—' : data?.kpis.approvedDocs ?? 0}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
          <Select className="w-full sm:w-48 h-8 text-xs" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="ALL">All Companies</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
          <div className="grid grid-cols-2 sm:flex items-center gap-2">
            <Input
              type="date"
              aria-label="Filter from date"
              className="w-full sm:w-36 h-8 text-xs"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
            <Input
              type="date"
              aria-label="Filter to date"
              className="w-full sm:w-36 h-8 text-xs"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
          {(companyId !== 'ALL' || dateFrom || dateTo) && (
            <Button
              variant="ghost"
              size="sm"
              className="justify-self-start"
              onClick={() => {
                setCompanyId('ALL');
                setDateFrom('');
                setDateTo('');
              }}
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* Document Issue & PI Expiration Calendar */}
      <DashboardCalendar
        documents={data?.calendarDocuments || []}
        loading={loading}
        onOpenStudio={onOpenStudio}
      />

      {/* Recent Documents & Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Recent Documents</h2>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-medium text-blue-700 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>View all</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {/* Mobile Cards (< md) */}
          <div className="md:hidden divide-y divide-slate-100">
            {(data?.recentDocuments || []).length === 0 && !loading ? (
              <div className="py-8 text-center text-xs text-slate-500">No documents yet.</div>
            ) : (
              (data?.recentDocuments || []).map((d) => {
                const st = getStatusAccent(d.status);
                return (
                  <button
                    key={`m-${d.docType}-${d.id}`}
                    type="button"
                    onClick={() => onOpenStudio(d.docType, d.id)}
                    className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-700 truncate">
                        {d.documentNumber}
                      </span>
                      <span className={`text-[11px] font-medium shrink-0 ${st.text}`}>{st.label}</span>
                    </div>
                    <div className="text-xs font-medium text-slate-900 truncate">{d.buyerName}</div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="truncate">
                        {getDocTypeLabel(d.docType)} · <span className="font-mono tabular-nums">{d.issueDate}</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900 shrink-0">
                        {d.docType === 'PL'
                          ? `${formatNumber(d.totalGrossWeight, 2)} kg`
                          : formatCurrency(d.grandTotal, d.currency)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Desktop Table (md+) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Number</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Buyer</th>
                  <th className="py-2.5 px-3">Issue Date</th>
                  <th className="py-2.5 px-3 text-right">Amount / Weight</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.recentDocuments || []).length === 0 && !loading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                      No documents yet.
                    </td>
                  </tr>
                ) : (
                  (data?.recentDocuments || []).map((d) => {
                    const st = getStatusAccent(d.status);
                    return (
                      <tr key={`${d.docType}-${d.id}`} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenStudio(d.docType, d.id)}
                            className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            {d.documentNumber}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{getDocTypeLabel(d.docType)}</td>
                        <td className="py-2.5 px-3 text-slate-800">{d.buyerName}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">{d.issueDate}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {d.docType === 'PL'
                            ? `${formatNumber(d.totalGrossWeight, 2)} kg`
                            : formatCurrency(d.grandTotal, d.currency)}
                        </td>
                        <td className={`py-2.5 px-4 font-medium whitespace-nowrap ${st.text}`}>{st.label}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-slate-500" />
              <span>Recent Activity</span>
            </h2>
            {can('AuditLogs', 'View') && can('Settings', 'View') && (
              <button
                type="button"
                onClick={() => onNavigate('activity-logs')}
                className="text-xs font-medium text-blue-700 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>View all</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="divide-y divide-slate-100 overflow-y-auto max-h-80">
            {(data?.recentActivities || []).length === 0 && !loading ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                No activity recorded yet.
              </div>
            ) : (
              (data?.recentActivities || []).map((act) => (
                <div key={act.id} className="px-4 py-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-slate-800 font-medium leading-snug">
                      {act.description || act.details}
                    </div>
                    <span className="font-mono text-[10px] text-slate-500 shrink-0">
                      {act.module}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between gap-2">
                    <span className="truncate">{act.userName || 'System'}</span>
                    <span className="font-mono shrink-0">{String(act.createdAt).slice(0, 16)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Top Buyers & Products */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-slate-500" />
              <span>Top Buyers</span>
            </h3>
            <button type="button" onClick={() => onNavigate('buyers')} className="text-xs text-blue-700 hover:underline cursor-pointer">
              View all
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.topBuyers || []).map((b) => (
              <div key={b.buyerId} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 pr-3">
                  <div className="font-semibold text-slate-800 truncate">{b.buyerName}</div>
                  <div className="text-[11px] text-slate-500 truncate">{b.country}</div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="font-semibold text-slate-900">{b.count} docs</div>
                  <div className="text-[11px] text-slate-500">{formatNumber(b.totalValue, 2)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Package className="h-4 w-4 text-slate-500" />
              <span>Top Products</span>
            </h3>
            <button type="button" onClick={() => onNavigate('products')} className="text-xs text-blue-700 hover:underline cursor-pointer">
              View all
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.topProducts || []).map((p, idx) => (
              <div key={idx} className="py-2.5 flex items-center justify-between text-xs">
                <div className="min-w-0 pr-3">
                  <div className="font-semibold text-slate-800 truncate">{p.productName}</div>
                  <div className="text-[11px] font-mono text-slate-500">HS {p.hsCode}</div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="font-semibold text-slate-900">{formatNumber(p.totalQty, 0)} units</div>
                  <div className="text-[11px] text-slate-500">{p.usageCount} items</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
