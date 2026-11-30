import { type NextFunction, type Request, type Response, Router } from 'express';
import multer from 'multer';
import { type AuthRequest, hasPermission, requireAuth, requirePermission } from '../auth.ts';
import { connExecute, execute, query, queryOne, withTransaction } from '../db.ts';
import { fetchDocumentByTypeAndId } from '../services/documentService.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';
import { logAudit, logAuditConn } from '../utils/audit.ts';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  buildImageEtag,
  MAX_IMAGE_SIZE_BYTES,
  normalizeMimeType,
  sanitizeImageFileName,
  validateImageBuffer,
} from '../utils/imageUtils.ts';
import type { DocType } from '../../src/types/domain';

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const normalized = normalizeMimeType(file.mimetype);
    if (!ALLOWED_IMAGE_MIME_TYPES.has(normalized)) {
      return cb(new Error('Only PNG, JPG/JPEG, WebP, and GIF image files up to 5 MB are allowed.'));
    }
    cb(null, true);
  },
});

function handleSingleImageUpload(req: Request, res: Response, next: NextFunction) {
  memoryUpload.single('file')(req, res, (err: any) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Image exceeds the maximum allowed size of 5 MB.' });
      }
      return res.status(400).json({ error: err?.message || 'Invalid image upload.' });
    }
    next();
  });
}

function sendBinaryImage(
  req: Request,
  res: Response,
  payload: {
    blob: Buffer | Uint8Array | string | null | undefined;
    mimeType: string | null | undefined;
    fileName?: string | null;
    updatedAt?: string | null;
  }
) {
  if (!payload.blob) {
    return res.status(404).json({ error: 'Image not found' });
  }
  const buf = Buffer.isBuffer(payload.blob) ? payload.blob : Buffer.from(payload.blob);
  if (buf.length === 0) {
    return res.status(404).json({ error: 'Image not found' });
  }

  const mime = normalizeMimeType(payload.mimeType) || 'application/octet-stream';
  const etag = buildImageEtag(buf, payload.updatedAt || buf.length);

  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
  res.setHeader('ETag', etag);
  if (payload.fileName) {
    const safeName = payload.fileName.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
  }

  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }

  return res.send(buf);
}

// ======================== PUBLIC BINARY STREAMING ROUTES ========================
export const publicImageRouter = Router();

publicImageRouter.get(
  '/images/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid image ID' });
    }
    const row = await queryOne<{
      image_blob: Buffer | null;
      mime_type: string;
      file_name: string;
      updated_at: string;
    }>('SELECT image_blob, mime_type, file_name, updated_at FROM app_images WHERE id = ?', [id]);
    if (!row || !row.image_blob) {
      return res.status(404).json({ error: 'Image not found' });
    }
    return sendBinaryImage(req, res, {
      blob: row.image_blob,
      mimeType: row.mime_type,
      fileName: row.file_name,
      updatedAt: row.updated_at,
    });
  })
);

publicImageRouter.get(
  '/companies/:id/logo',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid company ID' });
    }
    const row = await queryOne<{
      logo_blob: Buffer | null;
      logo_mime_type: string | null;
      logo_file_name: string | null;
      updated_at: string;
    }>(
      'SELECT logo_blob, logo_mime_type, logo_file_name, updated_at FROM companies WHERE id = ?',
      [id]
    );
    if (!row || !row.logo_blob) {
      return res.status(404).json({ error: 'Company logo not found' });
    }
    return sendBinaryImage(req, res, {
      blob: row.logo_blob,
      mimeType: row.logo_mime_type,
      fileName: row.logo_file_name || `company_${id}_logo`,
      updatedAt: row.updated_at,
    });
  })
);

publicImageRouter.get(
  '/products/:id/image',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid product ID' });
    }
    const row = await queryOne<{
      image_blob: Buffer | null;
      image_mime_type: string | null;
      image_file_name: string | null;
      updated_at: string;
    }>(
      'SELECT image_blob, image_mime_type, image_file_name, updated_at FROM products WHERE id = ?',
      [id]
    );
    if (!row || !row.image_blob) {
      return res.status(404).json({ error: 'Product image not found' });
    }
    return sendBinaryImage(req, res, {
      blob: row.image_blob,
      mimeType: row.image_mime_type,
      fileName: row.image_file_name || `product_${id}_image`,
      updatedAt: row.updated_at,
    });
  })
);

publicImageRouter.get(
  '/documents/attachments/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid attachment ID' });
    }
    const row = await queryOne<{
      file_blob: Buffer | null;
      mime_type: string;
      file_name: string;
      updated_at: string;
    }>('SELECT file_blob, mime_type, file_name, updated_at FROM document_attachments WHERE id = ?', [id]);
    if (!row || !row.file_blob) {
      return res.status(404).json({ error: 'Document image not found' });
    }
    return sendBinaryImage(req, res, {
      blob: row.file_blob,
      mimeType: row.mime_type,
      fileName: row.file_name,
      updatedAt: row.updated_at,
    });
  })
);

// ======================== AUTHENTICATED IMAGE UPLOAD / UPDATE / DELETE ROUTES ========================
export const protectedImageRouter = Router();
protectedImageRouter.use(requireAuth);

// Generic staging upload into app_images BLOB table
protectedImageRouter.post(
  '/uploads',
  handleSingleImageUpload,
  asyncHandler(async (req: AuthRequest, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }
    const validated = validateImageBuffer(req.file.buffer, req.file.mimetype);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }

    const entityType =
      typeof req.query.entityType === 'string' && req.query.entityType.trim()
        ? req.query.entityType.trim().slice(0, 40)
        : typeof req.body?.entityType === 'string' && req.body.entityType.trim()
        ? req.body.entityType.trim().slice(0, 40)
        : 'general';

    const entityIdRaw = req.query.entityId ?? req.body?.entityId;
    const entityId = entityIdRaw && Number.isInteger(Number(entityIdRaw)) ? Number(entityIdRaw) : null;
    const fileName = sanitizeImageFileName(req.file.originalname, validated.mimeType);

    const info = await execute(
      `INSERT INTO app_images (entity_type, entity_id, file_name, mime_type, size_bytes, image_blob, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [entityType, entityId, fileName, validated.mimeType, validated.sizeBytes, req.file.buffer, req.user?.id ?? null]
    );

    const id = Number(info.insertId);
    const url = `/api/images/${id}`;
    return res.status(201).json({
      id,
      url,
      fileName,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
    });
  })
);

// Update an existing standalone image in app_images
protectedImageRouter.put(
  '/images/:id',
  handleSingleImageUpload,
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid image ID' });
    }
    const existing = await queryOne<{ id: number }>('SELECT id FROM app_images WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Image not found' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }
    const validated = validateImageBuffer(req.file.buffer, req.file.mimetype);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }
    const fileName = sanitizeImageFileName(req.file.originalname, validated.mimeType);

    await execute(
      `UPDATE app_images
       SET file_name = ?, mime_type = ?, size_bytes = ?, image_blob = ?, updated_at = NOW()
       WHERE id = ?`,
      [fileName, validated.mimeType, validated.sizeBytes, req.file.buffer, id]
    );

    return res.json({
      id,
      url: `/api/images/${id}?v=${Date.now()}`,
      fileName,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
    });
  })
);

protectedImageRouter.delete(
  '/images/:id',
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid image ID' });
    }
    const info = await execute('DELETE FROM app_images WHERE id = ?', [id]);
    if (info.affectedRows === 0) {
      return res.status(404).json({ error: 'Image not found' });
    }
    return res.json({ ok: true, id });
  })
);

// Direct Company Logo upload / update / delete
protectedImageRouter.put(
  '/companies/:id/logo',
  requirePermission('Companies', 'Edit'),
  handleSingleImageUpload,
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid company ID' });
    }
    const existing = await queryOne<{ id: number; name: string }>(
      'SELECT id, name FROM companies WHERE id = ? AND deleted_at IS NULL',
      [id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Company not found' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }
    const validated = validateImageBuffer(req.file.buffer, req.file.mimetype);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }
    const fileName = sanitizeImageFileName(req.file.originalname, validated.mimeType);
    const logoUrl = `/api/companies/${id}/logo?v=${Date.now()}`;

    await withTransaction(async (conn) => {
      await connExecute(
        conn,
        `UPDATE companies
         SET logo_url = ?, logo_blob = ?, logo_mime_type = ?, logo_file_name = ?, logo_size_bytes = ?, updated_at = NOW()
         WHERE id = ?`,
        [logoUrl, req.file!.buffer, validated.mimeType, fileName, validated.sizeBytes, id]
      );
      await connExecute(conn, "DELETE FROM company_logos WHERE company_id = ? AND asset_type = 'logo'", [id]);
      await connExecute(
        conn,
        `INSERT INTO company_logos (company_id, asset_type, file_name, file_path, mime_type, size_bytes, image_blob)
         VALUES (?, 'logo', ?, NULL, ?, ?, ?)`,
        [id, fileName, validated.mimeType, validated.sizeBytes, req.file!.buffer]
      );
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        action: 'UPDATE_COMPANY_LOGO',
        module: 'Companies',
        entityType: 'Company',
        entityId: id,
        details: `Updated company logo for ${existing.name} (${validated.mimeType}, ${validated.sizeBytes} bytes)`,
      });
    });

    return res.json({
      companyId: id,
      logoUrl,
      fileName,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
    });
  })
);

protectedImageRouter.delete(
  '/companies/:id/logo',
  requirePermission('Companies', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid company ID' });
    }
    const existing = await queryOne<{ id: number; name: string }>(
      'SELECT id, name FROM companies WHERE id = ? AND deleted_at IS NULL',
      [id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Company not found' });
    }

    await withTransaction(async (conn) => {
      await connExecute(
        conn,
        `UPDATE companies
         SET logo_url = NULL, logo_blob = NULL, logo_mime_type = NULL, logo_file_name = NULL, logo_size_bytes = NULL, updated_at = NOW()
         WHERE id = ?`,
        [id]
      );
      await connExecute(conn, "DELETE FROM company_logos WHERE company_id = ? AND asset_type = 'logo'", [id]);
      await logAuditConn(conn, {
        userId: req.user?.id,
        userName: req.user?.fullName,
        action: 'DELETE_COMPANY_LOGO',
        module: 'Companies',
        entityType: 'Company',
        entityId: id,
        details: `Removed company logo for ${existing.name}`,
      });
    });

    return res.json({ ok: true, companyId: id, logoUrl: null });
  })
);

// Direct Product Image upload / update / delete
protectedImageRouter.put(
  '/products/:id/image',
  requirePermission('Products', 'Edit'),
  handleSingleImageUpload,
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid product ID' });
    }
    const existing = await queryOne<{ id: number; name: string }>(
      'SELECT id, name FROM products WHERE id = ? AND deleted_at IS NULL',
      [id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Product not found' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }
    const validated = validateImageBuffer(req.file.buffer, req.file.mimetype);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }
    const fileName = sanitizeImageFileName(req.file.originalname, validated.mimeType);
    const imageUrl = `/api/products/${id}/image?v=${Date.now()}`;

    await execute(
      `UPDATE products
       SET image_url = ?, image_blob = ?, image_mime_type = ?, image_file_name = ?, image_size_bytes = ?, updated_at = NOW()
       WHERE id = ?`,
      [imageUrl, req.file.buffer, validated.mimeType, fileName, validated.sizeBytes, id]
    );

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'UPDATE_PRODUCT_IMAGE',
      module: 'Products',
      entityType: 'Product',
      entityId: id,
      details: `Updated product image for ${existing.name} (${validated.mimeType}, ${validated.sizeBytes} bytes)`,
    });

    return res.json({
      productId: id,
      imageUrl,
      fileName,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
    });
  })
);

protectedImageRouter.delete(
  '/products/:id/image',
  requirePermission('Products', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid product ID' });
    }
    const existing = await queryOne<{ id: number; name: string }>(
      'SELECT id, name FROM products WHERE id = ? AND deleted_at IS NULL',
      [id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'Product not found' });
    }

    await execute(
      `UPDATE products
       SET image_url = NULL, image_blob = NULL, image_mime_type = NULL, image_file_name = NULL, image_size_bytes = NULL, updated_at = NOW()
       WHERE id = ?`,
      [id]
    );

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'DELETE_PRODUCT_IMAGE',
      module: 'Products',
      entityType: 'Product',
      entityId: id,
      details: `Removed product image for ${existing.name}`,
    });

    return res.json({ ok: true, productId: id, imageUrl: null });
  })
);

// ======================== DOCUMENT IMAGES / ATTACHMENTS (BLOB) ========================
protectedImageRouter.get(
  '/documents/:docType/:id/attachments',
  requirePermission('Documents', 'View'),
  asyncHandler(async (req, res) => {
    const docType = req.params.docType as DocType;
    const documentId = Number(req.params.id);
    if (!['PI', 'CI', 'PL'].includes(docType) || !Number.isInteger(documentId) || documentId <= 0) {
      return res.status(400).json({ error: 'Invalid document reference' });
    }
    const rows = await query<{
      id: number;
      doc_type: DocType;
      document_id: number;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      uploaded_by: number;
      uploaded_by_name: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT da.id, da.doc_type, da.document_id, da.file_name, da.mime_type, da.size_bytes,
              da.uploaded_by, u.full_name as uploaded_by_name, da.created_at, da.updated_at
       FROM document_attachments da
       LEFT JOIN users u ON u.id = da.uploaded_by
       WHERE da.doc_type = ? AND da.document_id = ?
       ORDER BY da.id DESC`,
      [docType, documentId]
    );

    return res.json(
      rows.map((r) => ({
        id: Number(r.id),
        docType: r.doc_type,
        documentId: Number(r.document_id),
        fileName: r.file_name,
        mimeType: r.mime_type,
        sizeBytes: Number(r.size_bytes),
        url: `/api/documents/attachments/${r.id}?v=${encodeURIComponent(r.updated_at || r.created_at || '1')}`,
        uploadedBy: Number(r.uploaded_by),
        uploadedByName: r.uploaded_by_name || 'User',
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }))
    );
  })
);

protectedImageRouter.post(
  '/documents/:docType/:id/attachments',
  handleSingleImageUpload,
  asyncHandler(async (req: AuthRequest, res) => {
    if (!hasPermission(req.user, 'Documents', 'Edit') && !hasPermission(req.user, 'Documents', 'Add')) {
      return res.status(403).json({ error: 'Permission denied' });
    }
    const docType = req.params.docType as DocType;
    const documentId = Number(req.params.id);
    if (!['PI', 'CI', 'PL'].includes(docType) || !Number.isInteger(documentId) || documentId <= 0) {
      return res.status(400).json({ error: 'Invalid document reference' });
    }
    const doc = await fetchDocumentByTypeAndId(docType, documentId);
    if (!doc) {
      return res.status(404).json({ error: 'Document not found' });
    }
    if (doc.status === 'Issued' || doc.status === 'Cancelled') {
      return res.status(409).json({ error: `Cannot modify images on ${doc.status} document.` });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }
    const validated = validateImageBuffer(req.file.buffer, req.file.mimetype);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }
    const fileName = sanitizeImageFileName(req.file.originalname, validated.mimeType);

    const info = await execute(
      `INSERT INTO document_attachments (doc_type, document_id, file_name, file_path, mime_type, size_bytes, file_blob, uploaded_by)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`,
      [docType, documentId, fileName, validated.mimeType, validated.sizeBytes, req.file.buffer, req.user!.id]
    );
    const id = Number(info.insertId);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'UPLOAD_DOCUMENT_IMAGE',
      module: 'Documents',
      entityType: docType,
      entityId: documentId,
      details: `Uploaded supporting image "${fileName}" to ${doc.documentNumber}`,
    });

    return res.status(201).json({
      id,
      docType,
      documentId,
      fileName,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      url: `/api/documents/attachments/${id}?v=${Date.now()}`,
      uploadedBy: req.user!.id,
      uploadedByName: req.user!.fullName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  })
);

protectedImageRouter.put(
  '/documents/attachments/:attachmentId',
  requirePermission('Documents', 'Edit'),
  handleSingleImageUpload,
  asyncHandler(async (req: AuthRequest, res) => {
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isInteger(attachmentId) || attachmentId <= 0) {
      return res.status(400).json({ error: 'Invalid attachment ID' });
    }
    const existing = await queryOne<{
      id: number;
      doc_type: DocType;
      document_id: number;
      file_name: string;
    }>('SELECT id, doc_type, document_id, file_name FROM document_attachments WHERE id = ?', [attachmentId]);
    if (!existing) {
      return res.status(404).json({ error: 'Document image not found' });
    }
    const doc = await fetchDocumentByTypeAndId(existing.doc_type, existing.document_id);
    if (doc && (doc.status === 'Issued' || doc.status === 'Cancelled')) {
      return res.status(409).json({ error: `Cannot modify images on ${doc.status} document.` });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided.' });
    }
    const validated = validateImageBuffer(req.file.buffer, req.file.mimetype);
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }
    const fileName = sanitizeImageFileName(req.file.originalname, validated.mimeType);

    await execute(
      `UPDATE document_attachments
       SET file_name = ?, mime_type = ?, size_bytes = ?, file_blob = ?, updated_at = NOW()
       WHERE id = ?`,
      [fileName, validated.mimeType, validated.sizeBytes, req.file.buffer, attachmentId]
    );

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'UPDATE_DOCUMENT_IMAGE',
      module: 'Documents',
      entityType: existing.doc_type,
      entityId: existing.document_id,
      details: `Updated supporting image #${attachmentId} ("${fileName}")`,
    });

    return res.json({
      id: attachmentId,
      docType: existing.doc_type,
      documentId: Number(existing.document_id),
      fileName,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      url: `/api/documents/attachments/${attachmentId}?v=${Date.now()}`,
    });
  })
);

protectedImageRouter.delete(
  '/documents/attachments/:attachmentId',
  asyncHandler(async (req: AuthRequest, res) => {
    if (!hasPermission(req.user, 'Documents', 'Edit') && !hasPermission(req.user, 'Documents', 'Delete')) {
      return res.status(403).json({ error: 'Permission denied' });
    }
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isInteger(attachmentId) || attachmentId <= 0) {
      return res.status(400).json({ error: 'Invalid attachment ID' });
    }
    const existing = await queryOne<{
      id: number;
      doc_type: DocType;
      document_id: number;
      file_name: string;
    }>('SELECT id, doc_type, document_id, file_name FROM document_attachments WHERE id = ?', [attachmentId]);
    if (!existing) {
      return res.status(404).json({ error: 'Document image not found' });
    }
    const doc = await fetchDocumentByTypeAndId(existing.doc_type, existing.document_id);
    if (doc && (doc.status === 'Issued' || doc.status === 'Cancelled')) {
      return res.status(409).json({ error: `Cannot delete images from ${doc.status} document.` });
    }

    await execute('DELETE FROM document_attachments WHERE id = ?', [attachmentId]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'DELETE_DOCUMENT_IMAGE',
      module: 'Documents',
      entityType: existing.doc_type,
      entityId: existing.document_id,
      details: `Deleted supporting image "${existing.file_name}"`,
    });

    return res.json({ ok: true, id: attachmentId });
  })
);
