import React from 'react';
import { formatCurrency, formatNumber } from '../../lib/tradeUtils';
import type { DocumentTemplate, ExportDocument } from '../../types/domain';

export function A4DocumentPreview({
  doc,
  template,
  zoom = 1,
}: {
  doc: ExportDocument;
  template: DocumentTemplate;
  zoom?: number;
}) {
  const isLandscape = template.orientation === 'landscape';
  const widthPx = isLandscape ? 1122 : 794;
  const minHeightPx = isLandscape ? 794 : 1122;

  const primary = template.primaryColor || '#0F172A';
  const accent = template.accentColor || '#1D4ED8';
  const infoDisplay = template.companyInfoDisplay || {
    showLogo: true,
    showRegistration: true,
    showTin: true,
    showLicense: true,
    showWebsite: true,
    showEmail: true,
    showPhone: true,
  };

  const fontStack =
    template.fontFamily === 'Times'
      ? 'Georgia, "Times New Roman", serif'
      : template.fontFamily === 'Courier'
      ? '"JetBrains Mono", monospace'
      : template.fontFamily === 'Plus Jakarta Sans'
      ? '"Plus Jakarta Sans", sans-serif'
      : '"DM Sans", sans-serif';

  const exp = doc.exporterSnapshot;
  const buyer = doc.buyerSnapshot;
  const bank = doc.bankSnapshot;

  const metaPairs: Array<[string, string]> = [];
  if (doc.docType === 'PI') {
    if (doc.buyerReference) metaPairs.push(['Buyer Reference', doc.buyerReference]);
    if (doc.quotationReference) metaPairs.push(['Quotation Ref.', doc.quotationReference]);
    if (doc.estimatedShipmentDate) metaPairs.push(['Est. Shipment', doc.estimatedShipmentDate]);
  } else if (doc.docType === 'CI') {
    if (doc.exportReference) metaPairs.push(['Export Ref.', doc.exportReference]);
    if (doc.proformaReference) metaPairs.push(['Proforma Ref.', doc.proformaReference]);
    if (doc.purchaseOrderNumber) metaPairs.push(['PO Number', doc.purchaseOrderNumber]);
    if (doc.shipmentDate) metaPairs.push(['Shipment Date', doc.shipmentDate]);
  } else {
    if (doc.commercialInvoiceReference) metaPairs.push(['Commercial Inv.', doc.commercialInvoiceReference]);
    if (doc.proformaReference) metaPairs.push(['Proforma Ref.', doc.proformaReference]);
    if (doc.exportReference) metaPairs.push(['Export Ref.', doc.exportReference]);
  }
  if (doc.docType !== 'PL') {
    metaPairs.push(['Currency', doc.currency]);
  }
  for (const cf of doc.customFields || []) {
    if (cf.label && cf.value && (!cf.placement || cf.placement === 'document')) {
      metaPairs.push([cf.label, cf.value]);
    }
  }

  const shipFields: Array<[string, string]> = [
    ['Country of Origin', doc.countryOfOrigin],
    ['Destination', doc.countryOfDestination],
    ['Port of Loading', doc.portOfLoading],
    ['Port of Discharge', doc.portOfDischarge],
    ['Place of Delivery', doc.placeOfDelivery],
    ['Mode of Transport', doc.modeOfTransport],
    ['Incoterms® 2020', doc.incoterms],
  ];
  if (doc.docType !== 'PL') shipFields.push(['Payment Terms', doc.paymentTerms]);
  if (doc.billOfLadingNumber) shipFields.push(['B/L / AWB No.', doc.billOfLadingNumber]);
  if (doc.containerNumber) shipFields.push(['Container No.', doc.containerNumber]);
  if (doc.sealNumber) shipFields.push(['Seal No.', doc.sealNumber]);
  for (const cf of doc.customFields || []) {
    if (cf.label && cf.value && cf.placement === 'shipment') {
      shipFields.push([cf.label, cf.value]);
    }
  }

  const padTop = template.marginTop || 40;
  const padRight = template.marginRight || 38;
  const padBottom = template.marginBottom || 44;
  const padLeft = template.marginLeft || 38;
  const hasCustomHeader = Boolean(infoDisplay.showLogo && exp.logoUrl);

  return (
    <div
      className="origin-top-left transition-transform duration-150"
      style={{
        width: `${widthPx * zoom}px`,
        minHeight: `${minHeightPx * zoom}px`,
      }}
    >
      <div
        className="print-only-sheet bg-white border border-slate-200 shadow-sm text-slate-900 flex flex-col justify-between relative overflow-hidden"
        style={{
          width: `${widthPx}px`,
          minHeight: `${minHeightPx}px`,
          transform: `scale(${zoom})`,
          transformOrigin: 'top left',
          fontFamily: fontStack,
          fontSize: `${Math.max(10, (template.fontSize || 10) + 1.5)}px`,
          paddingTop: hasCustomHeader ? '0px' : `${padTop}px`,
          paddingRight: `${padRight}px`,
          paddingBottom: `${padBottom}px`,
          paddingLeft: `${padLeft}px`,
        }}
      >
        <div>
          {/* HEADER */}
          {hasCustomHeader ? (
            <div className="pb-3 border-b-2" style={{ borderColor: primary }}>
              <div
                className="mb-3"
                style={{
                  marginLeft: `-${padLeft}px`,
                  marginRight: `-${padRight}px`,
                  width: `calc(100% + ${padLeft + padRight}px)`,
                }}
              >
                <img
                  src={exp.logoUrl!}
                  alt={`${exp.name || 'Company'} official document header`}
                  className="w-full h-auto max-h-[240px] object-fill block"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div className="flex items-end justify-between gap-6">
                <div className="min-w-0">
                  <h2 className="text-xl font-bold tracking-tight" style={{ color: primary }}>
                    {doc.documentHeading || template.headerTitle}
                  </h2>
                  {doc.status !== 'Issued' && (
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 mt-0.5">
                      Status: {doc.status}
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-mono font-semibold" style={{ color: accent }}>
                    {doc.documentNumber || 'AUTO-GENERATED'}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                    Issue Date: <span className="font-medium text-slate-900">{doc.issueDate}</span>
                  </div>
                  {doc.docType === 'PI' && doc.expiryDate && (
                    <div className="text-[11px] text-slate-600 tabular-nums">
                      Valid Until: <span className="font-medium text-slate-900">{doc.expiryDate}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : template.logoPlacement === 'center' ? (
            <div className="text-center pb-4 border-b-2" style={{ borderColor: primary }}>
              <div className="text-base font-bold" style={{ color: primary }}>
                {exp.name || 'Exporter Company'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {[exp.address, exp.city, exp.postalCode, exp.country].filter(Boolean).join(', ')}
              </div>
              <h2 className="text-xl font-bold tracking-tight mt-3" style={{ color: accent }}>
                {doc.documentHeading || template.headerTitle}
              </h2>
              <div className="text-xs font-mono font-semibold mt-1" style={{ color: primary }}>
                {doc.documentNumber || 'AUTO-NUMBER'} · Issue Date: {doc.issueDate}
              </div>
            </div>
          ) : (
            <div className="flex items-start justify-between gap-6 pb-4 border-b-2" style={{ borderColor: primary }}>
              <div className="flex items-start gap-3.5 max-w-[58%]">
                <div className="min-w-0">
                  <div className="text-[15px] font-bold leading-snug" style={{ color: primary }}>
                    {exp.name || 'Select Exporter Company'}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    {[exp.address, exp.city, exp.postalCode, exp.country].filter(Boolean).join(', ')}
                  </div>
                  <div className="text-[10.5px] text-slate-500 mt-0.5">
                    {[
                      infoDisplay.showPhone && exp.phone ? `Tel: ${exp.phone}` : '',
                      infoDisplay.showEmail ? exp.email : '',
                      infoDisplay.showWebsite ? exp.website : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  <div className="text-[10.5px] text-slate-500 mt-0.5 font-mono">
                    {[
                      infoDisplay.showRegistration && exp.registrationNumber ? `Reg: ${exp.registrationNumber}` : '',
                      infoDisplay.showTin && exp.tin ? `TIN: ${exp.tin}` : '',
                      infoDisplay.showLicense && exp.exportLicenseNumber ? `Lic: ${exp.exportLicenseNumber}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <div className="text-xl font-bold tracking-tight" style={{ color: primary }}>
                  {doc.documentHeading || template.headerTitle}
                </div>
                <div className="text-sm font-mono font-semibold mt-1" style={{ color: accent }}>
                  {doc.documentNumber || 'AUTO-GENERATED'}
                </div>
                <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
                  Issue Date: <span className="font-medium text-slate-900">{doc.issueDate}</span>
                </div>
                {doc.docType === 'PI' && doc.expiryDate && (
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    Valid Until: <span className="font-medium text-slate-900">{doc.expiryDate}</span>
                  </div>
                )}
                {doc.status !== 'Issued' && (
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 mt-1">
                    {doc.status}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* BUYER & REFERENCES */}
          <div className="grid grid-cols-2 gap-6 mt-4">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: accent }}>
                Buyer / Consignee
              </div>
              <div className="text-[13px] font-bold" style={{ color: primary }}>
                {buyer.companyName || 'Select Buyer Company'}
              </div>
              {buyer.address && (
                <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">{buyer.address}</div>
              )}
              <div className="text-[11px] text-slate-600 mt-0.5">
                {[buyer.city, buyer.stateProvince, buyer.postalCode, buyer.country].filter(Boolean).join(', ')}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {[
                  buyer.contactPerson ? `Attn: ${buyer.contactPerson}` : '',
                  buyer.phoneNumbers && buyer.phoneNumbers.length > 0
                    ? buyer.phoneNumbers.join(' / ')
                    : buyer.phone,
                  buyer.email,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {(buyer.tin || buyer.taxRegistrationNumber) && (
                <div className="text-[10.5px] font-mono text-slate-500 mt-0.5">
                  TIN: {buyer.tin || buyer.taxRegistrationNumber}
                </div>
              )}
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: accent }}>
                Document References
              </div>
              <div className="space-y-1 text-[11px]">
                {metaPairs.map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-3 border-b border-slate-100 pb-0.5">
                    <span className="text-slate-500">{k}</span>
                    <span className="font-semibold font-mono text-slate-900 text-right">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* SHIPMENT GRID */}
          {!doc.hiddenSections?.shipmentDetails && (
            <div
              className={`mt-4 grid ${
                isLandscape ? 'grid-cols-4' : 'grid-cols-3'
              } gap-x-4 gap-y-2.5 rounded border border-slate-200 bg-slate-50/70 p-3`}
            >
              {shipFields.map(([lbl, val]) => (
                <div key={lbl} className="min-w-0">
                  <div className="text-[9.5px] uppercase tracking-wider text-slate-500 truncate">{lbl}</div>
                  <div className="text-[11px] font-semibold text-slate-900 truncate">{val || '—'}</div>
                </div>
              ))}
            </div>
          )}

          {/* PRODUCT / PACKING TABLE */}
          <div className="mt-4">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr style={{ backgroundColor: primary, color: '#FFFFFF' }}>
                  {doc.docType === 'PL' ? (
                    <>
                      <th className="py-2 px-1.5 text-center font-semibold w-7">#</th>
                      <th className="py-2 px-2 text-left font-semibold">Product Description</th>
                      <th className="py-2 px-1.5 text-left font-semibold">HS Code</th>
                      <th className="py-2 px-1.5 text-left font-semibold">Pkg Marks</th>
                      <th className="py-2 px-1.5 text-left font-semibold">Pkg Type</th>
                      <th className="py-2 px-1.5 text-right font-semibold">Pkgs</th>
                      <th className="py-2 px-1.5 text-right font-semibold">Qty</th>
                      <th className="py-2 px-1.5 text-right font-semibold">Net (kg)</th>
                      <th className="py-2 px-1.5 text-right font-semibold">Gross (kg)</th>
                      <th className="py-2 px-1.5 text-right font-semibold">CBM</th>
                    </>
                  ) : (
                    <>
                      <th className="py-2 px-1.5 text-center font-semibold w-7">#</th>
                      <th className="py-2 px-2 text-left font-semibold">Product Name / Description</th>
                      <th className="py-2 px-1.5 text-left font-semibold">HS Code</th>
                      <th className="py-2 px-1.5 text-left font-semibold">Origin</th>
                      <th className="py-2 px-1.5 text-right font-semibold">Qty</th>
                      <th className="py-2 px-1.5 text-center font-semibold">Unit</th>
                      <th className="py-2 px-2 text-right font-semibold">Unit Price</th>
                      <th className="py-2 px-2 text-right font-semibold">Total</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {doc.items.map((it, idx) => {
                  const rowBg = template.tableStyle === 'striped' && idx % 2 === 1 ? 'bg-slate-50/80' : '';
                  const cellBorder =
                    template.tableStyle === 'bordered'
                      ? 'border border-slate-200'
                      : 'border-b border-slate-200';
                  return doc.docType === 'PL' ? (
                    <tr key={idx} className={rowBg}>
                      <td className={`py-2 px-1.5 text-center tabular-nums ${cellBorder}`}>{idx + 1}</td>
                      <td className={`py-2 px-2 ${cellBorder}`}>
                        <div className="font-semibold text-slate-900">{it.productName}</div>
                        {it.description && <div className="text-[10px] text-slate-500 mt-0.5">{it.description}</div>}
                        {it.dimensions && <div className="text-[9.5px] font-mono text-slate-400">Dim: {it.dimensions}</div>}
                      </td>
                      <td className={`py-2 px-1.5 font-mono ${cellBorder}`}>{it.hsCode || '—'}</td>
                      <td className={`py-2 px-1.5 font-mono ${cellBorder}`}>{it.packageNumber || '—'}</td>
                      <td className={`py-2 px-1.5 ${cellBorder}`}>{it.packagingType || '—'}</td>
                      <td className={`py-2 px-1.5 text-right font-mono tabular-nums ${cellBorder}`}>{it.numberOfPackages}</td>
                      <td className={`py-2 px-1.5 text-right font-mono tabular-nums ${cellBorder}`}>
                        {formatNumber(it.quantity, 0)} {it.unit}
                      </td>
                      <td className={`py-2 px-1.5 text-right font-mono tabular-nums ${cellBorder}`}>{formatNumber(it.netWeight, 2)}</td>
                      <td className={`py-2 px-1.5 text-right font-mono tabular-nums ${cellBorder}`}>{formatNumber(it.grossWeight, 2)}</td>
                      <td className={`py-2 px-1.5 text-right font-mono tabular-nums font-semibold ${cellBorder}`}>
                        {formatNumber(it.volumeCbm, 2)}
                      </td>
                    </tr>
                  ) : (
                    <tr key={idx} className={rowBg}>
                      <td className={`py-2 px-1.5 text-center tabular-nums ${cellBorder}`}>{idx + 1}</td>
                      <td className={`py-2 px-2 ${cellBorder}`}>
                        <div className="font-semibold text-slate-900">{it.productName}</div>
                        {it.description && <div className="text-[10px] text-slate-500 mt-0.5">{it.description}</div>}
                      </td>
                      <td className={`py-2 px-1.5 font-mono ${cellBorder}`}>{it.hsCode || '—'}</td>
                      <td className={`py-2 px-1.5 ${cellBorder}`}>{it.countryOfOrigin || doc.countryOfOrigin}</td>
                      <td className={`py-2 px-1.5 text-right font-mono tabular-nums ${cellBorder}`}>
                        {formatNumber(it.quantity, 0)}
                      </td>
                      <td className={`py-2 px-1.5 text-center ${cellBorder}`}>{it.unit}</td>
                      <td className={`py-2 px-2 text-right font-mono tabular-nums ${cellBorder}`}>
                        {formatCurrency(it.unitPrice, doc.currency)}
                      </td>
                      <td className={`py-2 px-2 text-right font-mono tabular-nums font-semibold ${cellBorder}`}>
                        {formatCurrency(it.totalAmount, doc.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* SUMMARY BLOCK */}
          {doc.docType === 'PL' ? (
            <div className="mt-4 grid grid-cols-5 gap-3 rounded border border-slate-200 bg-slate-50/70 p-3">
              <div>
                <div className="text-[9.5px] uppercase text-slate-500">Total Packages</div>
                <div className="text-sm font-mono font-bold tabular-nums">{doc.totalPackages}</div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase text-slate-500">Total Quantity</div>
                <div className="text-sm font-mono font-bold tabular-nums">{formatNumber(doc.totalQuantity, 2)}</div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase text-slate-500">Total Net Weight</div>
                <div className="text-sm font-mono font-bold tabular-nums">{formatNumber(doc.totalNetWeight, 2)} kg</div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase text-slate-500">Total Gross Weight</div>
                <div className="text-sm font-mono font-bold tabular-nums">{formatNumber(doc.totalGrossWeight, 2)} kg</div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase text-slate-500">Total Volume</div>
                <div className="text-sm font-mono font-bold tabular-nums">{formatNumber(doc.totalVolumeCbm, 3)} CBM</div>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-12 gap-6 items-start">
              <div className="col-span-7">
                {!doc.hiddenSections?.amountInWords && (
                  <div>
                    <div className="text-[9.5px] font-bold uppercase tracking-wider" style={{ color: accent }}>
                      Amount in Words
                    </div>
                    <div className="text-xs font-semibold text-slate-900 mt-1 leading-snug">
                      {doc.amountInWords}
                    </div>
                  </div>
                )}
              </div>
              <div className="col-span-5 space-y-1.5 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">Subtotal</span>
                  <span className="font-mono font-semibold tabular-nums">{formatCurrency(doc.subtotal, doc.currency)}</span>
                </div>
                {doc.discount > 0 && (
                  <div className="flex justify-between text-rose-700">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">- {formatCurrency(doc.discount, doc.currency)}</span>
                  </div>
                )}
                {doc.freightCharges > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Freight Charges</span>
                    <span className="font-mono tabular-nums">{formatCurrency(doc.freightCharges, doc.currency)}</span>
                  </div>
                )}
                {doc.insuranceCharges > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Insurance Charges</span>
                    <span className="font-mono tabular-nums">{formatCurrency(doc.insuranceCharges, doc.currency)}</span>
                  </div>
                )}
                {doc.otherCharges > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">{doc.otherChargesLabel || 'Other Charges'}</span>
                    <span className="font-mono tabular-nums">{formatCurrency(doc.otherCharges, doc.currency)}</span>
                  </div>
                )}
                {doc.taxAmount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Tax ({doc.taxRate}%)</span>
                    <span className="font-mono tabular-nums">{formatCurrency(doc.taxAmount, doc.currency)}</span>
                  </div>
                )}
                <div
                  className="flex justify-between items-center rounded px-2.5 py-1.5 text-white font-bold mt-2"
                  style={{ backgroundColor: primary }}
                >
                  <span className="text-xs">GRAND TOTAL</span>
                  <span className="font-mono text-sm tabular-nums">{formatCurrency(doc.grandTotal, doc.currency)}</span>
                </div>
              </div>
            </div>
          )}

          {/* BANK DETAILS */}
          {doc.docType !== 'PL' && bank && !doc.hiddenSections?.bankDetails && (
            <div className="mt-4 rounded border border-slate-200 bg-slate-50/70 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider mb-1.5" style={{ color: accent }}>
                Beneficiary Bank Details
              </div>
              <div className="grid grid-cols-2 gap-4 text-[10.5px]">
                <div className="space-y-0.5">
                  <div>
                    <span className="text-slate-500">Account Name:</span>{' '}
                    <span className="font-semibold text-slate-900">{bank.accountName}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Beneficiary Bank:</span>{' '}
                    <span className="font-semibold text-slate-900">{bank.bankName}</span>
                  </div>
                  <div className="text-slate-600">
                    <span className="text-slate-500">Bank Address:</span> {bank.bankAddress}
                  </div>
                </div>
                <div className="space-y-0.5">
                  <div>
                    <span className="text-slate-500">Account Number:</span>{' '}
                    <span className="font-mono font-semibold text-slate-900">{bank.accountNumber}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">IBAN Number:</span>{' '}
                    <span className="font-mono font-semibold text-slate-900">{bank.iban || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">SWIFT Code:</span>{' '}
                    <span className="font-mono font-semibold text-slate-900">{bank.swiftBic || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Currency:</span>{' '}
                    <span className="font-mono font-semibold text-slate-900">{bank.currency}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PACKING MARKS */}
          {doc.docType === 'PL' && !doc.hiddenSections?.shippingMarks && (doc.shippingMarks || doc.handlingInstructions || doc.remarks) && (
            <div className="mt-4 rounded border border-slate-200 p-3 space-y-2 text-[10.5px]">
              {doc.shippingMarks && (
                <div>
                  <span className="font-bold text-slate-700">Shipping Marks:</span>
                  <pre className="font-mono text-[10px] text-slate-700 whitespace-pre-wrap mt-0.5">{doc.shippingMarks}</pre>
                </div>
              )}
              {doc.handlingInstructions && (
                <div>
                  <span className="font-bold text-slate-700">Handling Instructions:</span>{' '}
                  <span className="text-slate-600">{doc.handlingInstructions}</span>
                </div>
              )}
              {doc.remarks && (
                <div>
                  <span className="font-bold text-slate-700">Remarks:</span>{' '}
                  <span className="text-slate-600">{doc.remarks}</span>
                </div>
              )}
            </div>
          )}

          {/* NOTES / TERMS / DECLARATION */}
          <div className="mt-4 space-y-2.5 text-[10.5px]">
            {!doc.hiddenSections?.notes && doc.notes && (
              <div>
                <div className="text-[9.5px] font-bold uppercase tracking-wider" style={{ color: accent }}>Notes</div>
                <div className="text-slate-600 whitespace-pre-line mt-0.5">{doc.notes}</div>
              </div>
            )}
            {!doc.hiddenSections?.terms && doc.termsAndConditions && (
              <div>
                <div className="text-[9.5px] font-bold uppercase tracking-wider" style={{ color: accent }}>
                  Terms & Conditions
                </div>
                <div className="text-slate-600 whitespace-pre-line mt-0.5">{doc.termsAndConditions}</div>
              </div>
            )}
            {doc.docType === 'CI' && !doc.hiddenSections?.declaration && doc.declarationText && (
              <div>
                <div className="text-[9.5px] font-bold uppercase tracking-wider" style={{ color: accent }}>
                  Exporter Declaration
                </div>
                <div className="text-slate-700 italic mt-0.5">{doc.declarationText}</div>
              </div>
            )}
            {(doc.customFields || [])
              .filter((cf) => cf.label && cf.value && cf.placement === 'additional')
              .map((cf, i) => (
                <div key={i}>
                  <div className="text-[9.5px] font-bold uppercase tracking-wider" style={{ color: accent }}>
                    {cf.label}
                  </div>
                  <div className="text-slate-600 mt-0.5">{cf.value}</div>
                </div>
              ))}
          </div>
        </div>

        {/* SIGNATURE LINE & FOOTER */}
        <div className="mt-6 pt-4">
          {!doc.hiddenSections?.signatureStamp && (
            <div className="flex items-end justify-between gap-8 pb-5 pt-10">
              <div
                className={`w-56 ${
                  template.signaturePosition === 'left' ? 'mr-auto' : 'ml-auto'
                }`}
              >
                <div className="border-t border-slate-300 pt-1.5">
                  <div className="text-xs font-bold text-slate-900">{exp.signatoryName || 'Authorized Signatory'}</div>
                  <div className="text-[10px] text-slate-500">{exp.signatoryPosition || 'Export Compliance'}</div>
                </div>
              </div>
            </div>
          )}

          <div className="border-t border-slate-200 pt-2 flex items-center justify-between text-[9.5px] text-slate-500">
            <span className="truncate max-w-[80%]">{template.footerNotes}</span>
            {template.showPageNumbers && <span className="font-mono shrink-0">Page 1 of 1</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
