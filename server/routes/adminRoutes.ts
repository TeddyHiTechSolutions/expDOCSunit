import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { type AuthRequest, requireAuth, requirePermission } from '../auth.ts';
import {
  callProcedure,
  connExecute,
  execute,
  query,
  queryOne,
  withTransaction,
} from '../db.ts';
import { listAllDocuments } from '../services/documentService.ts';
import {
  buildReportData,
  generateReportExcel,
  generateReportPdf,
  type ReportKind,
} from '../services/reportService.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';
import { logAudit } from '../utils/audit.ts';
import type { DocType } from '../../src/types/domain';

const router = Router();
router.use(requireAuth);

// ======================== DASHBOARD ANALYTICS ========================
router.get(
  '/dashboard',
  requirePermission('Dashboard', 'View'),
  asyncHandler(async (req, res) => {
    const companyId = req.query.companyId ? Number(req.query.companyId) : undefined;
    const dateFrom = typeof req.query.dateFrom === 'string' && req.query.dateFrom ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === 'string' && req.query.dateTo ? req.query.dateTo : undefined;

    const kpiSets = await callProcedure<any>('sp_get_dashboard_kpis', [
      companyId ?? null,
      dateFrom ?? '',
      dateTo ?? '',
    ]);
    const kpiRow = (Array.isArray(kpiSets[0]) ? kpiSets[0][0] : (kpiSets as any)[0]) || {};

    const docs = await listAllDocuments({ companyId, dateFrom, dateTo });
    const recentDocuments = docs.slice(0, 8);

    const recentActivitiesRaw = await query<any>(
      'SELECT * FROM activity_logs ORDER BY id DESC LIMIT 10'
    );
    const recentActivities = recentActivitiesRaw.map((a) => ({
      id: Number(a.id),
      userId: a.user_id != null ? Number(a.user_id) : null,
      userName: a.user_name,
      userEmail: a.user_email ?? null,
      action: a.action,
      module: a.module,
      entityType: a.entity_type,
      entityId: a.entity_id,
      entityLabel: a.entity_label ?? null,
      description: a.description,
      details: a.description,
      ipAddress: a.ip_address ?? null,
      createdAt: a.created_at,
    }));

    const buyerMap = new Map<
      number,
      { buyerId: number; buyerName: string; country: string; count: number; totalValue: number }
    >();
    for (const d of docs) {
      const cur = buyerMap.get(d.buyerId) || {
        buyerId: d.buyerId,
        buyerName: d.buyerName,
        country: d.buyerCountry,
        count: 0,
        totalValue: 0,
      };
      cur.count += 1;
      cur.totalValue += d.grandTotal;
      buyerMap.set(d.buyerId, cur);
    }
    const topBuyers = Array.from(buyerMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const prodCountsRaw = await query<any>(
      `SELECT product_name as productName, hs_code as hsCode, SUM(cnt) as usageCount, SUM(qty) as totalQty
       FROM (
         SELECT i.product_name, i.hs_code, COUNT(*) as cnt, SUM(i.quantity) as qty
         FROM proforma_invoice_items i
         JOIN proforma_invoices d ON d.id = i.proforma_invoice_id AND d.deleted_at IS NULL
         GROUP BY i.product_name, i.hs_code
         UNION ALL
         SELECT i.product_name, i.hs_code, COUNT(*) as cnt, SUM(i.quantity) as qty
         FROM commercial_invoice_items i
         JOIN commercial_invoices d ON d.id = i.commercial_invoice_id AND d.deleted_at IS NULL
         GROUP BY i.product_name, i.hs_code
         UNION ALL
         SELECT i.product_name, i.hs_code, COUNT(*) as cnt, SUM(i.quantity) as qty
         FROM packing_list_items i
         JOIN packing_lists d ON d.id = i.packing_list_id AND d.deleted_at IS NULL
         GROUP BY i.product_name, i.hs_code
       ) AS prod_union
       GROUP BY product_name, hs_code
       ORDER BY usageCount DESC
       LIMIT 5`
    );

    const prodCounts = prodCountsRaw.map((p) => ({
      productName: p.productName,
      hsCode: p.hsCode,
      usageCount: Number(p.usageCount) || 0,
      totalQty: Number(p.totalQty) || 0,
    }));

    const calendarDocuments =
      dateFrom || dateTo
        ? (await listAllDocuments({ companyId })).filter((d) => {
            const issueInRange = (!dateFrom || d.issueDate >= dateFrom) && (!dateTo || d.issueDate <= dateTo);
            const expiryInRange =
              d.docType === 'PI' &&
              Boolean(d.expiryDate) &&
              (!dateFrom || (d.expiryDate as string) >= dateFrom) &&
              (!dateTo || (d.expiryDate as string) <= dateTo);
            return issueInRange || expiryInRange;
          })
        : docs;

    res.json({
      kpis: {
        totalDocs: Number(kpiRow.totalDocs) || 0,
        totalPI: Number(kpiRow.totalPI) || 0,
        totalCI: Number(kpiRow.totalCI) || 0,
        totalPL: Number(kpiRow.totalPL) || 0,
        pendingApproval: Number(kpiRow.pendingApproval) || 0,
        approvedDocs: Number(kpiRow.approvedDocs) || 0,
        docsThisMonth: Number(kpiRow.docsThisMonth) || 0,
        activeBuyers: Number(kpiRow.activeBuyers) || 0,
      },
      recentDocuments,
      calendarDocuments,
      recentActivities,
      topBuyers,
      topProducts: prodCounts,
    });
  })
);

// ======================== TEMPLATES ========================
function mapTemplate(r: any) {
  return {
    id: Number(r.id),
    name: r.name,
    docType: r.doc_type,
    orientation: r.orientation,
    logoPlacement: r.logo_placement,
    headerTitle: r.header_title,
    companyInfoDisplay:
      typeof r.company_info_display_json === 'string'
        ? JSON.parse(r.company_info_display_json)
        : r.company_info_display_json,
    tableStyle: r.table_style,
    fontFamily: r.font_family,
    fontSize: Number(r.font_size),
    primaryColor: r.primary_color,
    accentColor: r.accent_color,
    marginTop: Number(r.margin_top),
    marginRight: Number(r.margin_right),
    marginBottom: Number(r.margin_bottom),
    marginLeft: Number(r.margin_left),
    signaturePosition: r.signature_position,
    stampPosition: r.stamp_position,
    showPageNumbers: Boolean(r.show_page_numbers),
    repeatTableHeaders: Boolean(r.repeat_table_headers),
    defaultTerms: r.default_terms,
    defaultDeclaration: r.default_declaration,
    footerNotes: r.footer_notes,
    isDefault: Boolean(r.is_default),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

router.get(
  '/templates',
  requirePermission('Templates', 'View'),
  asyncHandler(async (_req, res) => {
    const rows = await query('SELECT * FROM document_templates ORDER BY doc_type ASC, is_default DESC, id ASC');
    res.json(rows.map(mapTemplate));
  })
);

router.post(
  '/templates',
  requirePermission('Templates', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const b = req.body;
    const id = await withTransaction(async (conn) => {
      if (b.isDefault) {
        await connExecute(conn, 'UPDATE document_templates SET is_default = 0 WHERE doc_type = ?', [b.docType]);
      }
      const info = await connExecute(
        conn,
        `INSERT INTO document_templates (
          name, doc_type, orientation, logo_placement, header_title, company_info_display_json,
          table_style, font_family, font_size, primary_color, accent_color,
          margin_top, margin_right, margin_bottom, margin_left,
          signature_position, stamp_position, show_page_numbers, repeat_table_headers,
          default_terms, default_declaration, footer_notes, is_default
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          b.name,
          b.docType,
          b.orientation || 'portrait',
          b.logoPlacement || 'left',
          b.headerTitle,
          JSON.stringify(b.companyInfoDisplay || {}),
          b.tableStyle || 'minimal',
          b.fontFamily || 'DM Sans',
          Number(b.fontSize || 10),
          b.primaryColor || '#0F172A',
          b.accentColor || '#1D4ED8',
          Number(b.marginTop || 40),
          Number(b.marginRight || 38),
          Number(b.marginBottom || 44),
          Number(b.marginLeft || 38),
          b.signaturePosition || 'right',
          b.stampPosition || 'left',
          b.showPageNumbers ? 1 : 0,
          b.repeatTableHeaders ? 1 : 0,
          b.defaultTerms || '',
          b.defaultDeclaration || '',
          b.footerNotes || '',
          b.isDefault ? 1 : 0,
        ]
      );
      return Number(info.insertId);
    });

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'CREATE_TEMPLATE',
      module: 'Templates',
      entityType: 'Template',
      entityId: id,
      entityLabel: b.name,
      details: `Created template ${b.name} (${b.docType})`,
    });
    const created = await queryOne('SELECT * FROM document_templates WHERE id = ?', [id]);
    res.status(201).json(mapTemplate(created));
  })
);

router.put(
  '/templates/:id',
  requirePermission('Templates', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    const b = req.body;
    await withTransaction(async (conn) => {
      if (b.isDefault) {
        await connExecute(conn, 'UPDATE document_templates SET is_default = 0 WHERE doc_type = ? AND id != ?', [
          b.docType,
          id,
        ]);
      }
      await connExecute(
        conn,
        `UPDATE document_templates SET
          name = ?, doc_type = ?, orientation = ?, logo_placement = ?, header_title = ?, company_info_display_json = ?,
          table_style = ?, font_family = ?, font_size = ?, primary_color = ?, accent_color = ?,
          margin_top = ?, margin_right = ?, margin_bottom = ?, margin_left = ?,
          signature_position = ?, stamp_position = ?, show_page_numbers = ?, repeat_table_headers = ?,
          default_terms = ?, default_declaration = ?, footer_notes = ?, is_default = ?, updated_at = NOW()
         WHERE id = ?`,
        [
          b.name,
          b.docType,
          b.orientation,
          b.logoPlacement,
          b.headerTitle,
          JSON.stringify(b.companyInfoDisplay || {}),
          b.tableStyle,
          b.fontFamily,
          Number(b.fontSize),
          b.primaryColor,
          b.accentColor,
          Number(b.marginTop),
          Number(b.marginRight),
          Number(b.marginBottom),
          Number(b.marginLeft),
          b.signaturePosition,
          b.stampPosition,
          b.showPageNumbers ? 1 : 0,
          b.repeatTableHeaders ? 1 : 0,
          b.defaultTerms || '',
          b.defaultDeclaration || '',
          b.footerNotes || '',
          b.isDefault ? 1 : 0,
          id,
        ]
      );
    });
    const updated = await queryOne('SELECT * FROM document_templates WHERE id = ?', [id]);
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'UPDATE_TEMPLATE',
      module: 'Templates',
      entityType: 'Template',
      entityId: id,
      entityLabel: b.name,
      details: `Updated template ${b.name} (${b.docType})`,
    });
    res.json(mapTemplate(updated));
  })
);

// ======================== REPORTS ========================
router.get(
  '/reports/:kind',
  requirePermission('Reports', 'View'),
  asyncHandler(async (req, res) => {
    const kind = req.params.kind as ReportKind;
    const data = await buildReportData(kind, {
      companyId: req.query.companyId ? Number(req.query.companyId) : undefined,
      dateFrom: typeof req.query.dateFrom === 'string' && req.query.dateFrom ? req.query.dateFrom : undefined,
      dateTo: typeof req.query.dateTo === 'string' && req.query.dateTo ? req.query.dateTo : undefined,
    });
    res.json(data);
  })
);

router.get(
  '/reports/:kind/export',
  requirePermission('Reports', 'Export'),
  asyncHandler(async (req: AuthRequest, res) => {
    const kind = req.params.kind as ReportKind;
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'pdf';
    const data = await buildReportData(kind, {
      companyId: req.query.companyId ? Number(req.query.companyId) : undefined,
      dateFrom: typeof req.query.dateFrom === 'string' && req.query.dateFrom ? req.query.dateFrom : undefined,
      dateTo: typeof req.query.dateTo === 'string' && req.query.dateTo ? req.query.dateTo : undefined,
    });

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'EXPORT_REPORT',
      module: 'Reports',
      entityType: 'Report',
      entityId: kind,
      entityLabel: `${kind}.${format}`,
      details: `Exported ${data.title} (${format.toUpperCase()})`,
    }).catch(() => {});

    if (format === 'xlsx') {
      const buf = generateReportExcel(data.title, data.columns, data.rows);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="exportdocs_${kind}.xlsx"`);
      return res.send(buf);
    }

    const pdfBuf = await generateReportPdf(data.title, data.columns, data.rows);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="exportdocs_${kind}.pdf"`);
    return res.send(pdfBuf);
  })
);

// ======================== SYSTEM SETTINGS & SEQUENCES ========================
router.get(
  '/settings',
  requirePermission('Settings', 'View'),
  asyncHandler(async (_req, res) => {
    const rows = await query<{ setting_key: string; value_json: string }>(
      'SELECT setting_key, value_json FROM system_settings'
    );
    const settings: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        settings[r.setting_key] = JSON.parse(r.value_json);
      } catch {
        settings[r.setting_key] = r.value_json;
      }
    }
    const seqRows = await query<any>(
      'SELECT id, doc_type as docType, prefix, format_mask as formatMask, current_seq as currentSeq, reset_yearly as resetYearly, last_year as lastYear FROM document_sequences'
    );
    const sequences = seqRows.map((s) => ({
      ...s,
      id: Number(s.id),
      currentSeq: Number(s.currentSeq),
      lastYear: Number(s.lastYear),
      resetYearly: Boolean(s.resetYearly),
    }));
    res.json({ settings, sequences });
  })
);

router.put(
  '/settings',
  requirePermission('Settings', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const { settings, sequences } = req.body as {
      settings?: Record<string, unknown>;
      sequences?: Array<{ docType: DocType; prefix: string; formatMask: string; currentSeq: number; resetYearly: boolean }>;
    };

    await withTransaction(async (conn) => {
      if (settings) {
        const sql =
          'INSERT INTO system_settings (setting_key, value_json, updated_at) VALUES (?, ?, NOW()) ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_at = NOW()';
        for (const [k, v] of Object.entries(settings)) {
          await connExecute(conn, sql, [k, JSON.stringify(v)]);
        }
      }
      if (sequences) {
        const seqSql =
          'UPDATE document_sequences SET prefix = ?, format_mask = ?, current_seq = ?, reset_yearly = ?, updated_at = NOW() WHERE doc_type = ?';
        for (const s of sequences) {
          await connExecute(conn, seqSql, [s.prefix, s.formatMask, s.currentSeq, s.resetYearly ? 1 : 0, s.docType]);
        }
      }
    });

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'UPDATE_SETTINGS',
      module: 'Settings',
      entityType: 'SystemSettings',
      entityId: 'GLOBAL',
      details: 'Updated system configuration or numbering sequences',
    });
    res.json({ ok: true });
  })
);

// ======================== USERS, ROLES & RBAC MATRIX ========================
router.get(
  '/rbac',
  requirePermission('Users', 'View'),
  asyncHandler(async (_req, res) => {
    const usersRaw = await query<any>(
      `SELECT u.id, u.email, u.full_name as fullName, u.status, u.last_login_at as lastLoginAt, u.created_at as createdAt,
              r.id as roleId, r.code as roleCode, r.name as roleName
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       WHERE u.deleted_at IS NULL
       ORDER BY u.id ASC`
    );
    const rolesRaw = await query<any>('SELECT id, code, name, description FROM roles ORDER BY id ASC');
    const permsRaw = await query<any>(
      'SELECT id, module, submodule, action, description FROM permissions ORDER BY module ASC, id ASC'
    );
    const rpRaw = await query<any>('SELECT role_id as roleId, permission_id as permissionId FROM role_permissions');

    res.json({
      users: usersRaw.map((u) => ({ ...u, id: Number(u.id), roleId: u.roleId != null ? Number(u.roleId) : null })),
      roles: rolesRaw.map((r) => ({ ...r, id: Number(r.id) })),
      permissions: permsRaw.map((p) => ({ ...p, id: Number(p.id) })),
      rolePermissions: rpRaw.map((rp) => ({ roleId: Number(rp.roleId), permissionId: Number(rp.permissionId) })),
    });
  })
);

router.post(
  '/users',
  requirePermission('Users', 'Add'),
  asyncHandler(async (req: AuthRequest, res) => {
    const { email, fullName, password, roleId, status } = req.body || {};
    if (!email || !fullName || !password || !roleId) {
      return res.status(400).json({ error: 'Email, full name, password, and role are required.' });
    }
    const dup = await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND deleted_at IS NULL', [email]);
    if (dup) return res.status(409).json({ error: 'A user with this email already exists.' });

    const pwHash = bcrypt.hashSync(String(password), 10);
    const uid = await withTransaction(async (conn) => {
      const info = await connExecute(
        conn,
        'INSERT INTO users (email, password_hash, full_name, status) VALUES (?, ?, ?, ?)',
        [email.trim(), pwHash, fullName.trim(), status || 'Active']
      );
      const id = Number(info.insertId);
      await connExecute(conn, 'INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [id, Number(roleId)]);
      return id;
    });

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'CREATE_USER',
      module: 'Users',
      entityType: 'User',
      entityId: uid,
      details: `Created user ${email}`,
    });
    res.status(201).json({ id: uid });
  })
);

const userUpdateSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(160),
  email: z.string().trim().email('Valid email address is required').max(191).optional(),
  roleId: z.coerce.number().int().positive('Valid role is required'),
  status: z.enum(['Active', 'Inactive']),
  password: z.string().optional(),
});

const bulkDeleteUsersSchema = z.object({
  ids: z.array(z.coerce.number().int().positive()).min(1, 'Select at least one user account'),
});

async function countOtherActiveSuperAdmins(excludeUserId: number): Promise<number> {
  const row = await queryOne<{ c: number }>(
    `SELECT COUNT(DISTINCT u.id) as c
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id
     WHERE u.deleted_at IS NULL
       AND u.status = 'Active'
       AND r.code = 'SUPER_ADMIN'
       AND u.id <> ?`,
    [excludeUserId]
  );
  return Number(row?.c || 0);
}

router.put(
  '/users/:id',
  requirePermission('Users', 'Edit'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const parsed = userUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user details.' });
    }
    const { fullName, email, roleId, status, password } = parsed.data;

    if (password && password.trim().length > 0 && password.trim().length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existing = await queryOne<{
      id: number;
      email: string;
      full_name: string;
      status: string;
      roleCode: string | null;
    }>(
      `SELECT u.id, u.email, u.full_name, u.status, r.code as roleCode
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       WHERE u.id = ? AND u.deleted_at IS NULL`,
      [id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    const targetRole = await queryOne<{ id: number; code: string; name: string }>(
      'SELECT id, code, name FROM roles WHERE id = ?',
      [roleId]
    );
    if (!targetRole) {
      return res.status(400).json({ error: 'Selected role does not exist.' });
    }

    if (req.user?.id === id && status === 'Inactive') {
      return res.status(400).json({ error: 'You cannot deactivate your own currently signed-in account.' });
    }

    const wasActiveSuperAdmin = existing.status === 'Active' && existing.roleCode === 'SUPER_ADMIN';
    const remainsActiveSuperAdmin = status === 'Active' && targetRole.code === 'SUPER_ADMIN';
    if (wasActiveSuperAdmin && !remainsActiveSuperAdmin) {
      const others = await countOtherActiveSuperAdmins(id);
      if (others === 0) {
        return res.status(400).json({ error: 'Cannot deactivate or demote the last active Super Admin account.' });
      }
    }

    const nextEmail = email ? email.trim() : existing.email;
    if (nextEmail.toLowerCase() !== existing.email.toLowerCase()) {
      const dup = await queryOne(
        'SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ? AND deleted_at IS NULL',
        [nextEmail, id]
      );
      if (dup) {
        return res.status(409).json({ error: 'Another active user already uses this email address.' });
      }
    }

    await withTransaction(async (conn) => {
      if (password && password.trim().length >= 6) {
        const pwHash = bcrypt.hashSync(password.trim(), 10);
        await connExecute(
          conn,
          'UPDATE users SET full_name = ?, email = ?, status = ?, password_hash = ?, updated_at = NOW() WHERE id = ?',
          [fullName, nextEmail, status, pwHash, id]
        );
      } else {
        await connExecute(
          conn,
          'UPDATE users SET full_name = ?, email = ?, status = ?, updated_at = NOW() WHERE id = ?',
          [fullName, nextEmail, status, id]
        );
      }

      await connExecute(conn, 'DELETE FROM user_roles WHERE user_id = ?', [id]);
      await connExecute(conn, 'INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [id, roleId]);

      if (status === 'Inactive') {
        await connExecute(
          conn,
          'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
          [id]
        );
      }
    });

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'UPDATE_USER',
      module: 'Users',
      entityType: 'User',
      entityId: id,
      entityLabel: `${fullName} (${nextEmail})`,
      details: `Updated user ${nextEmail}: role=${targetRole.name}, status=${status}${
        password && password.trim().length >= 6 ? ', password reset' : ''
      }`,
    });
    res.json({ ok: true });
  })
);

router.delete(
  '/users/:id',
  requirePermission('Users', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    if (req.user?.id === id) {
      return res.status(400).json({ error: 'You cannot delete your own currently signed-in account.' });
    }

    const existing = await queryOne<{
      id: number;
      email: string;
      full_name: string;
      status: string;
      roleCode: string | null;
    }>(
      `SELECT u.id, u.email, u.full_name, u.status, r.code as roleCode
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       WHERE u.id = ? AND u.deleted_at IS NULL`,
      [id]
    );
    if (!existing) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    if (existing.status === 'Active' && existing.roleCode === 'SUPER_ADMIN') {
      const others = await countOtherActiveSuperAdmins(id);
      if (others === 0) {
        return res.status(400).json({ error: 'Cannot delete the last active Super Admin account.' });
      }
    }

    const archivedEmail = `${existing.email.slice(0, 140)}#deleted#${id}#${Date.now()}`;
    await withTransaction(async (conn) => {
      await connExecute(
        conn,
        "UPDATE users SET deleted_at = NOW(), status = 'Inactive', email = ?, updated_at = NOW() WHERE id = ?",
        [archivedEmail, id]
      );
      await connExecute(
        conn,
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
        [id]
      );
    });

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      userEmail: req.user?.email,
      action: 'DELETE_USER',
      module: 'Users',
      entityType: 'User',
      entityId: id,
      entityLabel: `${existing.full_name} (${existing.email})`,
      details: `Deleted user account ${existing.full_name} (${existing.email})`,
    });

    res.json({ ok: true });
  })
);

router.post(
  '/users/bulk-delete',
  requirePermission('Users', 'Delete'),
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = bulkDeleteUsersSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user selection.' });
    }

    const uniqueIds = Array.from(new Set(parsed.data.ids));
    const deleted: Array<{ id: number; name: string }> = [];
    const skipped: Array<{ id: number; name: string; reason: string }> = [];

    for (const id of uniqueIds) {
      const existing = await queryOne<{
        id: number;
        email: string;
        full_name: string;
        status: string;
        roleCode: string | null;
      }>(
        `SELECT u.id, u.email, u.full_name, u.status, r.code as roleCode
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         WHERE u.id = ? AND u.deleted_at IS NULL`,
        [id]
      );

      if (!existing) {
        skipped.push({ id, name: `#${id}`, reason: 'Not found or already deleted' });
        continue;
      }

      if (req.user?.id === id) {
        skipped.push({ id, name: existing.full_name, reason: 'Cannot delete your own active account' });
        continue;
      }

      if (existing.status === 'Active' && existing.roleCode === 'SUPER_ADMIN') {
        const others = await countOtherActiveSuperAdmins(id);
        if (others === 0) {
          skipped.push({ id, name: existing.full_name, reason: 'Last active Super Admin account' });
          continue;
        }
      }

      const archivedEmail = `${existing.email.slice(0, 140)}#deleted#${id}#${Date.now()}`;
      await withTransaction(async (conn) => {
        await connExecute(
          conn,
          "UPDATE users SET deleted_at = NOW(), status = 'Inactive', email = ?, updated_at = NOW() WHERE id = ?",
          [archivedEmail, id]
        );
        await connExecute(
          conn,
          'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
          [id]
        );
      });

      await logAudit({
        userId: req.user?.id,
        userName: req.user?.fullName,
        userEmail: req.user?.email,
        action: 'DELETE_USER',
        module: 'Users',
        entityType: 'User',
        entityId: id,
        entityLabel: `${existing.full_name} (${existing.email})`,
        details: `Bulk deleted user account ${existing.full_name} (${existing.email})`,
      });
      deleted.push({ id, name: existing.full_name });
    }

    res.json({ ok: true, deletedCount: deleted.length, deleted, skipped });
  })
);

router.put(
  '/roles/:id/permissions',
  requirePermission('Settings', 'Manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const roleId = Number(req.params.id);
    const { permissionIds } = req.body as { permissionIds: number[] };
    if (!Array.isArray(permissionIds)) return res.status(400).json({ error: 'permissionIds must be an array' });

    await withTransaction(async (conn) => {
      await connExecute(conn, 'DELETE FROM role_permissions WHERE role_id = ?', [roleId]);
      for (const pid of permissionIds) {
        await connExecute(
          conn,
          'INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
          [roleId, Number(pid)]
        );
      }
    });

    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'UPDATE_ROLE_PERMISSIONS',
      module: 'Settings',
      entityType: 'Role',
      entityId: roleId,
      details: `Updated ${permissionIds.length} permissions for role #${roleId}`,
    });
    res.json({ ok: true });
  })
);

// ======================== ACTIVITY LOGS, AUDIT LOGS & BACKUP ========================
router.get(
  '/activity-logs',
  requirePermission('AuditLogs', 'View'),
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const moduleFilter = typeof req.query.module === 'string' ? req.query.module.trim() : '';
    const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const entityTypeFilter = typeof req.query.entityType === 'string' ? req.query.entityType.trim() : '';
    const userIdFilter = req.query.userId ? Number(req.query.userId) : undefined;
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';

    const rawLimit = req.query.limit ? Number(req.query.limit) : 50;
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;
    const rawOffset = req.query.offset ? Number(req.query.offset) : 0;
    const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;

    const conditions: string[] = [];
    const params: any[] = [];

    if (moduleFilter && moduleFilter !== 'ALL') {
      conditions.push('module = ?');
      params.push(moduleFilter);
    }
    if (actionFilter && actionFilter !== 'ALL') {
      conditions.push('action = ?');
      params.push(actionFilter);
    }
    if (entityTypeFilter && entityTypeFilter !== 'ALL') {
      conditions.push('entity_type = ?');
      params.push(entityTypeFilter);
    }
    if (userIdFilter && Number.isInteger(userIdFilter) && userIdFilter > 0) {
      conditions.push('user_id = ?');
      params.push(userIdFilter);
    }
    if (dateFrom) {
      conditions.push('DATE(created_at) >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('DATE(created_at) <= ?');
      params.push(dateTo);
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push(
        '(COALESCE(user_name, \'\') LIKE ? OR COALESCE(user_email, \'\') LIKE ? OR action LIKE ? OR module LIKE ? OR entity_type LIKE ? OR entity_id LIKE ? OR COALESCE(entity_label, \'\') LIKE ? OR description LIKE ?)'
      );
      params.push(like, like, like, like, like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRow = await queryOne<{ total: number }>(
      `SELECT COUNT(*) AS total FROM activity_logs ${whereClause}`,
      params
    );
    const total = Number(countRow?.total || 0);

    const rows = await query<any>(
      `SELECT * FROM activity_logs ${whereClause} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const [moduleRows, entityTypeRows] = await Promise.all([
      query<{ module: string }>('SELECT DISTINCT module FROM activity_logs ORDER BY module ASC'),
      query<{ entity_type: string }>('SELECT DISTINCT entity_type FROM activity_logs ORDER BY entity_type ASC'),
    ]);

    const items = rows.map((r) => {
      let metadata: Record<string, unknown> | null = null;
      if (r.metadata_json) {
        try {
          metadata = typeof r.metadata_json === 'string' ? JSON.parse(r.metadata_json) : r.metadata_json;
        } catch {
          metadata = null;
        }
      }
      return {
        id: Number(r.id),
        userId: r.user_id != null ? Number(r.user_id) : null,
        userName: r.user_name,
        userEmail: r.user_email ?? null,
        action: r.action,
        module: r.module,
        entityType: r.entity_type,
        entityId: r.entity_id,
        entityLabel: r.entity_label ?? null,
        description: r.description,
        metadata,
        ipAddress: r.ip_address ?? null,
        userAgent: r.user_agent ?? null,
        createdAt: r.created_at,
      };
    });

    res.json({
      items,
      total,
      limit,
      offset,
      modules: moduleRows.map((m) => m.module),
      entityTypes: entityTypeRows.map((e) => e.entity_type),
    });
  })
);

router.get(
  '/audit-logs',
  requirePermission('AuditLogs', 'View'),
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const rows = await query<any>('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200');
    const mapped = rows
      .map((r) => ({
        id: Number(r.id),
        userId: r.user_id != null ? Number(r.user_id) : null,
        userName: r.user_name,
        action: r.action,
        module: r.module,
        entityType: r.entity_type,
        entityId: r.entity_id,
        details: r.details,
        createdAt: r.created_at,
      }))
      .filter((r) =>
        !search
          ? true
          : (r.userName || '').toLowerCase().includes(search) ||
            r.action.toLowerCase().includes(search) ||
            r.module.toLowerCase().includes(search) ||
            r.details.toLowerCase().includes(search)
      );
    res.json(mapped);
  })
);

router.get(
  '/backup/export',
  requirePermission('Settings', 'Manage'),
  asyncHandler(async (req: AuthRequest, res) => {
    const [
      companies,
      companyPhones,
      buyers,
      buyerPhones,
      products,
      productUnits,
      bankAccounts,
      proformaInvoices,
      commercialInvoices,
      packingLists,
      documentTemplates,
      systemSettings,
    ] = await Promise.all([
      query('SELECT * FROM companies'),
      query('SELECT * FROM company_phones'),
      query('SELECT * FROM buyers'),
      query('SELECT * FROM buyer_phones'),
      query('SELECT * FROM products'),
      query('SELECT * FROM product_units'),
      query('SELECT * FROM bank_accounts'),
      query('SELECT * FROM proforma_invoices'),
      query('SELECT * FROM commercial_invoices'),
      query('SELECT * FROM packing_lists'),
      query('SELECT * FROM document_templates'),
      query('SELECT * FROM system_settings'),
    ]);

    const snapshot = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.user?.email,
      companies,
      companyPhones,
      buyers,
      buyerPhones,
      products,
      productUnits,
      bankAccounts,
      proformaInvoices,
      commercialInvoices,
      packingLists,
      documentTemplates,
      systemSettings,
    };
    await logAudit({
      userId: req.user?.id,
      userName: req.user?.fullName,
      action: 'EXPORT_BACKUP',
      module: 'Settings',
      entityType: 'Database',
      entityId: 'BACKUP',
      details: 'Exported full relational JSON backup snapshot',
    });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="exportdocs_backup_${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(snapshot, null, 2));
  })
);

export default router;
