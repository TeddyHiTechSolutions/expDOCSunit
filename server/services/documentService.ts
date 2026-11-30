import type { PoolConnection } from 'mysql2/promise';
import type { DocType, ExportDocument } from '../../src/types/domain';
import { callProcedure, connQuery, connQueryOne, query, queryOne } from '../db.ts';
import { numberToWords } from '../utils/formatters.ts';

export async function getSystemSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await queryOne<{ value_json: string }>(
    'SELECT value_json FROM system_settings WHERE setting_key = ?',
    [key]
  );
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

export async function generateNextDocumentNumber(docType: DocType): Promise<string> {
  const resultSets = await callProcedure<{ documentNumber: string }>(
    'sp_generate_next_document_number',
    [docType]
  );
  const firstSet = Array.isArray(resultSets[0]) ? resultSets[0] : (resultSets as any);
  const docNumber = firstSet?.[0]?.documentNumber;
  if (typeof docNumber === 'string' && docNumber.trim()) {
    return docNumber.trim();
  }
  const year = new Date().getFullYear();
  return `${docType}-${year}-0001`;
}

export function getTableNameForType(docType: DocType) {
  if (docType === 'PI') {
    return { main: 'proforma_invoices', items: 'proforma_invoice_items', fk: 'proforma_invoice_id' };
  }
  if (docType === 'CI') {
    return { main: 'commercial_invoices', items: 'commercial_invoice_items', fk: 'commercial_invoice_id' };
  }
  return { main: 'packing_lists', items: 'packing_list_items', fk: 'packing_list_id' };
}

export async function fetchDocumentByTypeAndId(
  docType: DocType,
  id: number,
  conn?: PoolConnection
): Promise<ExportDocument | null> {
  const meta = getTableNameForType(docType);
  const mainSql = `SELECT d.*, u1.full_name as created_by_name, u2.full_name as approved_by_name,
              comp.logo_url as current_company_logo_url
       FROM ${meta.main} d
       LEFT JOIN users u1 ON u1.id = d.created_by
       LEFT JOIN users u2 ON u2.id = d.approved_by
       LEFT JOIN companies comp ON comp.id = d.company_id AND comp.deleted_at IS NULL
       WHERE d.id = ? AND d.deleted_at IS NULL`;

  const row = conn
    ? await connQueryOne<Record<string, any>>(conn, mainSql, [id])
    : await queryOne<Record<string, any>>(mainSql, [id]);

  if (!row) return null;

  const itemsSql = `SELECT * FROM ${meta.items} WHERE ${meta.fk} = ? ORDER BY line_order ASC, id ASC`;
  const itemRows = conn
    ? await connQuery<Record<string, any>>(conn, itemsSql, [id])
    : await query<Record<string, any>>(itemsSql, [id]);

  return mapRowToDocument(docType, row, itemRows);
}

export function mapRowToDocument(
  docType: DocType,
  row: Record<string, any>,
  itemRows: Array<Record<string, any>>
): ExportDocument {
  const safeParse = <T>(raw: string | null | undefined, fallback: T): T => {
    if (!raw) return fallback;
    if (typeof raw === 'object') return raw as T;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  return {
    id: Number(row.id),
    docType,
    documentNumber: row.document_number,
    status: row.status,
    version: Number(row.version),
    companyId: Number(row.company_id),
    buyerId: Number(row.buyer_id),
    bankAccountId: row.bank_account_id != null ? Number(row.bank_account_id) : null,
    templateId: row.template_id != null ? Number(row.template_id) : null,
    sourceDocType: row.source_doc_type ?? null,
    sourceDocId: row.source_doc_id != null ? Number(row.source_doc_id) : null,
    issueDate: row.issue_date,
    expiryDate: row.expiry_date ?? null,
    estimatedShipmentDate: row.estimated_shipment_date ?? null,
    shipmentDate: row.shipment_date ?? null,
    buyerReference: row.buyer_reference ?? null,
    quotationReference: row.quotation_reference ?? null,
    exportReference: row.export_reference ?? null,
    proformaReference: row.proforma_reference ?? null,
    commercialInvoiceReference: row.commercial_invoice_reference ?? null,
    purchaseOrderNumber: row.purchase_order_number ?? null,
    countryOfOrigin: row.country_of_origin,
    countryOfDestination: row.country_of_destination,
    portOfLoading: row.port_of_loading,
    portOfDischarge: row.port_of_discharge,
    placeOfDelivery: row.place_of_delivery,
    modeOfTransport: row.mode_of_transport,
    incoterms: row.incoterms,
    paymentTerms: row.payment_terms ?? '',
    currency: row.currency ?? 'USD',
    billOfLadingNumber: row.bill_of_lading_number ?? null,
    containerNumber: row.container_number ?? null,
    sealNumber: row.seal_number ?? null,
    documentHeading: row.document_heading,
    sectionOrder: safeParse(row.section_order_json, []),
    hiddenSections: safeParse(row.hidden_sections_json, {}),
    customFields: safeParse(row.custom_fields_json, []),
    exporterSnapshot: (() => {
      const snap = safeParse(row.exporter_snapshot_json, {} as any);
      if ('current_company_logo_url' in row && row.current_company_logo_url !== undefined) {
        snap.logoUrl = row.current_company_logo_url ?? null;
      }
      return snap;
    })(),
    buyerSnapshot: safeParse(row.buyer_snapshot_json, {} as any),
    bankSnapshot: safeParse(row.bank_snapshot_json, null),
    items: itemRows.map((it) => ({
      id: Number(it.id),
      lineOrder: Number(it.line_order),
      productId: it.product_id != null ? Number(it.product_id) : null,
      productName: it.product_name,
      description: it.description,
      hsCode: it.hs_code,
      countryOfOrigin: it.country_of_origin ?? row.country_of_origin,
      quantity: Number(it.quantity) || 0,
      unit: it.unit,
      unitPrice: Number(it.unit_price) || 0,
      totalAmount: Number(it.total_amount) || 0,
      packageNumber: it.package_number ?? '',
      packagingType: it.packaging_type ?? '',
      numberOfPackages: Number(it.number_of_packages) || 0,
      netWeight: Number(it.net_weight) || 0,
      grossWeight: Number(it.gross_weight) || 0,
      dimensions: it.dimensions ?? '',
      volumeCbm: Number(it.volume_cbm) || 0,
    })),
    subtotal: Number(row.subtotal) || 0,
    discount: Number(row.discount) || 0,
    freightCharges: Number(row.freight_charges) || 0,
    insuranceCharges: Number(row.insurance_charges) || 0,
    otherCharges: Number(row.other_charges) || 0,
    otherChargesLabel: row.other_charges_label ?? 'Other Charges',
    taxRate: Number(row.tax_rate) || 0,
    taxAmount: Number(row.tax_amount) || 0,
    grandTotal: Number(row.grand_total) || 0,
    amountInWords:
      row.amount_in_words ?? numberToWords(Number(row.grand_total) || 0, row.currency ?? 'USD'),
    totalPackages: Number(row.total_packages) || 0,
    totalQuantity: Number(row.total_quantity) || 0,
    totalNetWeight: Number(row.total_net_weight) || 0,
    totalGrossWeight: Number(row.total_gross_weight) || 0,
    totalVolumeCbm: Number(row.total_volume_cbm) || 0,
    notes: row.notes ?? '',
    termsAndConditions: row.terms_and_conditions ?? '',
    declarationText: row.declaration_text ?? '',
    shippingMarks: row.shipping_marks ?? '',
    handlingInstructions: row.handling_instructions ?? '',
    remarks: row.remarks ?? '',
    createdBy: Number(row.created_by),
    createdByName: row.created_by_name ?? 'User',
    approvedBy: row.approved_by != null ? Number(row.approved_by) : null,
    approvedByName: row.approved_by_name ?? null,
    approvedAt: row.approved_at ?? null,
    issuedAt: row.issued_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAllDocuments(filters: {
  docType?: string;
  status?: string;
  companyId?: number;
  buyerId?: number;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
}) {
  const types: DocType[] =
    filters.docType && ['PI', 'CI', 'PL'].includes(filters.docType)
      ? [filters.docType as DocType]
      : ['PI', 'CI', 'PL'];

  const results: Array<{
    id: number;
    docType: DocType;
    documentNumber: string;
    companyId: number;
    exporterName: string;
    buyerId: number;
    buyerName: string;
    buyerCountry: string;
    issueDate: string;
    expiryDate: string | null;
    grandTotal: number;
    totalGrossWeight: number;
    currency: string;
    status: string;
    version: number;
    exportReference?: string | null;
    createdBy: number;
    createdByName: string;
    createdAt: string;
    updatedAt: string;
  }> = [];

  for (const dt of types) {
    const meta = getTableNameForType(dt);
    const totalCol =
      dt === 'PL' ? '0 as grand_total, d.total_gross_weight' : 'd.grand_total, 0 as total_gross_weight';
    const currCol = dt === 'PL' ? "'—' as currency" : 'd.currency';
    const expiryCol = dt === 'PI' ? 'd.expiry_date' : 'NULL as expiry_date';

    const whereClauses = ['d.deleted_at IS NULL'];
    const params: any[] = [];

    if (filters.status && filters.status !== 'ALL') {
      whereClauses.push('d.status = ?');
      params.push(filters.status);
    }
    if (filters.companyId) {
      whereClauses.push('d.company_id = ?');
      params.push(filters.companyId);
    }
    if (filters.buyerId) {
      whereClauses.push('d.buyer_id = ?');
      params.push(filters.buyerId);
    }
    if (filters.dateFrom) {
      whereClauses.push('d.issue_date >= ?');
      params.push(filters.dateFrom);
    }
    if (filters.dateTo) {
      whereClauses.push('d.issue_date <= ?');
      params.push(filters.dateTo);
    }
    if (filters.search) {
      const like = `%${filters.search.trim()}%`;
      whereClauses.push(
        '(d.document_number LIKE ? OR d.export_reference LIKE ? OR c.name LIKE ? OR b.company_name LIKE ? OR b.country LIKE ? OR b.city LIKE ? OR b.tin LIKE ?)'
      );
      params.push(like, like, like, like, like, like, like);
    }

    const rows = await query<Record<string, any>>(
      `SELECT d.id, d.document_number, d.company_id, c.name as exporter_name,
              d.buyer_id, b.company_name as buyer_name, b.country as buyer_country,
              d.issue_date, ${expiryCol}, ${totalCol}, ${currCol}, d.status, d.version,
              d.export_reference,
              d.created_by, u.full_name as created_by_name, d.created_at, d.updated_at
       FROM ${meta.main} d
       JOIN companies c ON c.id = d.company_id
       JOIN buyers b ON b.id = d.buyer_id
       LEFT JOIN users u ON u.id = d.created_by
       WHERE ${whereClauses.join(' AND ')}`,
      params
    );

    for (const r of rows) {
      results.push({
        id: Number(r.id),
        docType: dt,
        documentNumber: r.document_number,
        companyId: Number(r.company_id),
        exporterName: r.exporter_name,
        buyerId: Number(r.buyer_id),
        buyerName: r.buyer_name,
        buyerCountry: r.buyer_country,
        issueDate: r.issue_date,
        expiryDate: r.expiry_date ?? null,
        grandTotal: Number(r.grand_total) || 0,
        totalGrossWeight: Number(r.total_gross_weight) || 0,
        currency: r.currency,
        status: r.status,
        version: Number(r.version),
        exportReference: r.export_reference ?? null,
        createdBy: Number(r.created_by),
        createdByName: r.created_by_name ?? 'User',
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      });
    }
  }

  results.sort((a, b) =>
    `${b.issueDate}${b.createdAt}`.localeCompare(`${a.issueDate}${a.createdAt}`)
  );
  return results;
}

export async function fetchLinkedExportDocuments(
  docType: DocType,
  id: number,
  conn?: PoolConnection
): Promise<{
  exportReference: string | null;
  PI: ExportDocument | null;
  CI: ExportDocument | null;
  PL: ExportDocument | null;
}> {
  const current = await fetchDocumentByTypeAndId(docType, id, conn);
  if (!current) {
    return { exportReference: null, PI: null, CI: null, PL: null };
  }

  let piDoc: ExportDocument | null = docType === 'PI' ? current : null;
  let ciDoc: ExportDocument | null = docType === 'CI' ? current : null;
  let plDoc: ExportDocument | null = docType === 'PL' ? current : null;

  const exportRef = current.exportReference;

  // 1. Try finding by export_reference if present
  if (exportRef) {
    if (!piDoc) {
      const row = conn
        ? await connQueryOne<any>(
            conn,
            'SELECT id FROM proforma_invoices WHERE export_reference = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [exportRef]
          )
        : await queryOne<any>(
            'SELECT id FROM proforma_invoices WHERE export_reference = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [exportRef]
          );
      if (row) piDoc = await fetchDocumentByTypeAndId('PI', Number(row.id), conn);
    }
    if (!ciDoc) {
      const row = conn
        ? await connQueryOne<any>(
            conn,
            'SELECT id FROM commercial_invoices WHERE export_reference = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [exportRef]
          )
        : await queryOne<any>(
            'SELECT id FROM commercial_invoices WHERE export_reference = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [exportRef]
          );
      if (row) ciDoc = await fetchDocumentByTypeAndId('CI', Number(row.id), conn);
    }
    if (!plDoc) {
      const row = conn
        ? await connQueryOne<any>(
            conn,
            'SELECT id FROM packing_lists WHERE export_reference = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [exportRef]
          )
        : await queryOne<any>(
            'SELECT id FROM packing_lists WHERE export_reference = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [exportRef]
          );
      if (row) plDoc = await fetchDocumentByTypeAndId('PL', Number(row.id), conn);
    }
  }

  // 2. Fallbacks by references and source_doc links
  if (docType === 'PI') {
    if (!ciDoc) {
      const row = conn
        ? await connQueryOne<any>(
            conn,
            'SELECT id FROM commercial_invoices WHERE ((source_doc_type = "PI" AND source_doc_id = ?) OR proforma_reference = ?) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [id, current.documentNumber]
          )
        : await queryOne<any>(
            'SELECT id FROM commercial_invoices WHERE ((source_doc_type = "PI" AND source_doc_id = ?) OR proforma_reference = ?) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [id, current.documentNumber]
          );
      if (row) ciDoc = await fetchDocumentByTypeAndId('CI', Number(row.id), conn);
    }
    if (!plDoc) {
      const row = conn
        ? await connQueryOne<any>(
            conn,
            'SELECT id FROM packing_lists WHERE (proforma_reference = ? OR (source_doc_type = "CI" AND source_doc_id = ?)) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [current.documentNumber, ciDoc?.id || 0]
          )
        : await queryOne<any>(
            'SELECT id FROM packing_lists WHERE (proforma_reference = ? OR (source_doc_type = "CI" AND source_doc_id = ?)) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [current.documentNumber, ciDoc?.id || 0]
          );
      if (row) plDoc = await fetchDocumentByTypeAndId('PL', Number(row.id), conn);
    }
  } else if (docType === 'CI') {
    if (!piDoc) {
      const row = conn
        ? await connQueryOne<any>(
            conn,
            'SELECT id FROM proforma_invoices WHERE (id = ? OR document_number = ?) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [current.sourceDocType === 'PI' ? current.sourceDocId || 0 : 0, current.proformaReference || '']
          )
        : await queryOne<any>(
            'SELECT id FROM proforma_invoices WHERE (id = ? OR document_number = ?) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [current.sourceDocType === 'PI' ? current.sourceDocId || 0 : 0, current.proformaReference || '']
          );
      if (row) piDoc = await fetchDocumentByTypeAndId('PI', Number(row.id), conn);
    }
    if (!plDoc) {
      const row = conn
        ? await connQueryOne<any>(
            conn,
            'SELECT id FROM packing_lists WHERE ((source_doc_type = "CI" AND source_doc_id = ?) OR commercial_invoice_reference = ?) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [id, current.documentNumber]
          )
        : await queryOne<any>(
            'SELECT id FROM packing_lists WHERE ((source_doc_type = "CI" AND source_doc_id = ?) OR commercial_invoice_reference = ?) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [id, current.documentNumber]
          );
      if (row) plDoc = await fetchDocumentByTypeAndId('PL', Number(row.id), conn);
    }
  } else if (docType === 'PL') {
    if (!ciDoc) {
      const row = conn
        ? await connQueryOne<any>(
            conn,
            'SELECT id FROM commercial_invoices WHERE (id = ? OR document_number = ?) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [current.sourceDocType === 'CI' ? current.sourceDocId || 0 : 0, current.commercialInvoiceReference || '']
          )
        : await queryOne<any>(
            'SELECT id FROM commercial_invoices WHERE (id = ? OR document_number = ?) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [current.sourceDocType === 'CI' ? current.sourceDocId || 0 : 0, current.commercialInvoiceReference || '']
          );
      if (row) ciDoc = await fetchDocumentByTypeAndId('CI', Number(row.id), conn);
    }
    if (!piDoc) {
      const row = conn
        ? await connQueryOne<any>(
            conn,
            'SELECT id FROM proforma_invoices WHERE document_number = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [current.proformaReference || ciDoc?.proformaReference || '']
          )
        : await queryOne<any>(
            'SELECT id FROM proforma_invoices WHERE document_number = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
            [current.proformaReference || ciDoc?.proformaReference || '']
          );
      if (row) piDoc = await fetchDocumentByTypeAndId('PI', Number(row.id), conn);
    }
  }

  const effectiveExportRef =
    exportRef || piDoc?.exportReference || ciDoc?.exportReference || plDoc?.exportReference || null;

  const sanitize = (d: ExportDocument | null): ExportDocument | null => {
    if (!d) return null;
    const { linkedDocuments: _ignore, ...rest } = d;
    return rest as ExportDocument;
  };

  return {
    exportReference: effectiveExportRef,
    PI: sanitize(piDoc),
    CI: sanitize(ciDoc),
    PL: sanitize(plDoc),
  };
}
