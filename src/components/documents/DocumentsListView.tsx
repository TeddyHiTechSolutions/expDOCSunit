import {
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  FolderDown,
  History,
  Layers,
  MoreHorizontal,
  PackageCheck,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiDownloadBlob, apiRequest, triggerBlobDownload } from '../../lib/api';
import { formatCurrency, formatNumber, getDocTypeLabel, getStatusAccent } from '../../lib/tradeUtils';
import { useAuthStore } from '../../store/useAuthStore';
import type { Company, DocType, DocumentRevision, ExportDocument, LinkedExportDocuments } from '../../types/domain';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
} from '../ui/primitives';
import { BulkSelectionBar } from '../ui/BulkSelectionBar';
import { DocumentPreviewModal, type PreviewTarget } from './DocumentPreviewModal';

interface DocSummaryRow {
  id: number;
  docType: DocType;
  documentNumber: string;
  companyId: number;
  exporterName: string;
  buyerId: number;
  buyerName: string;
  buyerCountry: string;
  issueDate: string;
  grandTotal: number;
  totalGrossWeight: number;
  currency: string;
  status: string;
  version: number;
  createdBy: number;
  createdByName: string;
  exportReference?: string | null;
}

const STATUS_TABS: Array<{ value: string; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'Draft', label: 'Drafts' },
  { value: 'Pending Approval', label: 'Needs Approval' },
  { value: 'Approved', label: 'Approved' },
  { value: 'Issued', label: 'Issued' },
  { value: 'Cancelled', label: 'Cancelled' },
];

export function DocumentsListView({
  onOpenStudio,
}: {
  onOpenStudio: (docType: DocType, id?: number) => void;
}) {
  const can = useAuthStore((s) => s.can);
  const user = useAuthStore((s) => s.user);
  const isAdmin =
    Boolean(user?.roles.some((r) => r.code === 'SUPER_ADMIN' || r.code === 'ADMIN')) &&
    can('Documents', 'Delete');

  const [docs, setDocs] = useState<DocSummaryRow[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [companyFilter, setCompanyFilter] = useState('ALL');

  const [revModalDoc, setRevModalDoc] = useState<DocSummaryRow | null>(null);
  const [revisions, setRevisions] = useState<DocumentRevision[]>([]);
  const [cancelTarget, setCancelTarget] = useState<DocSummaryRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocSummaryRow | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);

  const searchTimerRef = useRef<number | null>(null);

  const getDocKey = (d: Pick<DocSummaryRow, 'docType' | 'id'>) => `${d.docType}:${d.id}`;

  const loadDocuments = async (overrideSearch?: string) => {
    setLoading(true);
    try {
      const term = overrideSearch !== undefined ? overrideSearch : search;
      const qs = new URLSearchParams();
      if (typeFilter !== 'ALL') qs.set('docType', typeFilter);
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (companyFilter !== 'ALL') qs.set('companyId', companyFilter);
      if (term.trim()) qs.set('search', term.trim());
      const [rows, comps] = await Promise.all([
        apiRequest<DocSummaryRow[]>(`/api/documents?${qs.toString()}`),
        companies.length ? Promise.resolve(companies) : apiRequest<Company[]>('/api/companies'),
      ]);
      setDocs(rows);
      const validKeys = new Set(rows.map((r) => `${r.docType}:${r.id}`));
      setSelectedKeys((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set<string>();
        prev.forEach((k) => {
          if (validKeys.has(k)) next.add(k);
        });
        return next;
      });
      if (!companies.length) setCompanies(comps);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocuments();
  }, [typeFilter, statusFilter, companyFilter]);

  const handleSearchChange = (val: string) => {
    setSearch(val);
    if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
    searchTimerRef.current = window.setTimeout(() => {
      loadDocuments(val);
    }, 260);
  };

  const hasActiveFilters =
    Boolean(search.trim()) || typeFilter !== 'ALL' || statusFilter !== 'ALL' || companyFilter !== 'ALL';

  const clearFilters = () => {
    setSearch('');
    setTypeFilter('ALL');
    setStatusFilter('ALL');
    setCompanyFilter('ALL');
    loadDocuments('');
  };

  const handleDuplicate = async (d: DocSummaryRow) => {
    setOpenMenuKey(null);
    try {
      const created = await apiRequest<ExportDocument>(`/api/documents/${d.docType}/${d.id}/duplicate`, {
        method: 'POST',
      });
      toast.success(`Created copy ${created.documentNumber}`);
      onOpenStudio(created.docType, created.id);
    } catch (err: any) {
      toast.error(err.message || 'Duplicate failed');
    }
  };

  const handleConvert = async (d: DocSummaryRow, targetType: DocType) => {
    setOpenMenuKey(null);
    try {
      const created = await apiRequest<ExportDocument>(`/api/documents/${d.docType}/${d.id}/convert`, {
        method: 'POST',
        body: JSON.stringify({ targetType }),
      });
      toast.success(`Converted ${d.documentNumber} to ${created.documentNumber}`);
      onOpenStudio(created.docType, created.id);
    } catch (err: any) {
      toast.error(err.message || 'Conversion failed');
    }
  };

  const handleStatus = async (d: DocSummaryRow, action: 'approve' | 'reject' | 'cancel' | 'issue') => {
    setOpenMenuKey(null);
    try {
      await apiRequest(`/api/documents/${d.docType}/${d.id}/status`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      toast.success(`Updated ${d.documentNumber}`);
      loadDocuments();
    } catch (err: any) {
      toast.error(err.message || 'Action failed');
    }
  };

  const handleDelete = async (d: DocSummaryRow) => {
    setOpenMenuKey(null);
    try {
      await apiRequest(`/api/documents/${d.docType}/${d.id}`, { method: 'DELETE' });
      toast.success(`Deleted ${d.documentNumber}`);
      loadDocuments();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete document');
    }
  };

  const toggleSelectDoc = (d: DocSummaryRow, checked: boolean) => {
    const key = getDocKey(d);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const selectAllDocs = () => {
    setSelectedKeys(new Set(docs.map((d) => getDocKey(d))));
  };

  const clearSelection = () => {
    setSelectedKeys(new Set());
  };

  const handleBulkDelete = async () => {
    const items = docs
      .filter((d) => selectedKeys.has(getDocKey(d)))
      .map((d) => ({ docType: d.docType, id: d.id }));
    if (items.length === 0) return;

    try {
      const res = await apiRequest<{
        deletedCount: number;
        skipped?: Array<{ docType: DocType; id: number; reason: string }>;
      }>('/api/documents/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ items }),
      });
      if (res.deletedCount > 0) {
        toast.success(`Deleted ${res.deletedCount} document${res.deletedCount === 1 ? '' : 's'}`);
      }
      if (res.skipped && res.skipped.length > 0) {
        toast.warning(`Skipped ${res.skipped.length} document(s) that could not be deleted.`);
      }
      setSelectedKeys(new Set());
      await loadDocuments();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete selected documents');
    }
  };

  const handleDownloadPdf = async (d: DocSummaryRow) => {
    setOpenMenuKey(null);
    try {
      const blob = await apiDownloadBlob(`/api/documents/${d.docType}/${d.id}/pdf`);
      triggerBlobDownload(blob, `${d.documentNumber}.pdf`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to download PDF');
    }
  };

  const handleDownloadDossier = async (d: DocSummaryRow) => {
    setOpenMenuKey(null);
    const toastId = toast.loading(`Preparing 3-document export dossier for ${d.documentNumber}...`);
    try {
      const linked = await apiRequest<LinkedExportDocuments>(`/api/documents/${d.docType}/${d.id}/linked`);
      const docsToDownload: ExportDocument[] = [];
      if (linked.PI) docsToDownload.push(linked.PI);
      if (linked.CI) docsToDownload.push(linked.CI);
      if (linked.PL) docsToDownload.push(linked.PL);

      if (docsToDownload.length === 0) {
        const blob = await apiDownloadBlob(`/api/documents/${d.docType}/${d.id}/pdf`);
        triggerBlobDownload(blob, `${d.documentNumber}.pdf`);
        toast.success(`Downloaded ${d.documentNumber}.pdf`, { id: toastId });
        return;
      }

      for (const item of docsToDownload) {
        try {
          const blob = await apiDownloadBlob(`/api/documents/${item.docType}/${item.id}/pdf`);
          triggerBlobDownload(blob, `${item.documentNumber}.pdf`);
          await new Promise((r) => setTimeout(r, 450));
        } catch (err: any) {
          console.error(`Error downloading ${item.documentNumber}:`, err);
        }
      }
      toast.success(
        `Downloaded ${docsToDownload.length} export documents (${docsToDownload.map((x) => x.docType).join(', ')})`,
        { id: toastId }
      );
    } catch (err: any) {
      toast.error(err.message || 'Failed to download export dossier', { id: toastId });
    }
  };

  const openHistory = async (d: DocSummaryRow) => {
    setOpenMenuKey(null);
    setRevModalDoc(d);
    try {
      const list = await apiRequest<DocumentRevision[]>(`/api/documents/${d.docType}/${d.id}/revisions`);
      setRevisions(list);
    } catch (err: any) {
      toast.error(err.message || 'Could not load revision history');
    }
  };

  const renderMoreMenu = (d: DocSummaryRow, keySuffix: string) => {
    const menuKey = `${keySuffix}-${d.docType}-${d.id}`;
    return (
      <Popover open={openMenuKey === menuKey} onOpenChange={(o) => setOpenMenuKey(o ? menuKey : null)}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            aria-label={`More actions for ${d.documentNumber}`}
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
            <span className="sr-only sm:not-sr-only">More</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-60 p-1.5 space-y-0.5 text-xs">
          {can('Documents', 'Download') && (
            <>
              <button
                type="button"
                onClick={() => handleDownloadPdf(d)}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadDossier(d)}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-slate-700 hover:bg-teal-50 hover:text-teal-900 cursor-pointer"
              >
                <FolderDown className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                <span className="font-medium">Download Full Dossier (3 Docs)</span>
              </button>
            </>
          )}
          {can('Documents', 'Add') && d.docType === 'PI' && (
            <button
              type="button"
              onClick={() => handleConvert(d, 'CI')}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-blue-700 font-medium hover:bg-blue-50 cursor-pointer"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" />
              <span>Convert to Commercial Invoice</span>
            </button>
          )}
          {can('Documents', 'Add') && d.docType === 'CI' && (
            <button
              type="button"
              onClick={() => handleConvert(d, 'PL')}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-teal-700 font-medium hover:bg-teal-50 cursor-pointer"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" />
              <span>Convert to Packing List</span>
            </button>
          )}
          {can('Documents', 'Add') && (
            <button
              type="button"
              onClick={() => handleDuplicate(d)}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              <span>Make a Copy</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openHistory(d)}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <History className="h-3.5 w-3.5 text-slate-500 shrink-0" />
            <span>View Change History</span>
          </button>
          {((can('Documents', 'Delete') && d.status !== 'Cancelled') || isAdmin) && (
            <div className="pt-1 mt-1 border-t border-slate-100 space-y-0.5">
              {can('Documents', 'Delete') && d.status !== 'Cancelled' && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuKey(null);
                    setCancelTarget(d);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-amber-700 hover:bg-amber-50 cursor-pointer"
                >
                  <XCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>Cancel Document</span>
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuKey(null);
                    setDeleteTarget(d);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-left text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Delete Document</span>
                </button>
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>
    );
  };

  return (
    <div className={`p-3 sm:p-6 max-w-[1440px] mx-auto space-y-4 sm:space-y-5 ${previewTarget ? 'no-print' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900">Export Documents</h1>

        {can('Documents', 'Add') && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button
              variant="primary"
              size="sm"
              onClick={() => onOpenStudio('PI')}
              className="bg-blue-700 hover:bg-blue-800 text-white shadow-xs font-semibold flex-1 sm:flex-initial"
            >
              <PackageCheck className="h-4 w-4" />
              <span className="hidden xs:inline sm:inline">New Export (PI + CI + PL)</span>
              <span className="xs:hidden sm:hidden">New Export</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => onOpenStudio('PI')}>
              <Plus className="h-3.5 w-3.5 text-blue-600" />
              <span>PI</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => onOpenStudio('CI')}>
              <Plus className="h-3.5 w-3.5 text-slate-700" />
              <span>CI</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => onOpenStudio('PL')}>
              <Plus className="h-3.5 w-3.5 text-teal-700" />
              <span>PL</span>
            </Button>
          </div>
        )}
      </div>

      {/* Quick 1-Click Status Tabs + Search */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-3.5 space-y-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setStatusFilter(tab.value)}
              className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                statusFilter === tab.value
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-0 w-full sm:min-w-[200px] sm:w-auto">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
            <Input
              placeholder="Search by document number, buyer, country, or exporter..."
              className="pl-9"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
          </div>
          <Select className="w-full sm:w-44" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="ALL">All Document Types</option>
            <option value="PI">Proforma Invoice</option>
            <option value="CI">Commercial Invoice</option>
            <option value="PL">Packing List</option>
          </Select>
          <Select className="w-full sm:w-48" value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)}>
            <option value="ALL">All Exporter Companies</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X className="h-3.5 w-3.5" />
              <span>Clear</span>
            </Button>
          )}
        </div>
      </div>

      {/* Bulk Selection Toolbar */}
      {isAdmin && (
        <BulkSelectionBar
          selectedCount={selectedKeys.size}
          totalCount={docs.length}
          itemLabel="document"
          onSelectAll={selectAllDocs}
          onClear={clearSelection}
          onDeleteSelected={() => setBulkDeleteOpen(true)}
        />
      )}

      {/* Mobile & Tablet Cards (< lg) */}
      <div className="lg:hidden space-y-3">
        {isAdmin && !loading && docs.length > 0 && selectedKeys.size === 0 && (
          <div className="flex items-center justify-between px-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
              <Checkbox
                checked={false}
                onCheckedChange={(checked) => {
                  if (checked) selectAllDocs();
                }}
                ariaLabel="Select all documents"
              />
              <span>Select all ({docs.length})</span>
            </label>
          </div>
        )}
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-lg py-10 text-center text-xs text-slate-500">
            Loading documents...
          </div>
        ) : docs.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg py-10 px-4 text-center space-y-3">
            <div className="text-sm font-medium text-slate-700">
              {hasActiveFilters ? 'No documents match your current filters.' : 'No export documents yet.'}
            </div>
            <div className="flex justify-center gap-2">
              {hasActiveFilters ? (
                <Button variant="outline" size="sm" onClick={clearFilters}>
                  Clear Filters
                </Button>
              ) : (
                can('Documents', 'Add') && (
                  <Button variant="primary" size="sm" onClick={() => onOpenStudio('PI')}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create First Proforma Invoice</span>
                  </Button>
                )
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {docs.map((d) => {
            const st = getStatusAccent(d.status);
            const isReadOnly = d.status === 'Issued' || d.status === 'Cancelled' || !can('Documents', 'Edit');
            const isSelected = selectedKeys.has(getDocKey(d));
            return (
              <div
                key={`m-${d.docType}-${d.id}`}
                className={`bg-white border rounded-lg p-4 space-y-3 transition-colors ${
                  isSelected ? 'border-blue-400 bg-blue-50/40' : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {isAdmin && (
                      <div className="pt-0.5 shrink-0">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) => toggleSelectDoc(d, checked)}
                          ariaLabel={`Select ${d.documentNumber}`}
                        />
                      </div>
                    )}
                    <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenStudio(d.docType, d.id)}
                        className="font-mono text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        {d.documentNumber}
                      </button>
                      <span className="text-[11px] text-slate-500 font-medium">({getDocTypeLabel(d.docType)})</span>
                      {d.exportReference && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono text-slate-600 bg-slate-100 border border-slate-200">
                          <Layers className="h-2.5 w-2.5 text-slate-400" />
                          <span>{d.exportReference}</span>
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-medium text-slate-900 mt-1 truncate">{d.buyerName}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {d.exporterName} · {d.buyerCountry}
                    </div>
                  </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`text-xs font-medium ${st.text}`}>{st.label}</div>
                    <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 mt-1">
                      {d.docType === 'PL'
                        ? `${formatNumber(d.totalGrossWeight, 2)} kg`
                        : formatCurrency(d.grandTotal, d.currency)}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400 mt-0.5">{d.issueDate}</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 text-xs"
                      onClick={() =>
                        setPreviewTarget({
                          docType: d.docType,
                          id: d.id,
                          documentNumber: d.documentNumber,
                          status: d.status,
                        })
                      }
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Preview</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => onOpenStudio(d.docType, d.id)}
                    >
                      {isReadOnly ? <FileText className="h-3.5 w-3.5" /> : <Edit3 className="h-3.5 w-3.5" />}
                      <span>{isReadOnly ? 'Open' : 'Edit'}</span>
                    </Button>
                    {can('Documents', 'Approve') && d.status === 'Pending Approval' && (
                      <Button
                        variant="accent"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => handleStatus(d, 'approve')}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve</span>
                      </Button>
                    )}
                  </div>
                  {renderMoreMenu(d, 'm')}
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
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                {isAdmin && (
                  <th className="py-3 pl-4 pr-1 w-10">
                    <Checkbox
                      checked={docs.length > 0 && selectedKeys.size === docs.length}
                      indeterminate={selectedKeys.size > 0 && selectedKeys.size < docs.length}
                      onCheckedChange={(checked) => {
                        if (checked) selectAllDocs();
                        else clearSelection();
                      }}
                      disabled={docs.length === 0}
                      ariaLabel="Select all documents"
                    />
                  </th>
                )}
                <th className="py-3 px-4">Document No.</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Buyer / Destination</th>
                <th className="py-3 px-3">Exporter</th>
                <th className="py-3 px-3">Issue Date</th>
                <th className="py-3 px-3 text-right">Total / Weight</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 9 : 8} className="py-10 text-center text-xs text-slate-500">
                    Loading documents...
                  </td>
                </tr>
              ) : docs.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 9 : 8} className="py-12 text-center space-y-3">
                    <div className="text-sm text-slate-500">
                      {hasActiveFilters ? 'No export documents match your current filters.' : 'No export documents created yet.'}
                    </div>
                    {hasActiveFilters ? (
                      <Button variant="outline" size="sm" onClick={clearFilters}>
                        Clear Filters
                      </Button>
                    ) : (
                      can('Documents', 'Add') && (
                        <Button variant="primary" size="sm" onClick={() => onOpenStudio('PI')}>
                          <Plus className="h-3.5 w-3.5" />
                          <span>Create First Proforma Invoice</span>
                        </Button>
                      )
                    )}
                  </td>
                </tr>
              ) : (
                docs.map((d) => {
                  const st = getStatusAccent(d.status);
                  const isReadOnly = d.status === 'Issued' || d.status === 'Cancelled' || !can('Documents', 'Edit');
                  const isSelected = selectedKeys.has(getDocKey(d));
                  return (
                    <tr
                      key={`${d.docType}-${d.id}`}
                      className={`transition-colors ${
                        isSelected ? 'bg-blue-50/70 hover:bg-blue-50' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {isAdmin && (
                        <td className="py-3 pl-4 pr-1 w-10">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={(checked) => toggleSelectDoc(d, checked)}
                            ariaLabel={`Select ${d.documentNumber}`}
                          />
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onOpenStudio(d.docType, d.id)}
                          className="font-mono font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          {d.documentNumber}
                        </button>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <span>v{d.version}</span>
                          <span>·</span>
                          <span>{d.createdByName}</span>
                          {d.exportReference && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-mono text-slate-600 bg-slate-100 border border-slate-200" title={`Export Reference: ${d.exportReference}`}>
                                <Layers className="h-2.5 w-2.5 text-slate-400" />
                                <span>{d.exportReference}</span>
                              </span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700 whitespace-nowrap">
                        <span className="font-medium text-slate-900">{getDocTypeLabel(d.docType)}</span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-xs font-medium text-slate-900">{d.buyerName}</div>
                        <div className="text-[11px] text-slate-500">{d.buyerCountry}</div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">{d.exporterName}</td>
                      <td className="py-3 px-3 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">{d.issueDate}</td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {d.docType === 'PL'
                          ? `${formatNumber(d.totalGrossWeight, 2)} kg`
                          : formatCurrency(d.grandTotal, d.currency)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`text-xs font-medium ${st.text}`}>{st.label}</span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            aria-label={`Preview ${d.documentNumber}`}
                            onClick={() =>
                              setPreviewTarget({
                                docType: d.docType,
                                id: d.id,
                                documentNumber: d.documentNumber,
                                status: d.status,
                              })
                            }
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Preview</span>
                          </Button>

                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            onClick={() => onOpenStudio(d.docType, d.id)}
                          >
                            {isReadOnly ? (
                              <FileText className="h-3.5 w-3.5" />
                            ) : (
                              <Edit3 className="h-3.5 w-3.5" />
                            )}
                            <span>{isReadOnly ? 'Open' : 'Edit'}</span>
                          </Button>

                          {can('Documents', 'Approve') && d.status === 'Pending Approval' && (
                            <Button
                              variant="accent"
                              size="sm"
                              className="h-7 px-2.5 text-xs"
                              onClick={() => handleStatus(d, 'approve')}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Approve</span>
                            </Button>
                          )}

                          {renderMoreMenu(d, 'd')}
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

      {/* Revision History Modal */}
      <Dialog open={Boolean(revModalDoc)} onOpenChange={(o) => !o && setRevModalDoc(null)}>
        <DialogContent
          title={`Change History — ${revModalDoc?.documentNumber || ''}`}
          description="Timeline of saves, approvals, conversions, and issuances."
        >
          <div className="space-y-3">
            {revisions.map((r) => (
              <div key={r.id} className="rounded-md border border-slate-200 p-3 text-xs">
                <div className="flex items-center justify-between font-semibold text-slate-900">
                  <span>
                    v{r.version} · {r.action}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">{r.createdAt}</span>
                </div>
                <p className="text-slate-600 mt-1">{r.summary}</p>
                <div className="text-[11px] text-slate-400 mt-1">Changed by {r.changedByName}</div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="Cancel Export Document"
        message={`Are you sure you want to mark ${cancelTarget?.documentNumber} as Cancelled? Issued numbers remain reserved in your history.`}
        confirmLabel="Cancel Document"
        destructive
        onConfirm={() => (cancelTarget ? handleStatus(cancelTarget, 'cancel') : Promise.resolve())}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Export Document"
        message={`Delete ${deleteTarget?.documentNumber}? This will remove the document from active lists and reports.`}
        confirmLabel="Delete Document"
        destructive
        onConfirm={() => (deleteTarget ? handleDelete(deleteTarget) : Promise.resolve())}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title="Delete Selected Documents"
        message={`Are you sure you want to delete ${selectedKeys.size} selected export document${selectedKeys.size === 1 ? '' : 's'}? This will remove them from active lists and reports.`}
        confirmLabel={`Delete ${selectedKeys.size} Document${selectedKeys.size === 1 ? '' : 's'}`}
        destructive
        onConfirm={handleBulkDelete}
      />

      <DocumentPreviewModal
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
        onOpenStudio={onOpenStudio}
      />
    </div>
  );
}
