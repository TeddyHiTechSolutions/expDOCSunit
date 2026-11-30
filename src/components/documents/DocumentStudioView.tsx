import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileCheck2,
  FolderDown,
  Image as ImageIcon,
  Layers,
  Loader2,
  PackageCheck,
  Plus,
  Printer,
  Save,
  Send,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useAutoFitZoom } from '../../hooks/useAutoFitZoom';
import { apiDownloadBlob, apiRequest, triggerBlobDownload } from '../../lib/api';
import { calculateDocumentTotals, formatCurrency, formatNumber, getDocTypeLabel } from '../../lib/tradeUtils';
import { useAuthStore } from '../../store/useAuthStore';
import type {
  BankAccount,
  Buyer,
  Company,
  CurrencyItem,
  DocType,
  DocumentAttachment,
  DocumentLineItem,
  DocumentTemplate,
  ExportDocument,
  LinkedExportDocuments,
  Product,
  SystemSettings,
  UnitOfMeasure,
} from '../../types/domain';
import { Button, ConfirmDialog, Dialog, DialogContent, Input, Label, SearchableSelect, Select, Switch, Textarea } from '../ui/primitives';
import { A4DocumentPreview } from './A4DocumentPreview';

interface DocumentStudioProps {
  docType: DocType;
  documentId?: number | null;
  onBack: () => void;
  onSaved: (saved: ExportDocument) => void;
  onOpenStudio?: (docType: DocType, id?: number) => void;
}

type StudioStep = 'parties' | 'shipment' | 'items' | 'finance' | 'customize';

export function DocumentStudioView({ docType, documentId, onBack, onSaved, onOpenStudio }: DocumentStudioProps) {
  const can = useAuthStore((s) => s.can);
  const user = useAuthStore((s) => s.user);
  const isAdmin =
    Boolean(user?.roles.some((r) => r.code === 'SUPER_ADMIN' || r.code === 'ADMIN')) &&
    can('Documents', 'Delete');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'editor' | 'preview'>('editor');
  const [activeTab, setActiveTab] = useState<StudioStep>('parties');

  // Progressive disclosure toggles for novice friendliness
  const [showAdvancedParties, setShowAdvancedParties] = useState(false);
  const [showAdvancedShipping, setShowAdvancedShipping] = useState(false);
  const [showBankOverrides, setShowBankOverrides] = useState(false);
  const [expandedItemDetails, setExpandedItemDetails] = useState<Record<number, boolean>>({});

  const [companies, setCompanies] = useState<Company[]>([]);
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [units, setUnits] = useState<UnitOfMeasure[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);

  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [doc, setDoc] = useState<ExportDocument | null>(null);
  const [linkedDocs, setLinkedDocs] = useState<LinkedExportDocuments | null>(null);
  const [switchingDoc, setSwitchingDoc] = useState(false);
  const [selectedCatalogProductId, setSelectedCatalogProductId] = useState('');
  const [attachments, setAttachments] = useState<DocumentAttachment[]>([]);
  const [attachmentsBusy, setAttachmentsBusy] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<DocumentAttachment | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        setLoading(true);
        const [compRes, buyRes, prodRes, bankRes, tplRes, lookupRes, setRes] = await Promise.all([
          apiRequest<Company[]>('/api/companies'),
          apiRequest<Buyer[]>('/api/buyers'),
          apiRequest<Product[]>('/api/products'),
          apiRequest<BankAccount[]>('/api/bank-accounts'),
          apiRequest<DocumentTemplate[]>('/api/templates'),
          apiRequest<{ units: UnitOfMeasure[]; currencies: CurrencyItem[] }>('/api/lookups'),
          apiRequest<{ settings: SystemSettings }>('/api/settings'),
        ]);

        if (!mounted) return;
        const activeCompanies = compRes;
        const activeBuyers = buyRes;
        const activeProducts = prodRes.filter((p) => p.status === 'Active');
        const activeBanks = bankRes.filter((b) => b.status === 'Active');
        const typeTemplates = tplRes.filter((t) => t.docType === docType);

        setCompanies(activeCompanies);
        setBuyers(activeBuyers);
        setProducts(activeProducts);
        setBankAccounts(activeBanks);
        setTemplates(typeTemplates);
        setUnits(lookupRes.units.filter((u) => u.isActive));
        setCurrencies(lookupRes.currencies.filter((c) => c.isActive));
        setSettings(setRes.settings);

        if (documentId) {
          const loaded = await apiRequest<ExportDocument>(`/api/documents/${docType}/${documentId}`);
          if (mounted) {
            setDoc(loaded);
            if (loaded.linkedDocuments) {
              setLinkedDocs(loaded.linkedDocuments);
            }
          }
        } else {
          const defComp = activeCompanies[0];
          const defBuyer = activeBuyers[0];
          const defBank = activeBanks[0] || null;
          const defTpl = typeTemplates.find((t) => t.isDefault) || typeTemplates[0];
          const defProd = activeProducts[0];
          const today = new Date().toISOString().slice(0, 10);
          const expiry = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

          const initialItems: DocumentLineItem[] = defProd
            ? [
                {
                  lineOrder: 1,
                  productId: defProd.id,
                  productName: defProd.name,
                  description: defProd.description,
                  hsCode: defProd.hsCode,
                  countryOfOrigin: defProd.countryOfOrigin,
                  quantity: 1,
                  unit: defProd.unitCode,
                  unitPrice: defProd.defaultUnitPrice,
                  totalAmount: defProd.defaultUnitPrice,
                  packageNumber: 'PKG-01',
                  packagingType: defProd.packagingType || 'Export Carton',
                  numberOfPackages: 1,
                  netWeight: defProd.netWeightPerUnit || 10,
                  grossWeight: defProd.grossWeightPerUnit || 12,
                  dimensions: '100 x 80 x 60 cm',
                  volumeCbm: 0.48,
                },
              ]
            : [];

          const draftCurrency = 'USD';
          const totals = calculateDocumentTotals({
            items: initialItems,
            discount: 0,
            freightCharges: 0,
            insuranceCharges: 0,
            otherCharges: 0,
            taxRate: setRes.settings.defaultTaxRate || 0,
            currency: draftCurrency,
          });

          const defaultOrigin = setRes.settings.defaultCountryOfOrigin || 'Djubuti';
          const defaultDestination = setRes.settings.defaultCountryOfDestination || 'Ethiopia';
          const defaultDelivery = setRes.settings.defaultPlaceOfDelivery || 'Mojo';

          setDoc({
            id: 0,
            docType,
            documentNumber: '',
            status: 'Draft',
            version: 1,
            companyId: defComp?.id || 0,
            buyerId: defBuyer?.id || 0,
            bankAccountId: defBank?.id || null,
            templateId: defTpl?.id || null,
            sourceDocType: null,
            sourceDocId: null,
            issueDate: today,
            expiryDate: docType === 'PI' ? expiry : null,
            estimatedShipmentDate: docType === 'PI' ? expiry : null,
            shipmentDate: docType === 'CI' ? today : null,
            buyerReference: '',
            quotationReference: '',
            exportReference: '',
            proformaReference: '',
            commercialInvoiceReference: '',
            purchaseOrderNumber: '',
            countryOfOrigin: defaultOrigin,
            countryOfDestination: defaultDestination,
            portOfLoading: '',
            portOfDischarge: '',
            placeOfDelivery: defaultDelivery,
            modeOfTransport: setRes.settings.shippingMethodsList?.[0] || 'Ocean Freight (FCL)',
            incoterms: 'FOB',
            paymentTerms: setRes.settings.paymentTermsList?.[0] || '30% Advance T/T, 70% Against Copy of B/L',
            currency: draftCurrency,
            billOfLadingNumber: '',
            containerNumber: '',
            sealNumber: '',
            documentHeading: defTpl?.headerTitle || getDocTypeLabel(docType).toUpperCase(),
            sectionOrder: ['header', 'parties', 'shipment', 'items', 'totals', 'bank', 'terms', 'signatures'],
            hiddenSections: {},
            customFields: [],
            exporterSnapshot: defComp
              ? {
                  name: defComp.name,
                  tin: defComp.tin,
                  logoUrl: defComp.logoUrl,
                  address: defComp.address,
                  phoneNumbers: defComp.phoneNumbers.map((p) => p.phoneNumber),
                  phone: defComp.phoneNumbers.map((p) => p.phoneNumber).join(', '),
                  city: defComp.city,
                  country: defComp.country,
                  email: defComp.email,
                  website: defComp.website,
                }
              : ({} as any),
            buyerSnapshot: defBuyer
              ? {
                  companyName: defBuyer.companyName,
                  tin: defBuyer.tin,
                  phoneNumbers: defBuyer.phoneNumbers.map((p) => p.phoneNumber),
                  phone: defBuyer.phoneNumbers.map((p) => p.phoneNumber).join(', '),
                  city: defBuyer.city,
                  country: defBuyer.country,
                  email: defBuyer.email,
                }
              : ({} as any),
            bankSnapshot: defBank
              ? {
                  accountName: defBank.accountName,
                  accountNumber: defBank.accountNumber,
                  bankName: defBank.bankName,
                  bankAddress: defBank.bankAddress,
                  iban: defBank.iban,
                  swiftBic: defBank.swiftBic,
                  currency: defBank.currency,
                }
              : null,
            items: totals.items,
            subtotal: totals.subtotal,
            discount: 0,
            freightCharges: 0,
            insuranceCharges: 0,
            otherCharges: 0,
            otherChargesLabel: 'Other Charges',
            taxRate: setRes.settings.defaultTaxRate || 0,
            taxAmount: totals.taxAmount,
            grandTotal: totals.grandTotal,
            amountInWords: totals.amountInWords,
            totalPackages: totals.totalPackages,
            totalQuantity: totals.totalQuantity,
            totalNetWeight: totals.totalNetWeight,
            totalGrossWeight: totals.totalGrossWeight,
            totalVolumeCbm: totals.totalVolumeCbm,
            notes: '',
            termsAndConditions: defTpl?.defaultTerms || '',
            declarationText: defTpl?.defaultDeclaration || '',
            shippingMarks: '',
            handlingInstructions: 'Keep dry. Handle with care.',
            remarks: '',
            createdBy: 0,
            approvedBy: null,
            approvedAt: null,
            issuedAt: null,
            createdAt: '',
            updatedAt: '',
          });
        }
      } catch (err: any) {
        toast.error(err.message || 'Failed to load document editor');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [docType, documentId]);

  useEffect(() => {
    if (!doc?.id) {
      setAttachments([]);
      return;
    }
    let active = true;
    apiRequest<DocumentAttachment[]>(`/api/documents/${doc.docType}/${doc.id}/attachments`)
      .then((rows) => {
        if (active) setAttachments(rows);
      })
      .catch(() => {
        if (active) setAttachments([]);
      });
    return () => {
      active = false;
    };
  }, [doc?.id, doc?.docType]);

  useEffect(() => {
    if (!doc?.id) {
      setLinkedDocs(null);
      return;
    }
    let active = true;
    apiRequest<LinkedExportDocuments>(`/api/documents/${doc.docType}/${doc.id}/linked`)
      .then((res) => {
        if (active) setLinkedDocs(res);
      })
      .catch(() => {
        if (active) setLinkedDocs(null);
      });
    return () => {
      active = false;
    };
  }, [doc?.id, doc?.docType]);

  const activeTemplate = useMemo<DocumentTemplate>(() => {
    const found = templates.find((t) => t.id === doc?.templateId) || templates.find((t) => t.isDefault) || templates[0];
    return (
      found || {
        id: 1,
        name: 'Modern Minimalist Corporate',
        docType,
        orientation: 'portrait',
        logoPlacement: 'left',
        headerTitle: getDocTypeLabel(docType).toUpperCase(),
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
      }
    );
  }, [templates, doc?.templateId, docType]);

  const sheetWidthPx = activeTemplate.orientation === 'landscape' ? 1122 : 794;
  const { containerRef, zoom, isManual, zoomIn, zoomOut, resetFit } = useAutoFitZoom({
    contentWidthPx: sheetWidthPx,
    horizontalPadding: 48,
    maxAutoZoom: 0.92,
    active: !loading && Boolean(doc),
  });

  if (loading || !doc) {
    return <div className="p-8 text-sm text-slate-500">Opening document editor...</div>;
  }

  const isLocked = doc.status === 'Issued' || doc.status === 'Cancelled';

  const steps: Array<{ key: StudioStep; label: string; short: string; done?: boolean }> = [
    {
      key: 'parties',
      label: '1. Who & Dates',
      short: '1. Who',
      done: Boolean(doc.companyId && doc.buyerId && doc.issueDate),
    },
    {
      key: 'shipment',
      label: '2. Shipping',
      short: '2. Shipping',
      done: Boolean(doc.countryOfOrigin && doc.countryOfDestination),
    },
    {
      key: 'items',
      label: `3. Products (${doc.items.length})`,
      short: `3. Items (${doc.items.length})`,
      done: doc.items.length > 0,
    },
    {
      key: 'finance',
      label: doc.docType === 'PL' ? '4. Marks & Notes' : '4. Totals & Bank',
      short: doc.docType === 'PL' ? '4. Marks' : '4. Totals',
      done: doc.docType === 'PL' ? true : Boolean(doc.bankAccountId),
    },
    {
      key: 'customize',
      label: '5. Layout & Terms',
      short: '5. Options',
    },
  ];

  const currentStepIdx = steps.findIndex((s) => s.key === activeTab);
  const prevStep = currentStepIdx > 0 ? steps[currentStepIdx - 1] : null;
  const nextStep = currentStepIdx < steps.length - 1 ? steps[currentStepIdx + 1] : null;

  const updateDocWithRecalc = (updater: (prev: ExportDocument) => ExportDocument) => {
    setDoc((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      const calc = calculateDocumentTotals({
        items: next.items,
        discount: next.discount,
        freightCharges: next.freightCharges,
        insuranceCharges: next.insuranceCharges,
        otherCharges: next.otherCharges,
        taxRate: next.taxRate,
        currency: next.currency,
      });
      return {
        ...next,
        ...calc,
      };
    });
  };

  const handleSelectCompany = (companyIdStr: string) => {
    const cid = Number(companyIdStr);
    const comp = companies.find((c) => c.id === cid);
    if (!comp) return;
    const phones = comp.phoneNumbers.map((p) => p.phoneNumber);
    const defBank = bankAccounts[0] || null;
    updateDocWithRecalc((prev) => ({
      ...prev,
      companyId: comp.id,
      countryOfOrigin: prev.countryOfOrigin || comp.country || 'Ethiopia',
      bankAccountId: defBank?.id || null,
      exporterSnapshot: {
        name: comp.name,
        tin: comp.tin,
        logoUrl: comp.logoUrl,
        address: comp.address,
        phoneNumbers: phones,
        phone: phones.join(', '),
        city: comp.city,
        country: comp.country,
        email: comp.email,
        website: comp.website,
      },
      bankSnapshot: defBank
        ? {
            accountName: defBank.accountName,
            accountNumber: defBank.accountNumber,
            bankName: defBank.bankName,
            bankAddress: defBank.bankAddress,
            iban: defBank.iban,
            currency: defBank.currency,
          }
        : prev.bankSnapshot,
    }));
  };

  const handleSelectBuyer = (buyerIdStr: string) => {
    const bid = Number(buyerIdStr);
    const b = buyers.find((x) => x.id === bid);
    if (!b) return;
    const phones = b.phoneNumbers.map((p) => p.phoneNumber);
    updateDocWithRecalc((prev) => ({
      ...prev,
      buyerId: b.id,
      countryOfDestination: prev.countryOfDestination || b.country || 'Ethiopia',
      placeOfDelivery: prev.placeOfDelivery || b.city || 'Mojo',
      buyerSnapshot: {
        companyName: b.companyName,
        tin: b.tin,
        phoneNumbers: phones,
        phone: phones.join(', '),
        city: b.city,
        country: b.country,
        email: b.email,
      },
    }));
  };

  const handleSelectBank = (bankIdStr: string) => {
    const bid = Number(bankIdStr);
    const bk = bankAccounts.find((x) => x.id === bid);
    if (!bk) return;
    updateDocWithRecalc((prev) => ({
      ...prev,
      bankAccountId: bk.id,
      bankSnapshot: {
        accountName: bk.accountName,
        accountNumber: bk.accountNumber,
        bankName: bk.bankName,
        bankAddress: bk.bankAddress,
        iban: bk.iban,
        swiftBic: bk.swiftBic,
        currency: bk.currency,
      },
    }));
  };

  const handleAddCatalogProduct = (prodIdStr: string) => {
    const pid = Number(prodIdStr);
    const p = products.find((x) => x.id === pid);
    if (!p) return;
    updateDocWithRecalc((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          lineOrder: prev.items.length + 1,
          productId: p.id,
          productName: p.name,
          description: p.description,
          hsCode: p.hsCode,
          countryOfOrigin: p.countryOfOrigin,
          quantity: 1,
          unit: p.unitCode,
          unitPrice: p.defaultUnitPrice,
          totalAmount: p.defaultUnitPrice,
          packageNumber: `PKG-${String(prev.items.length + 1).padStart(2, '0')}`,
          packagingType: p.packagingType || 'Export Carton',
          numberOfPackages: 1,
          netWeight: p.netWeightPerUnit || 10,
          grossWeight: p.grossWeightPerUnit || 12,
          dimensions: '100 x 80 x 60 cm',
          volumeCbm: 0.48,
        },
      ],
    }));
    setSelectedCatalogProductId('');
  };

  const handleAddCustomRow = () => {
    const newIndex = doc.items.length;
    updateDocWithRecalc((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          lineOrder: prev.items.length + 1,
          productId: null,
          productName: 'Custom Export Item',
          description: '',
          hsCode: '',
          countryOfOrigin: prev.countryOfOrigin,
          quantity: 1,
          unit: 'PCS',
          unitPrice: 0,
          totalAmount: 0,
          packageNumber: `PKG-${String(prev.items.length + 1).padStart(2, '0')}`,
          packagingType: 'Export Carton',
          numberOfPackages: 1,
          netWeight: 0,
          grossWeight: 0,
          dimensions: '',
          volumeCbm: 0,
        },
      ],
    }));
    setExpandedItemDetails((prev) => ({ ...prev, [newIndex]: true }));
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= doc.items.length) return;
    updateDocWithRecalc((prev) => {
      const nextItems = [...prev.items];
      const [moved] = nextItems.splice(idx, 1);
      nextItems.splice(target, 0, moved);
      return { ...prev, items: nextItems };
    });
  };

  const saveDocument = async (): Promise<ExportDocument | null> => {
    if (!doc.companyId || !doc.buyerId) {
      toast.error('Step 1: Please choose both an Exporter Company and a Buyer.');
      setActiveTab('parties');
      return null;
    }
    if (doc.items.length === 0) {
      toast.error('Step 3: Please add at least one product.');
      setActiveTab('items');
      return null;
    }
    setSaving(true);
    const isNew = !doc.id;
    try {
      const saved = doc.id
        ? await apiRequest<ExportDocument>(`/api/documents/${doc.docType}/${doc.id}`, {
            method: 'PUT',
            body: JSON.stringify(doc),
          })
        : await apiRequest<ExportDocument>('/api/documents', {
            method: 'POST',
            body: JSON.stringify(doc),
          });
      setDoc(saved);
      if (saved.linkedDocuments) {
        setLinkedDocs(saved.linkedDocuments);
      }
      onSaved(saved);
      if (isNew) {
        toast.success(
          `Export dossier created! All 3 documents (PI, CI, PL) generated simultaneously under ref ${saved.exportReference || ''}.`
        );
      } else {
        toast.success(
          `${saved.documentNumber} saved (shared fields synchronized across linked PI, CI, and PL)`
        );
      }
      return saved;
    } catch (err: any) {
      toast.error(err.message || 'Failed to save document');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchToLinked = async (targetType: DocType, targetId?: number | null) => {
    if (!targetId || targetId === doc?.id) return;
    if (saving || switchingDoc) return;
    setSwitchingDoc(true);
    try {
      if (!isLocked && can('Documents', 'Edit')) {
        await saveDocument();
      }
      if (onOpenStudio) {
        onOpenStudio(targetType, targetId);
      } else {
        onSaved({ ...doc!, docType: targetType, id: targetId });
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to switch document');
    } finally {
      setSwitchingDoc(false);
    }
  };

  const handleDownloadDossier = async () => {
    let target = doc;
    if (!target.id) {
      const saved = await saveDocument();
      if (!saved) return;
      target = saved;
    }
    const toastId = toast.loading('Preparing 3-document export dossier...');
    try {
      const linked = await apiRequest<LinkedExportDocuments>(`/api/documents/${target.docType}/${target.id}/linked`);
      const docsToDownload: ExportDocument[] = [];
      if (linked.PI) docsToDownload.push(linked.PI);
      if (linked.CI) docsToDownload.push(linked.CI);
      if (linked.PL) docsToDownload.push(linked.PL);

      if (docsToDownload.length === 0) {
        const blob = await apiDownloadBlob(`/api/documents/${target.docType}/${target.id}/pdf`);
        triggerBlobDownload(blob, `${target.documentNumber}.pdf`);
        toast.success(`Downloaded ${target.documentNumber}.pdf`, { id: toastId });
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

  const handleStatusTransition = async (action: 'submit' | 'approve' | 'issue') => {
    let targetDoc = doc;
    if (!isLocked) {
      const saved = await saveDocument();
      if (!saved) return;
      targetDoc = saved;
    }
    try {
      const updated = await apiRequest<ExportDocument>(
        `/api/documents/${targetDoc.docType}/${targetDoc.id}/status`,
        {
          method: 'POST',
          body: JSON.stringify({ action }),
        }
      );
      setDoc(updated);
      onSaved(updated);
      toast.success(`${updated.documentNumber} is now ${updated.status}`);
    } catch (err: any) {
      toast.error(err.message || 'Status update failed');
    }
  };

  const handlePreviewPdf = async () => {
    try {
      const blob = await apiDownloadBlob('/api/documents/preview-pdf', {
        method: 'POST',
        body: JSON.stringify({ document: doc }),
      });
      const url = URL.createObjectURL(blob);
      setPdfPreviewUrl(url);
    } catch (err: any) {
      toast.error(err.message || 'Could not generate PDF preview');
    }
  };

  const handleDownloadPdf = async () => {
    let target = doc;
    if (!target.id) {
      const saved = await saveDocument();
      if (!saved) return;
      target = saved;
    }
    try {
      const blob = await apiDownloadBlob(`/api/documents/${target.docType}/${target.id}/pdf`);
      triggerBlobDownload(blob, `${target.documentNumber}.pdf`);
    } catch (err: any) {
      toast.error(err.message || 'PDF download failed');
    }
  };

  const handleDeleteDocument = async () => {
    if (!doc.id) return;
    try {
      await apiRequest(`/api/documents/${doc.docType}/${doc.id}`, { method: 'DELETE' });
      toast.success(`Deleted ${doc.documentNumber}`);
      onBack();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete document');
    }
  };

  const handleUploadAttachment = async (file: File) => {
    let targetDoc = doc;
    if (!targetDoc.id) {
      const saved = await saveDocument();
      if (!saved) return;
      targetDoc = saved;
    }
    setAttachmentsBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const created = await apiRequest<DocumentAttachment>(
        `/api/documents/${targetDoc.docType}/${targetDoc.id}/attachments`,
        { method: 'POST', body: fd }
      );
      setAttachments((prev) => [created, ...prev]);
      toast.success(`Saved "${created.fileName}" to MySQL database`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to upload document image');
    } finally {
      setAttachmentsBusy(false);
    }
  };

  const handleReplaceAttachment = async (attachmentId: number, file: File) => {
    setAttachmentsBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const updated = await apiRequest<DocumentAttachment>(
        `/api/documents/attachments/${attachmentId}`,
        { method: 'PUT', body: fd }
      );
      setAttachments((prev) => prev.map((a) => (a.id === attachmentId ? { ...a, ...updated } : a)));
      toast.success(`Updated "${updated.fileName}"`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update document image');
    } finally {
      setAttachmentsBusy(false);
    }
  };

  const handleDeleteAttachment = async (attachmentId: number) => {
    setAttachmentsBusy(true);
    try {
      await apiRequest(`/api/documents/attachments/${attachmentId}`, { method: 'DELETE' });
      setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
      toast.success('Document image removed');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete document image');
    } finally {
      setAttachmentsBusy(false);
    }
  };

  const companyBankOptions = bankAccounts.filter((b) => b.status === 'Active' || b.id === doc.bankAccountId);

  return (
    <div className="flex flex-col min-h-[calc(100dvh-56px)] lg:h-[calc(100dvh-56px)] bg-slate-100">
      {/* Export Dossier Switcher Ribbon */}
      <div className="no-print bg-slate-900 text-white px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2.5 shrink-0 border-b border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-blue-600/30 text-blue-300 border border-blue-500/40 text-[11px] font-semibold tracking-wide uppercase">
            <Layers className="h-3 w-3 shrink-0" />
            <span>Export Dossier (3-in-1)</span>
          </div>
          {doc.exportReference ? (
            <span className="font-mono text-xs text-slate-300">
              Ref: <span className="text-white font-semibold">{doc.exportReference}</span>
            </span>
          ) : (
            <span className="text-xs text-blue-200 flex items-center gap-1 font-medium">
              <PackageCheck className="h-3.5 w-3.5 text-blue-400 shrink-0" />
              <span>Creates PI + CI + PL package simultaneously</span>
            </span>
          )}
        </div>

        {/* 3 Document Switcher Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5">
          {(['PI', 'CI', 'PL'] as DocType[]).map((type) => {
            const isCurrent = doc.docType === type;
            const linkedDoc = linkedDocs ? linkedDocs[type] : (isCurrent ? doc : null);
            const docNum = linkedDoc?.documentNumber || (isCurrent ? (doc.documentNumber || 'New Draft') : `${type} (Pending)`);
            const docStatus = linkedDoc?.status || (isCurrent ? doc.status : 'Draft');
            const canSwitch = Boolean(linkedDoc?.id && linkedDoc.id !== doc.id);

            return (
              <button
                key={type}
                type="button"
                disabled={!canSwitch || switchingDoc}
                onClick={() => canSwitch && handleSwitchToLinked(type, linkedDoc?.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs transition-all ${
                  isCurrent
                    ? 'bg-blue-600 text-white shadow-xs ring-1 ring-blue-400 font-bold cursor-default'
                    : canSwitch
                    ? 'bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700 cursor-pointer'
                    : 'bg-slate-800/50 text-slate-500 border border-slate-800/40 cursor-not-allowed opacity-60'
                }`}
                title={canSwitch ? `Switch to ${getDocTypeLabel(type)} (${docNum})` : undefined}
              >
                <span className="font-bold">{type}</span>
                <span className="hidden sm:inline font-mono text-[11px] opacity-80 truncate max-w-[120px]">{docNum}</span>
                {linkedDoc && (
                  <span className={`text-[10px] px-1 py-0.2 rounded font-normal ${
                    docStatus === 'Issued' ? 'bg-emerald-500/20 text-emerald-300' :
                    docStatus === 'Approved' ? 'bg-teal-500/20 text-teal-300' :
                    'bg-slate-700 text-slate-300'
                  }`}>
                    {docStatus}
                  </span>
                )}
              </button>
            );
          })}

          {Boolean(doc.id) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDownloadDossier}
              className="h-7 px-2 text-xs text-teal-300 hover:text-white hover:bg-teal-900/40 border border-teal-500/30 ml-1"
              title="Download all 3 documents (PI, CI, PL) as PDFs"
            >
              <FolderDown className="h-3.5 w-3.5 text-teal-400 mr-1" />
              <span className="hidden sm:inline">Dossier PDFs</span>
            </Button>
          )}
        </div>
      </div>

      {/* Studio Action Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 bg-white border-b border-slate-200 px-3 sm:px-5 py-2.5 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Button variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Documents</span>
          </Button>
          <div className="h-4 w-px bg-slate-200 shrink-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-semibold text-slate-900">
              <span className="truncate">{getDocTypeLabel(doc.docType)}</span>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-blue-700">{doc.documentNumber || 'New Draft'}</span>
              <span className="text-slate-400">·</span>
              <span className="text-xs font-medium text-slate-600">{doc.status}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={handlePreviewPdf}>
            <Eye className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Preview PDF</span>
            <span className="sm:hidden">PDF</span>
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownloadPdf}>
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Download</span>
          </Button>
          <Button variant="outline" size="sm" title="Print" aria-label="Print document" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Print</span>
          </Button>

          {!isLocked && can('Documents', 'Edit') && (
            <Button
              variant="default"
              size="sm"
              loading={saving}
              onClick={saveDocument}
              title={!doc.id ? 'Creates PI, CI, and PL together' : 'Saves and synchronizes shared fields to linked documents'}
            >
              {!doc.id ? <PackageCheck className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
              <span className="hidden md:inline">
                {!doc.id ? 'Save Export Dossier (PI + CI + PL)' : 'Save & Sync Dossier'}
              </span>
              <span className="md:hidden">{!doc.id ? 'Save Dossier' : 'Save'}</span>
            </Button>
          )}

          {!isLocked && settings?.requireApproval && doc.status === 'Draft' && (
            <Button variant="primary" size="sm" onClick={() => handleStatusTransition('submit')}>
              <Send className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Submit for Approval</span>
              <span className="sm:hidden">Submit</span>
            </Button>
          )}

          {!isLocked && doc.status === 'Pending Approval' && can('Documents', 'Approve') && (
            <Button variant="accent" size="sm" onClick={() => handleStatusTransition('approve')}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Approve</span>
            </Button>
          )}

          {!isLocked && (!settings?.requireApproval || doc.status === 'Approved' || can('Documents', 'Approve')) && (
            <Button variant="primary" size="sm" onClick={() => handleStatusTransition('issue')}>
              <FileCheck2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Issue Final</span>
              <span className="sm:hidden">Issue</span>
            </Button>
          )}

          {Boolean(doc.id) && isAdmin && (
            <Button
              variant="outline"
              size="sm"
              className="text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </Button>
          )}
        </div>
      </div>

      {/* Mobile / Tablet Pane Switcher (< lg) */}
      <div className="no-print lg:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
        <div className="inline-flex w-full rounded-md bg-slate-100 p-1 border border-slate-200">
          <button
            type="button"
            onClick={() => setMobilePane('editor')}
            className={`flex-1 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
              mobilePane === 'editor' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Edit Form
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('preview')}
            className={`flex-1 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
              mobilePane === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Live Page Preview
          </button>
        </div>
      </div>

      {isLocked && (
        <div className="no-print bg-amber-50 border-b border-amber-200 px-4 sm:px-5 py-2 text-xs text-amber-900">
          Locked ({doc.status}). Make a copy from Documents to edit.
        </div>
      )}

      {/* Split-Screen Guided Editor + Live Preview */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* LEFT PANEL: STEP-BY-STEP EDITOR */}
        <div
          className={`no-print lg:col-span-5 bg-white lg:border-r border-slate-200 flex-col min-h-0 ${
            mobilePane === 'editor' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Numbered Step Tabs */}
          <div className="flex items-center gap-1 border-b border-slate-200 px-3 py-2 overflow-x-auto shrink-0 bg-slate-50/70">
            {steps.map((step) => {
              const isActive = activeTab === step.key;
              return (
                <button
                  key={step.key}
                  type="button"
                  onClick={() => setActiveTab(step.key)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                  }`}
                >
                  <span>{step.short}</span>
                  {step.done && !isActive && <Check className="h-3 w-3 text-teal-600 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
            {/* STEP 1: WHO & DATES */}
            {activeTab === 'parties' && (
              <>
                <div className="space-y-4">
                  {!doc.id ? (
                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-900 flex items-start gap-2.5">
                      <PackageCheck className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <div className="font-semibold text-blue-950">Export Package Auto-Generation</div>
                        <p className="text-blue-800 leading-relaxed">
                          Saving will simultaneously create all 3 required export documents (<strong>Proforma Invoice</strong>, <strong>Commercial Invoice</strong>, and <strong>Packing List</strong>) with shared exporter, buyer, product items, and logistics terms.
                        </p>
                      </div>
                    </div>
                  ) : doc.exportReference ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Layers className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                        <span>
                          Dossier Ref: <strong className="font-mono text-slate-900">{doc.exportReference}</strong>
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500">
                        Exporter, buyer, items &amp; shipping changes sync across all 3 docs.
                      </span>
                    </div>
                  ) : null}

                  <div>
                    <Label>From (Your Exporter Company) *</Label>
                    <SearchableSelect
                      value={String(doc.companyId || '')}
                      onChange={handleSelectCompany}
                      disabled={isLocked}
                      placeholder="Select exporter company..."
                      options={companies.map((c) => ({
                        value: String(c.id),
                        label: c.name,
                        sublabel: `${c.city}, ${c.country}`,
                      }))}
                    />
                  </div>

                  <div>
                    <Label>To (Buyer / Importer) *</Label>
                    <SearchableSelect
                      value={String(doc.buyerId || '')}
                      onChange={handleSelectBuyer}
                      disabled={isLocked}
                      placeholder="Search buyer by name, TIN, city, or country..."
                      options={buyers.map((b) => ({
                        value: String(b.id),
                        label: b.companyName,
                        sublabel: `${b.city}, ${b.country} · TIN: ${b.tin || '—'}`,
                      }))}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <Label>Issue Date *</Label>
                      <Input
                        type="date"
                        disabled={isLocked}
                        value={doc.issueDate}
                        onChange={(e) => updateDocWithRecalc((p) => ({ ...p, issueDate: e.target.value }))}
                      />
                    </div>

                    {doc.docType === 'PI' && (
                      <div>
                        <Label>Quote Valid Until (Expiry)</Label>
                        <Input
                          type="date"
                          disabled={isLocked}
                          value={doc.expiryDate || ''}
                          onChange={(e) => updateDocWithRecalc((p) => ({ ...p, expiryDate: e.target.value }))}
                        />
                      </div>
                    )}

                    {doc.docType === 'CI' && (
                      <div>
                        <Label>Shipment Date</Label>
                        <Input
                          type="date"
                          disabled={isLocked}
                          value={doc.shipmentDate || ''}
                          onChange={(e) => updateDocWithRecalc((p) => ({ ...p, shipmentDate: e.target.value }))}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Collapsible Optional Party & Reference Fields */}
                <div className="border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedParties((v) => !v)}
                    className="w-full flex items-center justify-between text-xs font-medium text-slate-700 hover:text-slate-900 py-1 cursor-pointer"
                  >
                    <span>Optional: Buyer edits, template &amp; reference numbers</span>
                    {showAdvancedParties ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>

                  {showAdvancedParties && (
                    <div className="mt-3 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <Label>Document Template</Label>
                          <Select
                            disabled={isLocked}
                            value={String(doc.templateId || '')}
                            onChange={(e) => {
                              const tid = Number(e.target.value);
                              const tpl = templates.find((t) => t.id === tid);
                              updateDocWithRecalc((p) => ({
                                ...p,
                                templateId: tid,
                                documentHeading: tpl?.headerTitle || p.documentHeading,
                              }));
                            }}
                          >
                            {templates.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name} ({t.orientation})
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <Label>Document Heading</Label>
                          <Input
                            disabled={isLocked}
                            value={doc.documentHeading}
                            onChange={(e) => updateDocWithRecalc((p) => ({ ...p, documentHeading: e.target.value }))}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <Label>Buyer Company Name (This Doc Only)</Label>
                          <Input
                            disabled={isLocked}
                            value={doc.buyerSnapshot.companyName || ''}
                            onChange={(e) =>
                              updateDocWithRecalc((p) => ({
                                ...p,
                                buyerSnapshot: { ...p.buyerSnapshot, companyName: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div>
                          <Label>Buyer TIN</Label>
                          <Input
                            disabled={isLocked}
                            value={doc.buyerSnapshot.tin ?? doc.buyerSnapshot.taxRegistrationNumber ?? ''}
                            onChange={(e) =>
                              updateDocWithRecalc((p) => ({
                                ...p,
                                buyerSnapshot: {
                                  ...p.buyerSnapshot,
                                  tin: e.target.value,
                                  taxRegistrationNumber: e.target.value,
                                },
                              }))
                            }
                          />
                        </div>
                        <div>
                          <Label>Buyer City</Label>
                          <Input
                            disabled={isLocked}
                            value={doc.buyerSnapshot.city || ''}
                            onChange={(e) =>
                              updateDocWithRecalc((p) => ({
                                ...p,
                                buyerSnapshot: { ...p.buyerSnapshot, city: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div>
                          <Label>Buyer Country</Label>
                          <Input
                            disabled={isLocked}
                            value={doc.buyerSnapshot.country || ''}
                            onChange={(e) =>
                              updateDocWithRecalc((p) => ({
                                ...p,
                                buyerSnapshot: { ...p.buyerSnapshot, country: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div>
                          <Label>Buyer Email Address</Label>
                          <Input
                            disabled={isLocked}
                            value={doc.buyerSnapshot.email || ''}
                            onChange={(e) =>
                              updateDocWithRecalc((p) => ({
                                ...p,
                                buyerSnapshot: { ...p.buyerSnapshot, email: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div>
                          <Label>Buyer Telephone Number(s)</Label>
                          <Input
                            disabled={isLocked}
                            value={
                              doc.buyerSnapshot.phoneNumbers && doc.buyerSnapshot.phoneNumbers.length > 0
                                ? doc.buyerSnapshot.phoneNumbers.join(', ')
                                : doc.buyerSnapshot.phone || ''
                            }
                            onChange={(e) => {
                              const raw = e.target.value;
                              const list = raw
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean);
                              updateDocWithRecalc((p) => ({
                                ...p,
                                buyerSnapshot: {
                                  ...p.buyerSnapshot,
                                  phone: raw,
                                  phoneNumbers: list,
                                },
                              }));
                            }}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <Label>Document Number (Blank = Auto)</Label>
                          <Input
                            disabled={isLocked || Boolean(doc.id)}
                            placeholder="Auto-generated on save"
                            value={doc.documentNumber}
                            onChange={(e) => updateDocWithRecalc((p) => ({ ...p, documentNumber: e.target.value }))}
                          />
                        </div>

                        {doc.docType === 'PI' && (
                          <>
                            <div>
                              <Label>Buyer Reference</Label>
                              <Input
                                disabled={isLocked}
                                value={doc.buyerReference || ''}
                                onChange={(e) => updateDocWithRecalc((p) => ({ ...p, buyerReference: e.target.value }))}
                              />
                            </div>
                            <div>
                              <Label>Quotation Reference</Label>
                              <Input
                                disabled={isLocked}
                                value={doc.quotationReference || ''}
                                onChange={(e) =>
                                  updateDocWithRecalc((p) => ({ ...p, quotationReference: e.target.value }))
                                }
                              />
                            </div>
                            <div>
                              <Label>Est. Shipment Date</Label>
                              <Input
                                type="date"
                                disabled={isLocked}
                                value={doc.estimatedShipmentDate || ''}
                                onChange={(e) =>
                                  updateDocWithRecalc((p) => ({ ...p, estimatedShipmentDate: e.target.value }))
                                }
                              />
                            </div>
                          </>
                        )}

                        {doc.docType === 'CI' && (
                          <>
                            <div>
                              <Label>Export Reference No.</Label>
                              <Input
                                disabled={isLocked}
                                value={doc.exportReference || ''}
                                onChange={(e) => updateDocWithRecalc((p) => ({ ...p, exportReference: e.target.value }))}
                              />
                            </div>
                            <div>
                              <Label>Proforma Invoice Ref.</Label>
                              <Input
                                disabled={isLocked}
                                value={doc.proformaReference || ''}
                                onChange={(e) =>
                                  updateDocWithRecalc((p) => ({ ...p, proformaReference: e.target.value }))
                                }
                              />
                            </div>
                            <div>
                              <Label>Purchase Order No.</Label>
                              <Input
                                disabled={isLocked}
                                value={doc.purchaseOrderNumber || ''}
                                onChange={(e) =>
                                  updateDocWithRecalc((p) => ({ ...p, purchaseOrderNumber: e.target.value }))
                                }
                              />
                            </div>
                          </>
                        )}

                        {doc.docType === 'PL' && (
                          <>
                            <div>
                              <Label>Commercial Invoice Ref.</Label>
                              <Input
                                disabled={isLocked}
                                value={doc.commercialInvoiceReference || ''}
                                onChange={(e) =>
                                  updateDocWithRecalc((p) => ({ ...p, commercialInvoiceReference: e.target.value }))
                                }
                              />
                            </div>
                            <div>
                              <Label>Proforma Invoice Ref.</Label>
                              <Input
                                disabled={isLocked}
                                value={doc.proformaReference || ''}
                                onChange={(e) =>
                                  updateDocWithRecalc((p) => ({ ...p, proformaReference: e.target.value }))
                                }
                              />
                            </div>
                            <div>
                              <Label>Export Reference No.</Label>
                              <Input
                                disabled={isLocked}
                                value={doc.exportReference || ''}
                                onChange={(e) => updateDocWithRecalc((p) => ({ ...p, exportReference: e.target.value }))}
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* STEP 2: SHIPPING & TERMS */}
            {activeTab === 'shipment' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Country of Origin</Label>
                    <Input
                      disabled={isLocked}
                      value={doc.countryOfOrigin}
                      onChange={(e) => updateDocWithRecalc((p) => ({ ...p, countryOfOrigin: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label>Country of Destination</Label>
                    <Input
                      disabled={isLocked}
                      value={doc.countryOfDestination}
                      onChange={(e) => updateDocWithRecalc((p) => ({ ...p, countryOfDestination: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label>Place of Delivery</Label>
                    <Input
                      disabled={isLocked}
                      value={doc.placeOfDelivery}
                      onChange={(e) => updateDocWithRecalc((p) => ({ ...p, placeOfDelivery: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label>Transport Method</Label>
                    <Select
                      disabled={isLocked}
                      value={doc.modeOfTransport}
                      onChange={(e) => updateDocWithRecalc((p) => ({ ...p, modeOfTransport: e.target.value }))}
                    >
                      {(settings?.shippingMethodsList || ['Ocean Freight (FCL)', 'Air Freight', 'Road Freight']).map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Shipping Terms (Incoterms)</Label>
                    <Select
                      disabled={isLocked}
                      value={doc.incoterms}
                      onChange={(e) => updateDocWithRecalc((p) => ({ ...p, incoterms: e.target.value }))}
                    >
                      {(settings?.incotermsList || ['EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP']).map(
                        (inc) => (
                          <option key={inc} value={inc}>
                            {inc}
                          </option>
                        )
                      )}
                    </Select>
                  </div>
                  {doc.docType !== 'PL' && (
                    <div>
                      <Label>Currency</Label>
                      <Select
                        disabled={isLocked}
                        value={doc.currency}
                        onChange={(e) => updateDocWithRecalc((p) => ({ ...p, currency: e.target.value }))}
                      >
                        {currencies.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} – {c.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  )}
                </div>

                {doc.docType !== 'PL' && (
                  <div>
                    <Label>Payment Terms</Label>
                    <Input
                      disabled={isLocked}
                      list="payment-terms-presets"
                      value={doc.paymentTerms}
                      onChange={(e) => updateDocWithRecalc((p) => ({ ...p, paymentTerms: e.target.value }))}
                    />
                    <datalist id="payment-terms-presets">
                      {(settings?.paymentTermsList || []).map((pt) => (
                        <option key={pt} value={pt} />
                      ))}
                    </datalist>
                  </div>
                )}

                {/* Collapsible Ports & Container Details */}
                <div className="border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedShipping((v) => !v)}
                    className="w-full flex items-center justify-between text-xs font-medium text-slate-700 hover:text-slate-900 py-1 cursor-pointer"
                  >
                    <span>Optional: Ports, B/L &amp; container numbers</span>
                    {showAdvancedShipping ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>

                  {showAdvancedShipping && (
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label>Port of Loading</Label>
                        <Input
                          disabled={isLocked}
                          placeholder="e.g. Djibouti Port"
                          value={doc.portOfLoading}
                          onChange={(e) => updateDocWithRecalc((p) => ({ ...p, portOfLoading: e.target.value }))}
                        />
                      </div>
                      <div>
                        <Label>Port of Discharge</Label>
                        <Input
                          disabled={isLocked}
                          placeholder="e.g. Modjo Dry Port"
                          value={doc.portOfDischarge}
                          onChange={(e) => updateDocWithRecalc((p) => ({ ...p, portOfDischarge: e.target.value }))}
                        />
                      </div>
                      {(doc.docType === 'CI' || doc.docType === 'PL') && (
                        <>
                          <div>
                            <Label>B/L or AWB No.</Label>
                            <Input
                              disabled={isLocked}
                              value={doc.billOfLadingNumber || ''}
                              onChange={(e) =>
                                updateDocWithRecalc((p) => ({ ...p, billOfLadingNumber: e.target.value }))
                              }
                            />
                          </div>
                          <div>
                            <Label>Container Number</Label>
                            <Input
                              disabled={isLocked}
                              value={doc.containerNumber || ''}
                              onChange={(e) =>
                                updateDocWithRecalc((p) => ({ ...p, containerNumber: e.target.value }))
                              }
                            />
                          </div>
                          {doc.docType === 'PL' && (
                            <div>
                              <Label>Seal Number</Label>
                              <Input
                                disabled={isLocked}
                                value={doc.sealNumber || ''}
                                onChange={(e) => updateDocWithRecalc((p) => ({ ...p, sealNumber: e.target.value }))}
                              />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* STEP 3: PRODUCTS / LINE ITEMS */}
            {activeTab === 'items' && (
              <div className="space-y-4">
                {!isLocked && (
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                    <Label className="mb-0">Add Product from Catalog</Label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="flex-1 min-w-0">
                        <SearchableSelect
                          value={selectedCatalogProductId}
                          onChange={handleAddCatalogProduct}
                          placeholder="Search by product name, SKU, or HS Code..."
                          options={products.map((p) => ({
                            value: String(p.id),
                            label: p.name,
                            sublabel:
                              p.units && p.units.length > 1
                                ? `SKU: ${p.sku} · Units: ${p.units
                                    .map((u) => `${u.unitCode} (${formatCurrency(u.unitPrice, p.defaultCurrency)})`)
                                    .join(', ')}`
                                : `SKU: ${p.sku} · ${formatCurrency(p.defaultUnitPrice, p.defaultCurrency)}/${p.unitCode}`,
                          }))}
                        />
                      </div>
                      <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={handleAddCustomRow}>
                        <Plus className="h-3.5 w-3.5" />
                        <span>Custom Item</span>
                      </Button>
                    </div>
                  </div>
                )}

                {doc.items.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                    No products added yet. Use the search box above to add your first item.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {doc.items.map((item, idx) => {
                      const showMore = Boolean(expandedItemDetails[idx]);
                      const linkedProduct = item.productId ? products.find((p) => p.id === item.productId) : undefined;
                      const productUnits =
                        linkedProduct?.units && linkedProduct.units.length > 0 ? linkedProduct.units : [];
                      const configuredCodes = new Set(productUnits.map((u) => u.unitCode));
                      const otherUnits = units.filter((u) => !configuredCodes.has(u.code));

                      return (
                        <div key={idx} className="rounded-md border border-slate-200 bg-white p-3.5 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-mono font-semibold text-slate-500">Item #{idx + 1}</span>
                            {!isLocked && (
                              <div className="flex items-center gap-1">
                                <Button variant="ghost" size="icon" onClick={() => moveItem(idx, -1)} disabled={idx === 0}>
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => moveItem(idx, 1)}
                                  disabled={idx === doc.items.length - 1}
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  title="Remove item"
                                  onClick={() =>
                                    updateDocWithRecalc((p) => ({
                                      ...p,
                                      items: p.items.filter((_, i) => i !== idx),
                                    }))
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                </Button>
                              </div>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="sm:col-span-2">
                              <Label>Product Name</Label>
                              <Input
                                disabled={isLocked}
                                value={item.productName}
                                onChange={(e) =>
                                  updateDocWithRecalc((p) => {
                                    const items = [...p.items];
                                    items[idx] = { ...items[idx], productName: e.target.value };
                                    return { ...p, items };
                                  })
                                }
                              />
                            </div>

                            <div>
                              <Label>Quantity</Label>
                              <Input
                                type="number"
                                min={0}
                                step="any"
                                disabled={isLocked}
                                value={item.quantity}
                                onChange={(e) =>
                                  updateDocWithRecalc((p) => {
                                    const items = [...p.items];
                                    items[idx] = { ...items[idx], quantity: Number(e.target.value) };
                                    return { ...p, items };
                                  })
                                }
                              />
                            </div>

                            <div>
                              <Label>Unit</Label>
                              <Select
                                disabled={isLocked}
                                value={item.unit}
                                onChange={(e) => {
                                  const nextUnitCode = e.target.value;
                                  const matched = productUnits.find((u) => u.unitCode === nextUnitCode);
                                  updateDocWithRecalc((p) => {
                                    const items = [...p.items];
                                    const cur = items[idx];
                                    const qty = Number(cur.quantity) || 1;
                                    items[idx] = {
                                      ...cur,
                                      unit: nextUnitCode,
                                      ...(matched
                                        ? {
                                            unitPrice: matched.unitPrice,
                                            netWeight:
                                              matched.netWeightPerUnit != null
                                                ? Number((qty * matched.netWeightPerUnit).toFixed(3))
                                                : cur.netWeight,
                                            grossWeight:
                                              matched.grossWeightPerUnit != null
                                                ? Number((qty * matched.grossWeightPerUnit).toFixed(3))
                                                : cur.grossWeight,
                                            packagingType: matched.packagingType || cur.packagingType,
                                          }
                                        : {}),
                                    };
                                    return { ...p, items };
                                  });
                                }}
                              >
                                {productUnits.length > 0 ? (
                                  <>
                                    <optgroup label="Product Units">
                                      {productUnits.map((pu) => {
                                        const unitMeta = units.find((u) => u.code === pu.unitCode);
                                        return (
                                          <option key={`pu-${pu.unitCode}`} value={pu.unitCode}>
                                            {pu.unitCode}
                                            {unitMeta ? ` (${unitMeta.name})` : ''}
                                            {` — ${formatCurrency(pu.unitPrice, linkedProduct?.defaultCurrency || doc.currency)}`}
                                            {pu.isDefault ? ' [Default]' : ''}
                                          </option>
                                        );
                                      })}
                                    </optgroup>
                                    {otherUnits.length > 0 && (
                                      <optgroup label="Other Units">
                                        {otherUnits.map((u) => (
                                          <option key={u.code} value={u.code}>
                                            {u.code} ({u.name})
                                          </option>
                                        ))}
                                      </optgroup>
                                    )}
                                  </>
                                ) : (
                                  units.map((u) => (
                                    <option key={u.code} value={u.code}>
                                      {u.code} ({u.name})
                                    </option>
                                  ))
                                )}
                              </Select>
                            </div>

                            {doc.docType !== 'PL' ? (
                              <>
                                <div>
                                  <Label>Unit Price ({doc.currency})</Label>
                                  <Input
                                    type="number"
                                    min={0}
                                    step="any"
                                    disabled={isLocked}
                                    value={item.unitPrice}
                                    onChange={(e) =>
                                      updateDocWithRecalc((p) => {
                                        const items = [...p.items];
                                        items[idx] = { ...items[idx], unitPrice: Number(e.target.value) };
                                        return { ...p, items };
                                      })
                                    }
                                  />
                                </div>
                                <div className="flex flex-col justify-end pb-1.5 text-right">
                                  <span className="text-[11px] text-slate-500">Line Total</span>
                                  <span className="text-sm font-mono font-semibold tabular-nums text-slate-900">
                                    {formatCurrency(item.totalAmount, doc.currency)}
                                  </span>
                                </div>
                              </>
                            ) : (
                              <>
                                <div>
                                  <Label>No. of Packages</Label>
                                  <Input
                                    type="number"
                                    min={0}
                                    disabled={isLocked}
                                    value={item.numberOfPackages}
                                    onChange={(e) =>
                                      updateDocWithRecalc((p) => {
                                        const items = [...p.items];
                                        items[idx] = { ...items[idx], numberOfPackages: Number(e.target.value) };
                                        return { ...p, items };
                                      })
                                    }
                                  />
                                </div>
                                <div>
                                  <Label>Packaging Type</Label>
                                  <Input
                                    disabled={isLocked}
                                    value={item.packagingType}
                                    onChange={(e) =>
                                      updateDocWithRecalc((p) => {
                                        const items = [...p.items];
                                        items[idx] = { ...items[idx], packagingType: e.target.value };
                                        return { ...p, items };
                                      })
                                    }
                                  />
                                </div>
                                <div>
                                  <Label>Net Weight (kg)</Label>
                                  <Input
                                    type="number"
                                    min={0}
                                    step="any"
                                    disabled={isLocked}
                                    value={item.netWeight}
                                    onChange={(e) =>
                                      updateDocWithRecalc((p) => {
                                        const items = [...p.items];
                                        items[idx] = { ...items[idx], netWeight: Number(e.target.value) };
                                        return { ...p, items };
                                      })
                                    }
                                  />
                                </div>
                                <div>
                                  <Label>Gross Weight (kg)</Label>
                                  <Input
                                    type="number"
                                    min={0}
                                    step="any"
                                    disabled={isLocked}
                                    value={item.grossWeight}
                                    onChange={(e) =>
                                      updateDocWithRecalc((p) => {
                                        const items = [...p.items];
                                        items[idx] = { ...items[idx], grossWeight: Number(e.target.value) };
                                        return { ...p, items };
                                      })
                                    }
                                  />
                                </div>
                              </>
                            )}
                          </div>

                          <div className="pt-1 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => setExpandedItemDetails((prev) => ({ ...prev, [idx]: !showMore }))}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                            >
                              {showMore ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                              <span>{showMore ? 'Hide extra item details' : 'Edit HS Code, description & origin'}</span>
                            </button>

                            {showMore && (
                              <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="sm:col-span-2">
                                  <Label>Description</Label>
                                  <Input
                                    disabled={isLocked}
                                    value={item.description}
                                    onChange={(e) =>
                                      updateDocWithRecalc((p) => {
                                        const items = [...p.items];
                                        items[idx] = { ...items[idx], description: e.target.value };
                                        return { ...p, items };
                                      })
                                    }
                                  />
                                </div>
                                <div>
                                  <Label>HS Code</Label>
                                  <Input
                                    disabled={isLocked}
                                    value={item.hsCode}
                                    onChange={(e) =>
                                      updateDocWithRecalc((p) => {
                                        const items = [...p.items];
                                        items[idx] = { ...items[idx], hsCode: e.target.value };
                                        return { ...p, items };
                                      })
                                    }
                                  />
                                </div>
                                <div>
                                  <Label>Country of Origin</Label>
                                  <Input
                                    disabled={isLocked}
                                    value={item.countryOfOrigin}
                                    onChange={(e) =>
                                      updateDocWithRecalc((p) => {
                                        const items = [...p.items];
                                        items[idx] = { ...items[idx], countryOfOrigin: e.target.value };
                                        return { ...p, items };
                                      })
                                    }
                                  />
                                </div>
                                {doc.docType === 'PL' && (
                                  <>
                                    <div>
                                      <Label>Package No. / Marks</Label>
                                      <Input
                                        disabled={isLocked}
                                        value={item.packageNumber}
                                        onChange={(e) =>
                                          updateDocWithRecalc((p) => {
                                            const items = [...p.items];
                                            items[idx] = { ...items[idx], packageNumber: e.target.value };
                                            return { ...p, items };
                                          })
                                        }
                                      />
                                    </div>
                                    <div>
                                      <Label>Dimensions</Label>
                                      <Input
                                        disabled={isLocked}
                                        value={item.dimensions}
                                        onChange={(e) =>
                                          updateDocWithRecalc((p) => {
                                            const items = [...p.items];
                                            items[idx] = { ...items[idx], dimensions: e.target.value };
                                            return { ...p, items };
                                          })
                                        }
                                      />
                                    </div>
                                    <div>
                                      <Label>Volume (CBM)</Label>
                                      <Input
                                        type="number"
                                        min={0}
                                        step="any"
                                        disabled={isLocked}
                                        value={item.volumeCbm}
                                        onChange={(e) =>
                                          updateDocWithRecalc((p) => {
                                            const items = [...p.items];
                                            items[idx] = { ...items[idx], volumeCbm: Number(e.target.value) };
                                            return { ...p, items };
                                          })
                                        }
                                      />
                                    </div>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* STEP 4: TOTALS & BANK (PI/CI) OR MARKS (PL) */}
            {activeTab === 'finance' && (
              <div className="space-y-4">
                {doc.docType === 'PL' ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
                      <div>
                        <div className="text-[11px] text-slate-500">Packages</div>
                        <div className="font-mono font-bold tabular-nums text-slate-900 mt-0.5">{doc.totalPackages}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Net Weight</div>
                        <div className="font-mono font-bold tabular-nums text-slate-900 mt-0.5">
                          {formatNumber(doc.totalNetWeight, 2)} kg
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Gross Weight</div>
                        <div className="font-mono font-bold tabular-nums text-slate-900 mt-0.5">
                          {formatNumber(doc.totalGrossWeight, 2)} kg
                        </div>
                      </div>
                    </div>

                    <div>
                      <Label>Shipping Marks</Label>
                      <Textarea
                        disabled={isLocked}
                        value={doc.shippingMarks}
                        onChange={(e) => updateDocWithRecalc((p) => ({ ...p, shippingMarks: e.target.value }))}
                      />
                    </div>
                    <div>
                      <Label>Handling Instructions</Label>
                      <Textarea
                        disabled={isLocked}
                        value={doc.handlingInstructions}
                        onChange={(e) => updateDocWithRecalc((p) => ({ ...p, handlingInstructions: e.target.value }))}
                      />
                    </div>
                    <div>
                      <Label>Remarks</Label>
                      <Textarea
                        disabled={isLocked}
                        value={doc.remarks}
                        onChange={(e) => updateDocWithRecalc((p) => ({ ...p, remarks: e.target.value }))}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="text-slate-500">
                          Subtotal:{' '}
                          <span className="font-mono font-semibold tabular-nums text-slate-900">
                            {formatCurrency(doc.subtotal, doc.currency)}
                          </span>
                        </div>
                      </div>
                      <div className="sm:text-right">
                        <span className="text-slate-500 mr-2">Grand Total:</span>
                        <span className="text-base font-mono font-bold tabular-nums text-blue-700">
                          {formatCurrency(doc.grandTotal, doc.currency)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label>Freight Charges ({doc.currency})</Label>
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          disabled={isLocked}
                          value={doc.freightCharges}
                          onChange={(e) =>
                            updateDocWithRecalc((p) => ({ ...p, freightCharges: Number(e.target.value) }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Insurance Charges ({doc.currency})</Label>
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          disabled={isLocked}
                          value={doc.insuranceCharges}
                          onChange={(e) =>
                            updateDocWithRecalc((p) => ({ ...p, insuranceCharges: Number(e.target.value) }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Discount ({doc.currency})</Label>
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          disabled={isLocked}
                          value={doc.discount}
                          onChange={(e) => updateDocWithRecalc((p) => ({ ...p, discount: Number(e.target.value) }))}
                        />
                      </div>
                      <div>
                        <Label>Tax Rate (%)</Label>
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          disabled={isLocked}
                          value={doc.taxRate}
                          onChange={(e) => updateDocWithRecalc((p) => ({ ...p, taxRate: Number(e.target.value) }))}
                        />
                      </div>
                      <div>
                        <Label>Other Charges Label</Label>
                        <Input
                          disabled={isLocked}
                          value={doc.otherChargesLabel}
                          onChange={(e) =>
                            updateDocWithRecalc((p) => ({ ...p, otherChargesLabel: e.target.value }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Other Charges ({doc.currency})</Label>
                        <Input
                          type="number"
                          min={0}
                          step="any"
                          disabled={isLocked}
                          value={doc.otherCharges}
                          onChange={(e) => updateDocWithRecalc((p) => ({ ...p, otherCharges: Number(e.target.value) }))}
                        />
                      </div>
                    </div>

                    <div className="border-t border-slate-200 pt-4 space-y-3">
                      <div className="text-xs font-semibold text-slate-900">Payment Bank Account</div>
                      <SearchableSelect
                        value={String(doc.bankAccountId || '')}
                        onChange={handleSelectBank}
                        disabled={isLocked}
                        placeholder="Select bank account..."
                        options={companyBankOptions.map((b) => ({
                          value: String(b.id),
                          label: `${b.bankName} (${b.currency})`,
                          sublabel: `${b.accountName} · Acct ${b.accountNumber} · IBAN: ${b.iban} · SWIFT: ${b.swiftBic || '—'}`,
                        }))}
                      />

                      {doc.bankSnapshot && (
                        <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold text-slate-900">
                                {doc.bankSnapshot.bankName} ({doc.bankSnapshot.currency})
                              </div>
                              <div className="text-slate-600 font-mono text-[11px]">
                                {doc.bankSnapshot.accountName} · Acct {doc.bankSnapshot.accountNumber} · IBAN{' '}
                                {doc.bankSnapshot.iban} · SWIFT: {doc.bankSnapshot.swiftBic || '—'}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowBankOverrides((v) => !v)}
                              className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                            >
                              {showBankOverrides ? 'Hide fields' : 'Edit for this doc'}
                            </button>
                          </div>

                          {showBankOverrides && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200">
                              <div>
                                <Label>Account Name</Label>
                                <Input
                                  disabled={isLocked}
                                  value={doc.bankSnapshot.accountName}
                                  onChange={(e) =>
                                    updateDocWithRecalc((p) => ({
                                      ...p,
                                      bankSnapshot: p.bankSnapshot
                                        ? { ...p.bankSnapshot, accountName: e.target.value }
                                        : null,
                                    }))
                                  }
                                />
                              </div>
                              <div>
                                <Label>Account Number</Label>
                                <Input
                                  disabled={isLocked}
                                  value={doc.bankSnapshot.accountNumber}
                                  onChange={(e) =>
                                    updateDocWithRecalc((p) => ({
                                      ...p,
                                      bankSnapshot: p.bankSnapshot
                                        ? { ...p.bankSnapshot, accountNumber: e.target.value }
                                        : null,
                                    }))
                                  }
                                />
                              </div>
                              <div>
                                <Label>Beneficiary Bank Name</Label>
                                <Input
                                  disabled={isLocked}
                                  value={doc.bankSnapshot.bankName}
                                  onChange={(e) =>
                                    updateDocWithRecalc((p) => ({
                                      ...p,
                                      bankSnapshot: p.bankSnapshot
                                        ? { ...p.bankSnapshot, bankName: e.target.value }
                                        : null,
                                    }))
                                  }
                                />
                              </div>
                              <div>
                                <Label>IBAN Number</Label>
                                <Input
                                  disabled={isLocked}
                                  value={doc.bankSnapshot.iban || ''}
                                  onChange={(e) =>
                                    updateDocWithRecalc((p) => ({
                                      ...p,
                                      bankSnapshot: p.bankSnapshot ? { ...p.bankSnapshot, iban: e.target.value } : null,
                                    }))
                                  }
                                />
                              </div>
                              <div>
                                <Label>SWIFT Code (BIC)</Label>
                                <Input
                                  disabled={isLocked}
                                  value={doc.bankSnapshot.swiftBic || ''}
                                  onChange={(e) =>
                                    updateDocWithRecalc((p) => ({
                                      ...p,
                                      bankSnapshot: p.bankSnapshot ? { ...p.bankSnapshot, swiftBic: e.target.value } : null,
                                    }))
                                  }
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <Label>Bank Address</Label>
                                <Input
                                  disabled={isLocked}
                                  value={doc.bankSnapshot.bankAddress}
                                  onChange={(e) =>
                                    updateDocWithRecalc((p) => ({
                                      ...p,
                                      bankSnapshot: p.bankSnapshot
                                        ? { ...p.bankSnapshot, bankAddress: e.target.value }
                                        : null,
                                    }))
                                  }
                                />
                              </div>
                              <div>
                                <Label>Currency</Label>
                                <Select
                                  disabled={isLocked}
                                  value={doc.bankSnapshot.currency}
                                  onChange={(e) =>
                                    updateDocWithRecalc((p) => ({
                                      ...p,
                                      bankSnapshot: p.bankSnapshot
                                        ? { ...p.bankSnapshot, currency: e.target.value }
                                        : null,
                                    }))
                                  }
                                >
                                  {currencies.map((c) => (
                                    <option key={c.code} value={c.code}>
                                      {c.code} – {c.name}
                                    </option>
                                  ))}
                                </Select>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* STEP 5: OPTIONS, CUSTOM FIELDS & TERMS */}
            {activeTab === 'customize' && (
              <div className="space-y-4">
                <div>
                  <Label>Notes</Label>
                  <Textarea
                    disabled={isLocked}
                    placeholder="Optional notes shown on the document..."
                    value={doc.notes}
                    onChange={(e) => updateDocWithRecalc((p) => ({ ...p, notes: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Terms &amp; Conditions</Label>
                  <Textarea
                    disabled={isLocked}
                    value={doc.termsAndConditions}
                    onChange={(e) => updateDocWithRecalc((p) => ({ ...p, termsAndConditions: e.target.value }))}
                  />
                </div>
                {doc.docType === 'CI' && (
                  <div>
                    <Label>Exporter Declaration</Label>
                    <Textarea
                      disabled={isLocked}
                      value={doc.declarationText}
                      onChange={(e) => updateDocWithRecalc((p) => ({ ...p, declarationText: e.target.value }))}
                    />
                  </div>
                )}

                <div className="border-t border-slate-200 pt-4">
                  <div className="text-xs font-semibold text-slate-900 mb-2">Hide Optional Sections on PDF</div>
                  <div className="space-y-2 rounded-md border border-slate-200 p-3">
                    {(
                      [
                        ['shipmentDetails', 'Hide Shipment & Trade Terms Box'],
                        ...(doc.docType !== 'PL'
                          ? [
                              ['bankDetails', 'Hide Bank Details'],
                              ['amountInWords', 'Hide Amount in Words'],
                            ]
                          : [['shippingMarks', 'Hide Shipping Marks & Handling']]),
                        ['notes', 'Hide Notes Section'],
                        ['terms', 'Hide Terms & Conditions'],
                        ...(doc.docType === 'CI' ? [['declaration', 'Hide Exporter Declaration']] : []),
                        ['signatureStamp', 'Hide Signature Area'],
                      ] as Array<[keyof NonNullable<ExportDocument['hiddenSections']>, string]>
                    ).map(([key, label]) => (
                      <div key={key} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">{label}</span>
                        <Switch
                          disabled={isLocked}
                          checked={Boolean(doc.hiddenSections?.[key])}
                          onCheckedChange={(checked) =>
                            updateDocWithRecalc((p) => ({
                              ...p,
                              hiddenSections: { ...p.hiddenSections, [key]: checked },
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-900">Extra Custom Fields (Optional)</span>
                    {!isLocked && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          updateDocWithRecalc((p) => ({
                            ...p,
                            customFields: [...p.customFields, { label: '', value: '', placement: 'document' }],
                          }))
                        }
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Field</span>
                      </Button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {doc.customFields.map((cf, i) => (
                      <div
                        key={i}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2 sm:p-0 border sm:border-0 border-slate-200 rounded"
                      >
                        <Input
                          className="sm:col-span-4"
                          placeholder="Label"
                          disabled={isLocked}
                          value={cf.label}
                          onChange={(e) =>
                            updateDocWithRecalc((p) => {
                              const next = [...p.customFields];
                              next[i] = { ...next[i], label: e.target.value };
                              return { ...p, customFields: next };
                            })
                          }
                        />
                        <Input
                          className="sm:col-span-4"
                          placeholder="Value"
                          disabled={isLocked}
                          value={cf.value}
                          onChange={(e) =>
                            updateDocWithRecalc((p) => {
                              const next = [...p.customFields];
                              next[i] = { ...next[i], value: e.target.value };
                              return { ...p, customFields: next };
                            })
                          }
                        />
                        <Select
                          className="sm:col-span-3"
                          disabled={isLocked}
                          value={cf.placement || 'document'}
                          onChange={(e) =>
                            updateDocWithRecalc((p) => {
                              const next = [...p.customFields];
                              next[i] = { ...next[i], placement: e.target.value as any };
                              return { ...p, customFields: next };
                            })
                          }
                        >
                          <option value="document">Header</option>
                          <option value="shipment">Shipment</option>
                          <option value="additional">Footer</option>
                        </Select>
                        {!isLocked && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="sm:col-span-1 justify-self-end sm:justify-self-auto"
                            onClick={() =>
                              updateDocWithRecalc((p) => ({
                                ...p,
                                customFields: p.customFields.filter((_, idx) => idx !== i),
                              }))
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900">Supporting Document Images</div>
                      <p className="text-[11px] text-slate-500">
                        Inspection photos, packing verification, or reference images stored directly in MySQL.
                      </p>
                    </div>
                    {!isLocked && (can('Documents', 'Edit') || can('Documents', 'Add')) && (
                      <label className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0">
                        {attachmentsBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                        <span>{attachmentsBusy ? 'Saving...' : 'Upload Image'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          disabled={attachmentsBusy}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) handleUploadAttachment(f);
                          }}
                        />
                      </label>
                    )}
                  </div>

                  {attachments.length === 0 ? (
                    <div className="rounded-md border border-dashed border-slate-200 bg-slate-50/50 p-3 text-[11px] text-slate-500 flex items-center gap-2">
                      <ImageIcon className="h-4 w-4 text-slate-400 shrink-0" />
                      <span>
                        {doc.id
                          ? 'No supporting images attached to this document.'
                          : 'Upload an image to save this draft and attach it directly.'}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 rounded-md border border-slate-200 bg-slate-50/50 p-2"
                        >
                          <button
                            type="button"
                            onClick={() => setPreviewAttachment(att)}
                            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                          >
                            <div className="h-11 w-11 rounded border border-slate-200 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                              <img
                                src={att.url}
                                alt={att.fileName}
                                className="h-full w-full object-cover"
                                referrerPolicy="no-referrer"
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-900 truncate">{att.fileName}</div>
                              <div className="text-[10.5px] font-mono text-slate-500">
                                {att.mimeType} · {(att.sizeBytes / 1024).toFixed(1)} KB
                              </div>
                            </div>
                          </button>

                          {!isLocked && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <label className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                                <span>Replace</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/gif"
                                  className="hidden"
                                  disabled={attachmentsBusy}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    e.target.value = '';
                                    if (f) handleReplaceAttachment(att.id, f);
                                  }}
                                />
                              </label>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={attachmentsBusy}
                                onClick={() => handleDeleteAttachment(att.id)}
                                title="Remove image"
                              >
                                <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Guided Step-by-Step Footer */}
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!prevStep}
              onClick={() => prevStep && setActiveTab(prevStep.key)}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </Button>

            <span className="text-[11px] font-medium text-slate-500">
              Step {currentStepIdx + 1} of {steps.length}
            </span>

            {nextStep ? (
              <Button type="button" variant="primary" size="sm" onClick={() => setActiveTab(nextStep.key)}>
                <span>Next: {nextStep.short.replace(/^\d+\.\s*/, '')}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : !isLocked && can('Documents', 'Edit') ? (
              <Button type="button" variant="primary" size="sm" loading={saving} onClick={saveDocument}>
                <Save className="h-3.5 w-3.5" />
                <span>Save Document</span>
              </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" onClick={handleDownloadPdf}>
                <Download className="h-3.5 w-3.5" />
                <span>Download PDF</span>
              </Button>
            )}
          </div>
        </div>

        {/* RIGHT PANEL: LIVE A4 DOCUMENT PREVIEW */}
        <div
          className={`lg:col-span-7 flex-col min-h-0 bg-slate-200/70 ${
            mobilePane === 'preview' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="no-print flex items-center justify-between px-3 sm:px-4 py-2 bg-slate-100 border-b border-slate-200 text-xs text-slate-600 shrink-0 gap-2">
            <span className="truncate">
              Live Preview · {activeTemplate.orientation === 'landscape' ? 'Landscape' : 'Portrait'} ·{' '}
              {activeTemplate.name}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <Button variant="ghost" size="icon" onClick={zoomOut} title="Zoom Out">
                <ZoomOut className="h-3.5 w-3.5" />
              </Button>
              <span className="font-mono w-10 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
              <Button variant="ghost" size="icon" onClick={zoomIn} title="Zoom In">
                <ZoomIn className="h-3.5 w-3.5" />
              </Button>
              {isManual && (
                <button
                  type="button"
                  onClick={resetFit}
                  className="px-1.5 py-0.5 rounded text-[11px] font-medium text-blue-700 hover:bg-blue-100 cursor-pointer"
                  title="Auto-fit sheet width"
                >
                  Fit
                </button>
              )}
            </div>
          </div>

          <div ref={containerRef} className="flex-1 overflow-auto p-2.5 sm:p-6">
            <div className="mx-auto w-fit">
              <A4DocumentPreview doc={doc} template={activeTemplate} zoom={zoom} />
            </div>
          </div>

          {settings?.complianceDisclaimer && (
            <div className="no-print px-3 sm:px-4 py-1.5 bg-white border-t border-slate-200 text-[11px] text-slate-500">
              {settings.complianceDisclaimer}
            </div>
          )}
        </div>
      </div>

      {/* PDF PREVIEW MODAL */}
      <Dialog
        open={Boolean(pdfPreviewUrl)}
        onOpenChange={(open) => {
          if (!open && pdfPreviewUrl) {
            URL.revokeObjectURL(pdfPreviewUrl);
            setPdfPreviewUrl(null);
          }
        }}
      >
        <DialogContent
          title={`PDF Preview — ${doc.documentNumber || doc.documentHeading}`}
          description="Exact printable A4 document layout."
          className="max-w-5xl h-[88dvh] flex flex-col"
        >
          {pdfPreviewUrl && (
            <iframe
              src={pdfPreviewUrl}
              title="PDF Preview"
              className="w-full flex-1 rounded border border-slate-200"
            />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete Export Document"
        message={`Delete ${doc.documentNumber}? This will remove the document from active lists and reports.`}
        confirmLabel="Delete Document"
        destructive
        onConfirm={handleDeleteDocument}
      />

      <Dialog open={Boolean(previewAttachment)} onOpenChange={(o) => !o && setPreviewAttachment(null)}>
        <DialogContent
          title={previewAttachment?.fileName || 'Document Image'}
          description={
            previewAttachment
              ? `${previewAttachment.mimeType} · ${(previewAttachment.sizeBytes / 1024).toFixed(1)} KB`
              : undefined
          }
          className="max-w-3xl"
        >
          {previewAttachment && (
            <div className="flex items-center justify-center bg-slate-50 border border-slate-200 rounded p-3 max-h-[70vh] overflow-auto">
              <img
                src={previewAttachment.url}
                alt={previewAttachment.fileName}
                className="max-w-full max-h-[64vh] object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
