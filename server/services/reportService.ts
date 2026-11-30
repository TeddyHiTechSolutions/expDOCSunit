import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import { formatCurrency, formatNumber } from '../utils/formatters.ts';
import { listAllDocuments } from './documentService.ts';

export type ReportKind =
  | 'by-type'
  | 'by-buyer'
  | 'by-company'
  | 'by-country'
  | 'by-date-range'
  | 'invoice-summary'
  | 'status-report';

export async function buildReportData(
  kind: ReportKind,
  filters: { companyId?: number; dateFrom?: string; dateTo?: string }
) {
  const docs = await listAllDocuments({
    companyId: filters.companyId,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
  });

  if (kind === 'by-type') {
    const map = new Map<string, { docType: string; count: number; totalValue: number; issuedCount: number }>();
    for (const d of docs) {
      const cur = map.get(d.docType) || { docType: d.docType, count: 0, totalValue: 0, issuedCount: 0 };
      cur.count += 1;
      cur.totalValue += d.grandTotal;
      if (d.status === 'Issued') cur.issuedCount += 1;
      map.set(d.docType, cur);
    }
    return {
      title: 'Documents by Type Report',
      columns: ['Document Type', 'Total Count', 'Issued Count', 'Total Value (Mixed Curr.)'],
      rows: Array.from(map.values()).map((r) => [r.docType, r.count, r.issuedCount, formatNumber(r.totalValue, 2)]),
    };
  }

  if (kind === 'by-buyer') {
    const map = new Map<string, { buyerName: string; country: string; count: number; totalValue: number }>();
    for (const d of docs) {
      const cur = map.get(d.buyerName) || { buyerName: d.buyerName, country: d.buyerCountry, count: 0, totalValue: 0 };
      cur.count += 1;
      cur.totalValue += d.grandTotal;
      map.set(d.buyerName, cur);
    }
    return {
      title: 'Documents by Buyer Report',
      columns: ['Buyer Company', 'Country', 'Document Count', 'Cumulative Invoice Value'],
      rows: Array.from(map.values()).map((r) => [r.buyerName, r.country, r.count, formatNumber(r.totalValue, 2)]),
    };
  }

  if (kind === 'by-company') {
    const map = new Map<string, { company: string; count: number; totalValue: number; issuedCount: number }>();
    for (const d of docs) {
      const cur = map.get(d.exporterName) || { company: d.exporterName, count: 0, totalValue: 0, issuedCount: 0 };
      cur.count += 1;
      cur.totalValue += d.grandTotal;
      if (d.status === 'Issued') cur.issuedCount += 1;
      map.set(d.exporterName, cur);
    }
    return {
      title: 'Documents by Exporter Company Report',
      columns: ['Exporter Company', 'Documents Created', 'Issued Documents', 'Cumulative Value'],
      rows: Array.from(map.values()).map((r) => [r.company, r.count, r.issuedCount, formatNumber(r.totalValue, 2)]),
    };
  }

  if (kind === 'by-country') {
    const map = new Map<string, { country: string; count: number; totalValue: number }>();
    for (const d of docs) {
      const cur = map.get(d.buyerCountry) || { country: d.buyerCountry, count: 0, totalValue: 0 };
      cur.count += 1;
      cur.totalValue += d.grandTotal;
      map.set(d.buyerCountry, cur);
    }
    return {
      title: 'Documents by Destination Country Report',
      columns: ['Destination Country', 'Shipment Documents', 'Total Value'],
      rows: Array.from(map.values()).map((r) => [r.country, r.count, formatNumber(r.totalValue, 2)]),
    };
  }

  if (kind === 'status-report') {
    const map = new Map<string, { status: string; pi: number; ci: number; pl: number; total: number }>();
    for (const d of docs) {
      const cur = map.get(d.status) || { status: d.status, pi: 0, ci: 0, pl: 0, total: 0 };
      if (d.docType === 'PI') cur.pi += 1;
      if (d.docType === 'CI') cur.ci += 1;
      if (d.docType === 'PL') cur.pl += 1;
      cur.total += 1;
      map.set(d.status, cur);
    }
    return {
      title: 'Document Status Breakdown Report',
      columns: ['Status', 'Proforma Invoices', 'Commercial Invoices', 'Packing Lists', 'Total'],
      rows: Array.from(map.values()).map((r) => [r.status, r.pi, r.ci, r.pl, r.total]),
    };
  }

  if (kind === 'invoice-summary') {
    const invoices = docs.filter((d) => d.docType === 'PI' || d.docType === 'CI');
    return {
      title: 'Export Invoice Summary Report',
      columns: ['Document No.', 'Type', 'Issue Date', 'Exporter', 'Buyer', 'Currency', 'Amount', 'Status'],
      rows: invoices.map((d) => [
        d.documentNumber,
        d.docType,
        d.issueDate,
        d.exporterName,
        d.buyerName,
        d.currency,
        formatCurrency(d.grandTotal, d.currency),
        d.status,
      ]),
    };
  }

  return {
    title: 'Documents by Date Range Report',
    columns: ['Document No.', 'Type', 'Issue Date', 'Exporter', 'Buyer', 'Country', 'Status', 'Total'],
    rows: docs.map((d) => [
      d.documentNumber,
      d.docType,
      d.issueDate,
      d.exporterName,
      d.buyerName,
      d.buyerCountry,
      d.status,
      d.docType === 'PL' ? `${formatNumber(d.totalGrossWeight, 2)} kg` : formatCurrency(d.grandTotal, d.currency),
    ]),
  };
}

export function generateReportExcel(title: string, columns: string[], rows: Array<Array<string | number>>): Buffer {
  const wb = XLSX.utils.book_new();
  const wsData = [[title], [`Generated: ${new Date().toISOString().slice(0, 10)}`], [], columns, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  XLSX.utils.book_append_sheet(wb, ws, 'ExportDocs Report');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function generateReportPdf(title: string, columns: string[], rows: Array<Array<string | number>>): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });
    const chunks: Buffer[] = [];
    pdf.on('data', (c) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);

    const contentW = pdf.page.width - 72;
    pdf.font('Helvetica-Bold').fontSize(15).fillColor('#0F172A').text(title, 36, 36);
    pdf.font('Helvetica').fontSize(8.5).fillColor('#475569').text(`ExportDocs Analytics · Generated ${new Date().toISOString().slice(0, 10)}`, 36, pdf.y + 3);

    let y = pdf.y + 14;
    const colW = contentW / columns.length;

    const drawHeader = (topY: number) => {
      pdf.rect(36, topY, contentW, 22).fill('#0F172A');
      pdf.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF');
      columns.forEach((col, i) => {
        pdf.text(col, 36 + i * colW + 5, topY + 7, { width: colW - 10, lineBreak: false, ellipsis: true });
      });
      return topY + 22;
    };

    y = drawHeader(y);

    rows.forEach((row, rIdx) => {
      if (y + 22 > pdf.page.height - 46) {
        pdf.addPage();
        y = drawHeader(36);
      }
      if (rIdx % 2 === 1) {
        pdf.rect(36, y, contentW, 20).fill('#F8FAFC');
      }
      pdf.font('Helvetica').fontSize(8).fillColor('#0F172A');
      row.forEach((cell, cIdx) => {
        pdf.text(String(cell), 36 + cIdx * colW + 5, y + 6, { width: colW - 10, lineBreak: false, ellipsis: true });
      });
      pdf.moveTo(36, y + 20).lineTo(36 + contentW, y + 20).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
      y += 20;
    });

    const range = pdf.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      pdf.switchToPage(i);
      pdf.font('Helvetica').fontSize(7.5).fillColor('#64748B').text(
        `Page ${i + 1} of ${range.count}`,
        pdf.page.width - 110,
        pdf.page.height - 28,
        { width: 74, align: 'right' }
      );
    }

    pdf.end();
  });
}
