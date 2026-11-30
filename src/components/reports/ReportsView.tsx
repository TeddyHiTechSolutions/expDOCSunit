import { Download, FileSpreadsheet } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiDownloadBlob, apiRequest, triggerBlobDownload } from '../../lib/api';
import { useAuthStore } from '../../store/useAuthStore';
import type { Company } from '../../types/domain';
import { Button, Input, Select } from '../ui/primitives';

const REPORT_TYPES = [
  { id: 'by-type', label: 'Documents by Type' },
  { id: 'by-buyer', label: 'Documents by Buyer' },
  { id: 'by-company', label: 'Documents by Exporter Company' },
  { id: 'by-country', label: 'Documents by Country' },
  { id: 'by-date-range', label: 'Documents by Date Range' },
  { id: 'invoice-summary', label: 'Export Invoice Summary' },
  { id: 'status-report', label: 'Document Status Report' },
];

export function ReportsView() {
  const can = useAuthStore((s) => s.can);
  const [kind, setKind] = useState('invoice-summary');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [report, setReport] = useState<{ title: string; columns: string[]; rows: Array<Array<string | number>> } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (companyId !== 'ALL') qs.set('companyId', companyId);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const [r, comps] = await Promise.all([
        apiRequest(`/api/reports/${kind}?${qs.toString()}`),
        companies.length ? Promise.resolve(companies) : apiRequest<Company[]>('/api/companies'),
      ]);
      setReport(r);
      if (!companies.length) setCompanies(comps);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [kind, companyId, dateFrom, dateTo]);

  const handleExport = async (format: 'pdf' | 'xlsx') => {
    try {
      const qs = new URLSearchParams({ format });
      if (companyId !== 'ALL') qs.set('companyId', companyId);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      const blob = await apiDownloadBlob(`/api/reports/${kind}/export?${qs.toString()}`);
      triggerBlobDownload(blob, `exportdocs_${kind}.${format}`);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="p-3 sm:p-6 max-w-[1440px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900">Reports</h1>

        {can('Reports', 'Export') && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => handleExport('xlsx')}>
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
              <span>Export Excel (.xlsx)</span>
            </Button>
            <Button variant="primary" size="sm" className="flex-1 sm:flex-none" onClick={() => handleExport('pdf')}>
              <Download className="h-3.5 w-3.5" />
              <span>Export PDF</span>
            </Button>
          </div>
        )}
      </div>

      {/* Report Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap bg-white border border-slate-200 rounded-lg p-2">
        {REPORT_TYPES.map((rt) => (
          <button
            key={rt.id}
            type="button"
            onClick={() => setKind(rt.id)}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              kind === rt.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {rt.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
        <Select className="w-full sm:w-60" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
          <option value="ALL">All Exporter Companies</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 w-full sm:w-auto">
          <span>From</span>
          <Input type="date" className="w-full sm:w-40" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          <span>To</span>
          <Input type="date" className="w-full sm:w-40" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">{report?.title || 'Report'}</h2>
          <span className="text-xs font-mono text-slate-500">{report?.rows.length || 0} rows</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {(report?.columns || []).map((col) => (
                  <th key={col} className="py-3 px-4 whitespace-nowrap">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={Math.max(1, report?.columns.length || 6)} className="py-8 text-center text-xs text-slate-500">Generating report...</td></tr>
              ) : !report || report.rows.length === 0 ? (
                <tr><td colSpan={Math.max(1, report?.columns.length || 6)} className="py-10 text-center text-xs text-slate-500">No matching records for this report range.</td></tr>
              ) : (
                report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="py-2.5 px-4 text-xs text-slate-800 font-mono tabular-nums">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
