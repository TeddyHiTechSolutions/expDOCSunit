import {
  Download,
  Edit3,
  Eye,
  FileText,
  FolderDown,
  Layers,
  Loader2,
  Printer,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useAutoFitZoom } from '../../hooks/useAutoFitZoom';
import { apiDownloadBlob, apiRequest, triggerBlobDownload } from '../../lib/api';
import { getDocTypeLabel, getStatusAccent } from '../../lib/tradeUtils';
import { useAuthStore } from '../../store/useAuthStore';
import type { DocType, DocumentTemplate, ExportDocument, LinkedExportDocuments } from '../../types/domain';
import { Button, Dialog, DialogContent } from '../ui/primitives';
import { A4DocumentPreview } from './A4DocumentPreview';

export interface PreviewTarget {
  docType: DocType;
  id: number;
  documentNumber: string;
  status: string;
}

export function DocumentPreviewModal({
  target,
  onClose,
  onOpenStudio,
}: {
  target: PreviewTarget | null;
  onClose: () => void;
  onOpenStudio: (docType: DocType, id: number) => void;
}) {
  const can = useAuthStore((s) => s.can);

  const [currentTarget, setCurrentTarget] = useState<PreviewTarget | null>(target);
  const [doc, setDoc] = useState<ExportDocument | null>(null);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [loadingDoc, setLoadingDoc] = useState(false);

  const [mode, setMode] = useState<'sheet' | 'pdf'>('sheet');
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  useEffect(() => {
    setCurrentTarget(target);
  }, [target]);

  useEffect(() => {
    if (!currentTarget) {
      setDoc(null);
      setMode('sheet');
      return;
    }

    let active = true;
    setLoadingDoc(true);
    setMode('sheet');

    (async () => {
      try {
        const [loadedDoc, loadedTemplates] = await Promise.all([
          apiRequest<ExportDocument>(`/api/documents/${currentTarget.docType}/${currentTarget.id}`),
          templates.length
            ? Promise.resolve(templates)
            : apiRequest<DocumentTemplate[]>('/api/templates'),
        ]);
        if (!active) return;
        setDoc(loadedDoc);
        if (!templates.length) setTemplates(loadedTemplates);
      } catch (err: any) {
        if (active) {
          toast.error(err.message || 'Failed to load document preview');
        }
      } finally {
        if (active) setLoadingDoc(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [currentTarget]);

  // Revoke any active PDF object URL when target changes or modal unmounts
  useEffect(() => {
    return () => {
      if (pdfUrl) {
        URL.revokeObjectURL(pdfUrl);
      }
    };
  }, [pdfUrl]);

  // Clear cached PDF URL whenever target changes
  useEffect(() => {
    setPdfUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [target?.docType, target?.id]);

  const activeTemplate: DocumentTemplate = useMemo(() => {
    if (doc) {
      const matched = templates.find((t) => t.id === doc.templateId);
      if (matched) return matched;
      const defaultForType = templates.find((t) => t.docType === doc.docType && t.isDefault);
      if (defaultForType) return defaultForType;
      const firstForType = templates.find((t) => t.docType === doc.docType);
      if (firstForType) return firstForType;
    }
    return {
      id: 0,
      name: 'Modern Minimalist Corporate',
      docType: target?.docType || 'PI',
      orientation: 'portrait',
      logoPlacement: 'left',
      headerTitle: getDocTypeLabel(target?.docType || 'PI').toUpperCase(),
      companyInfoDisplay: {
        showLogo: true,
        showRegistration: true,
        showTin: true,
        showLicense: true,
        showWebsite: true,
        showEmail: true,
        showPhone: true,
      },
      tableStyle: 'minimal',
      fontFamily: 'DM Sans',
      fontSize: 10,
      primaryColor: '#0F172A',
      accentColor: '#1D4ED8',
      marginTop: 40,
      marginRight: 38,
      marginBottom: 44,
      marginLeft: 38,
      signaturePosition: 'right',
      stampPosition: 'left',
      showPageNumbers: true,
      repeatTableHeaders: true,
      defaultTerms: '',
      defaultDeclaration: '',
      footerNotes: '',
      isDefault: true,
      createdAt: '',
      updatedAt: '',
    };
  }, [doc, templates, target?.docType]);

  const sheetWidthPx = activeTemplate.orientation === 'landscape' ? 1122 : 794;
  const { containerRef, zoom, isManual, zoomIn, zoomOut, resetFit } = useAutoFitZoom({
    contentWidthPx: sheetWidthPx,
    horizontalPadding: 40,
    maxAutoZoom: 0.92,
    active: Boolean(target) && mode === 'sheet',
  });

  const handleSwitchMode = async (nextMode: 'sheet' | 'pdf') => {
    setMode(nextMode);
    if (nextMode === 'pdf' && currentTarget && !pdfUrl) {
      setLoadingPdf(true);
      try {
        const blob = await apiDownloadBlob(`/api/documents/${currentTarget.docType}/${currentTarget.id}/pdf`);
        const url = URL.createObjectURL(blob);
        setPdfUrl(url);
      } catch (err: any) {
        toast.error(err.message || 'Could not render vector PDF');
        setMode('sheet');
      } finally {
        setLoadingPdf(false);
      }
    }
  };

  const handlePrint = () => {
    if (!doc) return;
    if (mode !== 'sheet') {
      setMode('sheet');
      setTimeout(() => window.print(), 120);
    } else {
      window.print();
    }
  };

  const handleDownloadPdf = async () => {
    if (!currentTarget) return;
    setDownloadingPdf(true);
    try {
      const blob = await apiDownloadBlob(`/api/documents/${currentTarget.docType}/${currentTarget.id}/pdf`);
      triggerBlobDownload(blob, `${currentTarget.documentNumber}.pdf`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to download PDF');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadDossier = async () => {
    if (!currentTarget) return;
    const toastId = toast.loading('Preparing 3-document export dossier...');
    try {
      const linked = await apiRequest<LinkedExportDocuments>(
        `/api/documents/${currentTarget.docType}/${currentTarget.id}/linked`
      );
      const docsToDownload: ExportDocument[] = [];
      if (linked.PI) docsToDownload.push(linked.PI);
      if (linked.CI) docsToDownload.push(linked.CI);
      if (linked.PL) docsToDownload.push(linked.PL);

      if (docsToDownload.length === 0) {
        const blob = await apiDownloadBlob(`/api/documents/${currentTarget.docType}/${currentTarget.id}/pdf`);
        triggerBlobDownload(blob, `${currentTarget.documentNumber}.pdf`);
        toast.success(`Downloaded ${currentTarget.documentNumber}.pdf`, { id: toastId });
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

  const st = getStatusAccent(doc?.status || currentTarget?.status || 'Draft');

  const linkedDocs = doc?.linkedDocuments;

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={
          currentTarget
            ? `${getDocTypeLabel(currentTarget.docType)} Preview — ${currentTarget.documentNumber}`
            : 'Document Preview'
        }
        description={
          doc
            ? `${doc.exporterSnapshot.name} → ${doc.buyerSnapshot.companyName} · v${doc.version} · ${st.label}`
            : 'Inspect formatted A4 export layout or server-rendered vector PDF.'
        }
        overlayClassName="no-print"
        headerClassName="no-print mb-2.5 sm:mb-3 pb-2.5 sm:pb-3"
        className="w-[calc(100vw-1rem)] sm:w-[94vw] max-w-6xl h-[92dvh] flex flex-col p-3 sm:p-5 print:static print:transform-none print:max-h-none print:h-auto print:overflow-visible print:border-0 print:shadow-none print:p-0 print:w-full print:max-w-none print:bg-white"
      >
        {/* Preview Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pb-3 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1 rounded-md bg-slate-100 p-1 border border-slate-200 max-w-full overflow-x-auto">
              <button
                type="button"
                onClick={() => handleSwitchMode('sheet')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 sm:px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  mode === 'sheet'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>A4 Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('pdf')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 sm:px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  mode === 'pdf'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Vector PDF</span>
              </button>
            </div>

            {/* Export Dossier Switcher Tabs */}
            {linkedDocs && (
              <div className="inline-flex items-center gap-1 rounded-md bg-slate-100 p-1 border border-slate-200">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-1 hidden sm:inline">
                  Dossier:
                </span>
                {(['PI', 'CI', 'PL'] as DocType[]).map((dt) => {
                  const sibling = linkedDocs[dt];
                  if (!sibling) return null;
                  const isCurrent = currentTarget?.id === sibling.id;
                  return (
                    <button
                      key={dt}
                      type="button"
                      onClick={() =>
                        setCurrentTarget({
                          docType: sibling.docType,
                          id: sibling.id,
                          documentNumber: sibling.documentNumber,
                          status: sibling.status,
                        })
                      }
                      className={`px-2 py-0.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                        isCurrent
                          ? 'bg-blue-600 text-white font-bold shadow-xs'
                          : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                      }`}
                    >
                      {dt}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            {mode === 'sheet' && (
              <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs text-slate-700">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  title="Zoom Out"
                  onClick={zoomOut}
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </Button>
                <span className="font-mono w-10 text-center tabular-nums">
                  {Math.round(zoom * 100)}%
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  title="Zoom In"
                  onClick={zoomIn}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </Button>
                {isManual && (
                  <button
                    type="button"
                    onClick={resetFit}
                    className="px-1.5 py-0.5 rounded text-[11px] font-medium text-blue-700 hover:bg-blue-50 cursor-pointer"
                    title="Auto-fit sheet width"
                  >
                    Fit
                  </button>
                )}
              </div>
            )}

            <Button variant="outline" size="sm" onClick={handlePrint} disabled={!doc || loadingDoc}>
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Print A4</span>
              <span className="sm:hidden">Print</span>
            </Button>

            {can('Documents', 'Download') && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadPdf}
                  loading={downloadingPdf}
                  disabled={!currentTarget}
                >
                  <Download className="h-3.5 w-3.5 text-blue-700" />
                  <span className="hidden sm:inline">Download PDF</span>
                  <span className="sm:hidden">PDF</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadDossier}
                  disabled={!currentTarget}
                  className="text-teal-700 border-teal-200 hover:bg-teal-50"
                  title="Download all 3 documents of this export"
                >
                  <FolderDown className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Download Dossier (3 Docs)</span>
                  <span className="sm:hidden">Dossier</span>
                </Button>
              </>
            )}

            {currentTarget && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  const t = currentTarget;
                  onClose();
                  onOpenStudio(t.docType, t.id);
                }}
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {doc?.status === 'Issued' || !can('Documents', 'Edit')
                    ? 'View in Studio'
                    : 'Edit in Studio'}
                </span>
                <span className="sm:hidden">
                  {doc?.status === 'Issued' || !can('Documents', 'Edit') ? 'Open' : 'Edit'}
                </span>
              </Button>
            )}
          </div>
        </div>

        {/* Preview Canvas */}
        <div
          ref={containerRef}
          className="flex-1 min-h-0 mt-2.5 sm:mt-3 rounded-md border border-slate-200 bg-slate-200/70 overflow-auto p-2 sm:p-5 print:mt-0 print:border-0 print:bg-white print:p-0 print:overflow-visible"
        >
          {loadingDoc ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center gap-2 text-xs text-slate-600">
              <Loader2 className="h-5 w-5 animate-spin text-blue-700" />
              <span>Loading document preview...</span>
            </div>
          ) : mode === 'pdf' ? (
            loadingPdf ? (
              <div className="h-full min-h-[240px] flex flex-col items-center justify-center gap-2 text-xs text-slate-600">
                <Loader2 className="h-5 w-5 animate-spin text-blue-700" />
                <span>Rendering server-side A4 PDF...</span>
              </div>
            ) : pdfUrl ? (
              <iframe
                src={pdfUrl}
                title={`PDF Preview — ${target?.documentNumber || ''}`}
                className="w-full h-full min-h-[420px] sm:min-h-[640px] rounded border border-slate-300 bg-white"
              />
            ) : (
              <div className="h-full min-h-[240px] flex items-center justify-center text-xs text-slate-500">
                PDF preview unavailable.
              </div>
            )
          ) : doc ? (
            <div className="mx-auto w-fit">
              <A4DocumentPreview doc={doc} template={activeTemplate} zoom={zoom} />
            </div>
          ) : (
            <div className="h-full min-h-[240px] flex items-center justify-center text-xs text-slate-500">
              Document could not be loaded.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
