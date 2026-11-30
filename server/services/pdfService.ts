import PDFDocument from 'pdfkit';
import type { DocumentTemplate, ExportDocument } from '../../src/types/domain';
import { queryOne } from '../db.ts';
import { formatCurrency, formatDateDisplay, formatNumber } from '../utils/formatters.ts';
import {
  parseAppImageIdFromUrl,
  parseCompanyLogoIdFromUrl,
  parseDocumentAttachmentIdFromUrl,
  parseProductImageIdFromUrl,
} from '../utils/imageUtils.ts';

async function resolveImageBuffer(
  urlOrData: string | null | undefined,
  fallbackCompanyId?: number | null
): Promise<Buffer | null> {
  if (!urlOrData) return null;

  if (urlOrData.startsWith('data:image/')) {
    if (urlOrData.startsWith('data:image/svg+xml')) return null;
    const base64Part = urlOrData.split(',')[1];
    if (!base64Part) return null;
    try {
      return Buffer.from(base64Part, 'base64');
    } catch {
      return null;
    }
  }

  const companyLogoId = parseCompanyLogoIdFromUrl(urlOrData);
  if (companyLogoId) {
    const row = await queryOne<{ logo_blob: Buffer | null }>(
      'SELECT logo_blob FROM companies WHERE id = ?',
      [companyLogoId]
    );
    if (row?.logo_blob) return Buffer.isBuffer(row.logo_blob) ? row.logo_blob : Buffer.from(row.logo_blob);
  }

  const appImageId = parseAppImageIdFromUrl(urlOrData);
  if (appImageId) {
    const row = await queryOne<{ image_blob: Buffer | null }>(
      'SELECT image_blob FROM app_images WHERE id = ?',
      [appImageId]
    );
    if (row?.image_blob) return Buffer.isBuffer(row.image_blob) ? row.image_blob : Buffer.from(row.image_blob);
  }

  const productImageId = parseProductImageIdFromUrl(urlOrData);
  if (productImageId) {
    const row = await queryOne<{ image_blob: Buffer | null }>(
      'SELECT image_blob FROM products WHERE id = ?',
      [productImageId]
    );
    if (row?.image_blob) return Buffer.isBuffer(row.image_blob) ? row.image_blob : Buffer.from(row.image_blob);
  }

  const attachmentId = parseDocumentAttachmentIdFromUrl(urlOrData);
  if (attachmentId) {
    const row = await queryOne<{ file_blob: Buffer | null }>(
      'SELECT file_blob FROM document_attachments WHERE id = ?',
      [attachmentId]
    );
    if (row?.file_blob) return Buffer.isBuffer(row.file_blob) ? row.file_blob : Buffer.from(row.file_blob);
  }

  // Fallback for legacy snapshot paths pointing to old asset paths when company BLOB exists in DB
  if (fallbackCompanyId) {
    const row = await queryOne<{ logo_blob: Buffer | null }>(
      'SELECT logo_blob FROM companies WHERE id = ?',
      [fallbackCompanyId]
    );
    if (row?.logo_blob) return Buffer.isBuffer(row.logo_blob) ? row.logo_blob : Buffer.from(row.logo_blob);
  }

  return null;
}

function mapFontFamily(fontName: string | undefined): { regular: string; bold: string } {
  if (fontName === 'Times') return { regular: 'Times-Roman', bold: 'Times-Bold' };
  if (fontName === 'Courier') return { regular: 'Courier', bold: 'Courier-Bold' };
  return { regular: 'Helvetica', bold: 'Helvetica-Bold' };
}

export async function generateExportDocumentPdf(
  docData: ExportDocument,
  template: DocumentTemplate,
  dateFormat = 'YYYY-MM-DD'
): Promise<Buffer> {
  const showLogo = template.companyInfoDisplay?.showLogo ?? true;
  const resolvedLogoBuf = showLogo
    ? await resolveImageBuffer(docData.exporterSnapshot?.logoUrl, docData.companyId)
    : null;

  return new Promise((resolve, reject) => {
    const marginTop = template.marginTop || 40;
    const marginRight = template.marginRight || 38;
    const marginBottom = template.marginBottom || 44;
    const marginLeft = template.marginLeft || 38;

    const pdf = new PDFDocument({
      size: 'A4',
      layout: template.orientation === 'landscape' ? 'landscape' : 'portrait',
      margins: { top: marginTop, right: marginRight, bottom: marginBottom, left: marginLeft },
      bufferPages: true,
      info: {
        Title: `${docData.documentHeading} - ${docData.documentNumber}`,
        Author: docData.exporterSnapshot.name,
        Subject: `ExportDocs ${docData.docType}`,
      },
    });

    const chunks: Buffer[] = [];
    pdf.on('data', (c) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    const fonts = mapFontFamily(template.fontFamily);
    const baseSize = Math.min(11, Math.max(8, template.fontSize || 9.5));
    const primary = template.primaryColor || '#0F172A';
    const accent = template.accentColor || '#1D4ED8';
    const muted = '#475569';
    const borderCol = '#CBD5E1';
    const softBg = '#F8FAFC';

    const pageW = pdf.page.width;
    const pageH = pdf.page.height;
    const contentW = pageW - marginLeft - marginRight;
    const maxY = pageH - marginBottom - 26;

    const exp = docData.exporterSnapshot;
    const buyer = docData.buyerSnapshot;
    const infoDisplay = template.companyInfoDisplay || {
      showLogo: true,
      showRegistration: true,
      showTin: true,
      showLicense: true,
      showWebsite: true,
      showEmail: true,
      showPhone: true,
    };

    const ensureSpace = (neededH: number): number => {
      if (pdf.y + neededH > maxY) {
        pdf.addPage();
        return marginTop;
      }
      return pdf.y;
    };

    // --- HEADER BLOCK ---
    let y = marginTop;
    const logoBuf = infoDisplay.showLogo ? resolvedLogoBuf : null;
    const logoPlacement = template.logoPlacement || 'left';

    const headerTitle = docData.documentHeading || template.headerTitle || 'EXPORT DOCUMENT';

    let renderedBanner = false;
    if (logoBuf) {
      try {
        const opened = (pdf as any).openImage(logoBuf);
        const maxBannerH = template.orientation === 'landscape' ? 145 : 185;
        const naturalRatio = opened && opened.width > 0 ? opened.height / opened.width : 0.22;
        const targetH = pageW * naturalRatio;
        let drawH = targetH;
        if (targetH <= maxBannerH) {
          pdf.image(opened, 0, 0, { width: pageW });
        } else {
          drawH = maxBannerH;
          pdf.image(opened, 0, 0, { width: pageW, height: maxBannerH });
        }
        y = drawH + 12;
        renderedBanner = true;
      } catch {
        renderedBanner = false;
      }
    }

    if (renderedBanner) {
      const leftW = contentW * 0.56;
      const rightX = marginLeft + contentW * 0.58;
      const rightW = contentW * 0.42;

      pdf.font(fonts.bold).fontSize(15).fillColor(primary).text(headerTitle, marginLeft, y, { width: leftW });
      let leftY = pdf.y + 2;
      if (docData.status !== 'Issued') {
        pdf.font(fonts.bold).fontSize(8).fillColor('#D97706').text(`STATUS: ${docData.status.toUpperCase()}`, marginLeft, leftY, { width: leftW });
        leftY = pdf.y + 1;
      }

      pdf.font(fonts.bold).fontSize(10.5).fillColor(accent).text(docData.documentNumber, rightX, y, { width: rightW, align: 'right' });
      let rightY = pdf.y + 2;
      pdf.font(fonts.regular).fontSize(8.3).fillColor(muted);
      pdf.text(`Issue Date: ${formatDateDisplay(docData.issueDate, dateFormat)}`, rightX, rightY, { width: rightW, align: 'right' });
      rightY = pdf.y + 1;
      if (docData.docType === 'PI' && docData.expiryDate) {
        pdf.text(`Valid Until: ${formatDateDisplay(docData.expiryDate, dateFormat)}`, rightX, rightY, { width: rightW, align: 'right' });
        rightY = pdf.y + 1;
      }

      y = Math.max(leftY, rightY) + 8;
    } else if (logoPlacement === 'center') {
      pdf.font(fonts.bold).fontSize(13).fillColor(primary).text(exp.name, marginLeft, y, { width: contentW, align: 'center' });
      y = pdf.y + 2;
      pdf.font(fonts.regular).fontSize(8.5).fillColor(muted).text(
        `${exp.address}, ${exp.city} ${exp.postalCode}, ${exp.country}`,
        marginLeft,
        y,
        { width: contentW, align: 'center' }
      );
      y = pdf.y + 8;
      pdf.font(fonts.bold).fontSize(16).fillColor(accent).text(headerTitle, marginLeft, y, { width: contentW, align: 'center' });
      y = pdf.y + 10;
    } else {
      pdf.font(fonts.bold).fontSize(13).fillColor(primary).text(exp.name, marginLeft, y, { width: contentW * 0.56 });
      let leftY = pdf.y + 2;
      pdf.font(fonts.regular).fontSize(8.3).fillColor(muted);
      const addressLine = `${exp.address}, ${exp.city} ${exp.postalCode || ''}, ${exp.country}`;
      pdf.text(addressLine, marginLeft, leftY, { width: contentW * 0.56 });
      leftY = pdf.y + 1;

      const contactParts: string[] = [];
      if (infoDisplay.showPhone && exp.phone) contactParts.push(`Tel: ${exp.phone}`);
      if (infoDisplay.showEmail && exp.email) contactParts.push(exp.email);
      if (infoDisplay.showWebsite && exp.website) contactParts.push(exp.website);
      if (contactParts.length) {
        pdf.text(contactParts.join(' · '), marginLeft, leftY, { width: contentW * 0.56 });
        leftY = pdf.y + 1;
      }

      const regParts: string[] = [];
      if (infoDisplay.showRegistration && exp.registrationNumber) regParts.push(`Reg: ${exp.registrationNumber}`);
      if (infoDisplay.showTin && exp.tin) regParts.push(`TIN: ${exp.tin}`);
      if (infoDisplay.showLicense && exp.exportLicenseNumber) regParts.push(`Lic: ${exp.exportLicenseNumber}`);
      if (regParts.length) {
        pdf.text(regParts.join(' · '), marginLeft, leftY, { width: contentW * 0.56 });
        leftY = pdf.y + 1;
      }

      // Right side document title & number
      const rightX = marginLeft + contentW * 0.58;
      const rightW = contentW * 0.42;
      pdf.font(fonts.bold).fontSize(16).fillColor(primary).text(headerTitle, rightX, y, { width: rightW, align: 'right' });
      let rightY = pdf.y + 3;
      pdf.font(fonts.bold).fontSize(10.5).fillColor(accent).text(docData.documentNumber, rightX, rightY, { width: rightW, align: 'right' });
      rightY = pdf.y + 2;
      pdf.font(fonts.regular).fontSize(8.3).fillColor(muted);
      pdf.text(`Issue Date: ${formatDateDisplay(docData.issueDate, dateFormat)}`, rightX, rightY, { width: rightW, align: 'right' });
      rightY = pdf.y + 1;
      if (docData.docType === 'PI' && docData.expiryDate) {
        pdf.text(`Valid Until: ${formatDateDisplay(docData.expiryDate, dateFormat)}`, rightX, rightY, { width: rightW, align: 'right' });
        rightY = pdf.y + 1;
      }
      if (docData.status !== 'Issued') {
        pdf.font(fonts.bold).fontSize(8).fillColor('#D97706').text(`STATUS: ${docData.status.toUpperCase()}`, rightX, rightY, { width: rightW, align: 'right' });
        rightY = pdf.y + 1;
      }

      y = Math.max(leftY, rightY) + 10;
    }

    // Accent rule
    pdf.moveTo(marginLeft, y).lineTo(pageW - marginRight, y).lineWidth(1.5).strokeColor(primary).stroke();
    y += 10;

    // --- BUYER / CONSIGNEE & DOCUMENT REFERENCES GRID ---
    const colGap = 16;
    const halfW = (contentW - colGap) / 2;

    const metaPairs: Array<[string, string]> = [];
    if (docData.docType === 'PI') {
      if (docData.buyerReference) metaPairs.push(['Buyer Reference', docData.buyerReference]);
      if (docData.quotationReference) metaPairs.push(['Quotation Ref.', docData.quotationReference]);
      if (docData.estimatedShipmentDate) metaPairs.push(['Est. Shipment', formatDateDisplay(docData.estimatedShipmentDate, dateFormat)]);
    } else if (docData.docType === 'CI') {
      if (docData.exportReference) metaPairs.push(['Export Ref.', docData.exportReference]);
      if (docData.proformaReference) metaPairs.push(['Proforma Ref.', docData.proformaReference]);
      if (docData.purchaseOrderNumber) metaPairs.push(['PO Number', docData.purchaseOrderNumber]);
      if (docData.shipmentDate) metaPairs.push(['Shipment Date', formatDateDisplay(docData.shipmentDate, dateFormat)]);
    } else {
      if (docData.commercialInvoiceReference) metaPairs.push(['Commercial Inv.', docData.commercialInvoiceReference]);
      if (docData.proformaReference) metaPairs.push(['Proforma Ref.', docData.proformaReference]);
      if (docData.exportReference) metaPairs.push(['Export Ref.', docData.exportReference]);
    }
    if (docData.docType !== 'PL') {
      metaPairs.push(['Currency', docData.currency]);
    }

    for (const cf of docData.customFields || []) {
      if (cf.label && cf.value && (!cf.placement || cf.placement === 'document')) {
        metaPairs.push([cf.label, cf.value]);
      }
    }

    const startPartyY = y;
    pdf.font(fonts.bold).fontSize(8).fillColor(accent).text('BUYER / CONSIGNEE', marginLeft, startPartyY);
    let bY = pdf.y + 3;
    pdf.font(fonts.bold).fontSize(9.5).fillColor(primary).text(buyer.companyName, marginLeft, bY, { width: halfW });
    bY = pdf.y + 1;
    pdf.font(fonts.regular).fontSize(8.5).fillColor(muted);
    if (buyer.address) {
      pdf.text(`${buyer.address}`, marginLeft, bY, { width: halfW });
      bY = pdf.y + 1;
    }
    const cityLine = [buyer.city, buyer.stateProvince, buyer.postalCode, buyer.country].filter(Boolean).join(', ');
    if (cityLine) {
      pdf.text(cityLine, marginLeft, bY, { width: halfW });
      bY = pdf.y + 1;
    }
    const buyerPhones =
      Array.isArray(buyer.phoneNumbers) && buyer.phoneNumbers.length > 0
        ? buyer.phoneNumbers.join(' / ')
        : buyer.phone || '';
    const buyerContact = [
      buyer.contactPerson ? `Attn: ${buyer.contactPerson}` : '',
      buyerPhones,
      buyer.email,
    ]
      .filter(Boolean)
      .join(' · ');
    if (buyerContact) {
      pdf.text(buyerContact, marginLeft, bY, { width: halfW });
      bY = pdf.y + 1;
    }
    const buyerTin = buyer.tin || buyer.taxRegistrationNumber;
    if (buyerTin) {
      pdf.text(`TIN: ${buyerTin}`, marginLeft, bY, { width: halfW });
      bY = pdf.y + 1;
    }

    // Right: References box
    const refX = marginLeft + halfW + colGap;
    pdf.font(fonts.bold).fontSize(8).fillColor(accent).text('DOCUMENT REFERENCES', refX, startPartyY);
    let rY = pdf.y + 3;
    for (const [k, v] of metaPairs) {
      pdf.font(fonts.regular).fontSize(8.3).fillColor(muted).text(`${k}:`, refX, rY, { width: 95 });
      pdf.font(fonts.bold).fontSize(8.3).fillColor(primary).text(v, refX + 98, rY, { width: halfW - 98, align: 'right' });
      rY = Math.max(pdf.y, rY + 12) + 2;
    }

    y = Math.max(bY, rY) + 10;

    // --- SHIPMENT & TRADE TERMS ---
    if (!docData.hiddenSections?.shipmentDetails) {
      const shipFields: Array<[string, string]> = [
        ['Country of Origin', docData.countryOfOrigin],
        ['Destination', docData.countryOfDestination],
        ['Port of Loading', docData.portOfLoading],
        ['Port of Discharge', docData.portOfDischarge],
        ['Place of Delivery', docData.placeOfDelivery],
        ['Mode of Transport', docData.modeOfTransport],
        ['Incoterms® 2020', docData.incoterms],
      ];
      if (docData.docType !== 'PL') {
        shipFields.push(['Payment Terms', docData.paymentTerms]);
      }
      if (docData.billOfLadingNumber) shipFields.push(['B/L / AWB No.', docData.billOfLadingNumber]);
      if (docData.containerNumber) shipFields.push(['Container No.', docData.containerNumber]);
      if (docData.sealNumber) shipFields.push(['Seal No.', docData.sealNumber]);
      for (const cf of docData.customFields || []) {
        if (cf.label && cf.value && cf.placement === 'shipment') {
          shipFields.push([cf.label, cf.value]);
        }
      }

      const shipCols = template.orientation === 'landscape' ? 4 : 3;
      const shipCellW = contentW / shipCols;
      const shipRows = Math.ceil(shipFields.length / shipCols);
      const boxH = shipRows * 26 + 14;
      y = ensureSpace(boxH + 10);

      pdf.rect(marginLeft, y, contentW, boxH).fillAndStroke(softBg, borderCol);
      let sY = y + 7;
      for (let r = 0; r < shipRows; r++) {
        for (let c = 0; c < shipCols; c++) {
          const idx = r * shipCols + c;
          if (idx >= shipFields.length) break;
          const [label, val] = shipFields[idx];
          const cx = marginLeft + c * shipCellW + 8;
          pdf.font(fonts.regular).fontSize(7.2).fillColor(muted).text(label.toUpperCase(), cx, sY, { width: shipCellW - 14, lineBreak: false, ellipsis: true });
          pdf.font(fonts.bold).fontSize(8.3).fillColor(primary).text(val || '—', cx, sY + 9, { width: shipCellW - 14, lineBreak: false, ellipsis: true });
        }
        sY += 26;
      }
      y += boxH + 12;
    }

    // --- PRODUCT / PACKING TABLE WITH REPEATED HEADERS ---
    interface ColDef {
      header: string;
      widthPct: number;
      align: 'left' | 'right' | 'center';
      value: (item: ExportDocument['items'][number], idx: number) => string;
    }

    const columns: ColDef[] =
      docData.docType === 'PL'
        ? [
            { header: '#', widthPct: 0.04, align: 'center', value: (_, i) => String(i + 1) },
            {
              header: 'Product Description',
              widthPct: 0.25,
              align: 'left',
              value: (it) => (it.description ? `${it.productName}\n${it.description}` : it.productName),
            },
            { header: 'HS Code', widthPct: 0.1, align: 'left', value: (it) => it.hsCode || '—' },
            { header: 'Pkg Marks', widthPct: 0.11, align: 'left', value: (it) => it.packageNumber || '—' },
            { header: 'Pkg Type', widthPct: 0.1, align: 'left', value: (it) => it.packagingType || '—' },
            { header: 'Pkgs', widthPct: 0.06, align: 'right', value: (it) => String(it.numberOfPackages || 0) },
            { header: 'Qty', widthPct: 0.09, align: 'right', value: (it) => `${formatNumber(it.quantity, 0)} ${it.unit}` },
            { header: 'Net Wt (kg)', widthPct: 0.09, align: 'right', value: (it) => formatNumber(it.netWeight, 2) },
            { header: 'Gross Wt (kg)', widthPct: 0.09, align: 'right', value: (it) => formatNumber(it.grossWeight, 2) },
            { header: 'CBM', widthPct: 0.07, align: 'right', value: (it) => formatNumber(it.volumeCbm, 2) },
          ]
        : [
            { header: '#', widthPct: 0.04, align: 'center', value: (_, i) => String(i + 1) },
            {
              header: 'Product Name & Description',
              widthPct: 0.36,
              align: 'left',
              value: (it) => (it.description ? `${it.productName}\n${it.description}` : it.productName),
            },
            { header: 'HS Code', widthPct: 0.11, align: 'left', value: (it) => it.hsCode || '—' },
            { header: 'Origin', widthPct: 0.11, align: 'left', value: (it) => it.countryOfOrigin || docData.countryOfOrigin },
            { header: 'Qty', widthPct: 0.08, align: 'right', value: (it) => formatNumber(it.quantity, 0) },
            { header: 'Unit', widthPct: 0.06, align: 'center', value: (it) => it.unit },
            { header: 'Unit Price', widthPct: 0.11, align: 'right', value: (it) => formatCurrency(it.unitPrice, docData.currency) },
            { header: 'Total Amount', widthPct: 0.13, align: 'right', value: (it) => formatCurrency(it.totalAmount, docData.currency) },
          ];

    const colWidths = columns.map((c) => c.widthPct * contentW);

    const drawTableHeader = (topY: number): number => {
      const hdrH = 22;
      pdf.rect(marginLeft, topY, contentW, hdrH).fill(primary);
      let cx = marginLeft;
      pdf.font(fonts.bold).fontSize(7.8).fillColor('#FFFFFF');
      columns.forEach((col, i) => {
        const w = colWidths[i];
        pdf.text(col.header, cx + 4, topY + 7, { width: w - 8, align: col.align, lineBreak: false });
        cx += w;
      });
      return topY + hdrH;
    };

    y = ensureSpace(56);
    y = drawTableHeader(y);

    docData.items.forEach((item, idx) => {
      const cellTexts = columns.map((c) => c.value(item, idx));
      let rowH = 20;
      pdf.font(fonts.regular).fontSize(baseSize - 1.2);
      cellTexts.forEach((txt, i) => {
        const h = pdf.heightOfString(txt, { width: colWidths[i] - 8 }) + 10;
        if (h > rowH) rowH = h;
      });

      if (y + rowH > maxY) {
        pdf.addPage();
        y = marginTop;
        if (template.repeatTableHeaders) {
          y = drawTableHeader(y);
        }
      }

      if (template.tableStyle === 'striped' && idx % 2 === 1) {
        pdf.rect(marginLeft, y, contentW, rowH).fill(softBg);
      }

      let cx = marginLeft;
      cellTexts.forEach((txt, i) => {
        const w = colWidths[i];
        const isFirstDesc = i === 1;
        if (isFirstDesc && txt.includes('\n')) {
          const [title, ...rest] = txt.split('\n');
          pdf.font(fonts.bold).fontSize(baseSize - 1).fillColor(primary).text(title, cx + 4, y + 5, { width: w - 8, align: columns[i].align });
          const afterTitleY = pdf.y + 1;
          pdf.font(fonts.regular).fontSize(baseSize - 2).fillColor(muted).text(rest.join('\n'), cx + 4, afterTitleY, { width: w - 8, align: columns[i].align });
        } else {
          pdf.font(i === columns.length - 1 ? fonts.bold : fonts.regular)
            .fontSize(baseSize - 1.2)
            .fillColor(primary)
            .text(txt, cx + 4, y + 5, { width: w - 8, align: columns[i].align });
        }
        if (template.tableStyle === 'bordered') {
          pdf.rect(cx, y, w, rowH).lineWidth(0.5).strokeColor(borderCol).stroke();
        }
        cx += w;
      });

      if (template.tableStyle !== 'bordered') {
        pdf.moveTo(marginLeft, y + rowH).lineTo(pageW - marginRight, y + rowH).lineWidth(0.5).strokeColor(borderCol).stroke();
      }
      y += rowH;
    });

    y += 12;

    // --- FINANCIAL SUMMARY (PI / CI) OR PACKING SUMMARY (PL) ---
    if (docData.docType === 'PL') {
      y = ensureSpace(68);
      pdf.rect(marginLeft, y, contentW, 44).fillAndStroke(softBg, borderCol);
      const sumCols = [
        ['TOTAL PACKAGES', `${docData.totalPackages}`],
        ['TOTAL QUANTITY', formatNumber(docData.totalQuantity, 2)],
        ['TOTAL NET WEIGHT', `${formatNumber(docData.totalNetWeight, 2)} kg`],
        ['TOTAL GROSS WEIGHT', `${formatNumber(docData.totalGrossWeight, 2)} kg`],
        ['TOTAL VOLUME', `${formatNumber(docData.totalVolumeCbm, 3)} CBM`],
      ];
      const sw = contentW / sumCols.length;
      sumCols.forEach(([lbl, val], i) => {
        const sx = marginLeft + i * sw + 8;
        pdf.font(fonts.regular).fontSize(7.2).fillColor(muted).text(lbl, sx, y + 9, { width: sw - 12 });
        pdf.font(fonts.bold).fontSize(10).fillColor(primary).text(val, sx, y + 21, { width: sw - 12 });
      });
      y += 56;
    } else {
      const summaryLines: Array<[string, string, boolean?]> = [
        ['Subtotal', formatCurrency(docData.subtotal, docData.currency)],
      ];
      if (docData.discount > 0) summaryLines.push(['Discount', `- ${formatCurrency(docData.discount, docData.currency)}`]);
      if (docData.freightCharges > 0) summaryLines.push(['Freight Charges', formatCurrency(docData.freightCharges, docData.currency)]);
      if (docData.insuranceCharges > 0) summaryLines.push(['Insurance Charges', formatCurrency(docData.insuranceCharges, docData.currency)]);
      if (docData.otherCharges > 0) summaryLines.push([docData.otherChargesLabel || 'Other Charges', formatCurrency(docData.otherCharges, docData.currency)]);
      if (docData.taxAmount > 0) summaryLines.push([`Tax (${docData.taxRate}%)`, formatCurrency(docData.taxAmount, docData.currency)]);
      summaryLines.push(['GRAND TOTAL', formatCurrency(docData.grandTotal, docData.currency), true]);

      const neededSumH = summaryLines.length * 16 + 34;
      y = ensureSpace(neededSumH);

      const leftWordsW = contentW * 0.54;
      const rightSumX = marginLeft + contentW * 0.58;
      const rightSumW = contentW * 0.42;

      if (!docData.hiddenSections?.amountInWords) {
        pdf.font(fonts.bold).fontSize(7.5).fillColor(accent).text('AMOUNT IN WORDS', marginLeft, y);
        pdf.font(fonts.bold).fontSize(9).fillColor(primary).text(docData.amountInWords, marginLeft, pdf.y + 3, { width: leftWordsW });
      }

      let sy = y;
      summaryLines.forEach(([lbl, val, isTotal]) => {
        if (isTotal) {
          sy += 4;
          pdf.rect(rightSumX, sy - 3, rightSumW, 20).fill(primary);
          pdf.font(fonts.bold).fontSize(9.5).fillColor('#FFFFFF').text(lbl, rightSumX + 8, sy + 2, { width: rightSumW * 0.5 });
          pdf.text(val, rightSumX + rightSumW * 0.45, sy + 2, { width: rightSumW * 0.55 - 8, align: 'right' });
          sy += 24;
        } else {
          pdf.font(fonts.regular).fontSize(8.5).fillColor(muted).text(lbl, rightSumX, sy, { width: rightSumW * 0.55 });
          pdf.font(fonts.bold).fontSize(8.5).fillColor(primary).text(val, rightSumX + rightSumW * 0.5, sy, { width: rightSumW * 0.5, align: 'right' });
          sy += 15;
        }
      });

      y = Math.max(pdf.y, sy) + 12;
    }

    // --- BENEFICIARY BANK DETAILS (PI / CI) ---
    if (docData.docType !== 'PL' && docData.bankSnapshot && !docData.hiddenSections?.bankDetails) {
      const bank = docData.bankSnapshot;
      const bankBoxH = 82;
      y = ensureSpace(bankBoxH + 10);
      pdf.rect(marginLeft, y, contentW, bankBoxH).fillAndStroke(softBg, borderCol);
      pdf.font(fonts.bold).fontSize(8).fillColor(accent).text('BENEFICIARY BANK DETAILS', marginLeft + 10, y + 8);
      const bColW = (contentW - 24) / 2;
      const b1X = marginLeft + 10;
      const b2X = marginLeft + 14 + bColW;
      let by1 = y + 22;
      pdf.font(fonts.regular).fontSize(8).fillColor(primary);
      pdf.text(`Account Name: ${bank.accountName}`, b1X, by1, { width: bColW });
      by1 = pdf.y + 2;
      pdf.text(`Beneficiary Bank: ${bank.bankName}`, b1X, by1, { width: bColW });
      by1 = pdf.y + 2;
      pdf.text(`Bank Address: ${bank.bankAddress}`, b1X, by1, { width: bColW });

      let by2 = y + 22;
      pdf.text(`Account Number: ${bank.accountNumber}`, b2X, by2, { width: bColW });
      by2 = pdf.y + 2;
      pdf.text(`IBAN Number: ${bank.iban || '—'}`, b2X, by2, { width: bColW });
      by2 = pdf.y + 2;
      pdf.text(`SWIFT Code: ${bank.swiftBic || '—'}`, b2X, by2, { width: bColW });
      by2 = pdf.y + 2;
      pdf.text(`Currency: ${bank.currency || docData.currency}`, b2X, by2, { width: bColW });
      y += bankBoxH + 12;
    }

    // --- SHIPPING MARKS / HANDLING (PL) ---
    if (docData.docType === 'PL' && !docData.hiddenSections?.shippingMarks) {
      const marksText = [
        docData.shippingMarks ? `Shipping Marks:\n${docData.shippingMarks}` : '',
        docData.handlingInstructions ? `Handling Instructions: ${docData.handlingInstructions}` : '',
        docData.remarks ? `Remarks: ${docData.remarks}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      if (marksText) {
        const h = pdf.heightOfString(marksText, { width: contentW - 16 }) + 20;
        y = ensureSpace(h + 8);
        pdf.rect(marginLeft, y, contentW, h).strokeColor(borderCol).lineWidth(0.75).stroke();
        pdf.font(fonts.regular).fontSize(8.2).fillColor(primary).text(marksText, marginLeft + 8, y + 8, { width: contentW - 16 });
        y += h + 10;
      }
    }

    // --- NOTES, TERMS & DECLARATION ---
    const extraBlocks: Array<[string, string]> = [];
    if (!docData.hiddenSections?.notes && docData.notes) extraBlocks.push(['NOTES', docData.notes]);
    if (!docData.hiddenSections?.terms && docData.termsAndConditions) extraBlocks.push(['TERMS & CONDITIONS', docData.termsAndConditions]);
    if (docData.docType === 'CI' && !docData.hiddenSections?.declaration && docData.declarationText) {
      extraBlocks.push(['EXPORTER DECLARATION', docData.declarationText]);
    }
    for (const cf of docData.customFields || []) {
      if (cf.label && cf.value && cf.placement === 'additional') {
        extraBlocks.push([cf.label.toUpperCase(), cf.value]);
      }
    }

    for (const [heading, body] of extraBlocks) {
      const estH = pdf.heightOfString(body, { width: contentW }) + 22;
      y = ensureSpace(estH);
      pdf.font(fonts.bold).fontSize(7.8).fillColor(accent).text(heading, marginLeft, y);
      pdf.font(fonts.regular).fontSize(8).fillColor(muted).text(body, marginLeft, pdf.y + 2, { width: contentW });
      y = pdf.y + 9;
    }

    // --- MANUAL SIGNATURE & STAMP SPACE ---
    if (!docData.hiddenSections?.signatureStamp) {
      y = ensureSpace(84);
      y += 6;
      const sigX = template.signaturePosition === 'left' ? marginLeft : pageW - marginRight - 190;

      pdf.moveTo(sigX, y + 44).lineTo(sigX + 185, y + 44).lineWidth(0.75).strokeColor(borderCol).stroke();
      pdf.font(fonts.bold).fontSize(8.5).fillColor(primary).text(exp.signatoryName || 'Authorized Signatory', sigX, y + 48, { width: 185 });
      pdf.font(fonts.regular).fontSize(7.8).fillColor(muted).text(exp.signatoryPosition || 'Export Compliance', sigX, pdf.y + 1, { width: 185 });
    }

    // --- PAGE NUMBERS & FOOTER NOTES ACROSS ALL BUFFERED PAGES ---
    const range = pdf.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      pdf.switchToPage(i);
      const footerY = pageH - marginBottom + 10;
      pdf.moveTo(marginLeft, footerY - 6).lineTo(pageW - marginRight, footerY - 6).lineWidth(0.5).strokeColor(borderCol).stroke();
      if (template.footerNotes) {
        pdf.font(fonts.regular).fontSize(7.2).fillColor(muted).text(template.footerNotes, marginLeft, footerY, {
          width: contentW - 80,
          lineBreak: false,
          ellipsis: true,
        });
      }
      if (template.showPageNumbers) {
        pdf.font(fonts.regular).fontSize(7.5).fillColor(muted).text(
          `Page ${i + 1} of ${range.count}`,
          pageW - marginRight - 75,
          footerY,
          { width: 75, align: 'right', lineBreak: false }
        );
      }
    }

    pdf.end();
  });
}
