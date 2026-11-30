import { Router } from 'express';
import { type PoolConnection } from 'mysql2/promise';
import { z } from 'zod';
import { type AuthRequest, requireAuth, requirePermission } from '../auth.ts';
import {
  connExecute,
  connQueryOne,
  execute,
  query,
  queryOne,
  withTransaction,
} from '../db.ts';
import { listAllDocuments } from '../services/documentService.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';
import { logAudit, logAuditConn } from '../utils/audit.ts';
import {
  parseAppImageIdFromUrl,
  parseCompanyLogoIdFromUrl,
  parseDataImageUrl,
  parseProductImageIdFromUrl,
} from '../utils/imageUtils.ts';

const router = Router();
router.use(requireAuth);

const PRODUCT_SELECT_COLS = `
  p.id, p.product_code, p.name, p.description, p.image_url, p.image_mime_type, p.image_file_name, p.image_size_bytes,
  p.sku, p.hs_code, p.unit_code, p.default_unit_price, p.default_currency, p.country_of_origin, p.brand, p.category_id,
  p.net_weight_per_unit, p.gross_weight_per_unit, p.packaging_type, p.status, p.created_at, p.updated_at, p.deleted_at
`.trim();

async function syncCompanyLogoBlob(
  conn: PoolConnection,
  companyId: number,
  incomingLogoUrl: string | null | undefined
): Promise<string | null> {
  const trimmed = typeof incomingLogoUrl === 'string' ? incomingLogoUrl.trim() : '';
  if (!trimmed) {
    await connExecute(
      conn,
      `UPDATE companies
       SET logo_url = NULL, logo_blob = NULL, logo_mime_type = NULL, logo_file_name = NULL, logo_size_bytes = NULL
       WHERE id = ?`,
      [companyId]
    );
    await connExecute(conn, "DELETE FROM company_logos WHERE company_id = ? AND asset_type = 'logo'", [companyId]);
    return null;
  }

  const appImageId = parseAppImageIdFromUrl(trimmed);
  if (appImageId) {
    const img = await connQueryOne<{
      image_blob: Buffer;
      mime_type: string;
      file_name: string;
      size_bytes: number;
    }>(conn, 'SELECT image_blob, mime_type, file_name, size_bytes FROM app_images WHERE id = ?', [appImageId]);
    if (img && img.image_blob) {
      const canonicalUrl = `/api/companies/${companyId}/logo?v=${Date.now()}`;
      await connExecute(
        conn,
        `UPDATE companies
         SET logo_url = ?, logo_blob = ?, logo_mime_type = ?, logo_file_name = ?, logo_size_bytes = ?
         WHERE id = ?`,
        [canonicalUrl, img.image_blob, img.mime_type, img.file_name, img.size_bytes, companyId]
      );
      await connExecute(conn, "DELETE FROM company_logos WHERE company_id = ? AND asset_type = 'logo'", [companyId]);
      await connExecute(
        conn,
        `INSERT INTO company_logos (company_id, asset_type, file_name, file_path, mime_type, size_bytes, image_blob)
         VALUES (?, 'logo', ?, NULL, ?, ?, ?)`,
        [companyId, img.file_name, img.mime_type, img.size_bytes, img.image_blob]
      );
      await connExecute(conn, 'DELETE FROM app_images WHERE id = ?', [appImageId]);
      return canonicalUrl;
    }
  }

  const parsedData = parseDataImageUrl(trimmed);
  if (parsedData) {
    const canonicalUrl = `/api/companies/${companyId}/logo?v=${Date.now()}`;
    await connExecute(
      conn,
      `UPDATE companies
       SET logo_url = ?, logo_blob = ?, logo_mime_type = ?, logo_file_name = ?, logo_size_bytes = ?
       WHERE id = ?`,
      [
        canonicalUrl,
        parsedData.buffer,
        parsedData.mimeType,
        parsedData.fileName,
        parsedData.buffer.length,
        companyId,
      ]
    );
    await connExecute(conn, "DELETE FROM company_logos WHERE company_id = ? AND asset_type = 'logo'", [companyId]);
    await connExecute(
      conn,
      `INSERT INTO company_logos (company_id, asset_type, file_name, file_path, mime_type, size_bytes, image_blob)
       VALUES (?, 'logo', ?, NULL, ?, ?, ?)`,
      [companyId, parsedData.fileName, parsedData.mimeType, parsedData.buffer.length, parsedData.buffer]
    );
    return canonicalUrl;
  }

  // Keep existing company logo BLOB intact if URL already points to this company's logo endpoint
  const existingLogoCompanyId = parseCompanyLogoIdFromUrl(trimmed);
  if (existingLogoCompanyId === companyId) {
    return trimmed;
  }

  // If copying from another company's logo endpoint
  if (existingLogoCompanyId && existingLogoCompanyId !== companyId) {
    const src = await connQueryOne<{
      logo_blob: Buffer | null;
      logo_mime_type: string | null;
      logo_file_name: string | null;
      logo_size_bytes: number | null;
    }>(conn, 'SELECT logo_blob, logo_mime_type, logo_file_name, logo_size_bytes FROM companies WHERE id = ?', [
      existingLogoCompanyId,
    ]);
    if (src?.logo_blob) {
      const canonicalUrl = `/api/companies/${companyId}/logo?v=${Date.now()}`;
      await connExecute(
        conn,
        `UPDATE companies
         SET logo_url = ?, logo_blob = ?, logo_mime_type = ?, logo_file_name = ?, logo_size_bytes = ?
         WHERE id = ?`,
        [canonicalUrl, src.logo_blob, src.logo_mime_type, src.logo_file_name, src.logo_size_bytes, companyId]
      );
      return canonicalUrl;
    }
  }

  return trimmed;
}

async function syncProductImageBlob(
  conn: PoolConnection,
  productId: number,
  incomingImageUrl: string | null | undefined
): Promise<string | null> {
  const trimmed = typeof incomingImageUrl === 'string' ? incomingImageUrl.trim() : '';
  if (!trimmed) {
    await connExecute(
      conn,
      `UPDATE products
       SET image_url = NULL, image_blob = NULL, image_mime_type = NULL, image_file_name = NULL, image_size_bytes = NULL
       WHERE id = ?`,
      [productId]
    );
    return null;
  }

  const appImageId = parseAppImageIdFromUrl(trimmed);
  if (appImageId) {
    const img = await connQueryOne<{
      image_blob: Buffer;
      mime_type: string;
      file_name: string;
      size_bytes: number;
    }>(conn, 'SELECT image_blob, mime_type, file_name, size_bytes FROM app_images WHERE id = ?', [appImageId]);
    if (img && img.image_blob) {
      const canonicalUrl = `/api/products/${productId}/image?v=${Date.now()}`;
      await connExecute(
        conn,
        `UPDATE products
         SET image_url = ?, image_blob = ?, image_mime_type = ?, image_file_name = ?, image_size_bytes = ?
         WHERE id = ?`,
        [canonicalUrl, img.image_blob, img.mime_type, img.file_name, img.size_bytes, productId]
      );
      await connExecute(conn, 'DELETE FROM app_images WHERE id = ?', [appImageId]);
      return canonicalUrl;
    }
  }

  const parsedData = parseDataImageUrl(trimmed);
  if (parsedData) {
    const canonicalUrl = `/api/products/${productId}/image?v=${Date.now()}`;
    await connExecute(
      conn,
      `UPDATE products
       SET image_url = ?, image_blob = ?, image_mime_type = ?, image_file_name = ?, image_size_bytes = ?
       WHERE id = ?`,
      [
        canonicalUrl,
        parsedData.buffer,
        parsedData.mimeType,
        parsedData.fileName,
        parsedData.buffer.length,
        productId,
      ]
    );
    return canonicalUrl;
  }

  const existingProdId = parseProductImageIdFromUrl(trimmed);
  if (existingProdId === productId) {
    return trimmed;
  }

  return trimmed;
}

// ======================== COMPANIES ========================
const COMPANY_SELECT_COLS = `
  id, name, tin, logo_url, logo_mime_type, logo_file_name, logo_size_bytes,
  address, city, country, email, website, created_at, updated_at, deleted_at
`.trim();

const companyPhoneInputSchema = z.union([
  z.string(),
  z.object({
    id: z.number().int().positive().optional(),
    phoneNumber: z.string(),
  }),
]);

const companySchema = z.object({
  name: z.string().trim().min(2, 'Company Name must be at least 2 characters').max(160),
  tin: z.string().trim().min(1, 'TIN is required').max(80),
  logoUrl: z.string().nullable().optional(),
  address: z.string().trim().min(2, 'Address is required').max(250),
  phoneNumbers: z
    .array(companyPhoneInputSchema)
    .min(1, 'At least one telephone number is required'),
  city: z.string().trim().min(1, 'City is required').max(100),
  country: z.string().trim().min(1, 'Country is required').max(100),
  email: z.string().trim().email('Valid email address is required').max(191),
  website: z.string().nullable().optional(),
});

function normalizeCompanyPhones(rawPhones: Array<string | { id?: number; phoneNumber: string }>): {
  phones?: string[];
  error?: string;
} {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const entry of rawPhones) {
    const val = (typeof entry === 'string' ? entry : entry.phoneNumber || '').trim();
    if (!val) continue;
    if (val.length < 3 || val.length > 50) {
      return { error: `Telephone number "${val}" must be between 3 and 50 characters.` };
    }
    const key = val.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(val);
    }
  }
  if (normalized.length === 0) {
    return { error: 'At least one valid telephone number is required.' };
  }
  return { phones: normalized };
}

async function fetchPhonesByCompanyMap(
  companyId?: number,
  conn?: PoolConnection
): Promise<Map<number, Array<{ id: number; companyId: number; phoneNumber: string }>>> {
  const sql = companyId
    ? 'SELECT id, company_id, phone_number FROM company_phones WHERE company_id = ? ORDER BY id ASC'
    : 'SELECT id, company_id, phone_number FROM company_phones ORDER BY id ASC';
  const rows = conn
    ? await (async () => {
        const [r] = await conn.query(sql, companyId ? [companyId] : []);
        return r as any[];
      })()
    : await query<any>(sql, companyId ? [companyId] : []);

  const map = new Map<number, Array<{ id: number; companyId: number; phoneNumber: string }>>();
  for (const r of rows) {
    const cid = Number(r.company_id);
    const list = map.get(cid) || [];
    list.push({
      id: Number(r.id),
      companyId: cid,
      phoneNumber: r.phone_number,
    });
    map.set(cid, list);
  }
  return map;
}

function mapCompany(
  r: any,
  phonesMap?: Map<number, Array<{ id: number; companyId: number; phoneNumber: string }>>
) {
  const id = Number(r.id);
  return {
    id,
    name: r.name,
    tin: r.tin || '',
    logoUrl: r.logo_url,
    logoMimeType: r.logo_mime_type,
    logoFileName: r.logo_file_name,
    logoSizeBytes: r.logo_size_bytes,
    address: r.address,
    phoneNumbers: phonesMap?.get(id) || [],
    city: r.city,
    country: r.country,
    email: r.email,
    website: r.website,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

router.get(
  '/companies',
  requirePermission('Companies', 'View'),
  asyncHandler(async (_req, res) => {
    const [rows, phonesMap] = await Promise.all([
      query(`SELECT ${COMPANY_SELECT_COLS} FROM companies WHERE deleted_at IS NULL ORDER BY id ASC`),
      fetchPhonesByCompanyMap(),
    ]);
    res.json(rows.map((r) => mapCompany(r, phonesMap)));
  })
);

router.post(
  '/companies',
  requirePermission('Companies', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = companySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid company data' });
    }
    const d = parsed.data;
    const phoneCheck = normalizeCompanyPhones(d.phoneNumbers);
    if (phoneCheck.error || !phoneCheck.phones) {
      return res.status(400).json({ error: phoneCheck.error || 'Invalid telephone number(s)' });
    }
    const phones = phoneCheck.phones;

    const newId = await withTransaction(async (conn) => {
      const info = await connExecute(
        conn,
        `INSERT INTO companies (
          name, tin, logo_url, address, city, country, email, website
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          d.name,
          d.tin,
          null,
          d.address,
          d.city,
          d.country,
          d.email,
          d.website ?? null,
        ]
      );

      const id = Number(info.insertId);
      await syncCompanyLogoBlob(conn, id, d.logoUrl);
      for (const phone of phones) {
        await connExecute(
          conn,
          'INSERT INTO company_phones (company_id, phone_number) VALUES (?, ?)',
          [id, phone]
        );
      }
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'CREATE_COMPANY',
        module: 'Companies',
        entityType: 'Company',
        entityId: id,
        entityLabel: d.name,
        details: `Registered exporter company ${d.name} (TIN: ${d.tin}, Phones: ${phones.join(', ')})`,
      });
      return id;
    });

    const created = await queryOne(`SELECT ${COMPANY_SELECT_COLS} FROM companies WHERE id = ?`, [newId]);
    const phonesMap = await fetchPhonesByCompanyMap(newId);
    res.status(201).json(mapCompany(created, phonesMap));
  })
);

router.put(
  '/companies/:id',
  requirePermission('Companies', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne(`SELECT ${COMPANY_SELECT_COLS} FROM companies WHERE id = ? AND deleted_at IS NULL`, [id]);
    if (!existing) return res.status(404).json({ error: 'Company not found' });

    const parsed = companySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid company data' });
    }
    const d = parsed.data;
    const phoneCheck = normalizeCompanyPhones(d.phoneNumbers);
    if (phoneCheck.error || !phoneCheck.phones) {
      return res.status(400).json({ error: phoneCheck.error || 'Invalid telephone number(s)' });
    }
    const phones = phoneCheck.phones;

    await withTransaction(async (conn) => {
      await connExecute(
        conn,
        `UPDATE companies SET
          name = ?, tin = ?, address = ?, city = ?, country = ?,
          email = ?, website = ?, updated_at = NOW()
         WHERE id = ?`,
        [
          d.name,
          d.tin,
          d.address,
          d.city,
          d.country,
          d.email,
          d.website ?? null,
          id,
        ]
      );

      await syncCompanyLogoBlob(conn, id, d.logoUrl);
      await connExecute(conn, 'DELETE FROM company_phones WHERE company_id = ?', [id]);
      for (const phone of phones) {
        await connExecute(
          conn,
          'INSERT INTO company_phones (company_id, phone_number) VALUES (?, ?)',
          [id, phone]
        );
      }
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'UPDATE_COMPANY',
        module: 'Companies',
        entityType: 'Company',
        entityId: id,
        entityLabel: d.name,
        details: `Updated exporter company ${d.name} (TIN: ${d.tin}, Phones: ${phones.join(', ')})`,
      });
    });

    const updated = await queryOne(`SELECT ${COMPANY_SELECT_COLS} FROM companies WHERE id = ?`, [id]);
    const phonesMap = await fetchPhonesByCompanyMap(id);
    res.json(mapCompany(updated, phonesMap));
  })
);

router.delete(
  '/companies/:id',
  requirePermission('Companies', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const refPI = Number(
      (
        await queryOne<{ c: number }>(
          'SELECT COUNT(*) as c FROM proforma_invoices WHERE company_id = ? AND deleted_at IS NULL',
          [id]
        )
      )?.c || 0
    );
    const refCI = Number(
      (
        await queryOne<{ c: number }>(
          'SELECT COUNT(*) as c FROM commercial_invoices WHERE company_id = ? AND deleted_at IS NULL',
          [id]
        )
      )?.c || 0
    );
    const refPL = Number(
      (
        await queryOne<{ c: number }>(
          'SELECT COUNT(*) as c FROM packing_lists WHERE company_id = ? AND deleted_at IS NULL',
          [id]
        )
      )?.c || 0
    );

    if (refPI + refCI + refPL > 0) {
      return res.status(409).json({
        error: `Cannot delete this company because it is referenced by ${refPI + refCI + refPL} export document(s).`,
      });
    }

    const compRow = await queryOne<{ name: string }>('SELECT name FROM companies WHERE id = ?', [id]);
    await execute('UPDATE companies SET deleted_at = NOW() WHERE id = ?', [id]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'DELETE_COMPANY',
      module: 'Companies',
      entityType: 'Company',
      entityId: id,
      entityLabel: compRow?.name || `#${id}`,
      details: `Soft-deleted company ${compRow?.name || `#${id}`}`,
    });
    res.json({ ok: true });
  })
);

const bulkIdsSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1, 'Select at least one record to delete').max(200),
});

router.post(
  '/companies/bulk-delete',
  requirePermission('Companies', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = bulkIdsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid selection' });
    }
    const uniqueIds = Array.from(new Set(parsed.data.ids));
    const deleted: Array<{ id: number; name: string }> = [];
    const skipped: Array<{ id: number; name: string; reason: string }> = [];

    for (const id of uniqueIds) {
      const compRow = await queryOne<{ name: string }>(
        'SELECT name FROM companies WHERE id = ? AND deleted_at IS NULL',
        [id]
      );
      if (!compRow) {
        skipped.push({ id, name: `#${id}`, reason: 'Not found or already deleted' });
        continue;
      }

      const refPI = Number(
        (await queryOne<{ c: number }>('SELECT COUNT(*) as c FROM proforma_invoices WHERE company_id = ? AND deleted_at IS NULL', [id]))?.c || 0
      );
      const refCI = Number(
        (await queryOne<{ c: number }>('SELECT COUNT(*) as c FROM commercial_invoices WHERE company_id = ? AND deleted_at IS NULL', [id]))?.c || 0
      );
      const refPL = Number(
        (await queryOne<{ c: number }>('SELECT COUNT(*) as c FROM packing_lists WHERE company_id = ? AND deleted_at IS NULL', [id]))?.c || 0
      );
      const totalRefs = refPI + refCI + refPL;
      if (totalRefs > 0) {
        skipped.push({
          id,
          name: compRow.name,
          reason: `Referenced by ${totalRefs} export document(s)`,
        });
        continue;
      }

      await execute('UPDATE companies SET deleted_at = NOW() WHERE id = ?', [id]);
      await logAudit({
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'DELETE_COMPANY',
        module: 'Companies',
        entityType: 'Company',
        entityId: id,
        entityLabel: compRow.name,
        details: `Bulk soft-deleted company ${compRow.name}`,
      });
      deleted.push({ id, name: compRow.name });
    }

    res.json({ ok: true, deletedCount: deleted.length, deleted, skipped });
  })
);

// ======================== BUYERS ========================
const buyerPhoneInputSchema = z.union([
  z.string(),
  z.object({
    id: z.number().int().positive().optional(),
    phoneNumber: z.string(),
  }),
]);

const buyerSchema = z.object({
  companyName: z.string().trim().min(2, 'Company Name must be at least 2 characters').max(160),
  tin: z.string().trim().min(1, 'TIN is required').max(80),
  phoneNumbers: z
    .array(buyerPhoneInputSchema)
    .min(1, 'At least one telephone number is required'),
  city: z.string().trim().min(1, 'City is required').max(100),
  country: z.string().trim().min(1, 'Country is required').max(100),
  email: z.string().trim().email('Valid email address is required').max(191),
});

function normalizeBuyerPhones(rawPhones: Array<string | { id?: number; phoneNumber: string }>): {
  phones?: string[];
  error?: string;
} {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const entry of rawPhones) {
    const val = (typeof entry === 'string' ? entry : entry.phoneNumber || '').trim();
    if (!val) continue;
    if (val.length < 3 || val.length > 50) {
      return { error: `Telephone number "${val}" must be between 3 and 50 characters.` };
    }
    const key = val.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(val);
    }
  }
  if (normalized.length === 0) {
    return { error: 'At least one valid telephone number is required.' };
  }
  return { phones: normalized };
}

async function fetchPhonesByBuyerMap(
  buyerId?: number,
  conn?: PoolConnection
): Promise<Map<number, Array<{ id: number; buyerId: number; phoneNumber: string }>>> {
  const sql = buyerId
    ? 'SELECT id, buyer_id, phone_number FROM buyer_phones WHERE buyer_id = ? ORDER BY id ASC'
    : 'SELECT id, buyer_id, phone_number FROM buyer_phones ORDER BY id ASC';
  const rows = conn
    ? await (async () => {
        const [r] = await conn.query(sql, buyerId ? [buyerId] : []);
        return r as any[];
      })()
    : await query<any>(sql, buyerId ? [buyerId] : []);

  const map = new Map<number, Array<{ id: number; buyerId: number; phoneNumber: string }>>();
  for (const r of rows) {
    const bid = Number(r.buyer_id);
    const list = map.get(bid) || [];
    list.push({
      id: Number(r.id),
      buyerId: bid,
      phoneNumber: r.phone_number,
    });
    map.set(bid, list);
  }
  return map;
}

function mapBuyer(
  r: any,
  phonesMap?: Map<number, Array<{ id: number; buyerId: number; phoneNumber: string }>>
) {
  const id = Number(r.id);
  return {
    id,
    companyName: r.company_name,
    tin: r.tin || '',
    phoneNumbers: phonesMap?.get(id) || [],
    city: r.city,
    country: r.country,
    email: r.email,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

router.get(
  '/buyers',
  requirePermission('Buyers', 'View'),
  asyncHandler(async (req, res) => {
    const [rows, phonesMap] = await Promise.all([
      query('SELECT id, company_name, tin, city, country, email, created_at, updated_at FROM buyers WHERE deleted_at IS NULL ORDER BY id DESC'),
      fetchPhonesByBuyerMap(),
    ]);
    let mapped = rows.map((r) => mapBuyer(r, phonesMap));
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const country = typeof req.query.country === 'string' ? req.query.country.trim() : '';
    if (search) {
      mapped = mapped.filter(
        (b) =>
          b.companyName.toLowerCase().includes(search) ||
          b.tin.toLowerCase().includes(search) ||
          b.city.toLowerCase().includes(search) ||
          b.country.toLowerCase().includes(search) ||
          b.email.toLowerCase().includes(search) ||
          b.phoneNumbers.some((p) => p.phoneNumber.toLowerCase().includes(search))
      );
    }
    if (country && country !== 'ALL') {
      mapped = mapped.filter((b) => b.country === country);
    }
    res.json(mapped);
  })
);

router.get(
  '/buyers/:id',
  requirePermission('Buyers', 'View'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const row = await queryOne(
      'SELECT id, company_name, tin, city, country, email, created_at, updated_at FROM buyers WHERE id = ? AND deleted_at IS NULL',
      [id]
    );
    if (!row) return res.status(404).json({ error: 'Buyer not found' });
    const phonesMap = await fetchPhonesByBuyerMap(id);
    res.json(mapBuyer(row, phonesMap));
  })
);

router.get(
  '/buyers/:id/documents',
  requirePermission('Buyers', 'View'),
  asyncHandler(async (req, res) => {
    const buyerId = Number(req.params.id);
    const docs = await listAllDocuments({ buyerId });
    res.json(docs);
  })
);

router.post(
  '/buyers',
  requirePermission('Buyers', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = buyerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid buyer data' });
    }
    const d = parsed.data;
    const phoneCheck = normalizeBuyerPhones(d.phoneNumbers);
    if (phoneCheck.error || !phoneCheck.phones) {
      return res.status(400).json({ error: phoneCheck.error || 'Invalid telephone number(s)' });
    }
    const phones = phoneCheck.phones;

    const newId = await withTransaction(async (conn) => {
      const info = await connExecute(
        conn,
        `INSERT INTO buyers (company_name, tin, city, country, email)
         VALUES (?, ?, ?, ?, ?)`,
        [d.companyName, d.tin, d.city, d.country, d.email]
      );
      const id = Number(info.insertId);
      for (const phone of phones) {
        await connExecute(
          conn,
          'INSERT INTO buyer_phones (buyer_id, phone_number) VALUES (?, ?)',
          [id, phone]
        );
      }
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'CREATE_BUYER',
        module: 'Buyers',
        entityType: 'Buyer',
        entityId: id,
        entityLabel: d.companyName,
        details: `Registered buyer ${d.companyName} (${d.country}, TIN: ${d.tin}, Phones: ${phones.join(', ')})`,
      });
      return id;
    });

    const created = await queryOne(
      'SELECT id, company_name, tin, city, country, email, created_at, updated_at FROM buyers WHERE id = ?',
      [newId]
    );
    const phonesMap = await fetchPhonesByBuyerMap(newId);
    res.status(201).json(mapBuyer(created, phonesMap));
  })
);

router.put(
  '/buyers/:id',
  requirePermission('Buyers', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne('SELECT id FROM buyers WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!existing) return res.status(404).json({ error: 'Buyer not found' });

    const parsed = buyerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid buyer data' });
    }
    const d = parsed.data;
    const phoneCheck = normalizeBuyerPhones(d.phoneNumbers);
    if (phoneCheck.error || !phoneCheck.phones) {
      return res.status(400).json({ error: phoneCheck.error || 'Invalid telephone number(s)' });
    }
    const phones = phoneCheck.phones;

    await withTransaction(async (conn) => {
      await connExecute(
        conn,
        `UPDATE buyers SET
          company_name = ?, tin = ?, city = ?, country = ?, email = ?, updated_at = NOW()
         WHERE id = ?`,
        [d.companyName, d.tin, d.city, d.country, d.email, id]
      );
      await connExecute(conn, 'DELETE FROM buyer_phones WHERE buyer_id = ?', [id]);
      for (const phone of phones) {
        await connExecute(
          conn,
          'INSERT INTO buyer_phones (buyer_id, phone_number) VALUES (?, ?)',
          [id, phone]
        );
      }
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'UPDATE_BUYER',
        module: 'Buyers',
        entityType: 'Buyer',
        entityId: id,
        entityLabel: d.companyName,
        details: `Updated buyer ${d.companyName} (TIN: ${d.tin}, Phones: ${phones.join(', ')})`,
      });
    });

    const updated = await queryOne(
      'SELECT id, company_name, tin, city, country, email, created_at, updated_at FROM buyers WHERE id = ?',
      [id]
    );
    const phonesMap = await fetchPhonesByBuyerMap(id);
    res.json(mapBuyer(updated, phonesMap));
  })
);

const singlePhoneSchema = z.object({
  phoneNumber: z.string().trim().min(3, 'Telephone number must be at least 3 characters').max(50),
});

router.post(
  '/buyers/:id/phones',
  requirePermission('Buyers', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const buyerId = Number(req.params.id);
    const buyer = await queryOne<{ id: number; company_name: string }>(
      'SELECT id, company_name FROM buyers WHERE id = ? AND deleted_at IS NULL',
      [buyerId]
    );
    if (!buyer) return res.status(404).json({ error: 'Buyer not found' });

    const parsed = singlePhoneSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid telephone number' });
    }
    const phoneNumber = parsed.data.phoneNumber;
    const dup = await queryOne(
      'SELECT id FROM buyer_phones WHERE buyer_id = ? AND LOWER(phone_number) = LOWER(?)',
      [buyerId, phoneNumber]
    );
    if (dup) {
      return res.status(409).json({ error: `Telephone number "${phoneNumber}" already exists for this buyer.` });
    }

    const info = await execute('INSERT INTO buyer_phones (buyer_id, phone_number) VALUES (?, ?)', [
      buyerId,
      phoneNumber,
    ]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'ADD_BUYER_PHONE',
      module: 'Buyers',
      entityType: 'Buyer',
      entityId: buyerId,
      entityLabel: buyer.company_name,
      details: `Added telephone number ${phoneNumber} to ${buyer.company_name}`,
    });

    res.status(201).json({ id: Number(info.insertId), buyerId, phoneNumber });
  })
);

router.put(
  '/buyers/:id/phones/:phoneId',
  requirePermission('Buyers', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const buyerId = Number(req.params.id);
    const phoneId = Number(req.params.phoneId);
    const buyer = await queryOne<{ id: number; company_name: string }>(
      'SELECT id, company_name FROM buyers WHERE id = ? AND deleted_at IS NULL',
      [buyerId]
    );
    if (!buyer) return res.status(404).json({ error: 'Buyer not found' });

    const existingPhone = await queryOne<{ id: number; phone_number: string }>(
      'SELECT id, phone_number FROM buyer_phones WHERE id = ? AND buyer_id = ?',
      [phoneId, buyerId]
    );
    if (!existingPhone) return res.status(404).json({ error: 'Telephone number not found' });

    const parsed = singlePhoneSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid telephone number' });
    }
    const phoneNumber = parsed.data.phoneNumber;
    const dup = await queryOne(
      'SELECT id FROM buyer_phones WHERE buyer_id = ? AND LOWER(phone_number) = LOWER(?) AND id != ?',
      [buyerId, phoneNumber, phoneId]
    );
    if (dup) {
      return res.status(409).json({ error: `Telephone number "${phoneNumber}" already exists for this buyer.` });
    }

    await execute('UPDATE buyer_phones SET phone_number = ?, updated_at = NOW() WHERE id = ? AND buyer_id = ?', [
      phoneNumber,
      phoneId,
      buyerId,
    ]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'UPDATE_BUYER_PHONE',
      module: 'Buyers',
      entityType: 'Buyer',
      entityId: buyerId,
      entityLabel: buyer.company_name,
      details: `Updated telephone number ${existingPhone.phone_number} -> ${phoneNumber} for ${buyer.company_name}`,
    });

    res.json({ id: phoneId, buyerId, phoneNumber });
  })
);

router.delete(
  '/buyers/:id/phones/:phoneId',
  requirePermission('Buyers', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const buyerId = Number(req.params.id);
    const phoneId = Number(req.params.phoneId);
    const buyer = await queryOne<{ id: number; company_name: string }>(
      'SELECT id, company_name FROM buyers WHERE id = ? AND deleted_at IS NULL',
      [buyerId]
    );
    if (!buyer) return res.status(404).json({ error: 'Buyer not found' });

    const existingPhone = await queryOne<{ id: number; phone_number: string }>(
      'SELECT id, phone_number FROM buyer_phones WHERE id = ? AND buyer_id = ?',
      [phoneId, buyerId]
    );
    if (!existingPhone) return res.status(404).json({ error: 'Telephone number not found' });

    const countRow = await queryOne<{ c: number }>(
      'SELECT COUNT(*) AS c FROM buyer_phones WHERE buyer_id = ?',
      [buyerId]
    );
    if (Number(countRow?.c || 0) <= 1) {
      return res.status(400).json({ error: 'A buyer must keep at least one telephone number.' });
    }

    await execute('DELETE FROM buyer_phones WHERE id = ? AND buyer_id = ?', [phoneId, buyerId]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'DELETE_BUYER_PHONE',
      module: 'Buyers',
      entityType: 'Buyer',
      entityId: buyerId,
      entityLabel: buyer.company_name,
      details: `Removed telephone number ${existingPhone.phone_number} from ${buyer.company_name}`,
    });

    res.json({ ok: true });
  })
);

router.delete(
  '/buyers/:id',
  requirePermission('Buyers', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const docs = await listAllDocuments({ buyerId: id });
    if (docs.length > 0) {
      return res.status(409).json({
        error: `Buyer is referenced by ${docs.length} export document(s) and cannot be deleted.`,
      });
    }
    const buyerRow = await queryOne<{ company_name: string }>('SELECT company_name FROM buyers WHERE id = ?', [id]);
    await execute('UPDATE buyers SET deleted_at = NOW() WHERE id = ?', [id]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'DELETE_BUYER',
      module: 'Buyers',
      entityType: 'Buyer',
      entityId: id,
      entityLabel: buyerRow?.company_name || `#${id}`,
      details: `Soft-deleted buyer ${buyerRow?.company_name || `#${id}`}`,
    });
    res.json({ ok: true });
  })
);

router.post(
  '/buyers/bulk-delete',
  requirePermission('Buyers', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = bulkIdsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid selection' });
    }
    const uniqueIds = Array.from(new Set(parsed.data.ids));
    const deleted: Array<{ id: number; name: string }> = [];
    const skipped: Array<{ id: number; name: string; reason: string }> = [];

    for (const id of uniqueIds) {
      const buyerRow = await queryOne<{ company_name: string }>(
        'SELECT company_name FROM buyers WHERE id = ? AND deleted_at IS NULL',
        [id]
      );
      if (!buyerRow) {
        skipped.push({ id, name: `#${id}`, reason: 'Not found or already deleted' });
        continue;
      }

      const refPI = Number(
        (await queryOne<{ c: number }>('SELECT COUNT(*) as c FROM proforma_invoices WHERE buyer_id = ? AND deleted_at IS NULL', [id]))?.c || 0
      );
      const refCI = Number(
        (await queryOne<{ c: number }>('SELECT COUNT(*) as c FROM commercial_invoices WHERE buyer_id = ? AND deleted_at IS NULL', [id]))?.c || 0
      );
      const refPL = Number(
        (await queryOne<{ c: number }>('SELECT COUNT(*) as c FROM packing_lists WHERE buyer_id = ? AND deleted_at IS NULL', [id]))?.c || 0
      );
      const totalRefs = refPI + refCI + refPL;
      if (totalRefs > 0) {
        skipped.push({
          id,
          name: buyerRow.company_name,
          reason: `Referenced by ${totalRefs} export document(s)`,
        });
        continue;
      }

      await execute('UPDATE buyers SET deleted_at = NOW() WHERE id = ?', [id]);
      await logAudit({
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'DELETE_BUYER',
        module: 'Buyers',
        entityType: 'Buyer',
        entityId: id,
        entityLabel: buyerRow.company_name,
        details: `Bulk soft-deleted buyer ${buyerRow.company_name}`,
      });
      deleted.push({ id, name: buyerRow.company_name });
    }

    res.json({ ok: true, deletedCount: deleted.length, deleted, skipped });
  })
);

// ======================== PRODUCTS & CATEGORIES ========================
const productUnitSchema = z.object({
  unitCode: z.string().min(1).max(20),
  unitPrice: z.number().nonnegative(),
  netWeightPerUnit: z.number().nonnegative().nullable().optional(),
  grossWeightPerUnit: z.number().nonnegative().nullable().optional(),
  packagingType: z.string().nullable().optional(),
  isDefault: z.boolean().optional().default(false),
});

const productSchema = z.object({
  name: z.string().min(2).max(160),
  description: z.string().min(1).max(1000),
  imageUrl: z.string().nullable().optional(),
  sku: z.string().min(1).max(80),
  hsCode: z.string().min(2).max(30),
  unitCode: z.string().min(1).max(20),
  defaultUnitPrice: z.number().nonnegative(),
  defaultCurrency: z.string().min(3).max(5).default('USD'),
  countryOfOrigin: z.string().min(1).max(100),
  brand: z.string().nullable().optional(),
  categoryId: z.number().nullable().optional(),
  netWeightPerUnit: z.number().nonnegative().nullable().optional(),
  grossWeightPerUnit: z.number().nonnegative().nullable().optional(),
  packagingType: z.string().nullable().optional(),
  units: z.array(productUnitSchema).optional(),
  status: z.enum(['Active', 'Inactive']).default('Active'),
});

function normalizeProductUnits(d: z.infer<typeof productSchema>) {
  const rawUnits =
    d.units && d.units.length > 0
      ? d.units
      : [
          {
            unitCode: d.unitCode,
            unitPrice: d.defaultUnitPrice,
            netWeightPerUnit: d.netWeightPerUnit ?? null,
            grossWeightPerUnit: d.grossWeightPerUnit ?? null,
            packagingType: d.packagingType ?? null,
            isDefault: true,
          },
        ];

  const seen = new Set<string>();
  const deduped: Array<{
    unitCode: string;
    unitPrice: number;
    netWeightPerUnit: number | null;
    grossWeightPerUnit: number | null;
    packagingType: string | null;
    isDefault: boolean;
  }> = [];

  for (const u of rawUnits) {
    const code = u.unitCode.trim().toUpperCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    deduped.push({
      unitCode: code,
      unitPrice: Number(u.unitPrice) || 0,
      netWeightPerUnit: u.netWeightPerUnit != null ? Number(u.netWeightPerUnit) : null,
      grossWeightPerUnit: u.grossWeightPerUnit != null ? Number(u.grossWeightPerUnit) : null,
      packagingType: u.packagingType?.trim() || null,
      isDefault: Boolean(u.isDefault),
    });
  }

  if (deduped.length === 0) {
    deduped.push({
      unitCode: d.unitCode.trim().toUpperCase() || 'PCS',
      unitPrice: Number(d.defaultUnitPrice) || 0,
      netWeightPerUnit: d.netWeightPerUnit ?? null,
      grossWeightPerUnit: d.grossWeightPerUnit ?? null,
      packagingType: d.packagingType ?? null,
      isDefault: true,
    });
  }

  let defIdx = deduped.findIndex((u) => u.isDefault);
  if (defIdx === -1) defIdx = 0;
  deduped.forEach((u, i) => {
    u.isDefault = i === defIdx;
  });

  return { units: deduped, defaultUnit: deduped[defIdx] };
}

async function fetchUnitsByProductMap(productId?: number) {
  const rows = productId
    ? await query<any>(
        'SELECT * FROM product_units WHERE product_id = ? ORDER BY is_default DESC, id ASC',
        [productId]
      )
    : await query<any>('SELECT * FROM product_units ORDER BY is_default DESC, id ASC');

  const map = new Map<number, any[]>();
  for (const r of rows) {
    const pid = Number(r.product_id);
    const list = map.get(pid) || [];
    list.push({
      id: Number(r.id),
      unitCode: r.unit_code,
      unitPrice: Number(r.unit_price) || 0,
      netWeightPerUnit: r.net_weight_per_unit !== null ? Number(r.net_weight_per_unit) : null,
      grossWeightPerUnit: r.gross_weight_per_unit !== null ? Number(r.gross_weight_per_unit) : null,
      packagingType: r.packaging_type ?? null,
      isDefault: Boolean(r.is_default),
    });
    map.set(pid, list);
  }
  return map;
}

function mapProduct(r: any, unitsMap?: Map<number, any[]>) {
  const pid = Number(r.id);
  const units = unitsMap?.get(pid);
  return {
    id: pid,
    productCode: r.product_code,
    name: r.name,
    description: r.description,
    imageUrl: r.image_url,
    sku: r.sku,
    hsCode: r.hs_code,
    unitCode: r.unit_code,
    defaultUnitPrice: Number(r.default_unit_price) || 0,
    defaultCurrency: r.default_currency,
    countryOfOrigin: r.country_of_origin,
    brand: r.brand,
    categoryId: r.category_id != null ? Number(r.category_id) : null,
    categoryName: r.category_name ?? null,
    netWeightPerUnit: r.net_weight_per_unit !== null ? Number(r.net_weight_per_unit) : null,
    grossWeightPerUnit: r.gross_weight_per_unit !== null ? Number(r.gross_weight_per_unit) : null,
    packagingType: r.packaging_type,
    units:
      units && units.length > 0
        ? units
        : [
            {
              unitCode: r.unit_code,
              unitPrice: Number(r.default_unit_price) || 0,
              netWeightPerUnit: r.net_weight_per_unit !== null ? Number(r.net_weight_per_unit) : null,
              grossWeightPerUnit: r.gross_weight_per_unit !== null ? Number(r.gross_weight_per_unit) : null,
              packagingType: r.packaging_type ?? null,
              isDefault: true,
            },
          ],
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

router.get(
  '/products',
  requirePermission('Products', 'View'),
  asyncHandler(async (req, res) => {
    const rows = await query(
      `SELECT ${PRODUCT_SELECT_COLS}, pc.name as category_name
       FROM products p
       LEFT JOIN product_categories pc ON pc.id = p.category_id
       WHERE p.deleted_at IS NULL
       ORDER BY p.id DESC`
    );
    const unitsMap = await fetchUnitsByProductMap();
    let mapped = rows.map((r) => mapProduct(r, unitsMap));
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    if (search) {
      mapped = mapped.filter(
        (p) =>
          p.name.toLowerCase().includes(search) ||
          p.sku.toLowerCase().includes(search) ||
          p.hsCode.toLowerCase().includes(search)
      );
    }
    res.json(mapped);
  })
);

router.post(
  '/products',
  requirePermission('Products', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data' });
    }
    const d = parsed.data;
    const dup = await queryOne('SELECT id FROM products WHERE LOWER(sku) = LOWER(?)', [d.sku]);
    if (dup) return res.status(409).json({ error: `SKU "${d.sku}" already exists.` });

    const { units, defaultUnit } = normalizeProductUnits(d);
    const seqRow = await queryOne<{ nextNum: number }>(
      'SELECT COALESCE(MAX(id), 0) + 1 AS nextNum FROM products'
    );
    const code = `PRD-${String(Number(seqRow?.nextNum || 1)).padStart(3, '0')}`;

    const newId = await withTransaction(async (conn) => {
      const info = await connExecute(
        conn,
        `INSERT INTO products (
          product_code, name, description, image_url, sku, hs_code, unit_code,
          default_unit_price, default_currency, country_of_origin, brand, category_id,
          net_weight_per_unit, gross_weight_per_unit, packaging_type, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          code,
          d.name,
          d.description,
          null,
          d.sku,
          d.hsCode,
          defaultUnit.unitCode,
          defaultUnit.unitPrice,
          d.defaultCurrency,
          d.countryOfOrigin,
          d.brand ?? null,
          d.categoryId ?? null,
          defaultUnit.netWeightPerUnit,
          defaultUnit.grossWeightPerUnit,
          defaultUnit.packagingType,
          d.status,
        ]
      );
      const pid = Number(info.insertId);
      await syncProductImageBlob(conn, pid, d.imageUrl);
      for (const u of units) {
        await connExecute(
          conn,
          `INSERT INTO product_units (
            product_id, unit_code, unit_price, net_weight_per_unit, gross_weight_per_unit, packaging_type, is_default
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            pid,
            u.unitCode,
            u.unitPrice,
            u.netWeightPerUnit,
            u.grossWeightPerUnit,
            u.packagingType,
            u.isDefault ? 1 : 0,
          ]
        );
      }
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'CREATE_PRODUCT',
        module: 'Products',
        entityType: 'Product',
        entityId: pid,
        entityLabel: `${d.name} (${d.sku})`,
        details: `Registered product ${d.name} (SKU: ${d.sku}, HS: ${d.hsCode}, Units: ${units.map((u) => u.unitCode).join(', ')})`,
      });
      return pid;
    });

    const created = await queryOne(
      `SELECT ${PRODUCT_SELECT_COLS}, pc.name as category_name FROM products p
       LEFT JOIN product_categories pc ON pc.id = p.category_id WHERE p.id = ?`,
      [newId]
    );
    const unitsMap = await fetchUnitsByProductMap(newId);
    res.status(201).json(mapProduct(created, unitsMap));
  })
);

router.put(
  '/products/:id',
  requirePermission('Products', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne('SELECT id FROM products WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data' });
    }
    const d = parsed.data;
    const dup = await queryOne('SELECT id FROM products WHERE LOWER(sku) = LOWER(?) AND id != ?', [
      d.sku,
      id,
    ]);
    if (dup) return res.status(409).json({ error: `SKU "${d.sku}" already exists.` });

    const { units, defaultUnit } = normalizeProductUnits(d);

    await withTransaction(async (conn) => {
      await connExecute(
        conn,
        `UPDATE products SET
          name = ?, description = ?, sku = ?, hs_code = ?, unit_code = ?,
          default_unit_price = ?, default_currency = ?, country_of_origin = ?, brand = ?, category_id = ?,
          net_weight_per_unit = ?, gross_weight_per_unit = ?, packaging_type = ?, status = ?, updated_at = NOW()
         WHERE id = ?`,
        [
          d.name,
          d.description,
          d.sku,
          d.hsCode,
          defaultUnit.unitCode,
          defaultUnit.unitPrice,
          d.defaultCurrency,
          d.countryOfOrigin,
          d.brand ?? null,
          d.categoryId ?? null,
          defaultUnit.netWeightPerUnit,
          defaultUnit.grossWeightPerUnit,
          defaultUnit.packagingType,
          d.status,
          id,
        ]
      );
      await syncProductImageBlob(conn, id, d.imageUrl);
      await connExecute(conn, 'DELETE FROM product_units WHERE product_id = ?', [id]);
      for (const u of units) {
        await connExecute(
          conn,
          `INSERT INTO product_units (
            product_id, unit_code, unit_price, net_weight_per_unit, gross_weight_per_unit, packaging_type, is_default
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            u.unitCode,
            u.unitPrice,
            u.netWeightPerUnit,
            u.grossWeightPerUnit,
            u.packagingType,
            u.isDefault ? 1 : 0,
          ]
        );
      }
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'UPDATE_PRODUCT',
        module: 'Products',
        entityType: 'Product',
        entityId: id,
        entityLabel: `${d.name} (${d.sku})`,
        details: `Updated product ${d.name} (SKU: ${d.sku}, HS: ${d.hsCode})`,
      });
    });

    const updated = await queryOne(
      `SELECT ${PRODUCT_SELECT_COLS}, pc.name as category_name FROM products p
       LEFT JOIN product_categories pc ON pc.id = p.category_id WHERE p.id = ?`,
      [id]
    );
    const unitsMap = await fetchUnitsByProductMap(id);
    res.json(mapProduct(updated, unitsMap));
  })
);

router.delete(
  '/products/:id',
  requirePermission('Products', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const prodRow = await queryOne<{ name: string; sku: string }>('SELECT name, sku FROM products WHERE id = ?', [id]);
    await execute("UPDATE products SET deleted_at = NOW(), status = 'Inactive' WHERE id = ?", [id]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'DELETE_PRODUCT',
      module: 'Products',
      entityType: 'Product',
      entityId: id,
      entityLabel: prodRow ? `${prodRow.name} (${prodRow.sku})` : `#${id}`,
      details: `Soft-deleted product ${prodRow ? `${prodRow.name} (${prodRow.sku})` : `#${id}`}`,
    });
    res.json({ ok: true });
  })
);

router.post(
  '/products/bulk-delete',
  requirePermission('Products', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = bulkIdsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid selection' });
    }
    const uniqueIds = Array.from(new Set(parsed.data.ids));
    const deleted: Array<{ id: number; name: string }> = [];
    const skipped: Array<{ id: number; name: string; reason: string }> = [];

    for (const id of uniqueIds) {
      const prodRow = await queryOne<{ name: string; sku: string }>(
        'SELECT name, sku FROM products WHERE id = ? AND deleted_at IS NULL',
        [id]
      );
      if (!prodRow) {
        skipped.push({ id, name: `#${id}`, reason: 'Not found or already deleted' });
        continue;
      }
      await execute("UPDATE products SET deleted_at = NOW(), status = 'Inactive' WHERE id = ?", [id]);
      await logAudit({
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'DELETE_PRODUCT',
        module: 'Products',
        entityType: 'Product',
        entityId: id,
        entityLabel: `${prodRow.name} (${prodRow.sku})`,
        details: `Bulk soft-deleted product ${prodRow.name} (${prodRow.sku})`,
      });
      deleted.push({ id, name: prodRow.name });
    }

    res.json({ ok: true, deletedCount: deleted.length, deleted, skipped });
  })
);

router.get(
  '/product-categories',
  asyncHandler(async (_req, res) => {
    const rows = await query('SELECT * FROM product_categories ORDER BY name ASC');
    res.json(rows.map((r: any) => ({ ...r, id: Number(r.id) })));
  })
);

router.post(
  '/product-categories',
  requirePermission('Products', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const { name, description } = req.body || {};
    if (!name || typeof name !== 'string') {
      return res.status(400).json({ error: 'Category name is required' });
    }
    const info = await execute('INSERT INTO product_categories (name, description) VALUES (?, ?)', [
      name.trim(),
      description || null,
    ]);
    const catId = Number(info.insertId);
    const row = await queryOne('SELECT * FROM product_categories WHERE id = ?', [catId]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'CREATE_PRODUCT_CATEGORY',
      module: 'Products',
      entityType: 'Category',
      entityId: catId,
      entityLabel: name.trim(),
      details: `Created product category ${name.trim()}`,
    });
    res.status(201).json(row);
  })
);

// ======================== BANK ACCOUNTS ========================
const bankSchema = z.object({
  accountName: z.string().trim().min(2, 'Account Name is required').max(160),
  accountNumber: z.string().trim().min(2, 'Account Number is required').max(80),
  bankName: z.string().trim().min(2, 'Beneficiary Bank Name is required').max(160),
  bankAddress: z.string().trim().min(2, 'Bank Address is required').max(250),
  iban: z.string().trim().min(2, 'IBAN Number is required').max(80),
  swiftBic: z.string().trim().max(32).default(''),
  currency: z.string().trim().min(3, 'Currency is required').max(5).default('USD'),
  status: z.enum(['Active', 'Inactive']).default('Active'),
});

function mapBank(r: any) {
  return {
    id: Number(r.id),
    accountName: r.account_name,
    accountNumber: r.account_number,
    bankName: r.bank_name,
    bankAddress: r.bank_address,
    iban: r.iban || '',
    swiftBic: r.swift_bic || '',
    currency: r.currency,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

router.get(
  '/bank-accounts',
  requirePermission('BankAccounts', 'View'),
  asyncHandler(async (_req, res) => {
    const rows = await query(
      `SELECT *
       FROM bank_accounts
       WHERE deleted_at IS NULL
       ORDER BY id ASC`
    );
    res.json(rows.map(mapBank));
  })
);

router.post(
  '/bank-accounts',
  requirePermission('BankAccounts', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = bankSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bank data' });
    }
    const d = parsed.data;

    const defaultCompany = await queryOne<{ id: number }>(
      'SELECT id FROM companies WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1'
    );
    if (!defaultCompany) {
      return res
        .status(400)
        .json({ error: 'Please register an exporter company before adding a bank account.' });
    }

    const seqRow = await queryOne<{ nextNum: number }>(
      'SELECT COALESCE(MAX(id), 0) + 1 AS nextNum FROM bank_accounts'
    );
    const code = `BNK-${String(Number(seqRow?.nextNum || 1)).padStart(3, '0')}`;

    const info = await execute(
      `INSERT INTO bank_accounts (
        account_code, company_id, account_name, account_number, bank_name, bank_address,
        country, iban, swift_bic, branch_name, currency, correspondent_bank, payment_instructions, is_default, status
      ) VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, NULL, ?, NULL, NULL, 0, ?)`,
      [
        code,
        Number(defaultCompany.id),
        d.accountName,
        d.accountNumber,
        d.bankName,
        d.bankAddress,
        d.iban,
        d.swiftBic,
        d.currency,
        d.status,
      ]
    );

    const id = Number(info.insertId);
    const created = await queryOne('SELECT * FROM bank_accounts WHERE id = ?', [id]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'CREATE_BANK_ACCOUNT',
      module: 'BankAccounts',
      entityType: 'BankAccount',
      entityId: id,
      entityLabel: `${d.bankName} (${d.currency})`,
      details: `Registered bank account ${d.bankName} (${d.currency})`,
    });
    res.status(201).json(mapBank(created));
  })
);

router.put(
  '/bank-accounts/:id',
  requirePermission('BankAccounts', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne('SELECT id FROM bank_accounts WHERE id = ? AND deleted_at IS NULL', [id]);
    if (!existing) return res.status(404).json({ error: 'Bank account not found' });

    const parsed = bankSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bank data' });
    }
    const d = parsed.data;

    await execute(
      `UPDATE bank_accounts SET
        account_name = ?, account_number = ?, bank_name = ?, bank_address = ?,
        iban = ?, swift_bic = ?, currency = ?, status = ?, updated_at = NOW()
       WHERE id = ?`,
      [d.accountName, d.accountNumber, d.bankName, d.bankAddress, d.iban, d.swiftBic, d.currency, d.status, id]
    );

    const updated = await queryOne('SELECT * FROM bank_accounts WHERE id = ?', [id]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'UPDATE_BANK_ACCOUNT',
      module: 'BankAccounts',
      entityType: 'BankAccount',
      entityId: id,
      entityLabel: `${d.bankName} (${d.currency})`,
      details: `Updated bank account ${d.bankName} (${d.currency})`,
    });
    res.json(mapBank(updated));
  })
);

router.delete(
  '/bank-accounts/:id',
  requirePermission('BankAccounts', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const bankRow = await queryOne<{ bank_name: string; currency: string }>(
      'SELECT bank_name, currency FROM bank_accounts WHERE id = ?',
      [id]
    );
    await execute("UPDATE bank_accounts SET deleted_at = NOW(), status = 'Inactive' WHERE id = ?", [id]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'DELETE_BANK_ACCOUNT',
      module: 'BankAccounts',
      entityType: 'BankAccount',
      entityId: id,
      entityLabel: bankRow ? `${bankRow.bank_name} (${bankRow.currency})` : `#${id}`,
      details: `Soft-deleted bank account ${bankRow ? `${bankRow.bank_name} (${bankRow.currency})` : `#${id}`}`,
    });
    res.json({ ok: true });
  })
);

router.post(
  '/bank-accounts/bulk-delete',
  requirePermission('BankAccounts', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = bulkIdsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid selection' });
    }
    const uniqueIds = Array.from(new Set(parsed.data.ids));
    const deleted: Array<{ id: number; name: string }> = [];
    const skipped: Array<{ id: number; name: string; reason: string }> = [];

    for (const id of uniqueIds) {
      const bankRow = await queryOne<{ bank_name: string; currency: string }>(
        'SELECT bank_name, currency FROM bank_accounts WHERE id = ? AND deleted_at IS NULL',
        [id]
      );
      if (!bankRow) {
        skipped.push({ id, name: `#${id}`, reason: 'Not found or already deleted' });
        continue;
      }
      await execute("UPDATE bank_accounts SET deleted_at = NOW(), status = 'Inactive' WHERE id = ?", [id]);
      await logAudit({
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'DELETE_BANK_ACCOUNT',
        module: 'BankAccounts',
        entityType: 'BankAccount',
        entityId: id,
        entityLabel: `${bankRow.bank_name} (${bankRow.currency})`,
        details: `Bulk soft-deleted bank account ${bankRow.bank_name} (${bankRow.currency})`,
      });
      deleted.push({ id, name: `${bankRow.bank_name} (${bankRow.currency})` });
    }

    res.json({ ok: true, deletedCount: deleted.length, deleted, skipped });
  })
);

// ======================== LOOKUPS (UNITS, COUNTRIES, CURRENCIES) ========================
router.get(
  '/lookups',
  asyncHandler(async (_req, res) => {
    const unitsRaw = await query<any>(
      'SELECT id, code, name, description, is_active as isActive FROM units ORDER BY id ASC'
    );
    const countriesRaw = await query<any>(
      'SELECT id, iso2, iso3, name, is_active as isActive FROM countries ORDER BY name ASC'
    );
    const currenciesRaw = await query<any>(
      'SELECT id, code, name, symbol, decimal_places as decimalPlaces, is_active as isActive FROM currencies ORDER BY id ASC'
    );
    const categories = await query<any>('SELECT * FROM product_categories ORDER BY name ASC');

    res.json({
      units: unitsRaw.map((u) => ({ ...u, id: Number(u.id), isActive: Boolean(u.isActive) })),
      countries: countriesRaw.map((c) => ({ ...c, id: Number(c.id), isActive: Boolean(c.isActive) })),
      currencies: currenciesRaw.map((c) => ({
        ...c,
        id: Number(c.id),
        decimalPlaces: Number(c.decimalPlaces),
        isActive: Boolean(c.isActive),
      })),
      categories: categories.map((cat) => ({ ...cat, id: Number(cat.id) })),
    });
  })
);

router.post(
  '/lookups/units',
  requirePermission('Settings', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const { code, name, description, isActive } = req.body || {};
    const normCode = typeof code === 'string' ? code.toUpperCase().trim() : '';
    const normName = typeof name === 'string' ? name.trim() : '';
    if (!normCode || !normName) {
      return res.status(400).json({ error: 'Unit code and name are required' });
    }
    if (normCode.length > 20) {
      return res.status(400).json({ error: 'Unit code must be 20 characters or fewer' });
    }
    const dup = await queryOne('SELECT id FROM units WHERE UPPER(code) = ?', [normCode]);
    if (dup) {
      return res.status(409).json({ error: `Unit code "${normCode}" already exists.` });
    }
    const activeFlag = isActive === undefined ? 1 : isActive ? 1 : 0;
    const info = await execute(
      'INSERT INTO units (code, name, description, is_active) VALUES (?, ?, ?, ?)',
      [normCode, normName, description ? String(description).trim() : null, activeFlag]
    );
    const newId = Number(info.insertId);
    const created = await queryOne<any>(
      'SELECT id, code, name, description, is_active as isActive FROM units WHERE id = ?',
      [newId]
    );
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'CREATE_UNIT',
      module: 'Settings',
      entityType: 'Unit',
      entityId: newId,
      details: `Created unit ${normCode} (${normName})`,
    });
    res.status(201).json({ ...created, id: Number(created.id), isActive: Boolean(created.isActive) });
  })
);

router.put(
  '/lookups/units/:id',
  requirePermission('Settings', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne<{
      id: number;
      code: string;
      name: string;
      description: string | null;
      is_active: number;
    }>('SELECT id, code, name, description, is_active FROM units WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Unit not found' });
    }

    const { code, name, description, isActive } = req.body || {};
    const normCode = typeof code === 'string' ? code.toUpperCase().trim() : '';
    const normName = typeof name === 'string' ? name.trim() : '';
    if (!normCode || !normName) {
      return res.status(400).json({ error: 'Unit code and name are required' });
    }
    if (normCode.length > 20) {
      return res.status(400).json({ error: 'Unit code must be 20 characters or fewer' });
    }

    const dup = await queryOne('SELECT id FROM units WHERE UPPER(code) = ? AND id != ?', [normCode, id]);
    if (dup) {
      return res.status(409).json({ error: `Another unit with code "${normCode}" already exists.` });
    }

    const activeFlag = isActive === undefined ? existing.is_active : isActive ? 1 : 0;
    const normDesc =
      description !== undefined ? (description ? String(description).trim() : null) : existing.description;

    await withTransaction(async (conn) => {
      await connExecute(
        conn,
        'UPDATE units SET code = ?, name = ?, description = ?, is_active = ? WHERE id = ?',
        [normCode, normName, normDesc, activeFlag, id]
      );
      if (existing.code !== normCode) {
        await connExecute(conn, 'UPDATE products SET unit_code = ? WHERE UPPER(unit_code) = UPPER(?)', [
          normCode,
          existing.code,
        ]);
        await connExecute(
          conn,
          'UPDATE product_units SET unit_code = ? WHERE UPPER(unit_code) = UPPER(?)',
          [normCode, existing.code]
        );
      }
    });

    const updated = await queryOne<any>(
      'SELECT id, code, name, description, is_active as isActive FROM units WHERE id = ?',
      [id]
    );
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'UPDATE_UNIT',
      module: 'Settings',
      entityType: 'Unit',
      entityId: id,
      details: `Updated unit ${normCode} (${normName})`,
    });
    res.json({ ...updated, id: Number(updated.id), isActive: Boolean(updated.isActive) });
  })
);

router.delete(
  '/lookups/units/:id',
  requirePermission('Settings', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const existing = await queryOne<{ id: number; code: string; name: string }>(
      'SELECT id, code, name FROM units WHERE id = ?',
      [id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Unit not found' });
    }

    const usageRow = await queryOne<{ c: number }>(
      `SELECT COUNT(DISTINCT p.id) as c
       FROM products p
       LEFT JOIN product_units pu ON pu.product_id = p.id
       WHERE p.deleted_at IS NULL
         AND (UPPER(p.unit_code) = UPPER(?) OR UPPER(pu.unit_code) = UPPER(?))`,
      [existing.code, existing.code]
    );
    const usedInProducts = Number(usageRow?.c || 0);

    if (usedInProducts > 0) {
      return res.status(409).json({
        error: `Unit "${existing.code}" is used by ${usedInProducts} active product(s). Set it to Inactive instead, or remove it from those products first.`,
      });
    }

    await execute('DELETE FROM units WHERE id = ?', [id]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'DELETE_UNIT',
      module: 'Settings',
      entityType: 'Unit',
      entityId: id,
      details: `Deleted unit ${existing.code} (${existing.name})`,
    });
    res.json({ ok: true });
  })
);

router.post(
  '/lookups/currencies',
  requirePermission('Settings', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const { code, name, symbol, decimalPlaces } = req.body || {};
    if (!code || !name || !symbol) {
      return res.status(400).json({ error: 'Currency code, name, and symbol are required' });
    }
    const normCode = String(code).toUpperCase().trim();
    const normName = String(name).trim();
    const info = await execute(
      'INSERT INTO currencies (code, name, symbol, decimal_places, is_active) VALUES (?, ?, ?, ?, 1)',
      [normCode, normName, String(symbol).trim(), Number(decimalPlaces ?? 2)]
    );
    const currId = Number(info.insertId);
    const row = await queryOne<any>(
      'SELECT id, code, name, symbol, decimal_places as decimalPlaces, is_active as isActive FROM currencies WHERE id = ?',
      [currId]
    );
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'CREATE_CURRENCY',
      module: 'Settings',
      entityType: 'Currency',
      entityId: currId,
      entityLabel: normCode,
      details: `Added currency ${normCode} (${normName})`,
    });
    res.status(201).json({ ...row, id: Number(row.id), isActive: Boolean(row.isActive) });
  })
);

router.post(
  '/lookups/countries',
  requirePermission('Settings', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const { iso2, iso3, name } = req.body || {};
    if (!iso2 || !iso3 || !name) {
      return res.status(400).json({ error: 'ISO2, ISO3, and country name are required' });
    }
    const normName = String(name).trim();
    const normIso2 = String(iso2).toUpperCase().trim();
    const info = await execute('INSERT INTO countries (iso2, iso3, name, is_active) VALUES (?, ?, ?, 1)', [
      normIso2,
      String(iso3).toUpperCase().trim(),
      normName,
    ]);
    const countryId = Number(info.insertId);
    const row = await queryOne<any>(
      'SELECT id, iso2, iso3, name, is_active as isActive FROM countries WHERE id = ?',
      [countryId]
    );
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'CREATE_COUNTRY',
      module: 'Settings',
      entityType: 'Country',
      entityId: countryId,
      entityLabel: normName,
      details: `Added country ${normName} (${normIso2})`,
    });
    res.status(201).json({ ...row, id: Number(row.id), isActive: Boolean(row.isActive) });
  })
);

export default router;
