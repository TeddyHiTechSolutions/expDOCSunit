import { Check, Eye, Plus, Save, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiRequest } from '../../lib/api';
import { useAuthStore } from '../../store/useAuthStore';
import type { DocType, DocumentTemplate } from '../../types/domain';
import { Button, Dialog, DialogContent, Input, Label, Select, Switch, Textarea } from '../ui/primitives';

export function TemplatesView() {
  const can = useAuthStore((s) => s.can);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<DocumentTemplate | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const load = async (selectId?: number) => {
    try {
      const rows = await apiRequest<DocumentTemplate[]>('/api/templates');
      setTemplates(rows);
      const target = (selectId && rows.find((r) => r.id === selectId)) || rows[0] || null;
      if (target) {
        setSelectedId(target.id);
        setDraft(target);
      }
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSelect = (t: DocumentTemplate) => {
    setSelectedId(t.id);
    setDraft({ ...t });
  };

  const handleNew = (docType: DocType) => {
    setSelectedId(null);
    setDraft({
      id: 0,
      name: `Custom ${docType} Template`,
      docType,
      orientation: 'portrait',
      logoPlacement: 'left',
      headerTitle: docType === 'PI' ? 'PROFORMA INVOICE' : docType === 'CI' ? 'COMMERCIAL INVOICE' : 'PACKING LIST',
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
      defaultTerms: '1. Payment Terms: 30% Advance T/T, 70% Against Copy of B/L.\n2. Validity: Quote valid for 30 days.',
      defaultDeclaration: docType === 'CI' ? 'We certify this invoice is true and correct in all particulars.' : '',
      footerNotes: 'Generated via ExportDocs Enterprise EDMS',
      isDefault: false,
      createdAt: '',
      updatedAt: '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      const saved = draft.id
        ? await apiRequest<DocumentTemplate>(`/api/templates/${draft.id}`, {
            method: 'PUT',
            body: JSON.stringify(draft),
          })
        : await apiRequest<DocumentTemplate>('/api/templates', {
            method: 'POST',
            body: JSON.stringify(draft),
          });
      toast.success(`Saved template "${saved.name}"`);
      await load(saved.id);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-3 sm:p-6 max-w-[1440px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900">Document Templates</h1>
        {can('Templates', 'Add') && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => handleNew('PI')}>
              <Plus className="h-3.5 w-3.5" /> New PI Template
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleNew('CI')}>
              <Plus className="h-3.5 w-3.5" /> New CI Template
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleNew('PL')}>
              <Plus className="h-3.5 w-3.5" /> New PL Template
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left List */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 self-start shadow-sm">
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelect(t)}
              className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                selectedId === t.id ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-semibold">{t.docType} · {t.orientation}</span>
                {t.isDefault && (
                  <span className={`text-[11px] flex items-center gap-1 ${selectedId === t.id ? 'text-teal-300' : 'text-teal-700'}`}>
                    <Check className="h-3 w-3" /> Default
                  </span>
                )}
              </div>
              <div className="text-sm font-semibold mt-0.5">{t.name}</div>
            </button>
          ))}
        </div>

        {/* Right Form & Preview Trigger */}
        {draft && (
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-4 py-3 shadow-sm">
              <div className="text-xs font-medium text-slate-600 min-w-0">
                Active Template: <span className="font-bold text-slate-900 break-words">{draft.name}</span> ({draft.docType})
              </div>
              <Button type="button" variant="primary" size="sm" onClick={() => setPreviewOpen(true)}>
                <Eye className="h-3.5 w-3.5" />
                <span>Live Preview</span>
              </Button>
            </div>

            <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-5 shadow-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label>Template Name</Label>
                  <Input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </div>
                <div>
                  <Label>Document Title</Label>
                  <Input required value={draft.headerTitle} onChange={(e) => setDraft({ ...draft, headerTitle: e.target.value })} />
                </div>
                <div>
                  <Label>A4 Orientation</Label>
                  <Select value={draft.orientation} onChange={(e) => setDraft({ ...draft, orientation: e.target.value as any })}>
                    <option value="portrait">A4 Portrait</option>
                    <option value="landscape">A4 Landscape</option>
                  </Select>
                </div>
                <div>
                  <Label>Logo Placement</Label>
                  <Select value={draft.logoPlacement} onChange={(e) => setDraft({ ...draft, logoPlacement: e.target.value as any })}>
                    <option value="left">Top Left</option>
                    <option value="center">Centered Header</option>
                    <option value="right">Top Right</option>
                  </Select>
                </div>
                <div>
                  <Label>Table Styling</Label>
                  <Select value={draft.tableStyle} onChange={(e) => setDraft({ ...draft, tableStyle: e.target.value as any })}>
                    <option value="minimal">Minimalist Hairline</option>
                    <option value="striped">Zebra Striped</option>
                    <option value="bordered">Full Customs Grid Borders</option>
                  </Select>
                </div>
                <div>
                  <Label>Font Family</Label>
                  <Select value={draft.fontFamily} onChange={(e) => setDraft({ ...draft, fontFamily: e.target.value as any })}>
                    <option value="DM Sans">DM Sans (Corporate)</option>
                    <option value="Plus Jakarta Sans">Plus Jakarta Sans (Geometric)</option>
                    <option value="Times">Times Serif (Formal)</option>
                    <option value="Courier">Courier Monospace</option>
                  </Select>
                </div>
                <div>
                  <Label>Primary Color</Label>
                  <div className="flex gap-2">
                    <Input type="color" className="w-12 p-1" value={draft.primaryColor} onChange={(e) => setDraft({ ...draft, primaryColor: e.target.value })} />
                    <Input value={draft.primaryColor} onChange={(e) => setDraft({ ...draft, primaryColor: e.target.value })} />
                  </div>
                </div>
                <div>
                  <Label>Accent Color</Label>
                  <div className="flex gap-2">
                    <Input type="color" className="w-12 p-1" value={draft.accentColor} onChange={(e) => setDraft({ ...draft, accentColor: e.target.value })} />
                    <Input value={draft.accentColor} onChange={(e) => setDraft({ ...draft, accentColor: e.target.value })} />
                  </div>
                </div>
                <div>
                  <Label>Signature Position</Label>
                  <Select value={draft.signaturePosition} onChange={(e) => setDraft({ ...draft, signaturePosition: e.target.value as any })}>
                    <option value="right">Bottom Right</option>
                    <option value="left">Bottom Left</option>
                  </Select>
                </div>
              </div>

              {/* Margins & Font Size */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 border-t border-slate-100 pt-4">
                <div><Label>Font Size (pt)</Label><Input type="number" min={8} max={12} value={draft.fontSize} onChange={(e) => setDraft({ ...draft, fontSize: Number(e.target.value) })} /></div>
                <div><Label>Margin Top</Label><Input type="number" min={20} max={80} value={draft.marginTop} onChange={(e) => setDraft({ ...draft, marginTop: Number(e.target.value) })} /></div>
                <div><Label>Margin Right</Label><Input type="number" min={20} max={80} value={draft.marginRight} onChange={(e) => setDraft({ ...draft, marginRight: Number(e.target.value) })} /></div>
                <div><Label>Margin Bottom</Label><Input type="number" min={20} max={80} value={draft.marginBottom} onChange={(e) => setDraft({ ...draft, marginBottom: Number(e.target.value) })} /></div>
                <div><Label>Margin Left</Label><Input type="number" min={20} max={80} value={draft.marginLeft} onChange={(e) => setDraft({ ...draft, marginLeft: Number(e.target.value) })} /></div>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-xs">
                <div className="flex items-center justify-between border border-slate-200 rounded p-2.5">
                  <span>Set as Default Template for {draft.docType}</span>
                  <Switch checked={draft.isDefault} onCheckedChange={(v) => setDraft({ ...draft, isDefault: v })} />
                </div>
                <div className="flex items-center justify-between border border-slate-200 rounded p-2.5">
                  <span>Show Page Numbering (Page X of Y)</span>
                  <Switch checked={draft.showPageNumbers} onCheckedChange={(v) => setDraft({ ...draft, showPageNumbers: v })} />
                </div>
                <div className="flex items-center justify-between border border-slate-200 rounded p-2.5">
                  <span>Repeat Table Headers Across Pages</span>
                  <Switch checked={draft.repeatTableHeaders} onCheckedChange={(v) => setDraft({ ...draft, repeatTableHeaders: v })} />
                </div>
                <div className="flex items-center justify-between border border-slate-200 rounded p-2.5">
                  <span>Display Official Full-Width Header Image</span>
                  <Switch
                    checked={draft.companyInfoDisplay.showLogo}
                    onCheckedChange={(v) =>
                      setDraft({ ...draft, companyInfoDisplay: { ...draft.companyInfoDisplay, showLogo: v } })
                    }
                  />
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div>
                  <Label>Default Terms & Conditions</Label>
                  <Textarea value={draft.defaultTerms} onChange={(e) => setDraft({ ...draft, defaultTerms: e.target.value })} />
                </div>
                {draft.docType === 'CI' && (
                  <div>
                    <Label>Default Customs Declaration</Label>
                    <Textarea value={draft.defaultDeclaration} onChange={(e) => setDraft({ ...draft, defaultDeclaration: e.target.value })} />
                  </div>
                )}
                <div>
                  <Label>Footer Notes</Label>
                  <Input value={draft.footerNotes} onChange={(e) => setDraft({ ...draft, footerNotes: e.target.value })} />
                </div>
              </div>

              {can('Templates', 'Edit') && (
                <div className="flex justify-end pt-3 border-t border-slate-100">
                  <Button type="submit" variant="primary" loading={saving}>
                    <Save className="h-3.5 w-3.5" />
                    <span>Save Template</span>
                  </Button>
                </div>
              )}
            </form>
          </div>
        )}
      </div>

      {/* Live Template Preview Modal */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent title={`Live Preview — ${draft?.name || 'Template'}`} className="max-w-4xl">
          {draft && (
            <div
              className="bg-white border border-slate-200 shadow-lg rounded p-4 sm:p-8 mx-auto space-y-4 sm:space-y-6 text-slate-800"
              style={{
                fontFamily: draft.fontFamily === 'Times' ? 'Times New Roman, serif' : draft.fontFamily === 'Courier' ? 'Courier New, monospace' : 'sans-serif',
                fontSize: `${draft.fontSize}pt`,
                maxWidth: draft.orientation === 'landscape' ? '920px' : '720px',
              }}
            >
              {/* Header */}
              {draft.companyInfoDisplay.showLogo ? (
                <div className="space-y-3 border-b pb-4" style={{ borderColor: draft.primaryColor }}>
                  <div className="-mx-4 -mt-4 sm:-mx-8 sm:-mt-8 h-20 sm:h-24 bg-slate-100 border-b border-dashed border-slate-300 flex items-center justify-center text-[11px] text-slate-500 font-mono">
                    [OFFICIAL FULL-WIDTH A4 COMPANY HEADER IMAGE]
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
                    <div className="font-extrabold text-base sm:text-lg uppercase tracking-wider" style={{ color: draft.primaryColor }}>
                      {draft.headerTitle}
                    </div>
                    <div className="text-left sm:text-right space-y-0.5">
                      <div className="font-mono text-xs font-semibold" style={{ color: draft.accentColor }}>{draft.docType}-2026-0001</div>
                      <div className="text-[11px] text-slate-500">Issue Date: 2026-11-18</div>
                      {draft.docType === 'PI' && <div className="text-[11px] text-slate-500">Valid Until: 2026-12-18</div>}
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className={`flex gap-4 border-b pb-4 ${
                    draft.logoPlacement === 'center'
                      ? 'flex-col items-center text-center'
                      : 'flex-col sm:flex-row sm:items-start sm:justify-between'
                  }`}
                  style={{ borderColor: draft.primaryColor }}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="font-bold text-sm uppercase tracking-wide" style={{ color: draft.primaryColor }}>
                      Meridian Global Exports B.V.
                    </div>
                    <div className="text-[11px] text-slate-500">Blaak 555, Rotterdam, Netherlands</div>
                    <div className="text-[11px] text-slate-500 font-mono break-all sm:break-normal">TIN: NL862941023B01 · Tel: +31 10 798 2000</div>
                  </div>

                  <div className={`space-y-1 ${draft.logoPlacement === 'center' ? 'text-center' : 'text-left sm:text-right'}`}>
                    <div className="font-extrabold text-base sm:text-lg uppercase tracking-wider" style={{ color: draft.accentColor }}>
                      {draft.headerTitle}
                    </div>
                    <div className="font-mono text-xs font-semibold text-slate-900">{draft.docType}-2026-0001</div>
                    <div className="text-[11px] text-slate-500">Issue Date: 2026-11-18</div>
                    {draft.docType === 'PI' && <div className="text-[11px] text-slate-500">Valid Until: 2026-12-18</div>}
                  </div>
                </div>
              )}

              {/* Parties Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 bg-slate-50 border border-slate-200 rounded p-3.5 sm:p-4">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: draft.accentColor }}>
                    Buyer / Consignee
                  </div>
                  <div className="font-bold text-xs text-slate-900">Al-Futtaim Industrial Logistics LLC</div>
                  <div className="text-[11px] text-slate-600">Jebel Ali Free Zone, Plot S204, Dubai, UAE</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Attn: Rashid Al-Maktoum · +971 4 881 2900</div>
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: draft.accentColor }}>
                    Trade Terms &amp; Routing
                  </div>
                  <div className="space-y-0.5 text-[11px]">
                    <div className="flex justify-between gap-2"><span className="text-slate-500">Incoterms:</span> <span className="font-mono font-semibold text-right">FOB Rotterdam</span></div>
                    <div className="flex justify-between gap-2"><span className="text-slate-500">Payment:</span> <span className="font-mono font-semibold text-right">30% Advance T/T</span></div>
                    <div className="flex justify-between gap-2"><span className="text-slate-500">Destination:</span> <span className="font-mono font-semibold text-right">Jebel Ali, UAE</span></div>
                  </div>
                </div>
              </div>

              {/* Items Table */}
              <div className="border border-slate-200 rounded overflow-x-auto">
                <table className="w-full min-w-[540px] text-left border-collapse text-xs">
                  <thead>
                    <tr style={{ backgroundColor: draft.primaryColor, color: '#FFFFFF' }}>
                      <th className="py-2.5 px-3 font-semibold">#</th>
                      <th className="py-2.5 px-3 font-semibold">Product Description</th>
                      <th className="py-2.5 px-3 font-semibold">HS Code</th>
                      <th className="py-2.5 px-3 text-right font-semibold">Qty</th>
                      <th className="py-2.5 px-3 text-right font-semibold">Unit Price</th>
                      <th className="py-2.5 px-3 text-right font-semibold">Total Amount</th>
                    </tr>
                  </thead>
                  <tbody className={draft.tableStyle === 'striped' ? 'divide-y divide-slate-100' : 'divide-y divide-slate-200'}>
                    <tr className={draft.tableStyle === 'striped' ? 'bg-slate-50/60' : ''}>
                      <td className="py-2.5 px-3 font-mono">1</td>
                      <td className="py-2.5 px-3 font-medium">Ethiopian Yirgacheffe Grade 1 Specialty Green Coffee Beans</td>
                      <td className="py-2.5 px-3 font-mono">0901.11</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">1,000 KG</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">$8.50</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">$8,500.00</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="flex justify-end">
                <div className="w-full sm:w-72 space-y-1.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-500">Subtotal:</span>
                    <span className="font-mono tabular-nums font-semibold">$8,500.00</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-200 font-bold text-sm" style={{ color: draft.accentColor }}>
                    <span>Grand Total:</span>
                    <span className="font-mono tabular-nums">$8,500.00 USD</span>
                  </div>
                </div>
              </div>

              {/* Terms & Footer */}
              {draft.defaultTerms && (
                <div className="border-t border-slate-200 pt-3 text-[11px] text-slate-600 whitespace-pre-line">
                  <div className="font-bold uppercase tracking-wider mb-1" style={{ color: draft.primaryColor }}>Terms &amp; Conditions</div>
                  {draft.defaultTerms}
                </div>
              )}

              <div className="border-t border-slate-200 pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>{draft.footerNotes}</span>
                {draft.showPageNumbers && <span>Page 1 of 1</span>}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
