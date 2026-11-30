import { Router } from 'express';
import { z } from 'zod';
import { type AuthRequest, hasPermission, requireAuth, requirePermission } from '../auth.ts';
import {
  callProcedure,
  connExecute,
  connQueryOne,
  execute,
  isDatabaseConnectionError,
  query,
  queryOne,
  withTransaction,
} from '../db.ts';
import {
  fetchDocumentByTypeAndId,
  fetchLinkedExportDocuments,
  generateNextDocumentNumber,
  getSystemSetting,
  getTableNameForType,
  listAllDocuments,
} from '../services/documentService.ts';
import { generateExportDocumentPdf } from '../services/pdfService.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';
import { logActivity } from '../utils/activityLogger.ts';
import { logAuditConn } from '../utils/audit.ts';
import { numberToWords } from '../utils/formatters.ts';
import { getRequestContext } from '../utils/requestContext.ts';
import type { DocType, DocumentTemplate, ExportDocument } from '../../src/types/domain';

const router = Router();
router.use(requireAuth);

const lineItemSchema = z.object({
  lineOrder: z.number().int().optional(),
  productId: z.number().int().nullable().optional(),
  productName: z.string().min(1),
  description: z.string().default(''),
  hsCode: z.string().default(''),
  countryOfOrigin: z.string().default(''),
  quantity: z.number().nonnegative(),
  unit: z.string().min(1),
  unitPrice: z.number().nonnegative().default(0),
  totalAmount: z.number().nonnegative().default(0),
  packageNumber: z.string().default(''),
  packagingType: z.string().default(''),
  numberOfPackages: z.number().nonnegative().default(0),
  netWeight: z.number().nonnegative().default(0),
  grossWeight: z.number().nonnegative().default(0),
  dimensions: z.string().default(''),
  volumeCbm: z.number().nonnegative().default(0),
});

const saveDocumentSchema = z.object({
  docType: z.enum(['PI', 'CI', 'PL']),
  documentNumber: z.string().optional(),
  companyId: z.number().int().positive(),
  buyerId: z.number().int().positive(),
  bankAccountId: z.number().int().nullable().optional(),
  templateId: z.number().int().nullable().optional(),
  sourceDocType: z.enum(['PI', 'CI', 'PL']).nullable().optional(),
  sourceDocId: z.number().int().nullable().optional(),
  issueDate: z.string().min(4),
  expiryDate: z.string().nullable().optional(),
  estimatedShipmentDate: z.string().nullable().optional(),
  shipmentDate: z.string().nullable().optional(),
  buyerReference: z.string().nullable().optional(),
  quotationReference: z.string().nullable().optional(),
  exportReference: z.string().nullable().optional(),
  proformaReference: z.string().nullable().optional(),
  commercialInvoiceReference: z.string().nullable().optional(),
  purchaseOrderNumber: z.string().nullable().optional(),
  countryOfOrigin: z.string().min(1),
  countryOfDestination: z.string().min(1),
  portOfLoading: z.string().default(''),
  portOfDischarge: z.string().default(''),
  placeOfDelivery: z.string().default(''),
  modeOfTransport: z.string().default('Ocean Freight (FCL)'),
  incoterms: z.string().default('FOB'),
  paymentTerms: z.string().default(''),
  currency: z.string().default('USD'),
  billOfLadingNumber: z.string().nullable().optional(),
  containerNumber: z.string().nullable().optional(),
  sealNumber: z.string().nullable().optional(),
  documentHeading: z.string().min(2),
  sectionOrder: z.array(z.string()).default([]),
  hiddenSections: z.record(z.string(), z.boolean()).default({}),
  customFields: z
    .array(
      z.object({
        label: z.string(),
        value: z.string(),
        placement: z.enum(['document', 'shipment', 'additional']).optional(),
      })
    )
    .default([]),
  exporterSnapshot: z.record(z.string(), z.any()),
  buyerSnapshot: z.record(z.string(), z.any()),
  bankSnapshot: z.record(z.string(), z.any()).nullable().optional(),
  items: z.array(lineItemSchema).min(1, 'At least one line item is required'),
  discount: z.number().nonnegative().default(0),
  freightCharges: z.number().nonnegative().default(0),
  insuranceCharges: z.number().nonnegative().default(0),
  otherCharges: z.number().nonnegative().default(0),
  otherChargesLabel: z.string().default('Other Charges'),
  taxRate: z.number().nonnegative().default(0),
  notes: z.string().default(''),
  termsAndConditions: z.string().default(''),
  declarationText: z.string().default(''),
  shippingMarks: z.string().default(''),
  handlingInstructions: z.string().default(''),
  remarks: z.string().default(''),
  syncLinked: z.boolean().default(true).optional(),
});

function computeServerTotals(d: z.infer<typeof saveDocumentSchema>) {
  const items = d.items.map((it, idx) => ({
    ...it,
    lineOrder: idx + 1,
    totalAmount: Math.round(it.quantity * it.unitPrice * 100) / 100,
  }));
  const subtotal = Math.round(items.reduce((s, it) => s + it.totalAmount, 0) * 100) / 100;
  const taxable = Math.max(0, subtotal - d.discount + d.freightCharges + d.insuranceCharges + d.otherCharges);
  const taxAmount = Math.round(taxable * (d.taxRate / 100) * 100) / 100;
  const grandTotal = Math.round((taxable + taxAmount) * 100) / 100;
  const amountInWords = numberToWords(grandTotal, d.currency || 'USD');

  const totalPackages = items.reduce((s, it) => s + (it.numberOfPackages || 0), 0);
  const totalQuantity = Math.round(items.reduce((s, it) => s + it.quantity, 0) * 1000) / 1000;
  const totalNetWeight = Math.round(items.reduce((s, it) => s + (it.netWeight || 0), 0) * 1000) / 1000;
  const totalGrossWeight = Math.round(items.reduce((s, it) => s + (it.grossWeight || 0), 0) * 1000) / 1000;
  const totalVolumeCbm = Math.round(items.reduce((s, it) => s + (it.volumeCbm || 0), 0) * 1000) / 1000;

  return {
    items,
    subtotal,
    taxAmount,
    grandTotal,
    amountInWords,
    totalPackages,
    totalQuantity,
    totalNetWeight,
    totalGrossWeight,
    totalVolumeCbm,
  };
}

async function getTemplateForDocument(docType: DocType, templateId?: number | null): Promise<DocumentTemplate> {
  let row = templateId
    ? await queryOne<any>('SELECT * FROM document_templates WHERE id = ?', [templateId])
    : null;
  if (!row) {
    row = await queryOne<any>(
      'SELECT * FROM document_templates WHERE doc_type = ? AND is_default = 1 LIMIT 1',
      [docType]
    );
  }
  if (!row) {
    row = await queryOne<any>('SELECT * FROM document_templates WHERE doc_type = ? LIMIT 1', [docType]);
  }
  return {
    id: Number(row?.id || 1),
    name: row?.name || 'Modern Minimalist Corporate',
    docType,
    orientation: row?.orientation || 'portrait',
    logoPlacement: row?.logo_placement || 'left',
    headerTitle: row?.header_title || 'EXPORT DOCUMENT',
    companyInfoDisplay: row?.company_info_display_json
      ? typeof row.company_info_display_json === 'string'
        ? JSON.parse(row.company_info_display_json)
        : row.company_info_display_json
      : {
          showLogo: true,
          showRegistration: true,
          showTin: true,
          showLicense: true,
          showWebsite: true,
          showEmail: true,
          showPhone: true,
        },
    tableStyle: row?.table_style || 'minimal',
    fontFamily: row?.font_family || 'DM Sans',
    fontSize: Number(row?.font_size || 10),
    primaryColor: row?.primary_color || '#0F172A',
    accentColor: row?.accent_color || '#1D4ED8',
    marginTop: Number(row?.margin_top || 40),
    marginRight: Number(row?.margin_right || 38),
    marginBottom: Number(row?.margin_bottom || 44),
    marginLeft: Number(row?.margin_left || 38),
    signaturePosition: row?.signature_position || 'right',
    stampPosition: row?.stamp_position || 'left',
    showPageNumbers: Boolean(row?.show_page_numbers ?? 1),
    repeatTableHeaders: Boolean(row?.repeat_table_headers ?? 1),
    defaultTerms: row?.default_terms || '',
    defaultDeclaration: row?.default_declaration || '',
    footerNotes: row?.footer_notes || '',
    isDefault: Boolean(row?.is_default ?? 1),
    createdAt: row?.created_at || '',
    updatedAt: row?.updated_at || '',
  };
}

router.get(
  '/documents',
  requirePermission('Documents', 'View'),
  asyncHandler(async (req, res) => {
    const docs = await listAllDocuments({
      docType: typeof req.query.docType === 'string' ? req.query.docType : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      companyId: req.query.companyId ? Number(req.query.companyId) : undefined,
      buyerId: req.query.buyerId ? Number(req.query.buyerId) : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
      dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
    });
    res.json(docs);
  })
);

router.get(
  '/documents/:docType/:id',
  requirePermission('Documents', 'View'),
  asyncHandler(async (req, res) => {
    const docType = req.params.docType as DocType;
    if (!['PI', 'CI', 'PL'].includes(docType)) return res.status(400).json({ error: 'Invalid document type' });
    const doc = await fetchDocumentByTypeAndId(docType, Number(req.params.id));
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    const linked = await fetchLinkedExportDocuments(docType, doc.id);
    doc.linkedDocuments = linked;
    res.json(doc);
  })
);

router.get(
  '/documents/:docType/:id/linked',
  requirePermission('Documents', 'View'),
  asyncHandler(async (req, res) => {
    const docType = req.params.docType as DocType;
    if (!['PI', 'CI', 'PL'].includes(docType)) return res.status(400).json({ error: 'Invalid document type' });
    const linked = await fetchLinkedExportDocuments(docType, Number(req.params.id));
    res.json(linked);
  })
);

router.post(
  '/documents',
  requirePermission('Documents', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = saveDocumentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document payload' });
    }
    const d = parsed.data;
    const calc = computeServerTotals(d);

    try {
      const created = await withTransaction(async (conn) => {
        // 1. Determine common Export Reference
        let exportRef = d.exportReference?.trim();
        if (!exportRef) {
          const year = new Date().getFullYear();
          const seqRow = await connQueryOne<{ nextNum: number }>(
            conn,
            'SELECT COALESCE(MAX(id), 0) + 1 AS nextNum FROM proforma_invoices'
          );
          exportRef = `EXP-${year}-${String(Number(seqRow?.nextNum || 1)).padStart(4, '0')}`;
        }

        // 2. Determine document numbers for the 3 export documents
        const piNumber =
          d.docType === 'PI' && d.documentNumber?.trim()
            ? d.documentNumber.trim()
            : await generateNextDocumentNumber('PI');
        const ciNumber =
          d.docType === 'CI' && d.documentNumber?.trim()
            ? d.documentNumber.trim()
            : await generateNextDocumentNumber('CI');
        const plNumber =
          d.docType === 'PL' && d.documentNumber?.trim()
            ? d.documentNumber.trim()
            : await generateNextDocumentNumber('PL');

        // Check for duplicate document numbers
        const [dupPi, dupCi, dupPl] = await Promise.all([
          connQueryOne(conn, 'SELECT id FROM proforma_invoices WHERE document_number = ?', [piNumber]),
          connQueryOne(conn, 'SELECT id FROM commercial_invoices WHERE document_number = ?', [ciNumber]),
          connQueryOne(conn, 'SELECT id FROM packing_lists WHERE document_number = ?', [plNumber]),
        ]);
        if (dupPi || dupCi || dupPl) {
          const dupName = dupPi ? piNumber : dupCi ? ciNumber : plNumber;
          const err: any = new Error(`Document number "${dupName}" already exists.`);
          err.statusCode = 409;
          throw err;
        }

        // 3. Resolve templates for all 3 documents
        const [piTpl, ciTpl, plTpl] = await Promise.all([
          getTemplateForDocument('PI', d.docType === 'PI' ? d.templateId : null),
          getTemplateForDocument('CI', d.docType === 'CI' ? d.templateId : null),
          getTemplateForDocument('PL', d.docType === 'PL' ? d.templateId : null),
        ]);

        // 4. Compute Packing List items with product weights & carton packaging
        const plItems: Array<typeof calc.items[0]> = [];
        for (let idx = 0; idx < calc.items.length; idx++) {
          const it = calc.items[idx];
          let pkgCount = it.numberOfPackages;
          let netW = it.netWeight;
          let grossW = it.grossWeight;
          let pkgType = it.packagingType;
          let dims = it.dimensions;
          let volCbm = it.volumeCbm;

          if (!pkgCount || pkgCount <= 0 || !netW || netW <= 0) {
            const prod = it.productId
              ? await connQueryOne<any>(
                  conn,
                  'SELECT net_weight_per_unit, gross_weight_per_unit, packaging_type FROM products WHERE id = ?',
                  [it.productId]
                )
              : null;
            if (!pkgCount || pkgCount <= 0) pkgCount = Math.max(1, Math.ceil(it.quantity / 2));
            if (!pkgType) pkgType = prod?.packaging_type || 'Export Carton';
            if (!netW || netW <= 0) {
              netW = prod?.net_weight_per_unit
                ? Math.round(Number(prod.net_weight_per_unit) * it.quantity * 100) / 100
                : Math.round(it.quantity * 10 * 100) / 100;
            }
            if (!grossW || grossW <= 0) {
              grossW = prod?.gross_weight_per_unit
                ? Math.round(Number(prod.gross_weight_per_unit) * it.quantity * 100) / 100
                : Math.round(netW * 1.12 * 100) / 100;
            }
            if (!dims) dims = '100 x 80 x 70 cm';
            if (!volCbm || volCbm <= 0) volCbm = Math.round(pkgCount * 0.56 * 100) / 100;
          }

          plItems.push({
            ...it,
            packageNumber: it.packageNumber || `PKG-${String(idx + 1).padStart(2, '0')}`,
            packagingType: pkgType || 'Export Carton',
            numberOfPackages: pkgCount,
            netWeight: netW,
            grossWeight: grossW,
            dimensions: dims || '100 x 80 x 70 cm',
            volumeCbm: volCbm,
          });
        }

        const plTotalPackages = plItems.reduce((s, x) => s + (x.numberOfPackages || 0), 0);
        const plTotalQuantity = Math.round(plItems.reduce((s, x) => s + x.quantity, 0) * 1000) / 1000;
        const plTotalNetWeight = Math.round(plItems.reduce((s, x) => s + (x.netWeight || 0), 0) * 1000) / 1000;
        const plTotalGrossWeight = Math.round(plItems.reduce((s, x) => s + (x.grossWeight || 0), 0) * 1000) / 1000;
        const plTotalVolumeCbm = Math.round(plItems.reduce((s, x) => s + (x.volumeCbm || 0), 0) * 1000) / 1000;

        // 5. INSERT PROFORMA INVOICE (PI)
        const piExpiry = d.expiryDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
        const piEstShipment = d.estimatedShipmentDate || d.shipmentDate || null;
        const piInfo = await connExecute(
          conn,
          `INSERT INTO proforma_invoices (
            document_number, status, version, company_id, buyer_id, bank_account_id, template_id,
            source_doc_type, source_doc_id, issue_date, expiry_date, estimated_shipment_date,
            buyer_reference, quotation_reference, export_reference,
            country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
            mode_of_transport, incoterms, payment_terms, currency, document_heading,
            section_order_json, hidden_sections_json, custom_fields_json,
            exporter_snapshot_json, buyer_snapshot_json, bank_snapshot_json,
            subtotal, discount, freight_charges, insurance_charges, other_charges, other_charges_label,
            tax_rate, tax_amount, grand_total, amount_in_words, notes, terms_and_conditions, created_by
          ) VALUES (?, 'Draft', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            piNumber,
            d.companyId,
            d.buyerId,
            d.bankAccountId ?? null,
            piTpl.id,
            d.sourceDocType ?? null,
            d.sourceDocId ?? null,
            d.issueDate,
            piExpiry,
            piEstShipment,
            d.buyerReference ?? null,
            d.quotationReference ?? null,
            exportRef,
            d.countryOfOrigin,
            d.countryOfDestination,
            d.portOfLoading,
            d.portOfDischarge,
            d.placeOfDelivery,
            d.modeOfTransport,
            d.incoterms,
            d.paymentTerms,
            d.currency,
            d.docType === 'PI' ? d.documentHeading : 'PROFORMA INVOICE',
            JSON.stringify(
              d.sectionOrder.length
                ? d.sectionOrder
                : ['header', 'parties', 'shipment', 'items', 'totals', 'bank', 'terms', 'signatures']
            ),
            JSON.stringify(d.hiddenSections),
            JSON.stringify(d.customFields),
            JSON.stringify(d.exporterSnapshot),
            JSON.stringify(d.buyerSnapshot),
            d.bankSnapshot ? JSON.stringify(d.bankSnapshot) : null,
            calc.subtotal,
            d.discount,
            d.freightCharges,
            d.insuranceCharges,
            d.otherCharges,
            d.otherChargesLabel,
            d.taxRate,
            calc.taxAmount,
            calc.grandTotal,
            calc.amountInWords,
            d.notes,
            d.termsAndConditions || piTpl.defaultTerms,
            req.user!.id,
          ]
        );
        const piId = Number(piInfo.insertId);
        for (const it of calc.items) {
          await connExecute(
            conn,
            `INSERT INTO proforma_invoice_items (
              proforma_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              piId,
              it.lineOrder,
              it.productId ?? null,
              it.productName,
              it.description,
              it.hsCode,
              it.countryOfOrigin || d.countryOfOrigin,
              it.quantity,
              it.unit,
              it.unitPrice,
              it.totalAmount,
            ]
          );
        }

        // 6. INSERT COMMERCIAL INVOICE (CI) - Linked to PI
        const ciShipDate = d.shipmentDate || d.estimatedShipmentDate || null;
        const ciInfo = await connExecute(
          conn,
          `INSERT INTO commercial_invoices (
            document_number, status, version, company_id, buyer_id, bank_account_id, template_id,
            source_doc_type, source_doc_id, issue_date, shipment_date, export_reference, proforma_reference, purchase_order_number,
            country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
            mode_of_transport, incoterms, payment_terms, currency, bill_of_lading_number, container_number,
            document_heading, section_order_json, hidden_sections_json, custom_fields_json,
            exporter_snapshot_json, buyer_snapshot_json, bank_snapshot_json,
            subtotal, discount, freight_charges, insurance_charges, other_charges, other_charges_label,
            tax_rate, tax_amount, grand_total, amount_in_words, notes, terms_and_conditions, declaration_text, created_by
          ) VALUES (?, 'Draft', 1, ?, ?, ?, ?, 'PI', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            ciNumber,
            d.companyId,
            d.buyerId,
            d.bankAccountId ?? null,
            ciTpl.id,
            piId,
            d.issueDate,
            ciShipDate,
            exportRef,
            piNumber,
            d.purchaseOrderNumber ?? d.buyerReference ?? null,
            d.countryOfOrigin,
            d.countryOfDestination,
            d.portOfLoading,
            d.portOfDischarge,
            d.placeOfDelivery,
            d.modeOfTransport,
            d.incoterms,
            d.paymentTerms,
            d.currency,
            d.billOfLadingNumber ?? null,
            d.containerNumber ?? null,
            d.docType === 'CI' ? d.documentHeading : 'COMMERCIAL INVOICE',
            JSON.stringify(
              d.sectionOrder.length
                ? d.sectionOrder
                : ['header', 'parties', 'shipment', 'items', 'totals', 'bank', 'declaration', 'signatures']
            ),
            JSON.stringify(d.hiddenSections),
            JSON.stringify(d.customFields),
            JSON.stringify(d.exporterSnapshot),
            JSON.stringify(d.buyerSnapshot),
            d.bankSnapshot ? JSON.stringify(d.bankSnapshot) : null,
            calc.subtotal,
            d.discount,
            d.freightCharges,
            d.insuranceCharges,
            d.otherCharges,
            d.otherChargesLabel,
            d.taxRate,
            calc.taxAmount,
            calc.grandTotal,
            calc.amountInWords,
            d.notes,
            d.termsAndConditions || ciTpl.defaultTerms,
            d.declarationText || ciTpl.defaultDeclaration,
            req.user!.id,
          ]
        );
        const ciId = Number(ciInfo.insertId);
        for (const it of calc.items) {
          await connExecute(
            conn,
            `INSERT INTO commercial_invoice_items (
              commercial_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              ciId,
              it.lineOrder,
              it.productId ?? null,
              it.productName,
              it.description,
              it.hsCode,
              it.countryOfOrigin || d.countryOfOrigin,
              it.quantity,
              it.unit,
              it.unitPrice,
              it.totalAmount,
            ]
          );
        }

        // 7. INSERT PACKING LIST (PL) - Linked to CI and PI
        const buyerName = d.buyerSnapshot?.companyName || 'BUYER';
        const marks =
          d.shippingMarks ||
          `${String(buyerName).slice(0, 24).toUpperCase()}\nREF: ${exportRef}\nORIGIN: ${d.countryOfOrigin.toUpperCase()}`;
        const instructions = d.handlingInstructions || 'Handle with care. Keep dry.';
        const plInfo = await connExecute(
          conn,
          `INSERT INTO packing_lists (
            document_number, status, version, company_id, buyer_id, template_id,
            source_doc_type, source_doc_id, issue_date, commercial_invoice_reference, proforma_reference, export_reference,
            country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
            mode_of_transport, incoterms, container_number, seal_number, bill_of_lading_number,
            document_heading, section_order_json, hidden_sections_json, custom_fields_json,
            exporter_snapshot_json, buyer_snapshot_json,
            total_packages, total_quantity, total_net_weight, total_gross_weight, total_volume_cbm,
            shipping_marks, handling_instructions, remarks, created_by
          ) VALUES (?, 'Draft', 1, ?, ?, ?, 'CI', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            plNumber,
            d.companyId,
            d.buyerId,
            plTpl.id,
            ciId,
            d.issueDate,
            ciNumber,
            piNumber,
            exportRef,
            d.countryOfOrigin,
            d.countryOfDestination,
            d.portOfLoading,
            d.portOfDischarge,
            d.placeOfDelivery,
            d.modeOfTransport,
            d.incoterms,
            d.containerNumber ?? null,
            d.sealNumber ?? null,
            d.billOfLadingNumber ?? null,
            d.docType === 'PL' ? d.documentHeading : 'PACKING LIST',
            JSON.stringify(
              d.sectionOrder.length
                ? d.sectionOrder
                : ['header', 'parties', 'shipment', 'items', 'packing_summary', 'marks', 'signatures']
            ),
            JSON.stringify(d.hiddenSections),
            JSON.stringify(d.customFields),
            JSON.stringify(d.exporterSnapshot),
            JSON.stringify(d.buyerSnapshot),
            plTotalPackages,
            plTotalQuantity,
            plTotalNetWeight,
            plTotalGrossWeight,
            plTotalVolumeCbm,
            marks,
            instructions,
            d.remarks || d.notes || '',
            req.user!.id,
          ]
        );
        const plId = Number(plInfo.insertId);
        for (const it of plItems) {
          await connExecute(
            conn,
            `INSERT INTO packing_list_items (
              packing_list_id, line_order, product_id, product_name, description, hs_code,
              package_number, packaging_type, number_of_packages, quantity, unit,
              net_weight, gross_weight, dimensions, volume_cbm
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              plId,
              it.lineOrder,
              it.productId ?? null,
              it.productName,
              it.description,
              it.hsCode,
              it.packageNumber,
              it.packagingType,
              it.numberOfPackages,
              it.quantity,
              it.unit,
              it.netWeight,
              it.grossWeight,
              it.dimensions,
              it.volumeCbm,
            ]
          );
        }

        // 8. Fetch all 3 documents
        const [createdPi, createdCi, createdPl] = await Promise.all([
          fetchDocumentByTypeAndId('PI', piId, conn),
          fetchDocumentByTypeAndId('CI', ciId, conn),
          fetchDocumentByTypeAndId('PL', plId, conn),
        ]);

        // 9. Document Revisions for all 3
        await Promise.all([
          connExecute(
            conn,
            'INSERT INTO document_revisions (doc_type, document_id, version, action, summary, changed_by, snapshot_json) VALUES (?, ?, 1, ?, ?, ?, ?)',
            [
              'PI',
              piId,
              'Created Draft',
              `Created ${piNumber} (Export Package: ${exportRef})`,
              req.user!.id,
              JSON.stringify(createdPi),
            ]
          ),
          connExecute(
            conn,
            'INSERT INTO document_revisions (doc_type, document_id, version, action, summary, changed_by, snapshot_json) VALUES (?, ?, 1, ?, ?, ?, ?)',
            ['CI', ciId, 'Created Draft', `Created ${ciNumber} from PI ${piNumber}`, req.user!.id, JSON.stringify(createdCi)]
          ),
          connExecute(
            conn,
            'INSERT INTO document_revisions (doc_type, document_id, version, action, summary, changed_by, snapshot_json) VALUES (?, ?, 1, ?, ?, ?, ?)',
            ['PL', plId, 'Created Draft', `Created ${plNumber} from CI ${ciNumber}`, req.user!.id, JSON.stringify(createdPl)]
          ),
        ]);

        // 10. Audit logs for all 3
        await logAuditConn(conn, {
          userId: req.user?.id,
          userName: req.user?.fullName,
          userEmail: req.user?.email,
          action: 'CREATE_EXPORT_PACKAGE',
          module: 'Documents',
          entityType: 'ExportPackage',
          entityId: piId,
          entityLabel: exportRef,
          details: `Created Export Dossier ${exportRef} with synchronized PI (${piNumber}), CI (${ciNumber}), and PL (${plNumber})`,
          metadata: {
            exportReference: exportRef,
            piNumber,
            ciNumber,
            plNumber,
            companyId: d.companyId,
            buyerId: d.buyerId,
            currency: d.currency,
            grandTotal: calc.grandTotal,
            itemCount: calc.items.length,
          },
        });

        await logActivity({
          userId: req.user?.id,
          userName: req.user?.fullName,
          userEmail: req.user?.email,
          action: 'CREATE_EXPORT_PACKAGE',
          module: 'Documents',
          entityType: 'ExportPackage',
          entityId: String(exportRef),
          entityLabel: exportRef,
          description: `Created Export Dossier ${exportRef} with 3 coordinated documents: PI ${piNumber}, CI ${ciNumber}, and PL ${plNumber}`,
          metadata: {
            exportReference: exportRef,
            piNumber,
            ciNumber,
            plNumber,
            grandTotal: calc.grandTotal,
          },
        });

        // 11. Determine primary document to return
        const sanitizeForLinked = (docItem: ExportDocument | null) => {
          if (!docItem) return null;
          const { linkedDocuments: _ignore, ...rest } = docItem;
          return rest as ExportDocument;
        };

        const primaryDoc =
          d.docType === 'PI' ? createdPi! : d.docType === 'CI' ? createdCi! : createdPl!;
        const resultDoc = {
          ...primaryDoc,
          linkedDocuments: {
            exportReference: exportRef,
            PI: sanitizeForLinked(createdPi),
            CI: sanitizeForLinked(createdCi),
            PL: sanitizeForLinked(createdPl),
          },
        };

        return resultDoc;
      });

      return res.status(201).json(created);
    } catch (err: any) {
      if (isDatabaseConnectionError(err)) throw err;
      if (err?.statusCode === 409 || err?.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: err.message || 'Duplicate document number' });
      }
      throw err;
    }
  })
);

router.put(
  '/documents/:docType/:id',
  requirePermission('Documents', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const docType = req.params.docType as DocType;
    const id = Number(req.params.id);
    const existing = await fetchDocumentByTypeAndId(docType, id);
    if (!existing) return res.status(404).json({ error: 'Document not found' });

    if (existing.status === 'Issued' || existing.status === 'Cancelled') {
      return res.status(409).json({
        error: `Document ${existing.documentNumber} is ${existing.status} and its snapshot is immutable. Duplicate it to create a new editable version.`,
      });
    }

    const parsed = saveDocumentSchema.safeParse({ ...req.body, docType });
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document payload' });
    }
    const d = parsed.data;
    const calc = computeServerTotals(d);
    const nextVersion = existing.version + 1;

    const updated = await withTransaction(async (conn) => {
      if (docType === 'PI') {
        await connExecute(
          conn,
          `UPDATE proforma_invoices SET
            version = ?, company_id = ?, buyer_id = ?, bank_account_id = ?, template_id = ?,
            issue_date = ?, expiry_date = ?, estimated_shipment_date = ?, buyer_reference = ?, quotation_reference = ?,
            country_of_origin = ?, country_of_destination = ?, port_of_loading = ?, port_of_discharge = ?, place_of_delivery = ?,
            mode_of_transport = ?, incoterms = ?, payment_terms = ?, currency = ?, document_heading = ?,
            section_order_json = ?, hidden_sections_json = ?, custom_fields_json = ?,
            exporter_snapshot_json = ?, buyer_snapshot_json = ?, bank_snapshot_json = ?,
            subtotal = ?, discount = ?, freight_charges = ?, insurance_charges = ?, other_charges = ?, other_charges_label = ?,
            tax_rate = ?, tax_amount = ?, grand_total = ?, amount_in_words = ?, notes = ?, terms_and_conditions = ?,
            updated_at = NOW()
           WHERE id = ?`,
          [
            nextVersion,
            d.companyId,
            d.buyerId,
            d.bankAccountId ?? null,
            d.templateId ?? null,
            d.issueDate,
            d.expiryDate ?? null,
            d.estimatedShipmentDate ?? null,
            d.buyerReference ?? null,
            d.quotationReference ?? null,
            d.countryOfOrigin,
            d.countryOfDestination,
            d.portOfLoading,
            d.portOfDischarge,
            d.placeOfDelivery,
            d.modeOfTransport,
            d.incoterms,
            d.paymentTerms,
            d.currency,
            d.documentHeading,
            JSON.stringify(d.sectionOrder),
            JSON.stringify(d.hiddenSections),
            JSON.stringify(d.customFields),
            JSON.stringify(d.exporterSnapshot),
            JSON.stringify(d.buyerSnapshot),
            d.bankSnapshot ? JSON.stringify(d.bankSnapshot) : null,
            calc.subtotal,
            d.discount,
            d.freightCharges,
            d.insuranceCharges,
            d.otherCharges,
            d.otherChargesLabel,
            d.taxRate,
            calc.taxAmount,
            calc.grandTotal,
            calc.amountInWords,
            d.notes,
            d.termsAndConditions,
            id,
          ]
        );
        await connExecute(conn, 'DELETE FROM proforma_invoice_items WHERE proforma_invoice_id = ?', [id]);
        for (const it of calc.items) {
          await connExecute(
            conn,
            `INSERT INTO proforma_invoice_items (
              proforma_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              id,
              it.lineOrder,
              it.productId ?? null,
              it.productName,
              it.description,
              it.hsCode,
              it.countryOfOrigin || d.countryOfOrigin,
              it.quantity,
              it.unit,
              it.unitPrice,
              it.totalAmount,
            ]
          );
        }
      } else if (docType === 'CI') {
        await connExecute(
          conn,
          `UPDATE commercial_invoices SET
            version = ?, company_id = ?, buyer_id = ?, bank_account_id = ?, template_id = ?,
            issue_date = ?, shipment_date = ?, export_reference = ?, proforma_reference = ?, purchase_order_number = ?,
            country_of_origin = ?, country_of_destination = ?, port_of_loading = ?, port_of_discharge = ?, place_of_delivery = ?,
            mode_of_transport = ?, incoterms = ?, payment_terms = ?, currency = ?, bill_of_lading_number = ?, container_number = ?,
            document_heading = ?, section_order_json = ?, hidden_sections_json = ?, custom_fields_json = ?,
            exporter_snapshot_json = ?, buyer_snapshot_json = ?, bank_snapshot_json = ?,
            subtotal = ?, discount = ?, freight_charges = ?, insurance_charges = ?, other_charges = ?, other_charges_label = ?,
            tax_rate = ?, tax_amount = ?, grand_total = ?, amount_in_words = ?, notes = ?, terms_and_conditions = ?, declaration_text = ?,
            updated_at = NOW()
           WHERE id = ?`,
          [
            nextVersion,
            d.companyId,
            d.buyerId,
            d.bankAccountId ?? null,
            d.templateId ?? null,
            d.issueDate,
            d.shipmentDate ?? null,
            d.exportReference ?? null,
            d.proformaReference ?? null,
            d.purchaseOrderNumber ?? null,
            d.countryOfOrigin,
            d.countryOfDestination,
            d.portOfLoading,
            d.portOfDischarge,
            d.placeOfDelivery,
            d.modeOfTransport,
            d.incoterms,
            d.paymentTerms,
            d.currency,
            d.billOfLadingNumber ?? null,
            d.containerNumber ?? null,
            d.documentHeading,
            JSON.stringify(d.sectionOrder),
            JSON.stringify(d.hiddenSections),
            JSON.stringify(d.customFields),
            JSON.stringify(d.exporterSnapshot),
            JSON.stringify(d.buyerSnapshot),
            d.bankSnapshot ? JSON.stringify(d.bankSnapshot) : null,
            calc.subtotal,
            d.discount,
            d.freightCharges,
            d.insuranceCharges,
            d.otherCharges,
            d.otherChargesLabel,
            d.taxRate,
            calc.taxAmount,
            calc.grandTotal,
            calc.amountInWords,
            d.notes,
            d.termsAndConditions,
            d.declarationText,
            id,
          ]
        );
        await connExecute(conn, 'DELETE FROM commercial_invoice_items WHERE commercial_invoice_id = ?', [id]);
        for (const it of calc.items) {
          await connExecute(
            conn,
            `INSERT INTO commercial_invoice_items (
              commercial_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              id,
              it.lineOrder,
              it.productId ?? null,
              it.productName,
              it.description,
              it.hsCode,
              it.countryOfOrigin || d.countryOfOrigin,
              it.quantity,
              it.unit,
              it.unitPrice,
              it.totalAmount,
            ]
          );
        }
      } else {
        await connExecute(
          conn,
          `UPDATE packing_lists SET
            version = ?, company_id = ?, buyer_id = ?, template_id = ?,
            issue_date = ?, commercial_invoice_reference = ?, proforma_reference = ?, export_reference = ?,
            country_of_origin = ?, country_of_destination = ?, port_of_loading = ?, port_of_discharge = ?, place_of_delivery = ?,
            mode_of_transport = ?, incoterms = ?, container_number = ?, seal_number = ?, bill_of_lading_number = ?,
            document_heading = ?, section_order_json = ?, hidden_sections_json = ?, custom_fields_json = ?,
            exporter_snapshot_json = ?, buyer_snapshot_json = ?,
            total_packages = ?, total_quantity = ?, total_net_weight = ?, total_gross_weight = ?, total_volume_cbm = ?,
            shipping_marks = ?, handling_instructions = ?, remarks = ?, updated_at = NOW()
           WHERE id = ?`,
          [
            nextVersion,
            d.companyId,
            d.buyerId,
            d.templateId ?? null,
            d.issueDate,
            d.commercialInvoiceReference ?? null,
            d.proformaReference ?? null,
            d.exportReference ?? null,
            d.countryOfOrigin,
            d.countryOfDestination,
            d.portOfLoading,
            d.portOfDischarge,
            d.placeOfDelivery,
            d.modeOfTransport,
            d.incoterms,
            d.containerNumber ?? null,
            d.sealNumber ?? null,
            d.billOfLadingNumber ?? null,
            d.documentHeading,
            JSON.stringify(d.sectionOrder),
            JSON.stringify(d.hiddenSections),
            JSON.stringify(d.customFields),
            JSON.stringify(d.exporterSnapshot),
            JSON.stringify(d.buyerSnapshot),
            calc.totalPackages,
            calc.totalQuantity,
            calc.totalNetWeight,
            calc.totalGrossWeight,
            calc.totalVolumeCbm,
            d.shippingMarks,
            d.handlingInstructions,
            d.remarks,
            id,
          ]
        );
        await connExecute(conn, 'DELETE FROM packing_list_items WHERE packing_list_id = ?', [id]);
        for (const it of calc.items) {
          await connExecute(
            conn,
            `INSERT INTO packing_list_items (
              packing_list_id, line_order, product_id, product_name, description, hs_code,
              package_number, packaging_type, number_of_packages, quantity, unit,
              net_weight, gross_weight, dimensions, volume_cbm
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              id,
              it.lineOrder,
              it.productId ?? null,
              it.productName,
              it.description,
              it.hsCode,
              it.packageNumber,
              it.packagingType,
              it.numberOfPackages,
              it.quantity,
              it.unit,
              it.netWeight,
              it.grossWeight,
              it.dimensions,
              it.volumeCbm,
            ]
          );
        }
      }

      const updatedDoc = (await fetchDocumentByTypeAndId(docType, id, conn))!;
      await connExecute(
        conn,
        'INSERT INTO document_revisions (doc_type, document_id, version, action, summary, changed_by, snapshot_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          docType,
          id,
          nextVersion,
          'Edited Draft',
          `Updated ${existing.documentNumber} (v${nextVersion})`,
          req.user!.id,
          JSON.stringify(updatedDoc),
        ]
      );

      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'UPDATE_DOCUMENT',
        module: 'Documents',
        entityType: docType,
        entityId: id,
        entityLabel: existing.documentNumber,
        details: `Updated ${existing.documentNumber} to v${nextVersion}`,
        metadata: {
          docType,
          documentNumber: existing.documentNumber,
          version: nextVersion,
          grandTotal: calc.grandTotal,
          itemCount: calc.items.length,
        },
      });
      // Synchronize shared export data (parties, products, logistics) to linked sibling documents
      if (d.syncLinked !== false) {
        const linked = await fetchLinkedExportDocuments(docType, id, conn);

        // Sync to PI if this is not PI and PI exists and is editable
        if (docType !== 'PI' && linked.PI && linked.PI.status !== 'Issued' && linked.PI.status !== 'Cancelled') {
          const piNextVer = linked.PI.version + 1;
          await connExecute(
            conn,
            `UPDATE proforma_invoices SET
              version = ?, company_id = ?, buyer_id = ?, bank_account_id = ?,
              country_of_origin = ?, country_of_destination = ?, port_of_loading = ?, port_of_discharge = ?, place_of_delivery = ?,
              mode_of_transport = ?, incoterms = ?, payment_terms = ?, currency = ?,
              exporter_snapshot_json = ?, buyer_snapshot_json = ?, bank_snapshot_json = ?,
              subtotal = ?, discount = ?, freight_charges = ?, insurance_charges = ?, other_charges = ?, other_charges_label = ?,
              tax_rate = ?, tax_amount = ?, grand_total = ?, amount_in_words = ?, notes = ?,
              updated_at = NOW()
             WHERE id = ?`,
            [
              piNextVer,
              d.companyId,
              d.buyerId,
              d.bankAccountId ?? null,
              d.countryOfOrigin,
              d.countryOfDestination,
              d.portOfLoading,
              d.portOfDischarge,
              d.placeOfDelivery,
              d.modeOfTransport,
              d.incoterms,
              d.paymentTerms,
              d.currency,
              JSON.stringify(d.exporterSnapshot),
              JSON.stringify(d.buyerSnapshot),
              d.bankSnapshot ? JSON.stringify(d.bankSnapshot) : null,
              calc.subtotal,
              d.discount,
              d.freightCharges,
              d.insuranceCharges,
              d.otherCharges,
              d.otherChargesLabel,
              d.taxRate,
              calc.taxAmount,
              calc.grandTotal,
              calc.amountInWords,
              d.notes,
              linked.PI.id,
            ]
          );
          await connExecute(conn, 'DELETE FROM proforma_invoice_items WHERE proforma_invoice_id = ?', [linked.PI.id]);
          for (const it of calc.items) {
            await connExecute(
              conn,
              `INSERT INTO proforma_invoice_items (
                proforma_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                linked.PI.id,
                it.lineOrder,
                it.productId ?? null,
                it.productName,
                it.description,
                it.hsCode,
                it.countryOfOrigin || d.countryOfOrigin,
                it.quantity,
                it.unit,
                it.unitPrice,
                it.totalAmount,
              ]
            );
          }
        }

        // Sync to CI if this is not CI and CI exists and is editable
        if (docType !== 'CI' && linked.CI && linked.CI.status !== 'Issued' && linked.CI.status !== 'Cancelled') {
          const ciNextVer = linked.CI.version + 1;
          await connExecute(
            conn,
            `UPDATE commercial_invoices SET
              version = ?, company_id = ?, buyer_id = ?, bank_account_id = ?,
              country_of_origin = ?, country_of_destination = ?, port_of_loading = ?, port_of_discharge = ?, place_of_delivery = ?,
              mode_of_transport = ?, incoterms = ?, payment_terms = ?, currency = ?,
              bill_of_lading_number = COALESCE(?, bill_of_lading_number),
              container_number = COALESCE(?, container_number),
              exporter_snapshot_json = ?, buyer_snapshot_json = ?, bank_snapshot_json = ?,
              subtotal = ?, discount = ?, freight_charges = ?, insurance_charges = ?, other_charges = ?, other_charges_label = ?,
              tax_rate = ?, tax_amount = ?, grand_total = ?, amount_in_words = ?, notes = ?,
              updated_at = NOW()
             WHERE id = ?`,
            [
              ciNextVer,
              d.companyId,
              d.buyerId,
              d.bankAccountId ?? null,
              d.countryOfOrigin,
              d.countryOfDestination,
              d.portOfLoading,
              d.portOfDischarge,
              d.placeOfDelivery,
              d.modeOfTransport,
              d.incoterms,
              d.paymentTerms,
              d.currency,
              d.billOfLadingNumber ?? null,
              d.containerNumber ?? null,
              JSON.stringify(d.exporterSnapshot),
              JSON.stringify(d.buyerSnapshot),
              d.bankSnapshot ? JSON.stringify(d.bankSnapshot) : null,
              calc.subtotal,
              d.discount,
              d.freightCharges,
              d.insuranceCharges,
              d.otherCharges,
              d.otherChargesLabel,
              d.taxRate,
              calc.taxAmount,
              calc.grandTotal,
              calc.amountInWords,
              d.notes,
              linked.CI.id,
            ]
          );
          await connExecute(conn, 'DELETE FROM commercial_invoice_items WHERE commercial_invoice_id = ?', [linked.CI.id]);
          for (const it of calc.items) {
            await connExecute(
              conn,
              `INSERT INTO commercial_invoice_items (
                commercial_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                linked.CI.id,
                it.lineOrder,
                it.productId ?? null,
                it.productName,
                it.description,
                it.hsCode,
                it.countryOfOrigin || d.countryOfOrigin,
                it.quantity,
                it.unit,
                it.unitPrice,
                it.totalAmount,
              ]
            );
          }
        }

        // Sync to PL if this is not PL and PL exists and is editable
        if (docType !== 'PL' && linked.PL && linked.PL.status !== 'Issued' && linked.PL.status !== 'Cancelled') {
          const plNextVer = linked.PL.version + 1;
          const plItems: Array<typeof calc.items[0]> = [];
          for (let idx = 0; idx < calc.items.length; idx++) {
            const it = calc.items[idx];
            let pkgCount = it.numberOfPackages;
            let netW = it.netWeight;
            let grossW = it.grossWeight;
            let pkgType = it.packagingType;
            let dims = it.dimensions;
            let volCbm = it.volumeCbm;

            if (!pkgCount || pkgCount <= 0 || !netW || netW <= 0) {
              const prod = it.productId
                ? await connQueryOne<any>(
                    conn,
                    'SELECT net_weight_per_unit, gross_weight_per_unit, packaging_type FROM products WHERE id = ?',
                    [it.productId]
                  )
                : null;
              if (!pkgCount || pkgCount <= 0) pkgCount = Math.max(1, Math.ceil(it.quantity / 2));
              if (!pkgType) pkgType = prod?.packaging_type || 'Export Carton';
              if (!netW || netW <= 0) {
                netW = prod?.net_weight_per_unit
                  ? Math.round(Number(prod.net_weight_per_unit) * it.quantity * 100) / 100
                  : Math.round(it.quantity * 10 * 100) / 100;
              }
              if (!grossW || grossW <= 0) {
                grossW = prod?.gross_weight_per_unit
                  ? Math.round(Number(prod.gross_weight_per_unit) * it.quantity * 100) / 100
                  : Math.round(netW * 1.12 * 100) / 100;
              }
              if (!dims) dims = '100 x 80 x 70 cm';
              if (!volCbm || volCbm <= 0) volCbm = Math.round(pkgCount * 0.56 * 100) / 100;
            }

            plItems.push({
              ...it,
              packageNumber: it.packageNumber || `PKG-${String(idx + 1).padStart(2, '0')}`,
              packagingType: pkgType || 'Export Carton',
              numberOfPackages: pkgCount,
              netWeight: netW,
              grossWeight: grossW,
              dimensions: dims || '100 x 80 x 70 cm',
              volumeCbm: volCbm,
            });
          }

          const plTotalPackages = plItems.reduce((s, x) => s + (x.numberOfPackages || 0), 0);
          const plTotalQuantity = Math.round(plItems.reduce((s, x) => s + x.quantity, 0) * 1000) / 1000;
          const plTotalNetWeight = Math.round(plItems.reduce((s, x) => s + (x.netWeight || 0), 0) * 1000) / 1000;
          const plTotalGrossWeight = Math.round(plItems.reduce((s, x) => s + (x.grossWeight || 0), 0) * 1000) / 1000;
          const plTotalVolumeCbm = Math.round(plItems.reduce((s, x) => s + (x.volumeCbm || 0), 0) * 1000) / 1000;

          await connExecute(
            conn,
            `UPDATE packing_lists SET
              version = ?, company_id = ?, buyer_id = ?,
              country_of_origin = ?, country_of_destination = ?, port_of_loading = ?, port_of_discharge = ?, place_of_delivery = ?,
              mode_of_transport = ?, incoterms = ?,
              container_number = COALESCE(?, container_number),
              seal_number = COALESCE(?, seal_number),
              bill_of_lading_number = COALESCE(?, bill_of_lading_number),
              exporter_snapshot_json = ?, buyer_snapshot_json = ?,
              total_packages = ?, total_quantity = ?, total_net_weight = ?, total_gross_weight = ?, total_volume_cbm = ?,
              updated_at = NOW()
             WHERE id = ?`,
            [
              plNextVer,
              d.companyId,
              d.buyerId,
              d.countryOfOrigin,
              d.countryOfDestination,
              d.portOfLoading,
              d.portOfDischarge,
              d.placeOfDelivery,
              d.modeOfTransport,
              d.incoterms,
              d.containerNumber ?? null,
              d.sealNumber ?? null,
              d.billOfLadingNumber ?? null,
              JSON.stringify(d.exporterSnapshot),
              JSON.stringify(d.buyerSnapshot),
              plTotalPackages,
              plTotalQuantity,
              plTotalNetWeight,
              plTotalGrossWeight,
              plTotalVolumeCbm,
              linked.PL.id,
            ]
          );
          await connExecute(conn, 'DELETE FROM packing_list_items WHERE packing_list_id = ?', [linked.PL.id]);
          for (const it of plItems) {
            await connExecute(
              conn,
              `INSERT INTO packing_list_items (
                packing_list_id, line_order, product_id, product_name, description, hs_code,
                package_number, packaging_type, number_of_packages, quantity, unit,
                net_weight, gross_weight, dimensions, volume_cbm
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                linked.PL.id,
                it.lineOrder,
                it.productId ?? null,
                it.productName,
                it.description,
                it.hsCode,
                it.packageNumber,
                it.packagingType,
                it.numberOfPackages,
                it.quantity,
                it.unit,
                it.netWeight,
                it.grossWeight,
                it.dimensions,
                it.volumeCbm,
              ]
            );
          }
        }
      }

      const finalLinked = await fetchLinkedExportDocuments(docType, id, conn);
      updatedDoc.linkedDocuments = {
        PI: finalLinked.PI,
        CI: finalLinked.CI,
        PL: finalLinked.PL,
      };

      return updatedDoc;
    });

    res.json(updated);
  })
);

router.delete(
  '/documents/:docType/:id',
  requirePermission('Documents', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const isAdmin = req.user?.roles.some((r) => r.code === 'SUPER_ADMIN' || r.code === 'ADMIN');
    if (!isAdmin) {
      return res.status(403).json({ error: 'Permission denied: only administrators can delete documents' });
    }

    const docType = req.params.docType as DocType;
    if (!['PI', 'CI', 'PL'].includes(docType)) {
      return res.status(400).json({ error: 'Invalid document type' });
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid document id' });
    }

    const existing = await fetchDocumentByTypeAndId(docType, id);
    if (!existing) {
      return res.status(404).json({ error: 'Document not found' });
    }

    await callProcedure('sp_soft_delete_document', [docType, id, req.user!.id, req.user!.fullName]);
    const ctx = getRequestContext();
    if (ctx?.ipAddress || ctx?.userAgent) {
      await execute(
        `UPDATE activity_logs SET ip_address = ?, user_agent = ?
         WHERE action = 'DELETE_DOCUMENT' AND entity_type = ? AND entity_id = ?
         ORDER BY id DESC LIMIT 1`,
        [ctx.ipAddress ?? null, ctx.userAgent ?? null, docType, String(id)]
      ).catch(() => {});
    }
    res.json({ ok: true, docType, id, documentNumber: existing.documentNumber });
  })
);

const bulkDeleteDocsSchema = z.object({
  items: z
    .array(
      z.object({
        docType: z.enum(['PI', 'CI', 'PL']),
        id: z.number().int().positive(),
      })
    )
    .min(1, 'Select at least one document to delete')
    .max(200),
});

router.post(
  '/documents/bulk-delete',
  requirePermission('Documents', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const isAdmin = req.user?.roles.some((r) => r.code === 'SUPER_ADMIN' || r.code === 'ADMIN');
    if (!isAdmin) {
      return res.status(403).json({ error: 'Permission denied: only administrators can delete documents' });
    }

    const parsed = bulkDeleteDocsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bulk delete payload' });
    }

    const seen = new Set<string>();
    const uniqueItems = parsed.data.items.filter((it) => {
      const k = `${it.docType}:${it.id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    const ctx = getRequestContext();
    const deleted: Array<{ docType: DocType; id: number; documentNumber: string }> = [];
    const skipped: Array<{ docType: DocType; id: number; reason: string }> = [];

    for (const item of uniqueItems) {
      const existing = await fetchDocumentByTypeAndId(item.docType, item.id);
      if (!existing) {
        skipped.push({ ...item, reason: 'Document not found or already deleted' });
        continue;
      }

      await callProcedure('sp_soft_delete_document', [
        item.docType,
        item.id,
        req.user!.id,
        req.user!.fullName,
      ]);

      if (ctx?.ipAddress || ctx?.userAgent) {
        await execute(
          `UPDATE activity_logs SET ip_address = ?, user_agent = ?
           WHERE action = 'DELETE_DOCUMENT' AND entity_type = ? AND entity_id = ?
           ORDER BY id DESC LIMIT 1`,
          [ctx.ipAddress ?? null, ctx.userAgent ?? null, item.docType, String(item.id)]
        ).catch(() => {});
      }

      deleted.push({
        docType: item.docType,
        id: item.id,
        documentNumber: existing.documentNumber,
      });
    }

    res.json({
      ok: true,
      deletedCount: deleted.length,
      deleted,
      skipped,
    });
  })
);

// ======================== WORKFLOW TRANSITIONS ========================
router.post(
  '/documents/:docType/:id/status',
  requireAuth,
  asyncHandler(async (req: AuthRequest, res) => {
    const docType = req.params.docType as DocType;
    const id = Number(req.params.id);
    const { action, comment } = req.body as {
      action: 'submit' | 'approve' | 'reject' | 'issue' | 'cancel';
      comment?: string;
    };

    const doc = await fetchDocumentByTypeAndId(docType, id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    const requireApproval = await getSystemSetting<boolean>('requireApproval', false);

    if (action === 'submit') {
      if (!hasPermission(req.user, 'Documents', 'Edit')) return res.status(403).json({ error: 'Permission denied' });
    } else if (action === 'approve') {
      if (!hasPermission(req.user, 'Documents', 'Approve')) {
        return res.status(403).json({ error: 'Permission denied: Documents:Approve required' });
      }
    } else if (action === 'reject') {
      if (!hasPermission(req.user, 'Documents', 'Reject')) {
        return res.status(403).json({ error: 'Permission denied: Documents:Reject required' });
      }
    } else if (action === 'issue') {
      if (!hasPermission(req.user, 'Documents', 'Edit') && !hasPermission(req.user, 'Documents', 'Approve')) {
        return res.status(403).json({ error: 'Permission denied' });
      }
      if (requireApproval && doc.status !== 'Approved' && !hasPermission(req.user, 'Documents', 'Approve')) {
        return res
          .status(409)
          .json({ error: 'Approval workflow is enabled. Document must be Approved before issuing.' });
      }
    } else if (action === 'cancel') {
      if (!hasPermission(req.user, 'Documents', 'Delete') && !hasPermission(req.user, 'Documents', 'Manage')) {
        return res.status(403).json({ error: 'Permission denied to cancel document' });
      }
    } else {
      return res.status(400).json({ error: 'Unsupported status action' });
    }

    await callProcedure('sp_transition_document_status', [
      docType,
      id,
      action,
      req.user!.id,
      req.user!.fullName,
      comment || null,
    ]);

    const ctx = getRequestContext();
    if (ctx?.ipAddress || ctx?.userAgent) {
      await execute(
        `UPDATE activity_logs SET ip_address = ?, user_agent = ?
         WHERE action = ? AND entity_type = ? AND entity_id = ?
         ORDER BY id DESC LIMIT 1`,
        [ctx.ipAddress ?? null, ctx.userAgent ?? null, `DOC_${action.toUpperCase()}`, docType, String(id)]
      ).catch(() => {});
    }

    const updated = (await fetchDocumentByTypeAndId(docType, id))!;
    await execute(
      'INSERT INTO document_revisions (doc_type, document_id, version, action, summary, changed_by, snapshot_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        docType,
        id,
        updated.version,
        `Status -> ${updated.status}`,
        comment || `Document transitioned to ${updated.status}`,
        req.user!.id,
        JSON.stringify(updated),
      ]
    );

    res.json(updated);
  })
);

// ======================== DUPLICATE & CONVERT (PI -> CI -> PL) ========================
router.post(
  '/documents/:docType/:id/duplicate',
  requirePermission('Documents', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const docType = req.params.docType as DocType;
    const source = await fetchDocumentByTypeAndId(docType, Number(req.params.id));
    if (!source) return res.status(404).json({ error: 'Source document not found' });

    const newNumber = await generateNextDocumentNumber(docType);
    const today = new Date().toISOString().slice(0, 10);

    const duplicated = await withTransaction(async (conn) => {
      let newId = 0;
      if (docType === 'PI') {
        const info = await connExecute(
          conn,
          `INSERT INTO proforma_invoices (
            document_number, status, version, company_id, buyer_id, bank_account_id, template_id,
            issue_date, expiry_date, estimated_shipment_date, buyer_reference, quotation_reference,
            country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
            mode_of_transport, incoterms, payment_terms, currency, document_heading,
            section_order_json, hidden_sections_json, custom_fields_json,
            exporter_snapshot_json, buyer_snapshot_json, bank_snapshot_json,
            subtotal, discount, freight_charges, insurance_charges, other_charges, other_charges_label,
            tax_rate, tax_amount, grand_total, amount_in_words, notes, terms_and_conditions, created_by
          ) VALUES (?, 'Draft', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newNumber,
            source.companyId,
            source.buyerId,
            source.bankAccountId,
            source.templateId,
            today,
            source.expiryDate,
            source.estimatedShipmentDate,
            source.buyerReference,
            source.quotationReference,
            source.countryOfOrigin,
            source.countryOfDestination,
            source.portOfLoading,
            source.portOfDischarge,
            source.placeOfDelivery,
            source.modeOfTransport,
            source.incoterms,
            source.paymentTerms,
            source.currency,
            source.documentHeading,
            JSON.stringify(source.sectionOrder),
            JSON.stringify(source.hiddenSections),
            JSON.stringify(source.customFields),
            JSON.stringify(source.exporterSnapshot),
            JSON.stringify(source.buyerSnapshot),
            source.bankSnapshot ? JSON.stringify(source.bankSnapshot) : null,
            source.subtotal,
            source.discount,
            source.freightCharges,
            source.insuranceCharges,
            source.otherCharges,
            source.otherChargesLabel,
            source.taxRate,
            source.taxAmount,
            source.grandTotal,
            source.amountInWords,
            source.notes,
            source.termsAndConditions,
            req.user!.id,
          ]
        );
        newId = Number(info.insertId);
        for (const it of source.items) {
          await connExecute(
            conn,
            `INSERT INTO proforma_invoice_items (proforma_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              newId,
              it.lineOrder,
              it.productId,
              it.productName,
              it.description,
              it.hsCode,
              it.countryOfOrigin,
              it.quantity,
              it.unit,
              it.unitPrice,
              it.totalAmount,
            ]
          );
        }
      } else if (docType === 'CI') {
        const info = await connExecute(
          conn,
          `INSERT INTO commercial_invoices (
            document_number, status, version, company_id, buyer_id, bank_account_id, template_id,
            issue_date, shipment_date, export_reference, proforma_reference, purchase_order_number,
            country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
            mode_of_transport, incoterms, payment_terms, currency, bill_of_lading_number, container_number,
            document_heading, section_order_json, hidden_sections_json, custom_fields_json,
            exporter_snapshot_json, buyer_snapshot_json, bank_snapshot_json,
            subtotal, discount, freight_charges, insurance_charges, other_charges, other_charges_label,
            tax_rate, tax_amount, grand_total, amount_in_words, notes, terms_and_conditions, declaration_text, created_by
          ) VALUES (?, 'Draft', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newNumber,
            source.companyId,
            source.buyerId,
            source.bankAccountId,
            source.templateId,
            today,
            source.shipmentDate,
            source.exportReference,
            source.proformaReference,
            source.purchaseOrderNumber,
            source.countryOfOrigin,
            source.countryOfDestination,
            source.portOfLoading,
            source.portOfDischarge,
            source.placeOfDelivery,
            source.modeOfTransport,
            source.incoterms,
            source.paymentTerms,
            source.currency,
            source.billOfLadingNumber,
            source.containerNumber,
            source.documentHeading,
            JSON.stringify(source.sectionOrder),
            JSON.stringify(source.hiddenSections),
            JSON.stringify(source.customFields),
            JSON.stringify(source.exporterSnapshot),
            JSON.stringify(source.buyerSnapshot),
            source.bankSnapshot ? JSON.stringify(source.bankSnapshot) : null,
            source.subtotal,
            source.discount,
            source.freightCharges,
            source.insuranceCharges,
            source.otherCharges,
            source.otherChargesLabel,
            source.taxRate,
            source.taxAmount,
            source.grandTotal,
            source.amountInWords,
            source.notes,
            source.termsAndConditions,
            source.declarationText,
            req.user!.id,
          ]
        );
        newId = Number(info.insertId);
        for (const it of source.items) {
          await connExecute(
            conn,
            `INSERT INTO commercial_invoice_items (commercial_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              newId,
              it.lineOrder,
              it.productId,
              it.productName,
              it.description,
              it.hsCode,
              it.countryOfOrigin,
              it.quantity,
              it.unit,
              it.unitPrice,
              it.totalAmount,
            ]
          );
        }
      } else {
        const info = await connExecute(
          conn,
          `INSERT INTO packing_lists (
            document_number, status, version, company_id, buyer_id, template_id,
            issue_date, commercial_invoice_reference, proforma_reference, export_reference,
            country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
            mode_of_transport, incoterms, container_number, seal_number, bill_of_lading_number,
            document_heading, section_order_json, hidden_sections_json, custom_fields_json,
            exporter_snapshot_json, buyer_snapshot_json,
            total_packages, total_quantity, total_net_weight, total_gross_weight, total_volume_cbm,
            shipping_marks, handling_instructions, remarks, created_by
          ) VALUES (?, 'Draft', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newNumber,
            source.companyId,
            source.buyerId,
            source.templateId,
            today,
            source.commercialInvoiceReference,
            source.proformaReference,
            source.exportReference,
            source.countryOfOrigin,
            source.countryOfDestination,
            source.portOfLoading,
            source.portOfDischarge,
            source.placeOfDelivery,
            source.modeOfTransport,
            source.incoterms,
            source.containerNumber,
            source.sealNumber,
            source.billOfLadingNumber,
            source.documentHeading,
            JSON.stringify(source.sectionOrder),
            JSON.stringify(source.hiddenSections),
            JSON.stringify(source.customFields),
            JSON.stringify(source.exporterSnapshot),
            JSON.stringify(source.buyerSnapshot),
            source.totalPackages,
            source.totalQuantity,
            source.totalNetWeight,
            source.totalGrossWeight,
            source.totalVolumeCbm,
            source.shippingMarks,
            source.handlingInstructions,
            source.remarks,
            req.user!.id,
          ]
        );
        newId = Number(info.insertId);
        for (const it of source.items) {
          await connExecute(
            conn,
            `INSERT INTO packing_list_items (packing_list_id, line_order, product_id, product_name, description, hs_code, package_number, packaging_type, number_of_packages, quantity, unit, net_weight, gross_weight, dimensions, volume_cbm)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              newId,
              it.lineOrder,
              it.productId,
              it.productName,
              it.description,
              it.hsCode,
              it.packageNumber,
              it.packagingType,
              it.numberOfPackages,
              it.quantity,
              it.unit,
              it.netWeight,
              it.grossWeight,
              it.dimensions,
              it.volumeCbm,
            ]
          );
        }
      }

      const created = (await fetchDocumentByTypeAndId(docType, newId, conn))!;
      await connExecute(
        conn,
        'INSERT INTO document_revisions (doc_type, document_id, version, action, summary, changed_by, snapshot_json) VALUES (?, ?, 1, ?, ?, ?, ?)',
        [docType, newId, 'Duplicated', `Duplicated from ${source.documentNumber}`, req.user!.id, JSON.stringify(created)]
      );
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'DUPLICATE_DOCUMENT',
        module: 'Documents',
        entityType: docType,
        entityId: newId,
        entityLabel: newNumber,
        details: `Duplicated ${source.documentNumber} -> ${newNumber}`,
        metadata: {
          docType,
          sourceDocId: source.id,
          sourceDocNumber: source.documentNumber,
          newDocNumber: newNumber,
        },
      });

      return created;
    });

    res.status(201).json(duplicated);
  })
);

router.post(
  '/documents/:docType/:id/convert',
  requirePermission('Documents', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const sourceType = req.params.docType as DocType;
    const sourceId = Number(req.params.id);
    const { targetType } = req.body as { targetType: DocType };

    const source = await fetchDocumentByTypeAndId(sourceType, sourceId);
    if (!source) return res.status(404).json({ error: 'Source document not found' });

    if (sourceType === 'PI' && targetType !== 'CI') {
      return res.status(400).json({ error: 'Proforma Invoices convert to Commercial Invoices.' });
    }
    if (sourceType === 'CI' && targetType !== 'PL') {
      return res.status(400).json({ error: 'Commercial Invoices convert to Packing Lists.' });
    }

    const newNumber = await generateNextDocumentNumber(targetType);
    const today = new Date().toISOString().slice(0, 10);
    const tpl = await getTemplateForDocument(targetType, null);

    const converted = await withTransaction(async (conn) => {
      if (targetType === 'CI') {
        const info = await connExecute(
          conn,
          `INSERT INTO commercial_invoices (
            document_number, status, version, company_id, buyer_id, bank_account_id, template_id,
            source_doc_type, source_doc_id, issue_date, shipment_date, export_reference, proforma_reference, purchase_order_number,
            country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
            mode_of_transport, incoterms, payment_terms, currency, bill_of_lading_number, container_number,
            document_heading, section_order_json, hidden_sections_json, custom_fields_json,
            exporter_snapshot_json, buyer_snapshot_json, bank_snapshot_json,
            subtotal, discount, freight_charges, insurance_charges, other_charges, other_charges_label,
            tax_rate, tax_amount, grand_total, amount_in_words, notes, terms_and_conditions, declaration_text, created_by
          ) VALUES (?, 'Draft', 1, ?, ?, ?, ?, 'PI', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMMERCIAL INVOICE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newNumber,
            source.companyId,
            source.buyerId,
            source.bankAccountId,
            tpl.id,
            source.id,
            today,
            source.estimatedShipmentDate || today,
            `EXP-${newNumber}`,
            source.documentNumber,
            source.buyerReference,
            source.countryOfOrigin,
            source.countryOfDestination,
            source.portOfLoading,
            source.portOfDischarge,
            source.placeOfDelivery,
            source.modeOfTransport,
            source.incoterms,
            source.paymentTerms,
            source.currency,
            null,
            null,
            JSON.stringify(['header', 'parties', 'shipment', 'items', 'totals', 'bank', 'declaration', 'signatures']),
            JSON.stringify(source.hiddenSections),
            JSON.stringify(source.customFields),
            JSON.stringify(source.exporterSnapshot),
            JSON.stringify(source.buyerSnapshot),
            source.bankSnapshot ? JSON.stringify(source.bankSnapshot) : null,
            source.subtotal,
            source.discount,
            source.freightCharges,
            source.insuranceCharges,
            source.otherCharges,
            source.otherChargesLabel,
            source.taxRate,
            source.taxAmount,
            source.grandTotal,
            source.amountInWords,
            source.notes,
            tpl.defaultTerms || source.termsAndConditions,
            tpl.defaultDeclaration,
            req.user!.id,
          ]
        );
        const ciId = Number(info.insertId);
        for (const it of source.items) {
          await connExecute(
            conn,
            `INSERT INTO commercial_invoice_items (commercial_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              ciId,
              it.lineOrder,
              it.productId,
              it.productName,
              it.description,
              it.hsCode,
              it.countryOfOrigin,
              it.quantity,
              it.unit,
              it.unitPrice,
              it.totalAmount,
            ]
          );
        }

        const created = (await fetchDocumentByTypeAndId('CI', ciId, conn))!;
        await connExecute(
          conn,
          'INSERT INTO document_revisions (doc_type, document_id, version, action, summary, changed_by, snapshot_json) VALUES (?, ?, 1, ?, ?, ?, ?)',
          [
            'CI',
            ciId,
            'Converted from PI',
            `Generated from Proforma Invoice ${source.documentNumber}`,
            req.user!.id,
            JSON.stringify(created),
          ]
        );
        await logAuditConn(conn, {
          userId: req.user?.id,
          userName: req.user?.fullName,
          userEmail: req.user?.email,
          action: 'CONVERT_PI_TO_CI',
          module: 'Documents',
          entityType: 'CI',
          entityId: ciId,
          entityLabel: newNumber,
          details: `Converted ${source.documentNumber} -> ${newNumber}`,
          metadata: {
            sourceType: 'PI',
            sourceId: source.id,
            sourceDocNumber: source.documentNumber,
            targetType: 'CI',
            newDocNumber: newNumber,
          },
        });
        return created;
      }

      // CI -> PL
      const plItems = [];
      for (let idx = 0; idx < source.items.length; idx++) {
        const it = source.items[idx];
        const prod = it.productId
          ? await connQueryOne<any>(
              conn,
              'SELECT net_weight_per_unit, gross_weight_per_unit, packaging_type FROM products WHERE id = ?',
              [it.productId]
            )
          : null;
        const netW = prod?.net_weight_per_unit
          ? Math.round(Number(prod.net_weight_per_unit) * it.quantity * 100) / 100
          : it.quantity * 10;
        const grossW = prod?.gross_weight_per_unit
          ? Math.round(Number(prod.gross_weight_per_unit) * it.quantity * 100) / 100
          : netW * 1.12;
        const pkgCount = Math.max(1, Math.ceil(it.quantity / 2));
        plItems.push({
          ...it,
          packageNumber: `PKG-${String(idx + 1).padStart(2, '0')}`,
          packagingType: prod?.packaging_type || 'Export Carton',
          numberOfPackages: pkgCount,
          netWeight: netW,
          grossWeight: Math.round(grossW * 100) / 100,
          dimensions: '100 x 80 x 70 cm',
          volumeCbm: Math.round(pkgCount * 0.56 * 100) / 100,
        });
      }

      const totalPackages = plItems.reduce((s, x) => s + x.numberOfPackages, 0);
      const totalQty = plItems.reduce((s, x) => s + x.quantity, 0);
      const totalNet = Math.round(plItems.reduce((s, x) => s + x.netWeight, 0) * 100) / 100;
      const totalGross = Math.round(plItems.reduce((s, x) => s + x.grossWeight, 0) * 100) / 100;
      const totalCbm = Math.round(plItems.reduce((s, x) => s + x.volumeCbm, 0) * 100) / 100;

      const info = await connExecute(
        conn,
        `INSERT INTO packing_lists (
          document_number, status, version, company_id, buyer_id, template_id,
          source_doc_type, source_doc_id, issue_date, commercial_invoice_reference, proforma_reference, export_reference,
          country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
          mode_of_transport, incoterms, container_number, seal_number, bill_of_lading_number,
          document_heading, section_order_json, hidden_sections_json, custom_fields_json,
          exporter_snapshot_json, buyer_snapshot_json,
          total_packages, total_quantity, total_net_weight, total_gross_weight, total_volume_cbm,
          shipping_marks, handling_instructions, remarks, created_by
        ) VALUES (?, 'Draft', 1, ?, ?, ?, 'CI', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PACKING LIST', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newNumber,
          source.companyId,
          source.buyerId,
          tpl.id,
          source.id,
          today,
          source.documentNumber,
          source.proformaReference,
          source.exportReference,
          source.countryOfOrigin,
          source.countryOfDestination,
          source.portOfLoading,
          source.portOfDischarge,
          source.placeOfDelivery,
          source.modeOfTransport,
          source.incoterms,
          source.containerNumber,
          null,
          source.billOfLadingNumber,
          JSON.stringify(['header', 'parties', 'shipment', 'items', 'packing_summary', 'marks', 'signatures']),
          JSON.stringify(source.hiddenSections),
          JSON.stringify(source.customFields),
          JSON.stringify(source.exporterSnapshot),
          JSON.stringify(source.buyerSnapshot),
          totalPackages,
          totalQty,
          totalNet,
          totalGross,
          totalCbm,
          `${String(source.buyerSnapshot.companyName || '').slice(0, 24).toUpperCase()}\nREF: ${source.documentNumber}\nORIGIN: ${source.countryOfOrigin.toUpperCase()}`,
          'Handle with care. Keep dry.',
          source.notes || '',
          req.user!.id,
        ]
      );
      const plId = Number(info.insertId);
      for (const it of plItems) {
        await connExecute(
          conn,
          `INSERT INTO packing_list_items (
            packing_list_id, line_order, product_id, product_name, description, hs_code,
            package_number, packaging_type, number_of_packages, quantity, unit,
            net_weight, gross_weight, dimensions, volume_cbm
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            plId,
            it.lineOrder,
            it.productId,
            it.productName,
            it.description,
            it.hsCode,
            it.packageNumber,
            it.packagingType,
            it.numberOfPackages,
            it.quantity,
            it.unit,
            it.netWeight,
            it.grossWeight,
            it.dimensions,
            it.volumeCbm,
          ]
        );
      }

      const created = (await fetchDocumentByTypeAndId('PL', plId, conn))!;
      await connExecute(
        conn,
        'INSERT INTO document_revisions (doc_type, document_id, version, action, summary, changed_by, snapshot_json) VALUES (?, ?, 1, ?, ?, ?, ?)',
        [
          'PL',
          plId,
          'Converted from CI',
          `Generated from Commercial Invoice ${source.documentNumber}`,
          req.user!.id,
          JSON.stringify(created),
        ]
      );
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'CONVERT_CI_TO_PL',
        module: 'Documents',
        entityType: 'PL',
        entityId: plId,
        entityLabel: newNumber,
        details: `Converted ${source.documentNumber} -> ${newNumber}`,
        metadata: {
          sourceType: 'CI',
          sourceId: source.id,
          sourceDocNumber: source.documentNumber,
          targetType: 'PL',
          newDocNumber: newNumber,
        },
      });
      return created;
    });

    res.status(201).json(converted);
  })
);

router.get(
  '/documents/:docType/:id/revisions',
  requirePermission('Documents', 'View'),
  asyncHandler(async (req, res) => {
    const docType = req.params.docType as DocType;
    const id = Number(req.params.id);
    const rows = await query<any>(
      `SELECT r.*, u.full_name as changed_by_name
       FROM document_revisions r
       LEFT JOIN users u ON u.id = r.changed_by
       WHERE r.doc_type = ? AND r.document_id = ?
       ORDER BY r.version DESC, r.id DESC`,
      [docType, id]
    );

    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        docType: r.doc_type,
        documentId: Number(r.document_id),
        version: Number(r.version),
        action: r.action,
        summary: r.summary,
        changedBy: Number(r.changed_by),
        changedByName: r.changed_by_name || 'User',
        snapshotJson: r.snapshot_json,
        createdAt: r.created_at,
      }))
    );
  })
);

// ======================== SERVER-SIDE PDF EXPORT & LIVE PREVIEW PDF ========================
router.get(
  '/documents/:docType/:id/pdf',
  requirePermission('Documents', 'Download'),
  asyncHandler(async (req: AuthRequest, res) => {
    const docType = req.params.docType as DocType;
    const id = Number(req.params.id);
    const doc = await fetchDocumentByTypeAndId(docType, id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    const tpl = await getTemplateForDocument(docType, doc.templateId);
    const dateFormat = await getSystemSetting<string>('defaultDateFormat', 'YYYY-MM-DD');
    const pdfBuffer = await generateExportDocumentPdf(doc, tpl, dateFormat);

    const inline = req.query.inline === '1';
    if (!inline) {
      await logActivity({
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'DOWNLOAD_DOCUMENT_PDF',
        module: 'Documents',
        entityType: docType,
        entityId: id,
        entityLabel: doc.documentNumber,
        description: `Downloaded PDF for ${docType} ${doc.documentNumber}`,
        metadata: { docType, documentNumber: doc.documentNumber },
      }).catch(() => {});
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${doc.documentNumber}.pdf"`
    );
    res.send(pdfBuffer);
  })
);

router.post(
  '/documents/preview-pdf',
  requirePermission('Documents', 'View'),
  asyncHandler(async (req, res) => {
    try {
      const doc = req.body.document;
      const tpl = await getTemplateForDocument(doc.docType, doc.templateId);
      const mergedTpl: DocumentTemplate = { ...tpl, ...(req.body.templateOverrides || {}) };
      const dateFormat = await getSystemSetting<string>('defaultDateFormat', 'YYYY-MM-DD');
      const pdfBuffer = await generateExportDocumentPdf(doc, mergedTpl, dateFormat);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'inline; filename="preview.pdf"');
      res.send(pdfBuffer);
    } catch (err: any) {
      if (isDatabaseConnectionError(err)) throw err;
      res.status(400).json({ error: err.message || 'Failed to render preview PDF' });
    }
  })
);

export default router;
