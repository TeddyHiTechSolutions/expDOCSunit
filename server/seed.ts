import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { connExecute, connQueryOne, execute, query, queryOne, withTransaction } from './db.ts';
import { numberToWords } from './utils/formatters.ts';
import { validateImageBuffer } from './utils/imageUtils.ts';

function loadSeedImageBuffer(assetUrl: string): {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
} | null {
  const rel = assetUrl.replace(/^\/+/, '');
  const runtimeDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
  const candidateBases = [
    process.cwd(),
    runtimeDir,
    path.resolve(process.cwd(), 'dist'),
    path.resolve(runtimeDir, 'dist'),
  ];
  const fullPath = candidateBases
    .map((base) => path.resolve(base, rel))
    .find((candidate) => fs.existsSync(candidate));
  if (!fullPath) return null;
  try {
    const buffer = fs.readFileSync(fullPath);
    const validated = validateImageBuffer(buffer, null);
    if (!validated.ok) return null;
    return {
      buffer,
      mimeType: validated.mimeType,
      fileName: path.basename(fullPath),
      sizeBytes: validated.sizeBytes,
    };
  } catch {
    return null;
  }
}

const MODULES_AND_ACTIONS: Array<{ module: string; actions: string[] }> = [
  { module: 'Dashboard', actions: ['View', 'Export'] },
  { module: 'Companies', actions: ['View', 'Add', 'Edit', 'Delete', 'Manage'] },
  { module: 'Buyers', actions: ['View', 'Add', 'Edit', 'Delete', 'Manage'] },
  { module: 'Products', actions: ['View', 'Add', 'Edit', 'Delete', 'Manage'] },
  { module: 'BankAccounts', actions: ['View', 'Add', 'Edit', 'Delete', 'Manage'] },
  {
    module: 'Documents',
    actions: ['View', 'Add', 'Edit', 'Delete', 'Approve', 'Reject', 'Print', 'Export', 'Download', 'Manage'],
  },
  { module: 'Templates', actions: ['View', 'Add', 'Edit', 'Delete', 'Manage'] },
  { module: 'Reports', actions: ['View', 'Export', 'Download', 'Print'] },
  { module: 'Settings', actions: ['View', 'Edit', 'Manage'] },
  { module: 'Users', actions: ['View', 'Add', 'Edit', 'Delete', 'Manage'] },
  { module: 'AuditLogs', actions: ['View', 'Export'] },
];

export async function seedDatabaseIfNeeded(): Promise<void> {
  // Ensure default trade location settings, Djubuti country, and ETB currency exist
  await execute('INSERT IGNORE INTO system_settings (setting_key, value_json) VALUES (?, ?)', [
    'defaultCountryOfOrigin',
    JSON.stringify('Djubuti'),
  ]);
  await execute('INSERT IGNORE INTO system_settings (setting_key, value_json) VALUES (?, ?)', [
    'defaultCountryOfDestination',
    JSON.stringify('Ethiopia'),
  ]);
  await execute('INSERT IGNORE INTO system_settings (setting_key, value_json) VALUES (?, ?)', [
    'defaultPlaceOfDelivery',
    JSON.stringify('Mojo'),
  ]);

  const hasDjubuti = await queryOne<{ id: number }>(
    "SELECT id FROM countries WHERE LOWER(name) IN ('djubuti', 'djibouti') LIMIT 1"
  );
  if (!hasDjubuti) {
    await execute('INSERT IGNORE INTO countries (iso2, iso3, name, is_active) VALUES (?, ?, ?, 1)', [
      'DJ',
      'DJI',
      'Djubuti',
    ]);
  }

  await execute(
    'INSERT IGNORE INTO currencies (code, name, symbol, decimal_places, is_active) VALUES (?, ?, ?, ?, 1)',
    ['ETB', 'Ethiopian Birr', 'ETB', 2]
  );

  const countRow = await queryOne<{ c: number }>('SELECT COUNT(*) as c FROM users');
  const userCount = Number(countRow?.c || 0);

  if (userCount === 0) {
    await withTransaction(async (conn) => {
      // 1. Roles
      const insertRoleSql =
        'INSERT INTO roles (code, name, description, is_system) VALUES (?, ?, ?, 1)';
      const superAdminRoleId = Number(
        (
          await connExecute(conn, insertRoleSql, [
            'SUPER_ADMIN',
            'Super Administrator',
            'Full system access, security, settings, and audit logs',
          ])
        ).insertId
      );
      const adminRoleId = Number(
        (
          await connExecute(conn, insertRoleSql, [
            'ADMIN',
            'Administrator',
            'Manage companies, buyers, products, bank accounts, templates, and documents',
          ])
        ).insertId
      );
      const managerRoleId = Number(
        (
          await connExecute(conn, insertRoleSql, [
            'EXPORT_MANAGER',
            'Export Manager',
            'Manage, review, approve, reject, and export trade documents',
          ])
        ).insertId
      );
      const officerRoleId = Number(
        (
          await connExecute(conn, insertRoleSql, [
            'EXPORT_OFFICER',
            'Export Officer',
            'Register buyers/products and create/edit draft PI, CI, and PL documents',
          ])
        ).insertId
      );
      const viewerRoleId = Number(
        (
          await connExecute(conn, insertRoleSql, [
            'VIEWER',
            'Viewer',
            'Read-only access to authorized company records and documents',
          ])
        ).insertId
      );

      // 2. Permissions
      const permMap = new Map<string, number>();
      for (const entry of MODULES_AND_ACTIONS) {
        for (const action of entry.actions) {
          const res = await connExecute(
            conn,
            'INSERT INTO permissions (module, submodule, action, description) VALUES (?, ?, ?, ?)',
            [entry.module, 'Core', action, `${action} access on ${entry.module}`]
          );
          permMap.set(`${entry.module}:${action}`, Number(res.insertId));
        }
      }

      const assignPerm = async (roleId: number, permId: number) => {
        await connExecute(
          conn,
          'INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
          [roleId, permId]
        );
      };

      for (const permId of permMap.values()) {
        await assignPerm(superAdminRoleId, permId);
      }
      for (const [key, permId] of permMap.entries()) {
        if (!key.startsWith('AuditLogs:') || key === 'AuditLogs:View') {
          await assignPerm(adminRoleId, permId);
        }
      }

      const managerKeys = [
        'Dashboard:View',
        'Dashboard:Export',
        'Companies:View',
        'Buyers:View',
        'Buyers:Add',
        'Buyers:Edit',
        'Products:View',
        'Products:Add',
        'Products:Edit',
        'BankAccounts:View',
        'Documents:View',
        'Documents:Add',
        'Documents:Edit',
        'Documents:Approve',
        'Documents:Reject',
        'Documents:Print',
        'Documents:Export',
        'Documents:Download',
        'Templates:View',
        'Reports:View',
        'Reports:Export',
        'Reports:Download',
        'Reports:Print',
      ];
      for (const key of managerKeys) {
        const pid = permMap.get(key);
        if (pid) await assignPerm(managerRoleId, pid);
      }

      const officerKeys = [
        'Dashboard:View',
        'Companies:View',
        'Buyers:View',
        'Buyers:Add',
        'Buyers:Edit',
        'Products:View',
        'Products:Add',
        'Products:Edit',
        'BankAccounts:View',
        'Documents:View',
        'Documents:Add',
        'Documents:Edit',
        'Documents:Print',
        'Documents:Download',
        'Templates:View',
        'Reports:View',
      ];
      for (const key of officerKeys) {
        const pid = permMap.get(key);
        if (pid) await assignPerm(officerRoleId, pid);
      }

      const viewerKeys = [
        'Dashboard:View',
        'Companies:View',
        'Buyers:View',
        'Products:View',
        'Documents:View',
        'Documents:Download',
        'Documents:Print',
        'Reports:View',
      ];
      for (const key of viewerKeys) {
        const pid = permMap.get(key);
        if (pid) await assignPerm(viewerRoleId, pid);
      }

      // 3. Users (default demo password: ExportDocs2026!)
      const pwHash = bcrypt.hashSync('ExportDocs2026!', 10);
      const createUser = async (email: string, fullName: string, roleId: number) => {
        const uRes = await connExecute(
          conn,
          'INSERT INTO users (email, password_hash, full_name, status) VALUES (?, ?, ?, ?)',
          [email, pwHash, fullName, 'Active']
        );
        const uid = Number(uRes.insertId);
        await connExecute(conn, 'INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [
          uid,
          roleId,
        ]);
        return uid;
      };

      const superUserId = await createUser('admin@exportdocs.io', 'Elena Vance', superAdminRoleId);
      await createUser('ops.admin@exportdocs.io', 'Marcus Lindqvist', adminRoleId);
      const managerUserId = await createUser('manager@exportdocs.io', 'Tariq Al-Mansoor', managerRoleId);
      const officerUserId = await createUser('officer@exportdocs.io', 'Claire Beaumont', officerRoleId);
      await createUser('auditor@exportdocs.io', 'Kenji Takahashi', viewerRoleId);

      // 4. Lookups: Units, Countries, Currencies, Categories
      const units = [
        ['PCS', 'Pieces', 'Individual countable units'],
        ['KG', 'Kilograms', 'Net or gross metric weight'],
        ['MT', 'Metric Tons', '1,000 kilograms bulk freight'],
        ['LTR', 'Liters', 'Liquid volume measure'],
        ['BOX', 'Boxes', 'Corrugated shipping boxes'],
        ['CTN', 'Cartons', 'Standard export master cartons'],
        ['BAG', 'Bags', 'Woven polypropylene or jute sacks'],
        ['SET', 'Sets', 'Complete multi-component assemblies'],
        ['PLT', 'Pallets', 'ISPM-15 heat-treated export pallets'],
        ['CBM', 'Cubic Meters', 'Sea/air freight volume measurement'],
      ];
      for (const u of units) {
        await connExecute(
          conn,
          'INSERT IGNORE INTO units (code, name, description, is_active) VALUES (?, ?, ?, 1)',
          u
        );
      }

      const countries = [
        ['NL', 'NLD', 'Netherlands'],
        ['DE', 'DEU', 'Germany'],
        ['US', 'USA', 'United States'],
        ['AE', 'ARE', 'United Arab Emirates'],
        ['JP', 'JPN', 'Japan'],
        ['GB', 'GBR', 'United Kingdom'],
        ['SG', 'SGP', 'Singapore'],
        ['ET', 'ETH', 'Ethiopia'],
        ['DJ', 'DJI', 'Djubuti'],
        ['CN', 'CHN', 'China'],
        ['FR', 'FRA', 'France'],
        ['CH', 'CHE', 'Switzerland'],
        ['CA', 'CAN', 'Canada'],
        ['AU', 'AUS', 'Australia'],
        ['SA', 'SAU', 'Saudi Arabia'],
      ];
      for (const c of countries) {
        await connExecute(
          conn,
          'INSERT IGNORE INTO countries (iso2, iso3, name, is_active) VALUES (?, ?, ?, 1)',
          c
        );
      }

      const currencies = [
        ['USD', 'US Dollar', '$', 2],
        ['EUR', 'Euro', '€', 2],
        ['GBP', 'British Pound', '£', 2],
        ['AED', 'UAE Dirham', 'AED', 2],
        ['JPY', 'Japanese Yen', '¥', 0],
        ['CHF', 'Swiss Franc', 'CHF', 2],
        ['SGD', 'Singapore Dollar', 'S$', 2],
        ['ETB', 'Ethiopian Birr', 'ETB', 2],
      ];
      for (const c of currencies) {
        await connExecute(
          conn,
          'INSERT IGNORE INTO currencies (code, name, symbol, decimal_places, is_active) VALUES (?, ?, ?, ?, 1)',
          c
        );
      }

      const catFlowId = Number(
        (
          await connExecute(
            conn,
            'INSERT INTO product_categories (name, description, status) VALUES (?, ?, ?)',
            ['Industrial Flow Control', 'Valves, actuators, and process manifolds', 'Active']
          )
        ).insertId
      );
      const catEnergyId = Number(
        (
          await connExecute(
            conn,
            'INSERT INTO product_categories (name, description, status) VALUES (?, ?, ?)',
            ['Renewable Energy Equipment', 'Commercial inverters, switchgear, and storage', 'Active']
          )
        ).insertId
      );
      const catAgriId = Number(
        (
          await connExecute(
            conn,
            'INSERT INTO product_categories (name, description, status) VALUES (?, ?, ?)',
            ['Agricultural Commodities', 'Specialty green coffee and graded botanicals', 'Active']
          )
        ).insertId
      );

      // 5. System Settings
      const defaultSettings: Record<string, unknown> = {
        requireApproval: false,
        defaultDateFormat: 'YYYY-MM-DD',
        defaultNumberFormat: 'en-US',
        defaultTaxRate: 0,
        defaultCurrency: 'USD',
        defaultCountryOfOrigin: 'Djubuti',
        defaultCountryOfDestination: 'Ethiopia',
        defaultPlaceOfDelivery: 'Mojo',
        incotermsList: ['EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP'],
        paymentTermsList: [
          '100% Irrevocable L/C at Sight',
          '30% Advance T/T, 70% Against Copy of B/L',
          '50% Advance T/T, 50% Prior to Shipment',
          'Net 30 Days from B/L Date',
          'Documents Against Payment (D/P at Sight)',
          '100% T/T in Advance',
        ],
        shippingMethodsList: [
          'Ocean Freight (FCL)',
          'Ocean Freight (LCL)',
          'Air Freight',
          'Express Courier',
          'Road Freight',
          'Multimodal',
        ],
        complianceDisclaimer:
          'Templates follow standard international trade conventions (ICC Incoterms® 2020 & UCP 600 customs layouts). Verify destination-country customs, consular, and banking rules prior to presentation.',
      };
      for (const [k, v] of Object.entries(defaultSettings)) {
        await connExecute(
          conn,
          'INSERT INTO system_settings (setting_key, value_json) VALUES (?, ?) ON DUPLICATE KEY UPDATE value_json = VALUES(value_json)',
          [k, JSON.stringify(v)]
        );
      }

      // 6. Document Sequences
      const seqSql =
        'INSERT IGNORE INTO document_sequences (doc_type, prefix, format_mask, current_seq, reset_yearly, last_year) VALUES (?, ?, ?, ?, 1, 2026)';
      await connExecute(conn, seqSql, ['PI', 'PI', '{PREFIX}-{YYYY}-{SEQ}', 2]);
      await connExecute(conn, seqSql, ['CI', 'CI', '{PREFIX}-{YYYY}-{SEQ}', 2]);
      await connExecute(conn, seqSql, ['PL', 'PL', '{PREFIX}-{YYYY}-{SEQ}', 1]);

      // 7. Exporter Companies
      const meridianStamp =
        'data:image/svg+xml;utf8,' +
        encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160"><circle cx="80" cy="80" r="70" fill="none" stroke="#1e3a8a" stroke-width="3"/><circle cx="80" cy="80" r="62" fill="none" stroke="#1e3a8a" stroke-width="1" stroke-dasharray="3 2"/><text x="80" y="54" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="bold" fill="#1e3a8a">MERIDIAN GLOBAL</text><text x="80" y="84" text-anchor="middle" font-family="monospace" font-size="11" font-weight="bold" fill="#0d9488">AUTHORIZED EXPORT</text><text x="80" y="110" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#1e3a8a">ROTTERDAM · NL</text></svg>`
        );
      const meridianSig =
        'data:image/svg+xml;utf8,' +
        encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="70" viewBox="0 0 220 70"><path d="M18 48 C 30 14, 48 16, 46 46 C 45 55, 62 24, 78 30 C 88 34, 80 50, 96 42 C 115 32, 130 22, 152 38 C 166 48, 185 30, 204 34" fill="none" stroke="#0f172a" stroke-width="2.4" stroke-linecap="round"/><path d="M24 56 L 190 50" fill="none" stroke="#1d4ed8" stroke-width="1" opacity="0.55"/></svg>`
        );

      const insertCompanySql = `
        INSERT INTO companies (
          company_code, name, logo_url, logo_blob, logo_mime_type, logo_file_name, logo_size_bytes,
          registration_number, tin, export_license_number,
          address, city, country, postal_code, phone, alt_phone, email, website, description,
          default_currency, signatory_name, signatory_position, stamp_url, signature_url, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const comp1LogoImg = loadSeedImageBuffer('/src/assets/images/company_logo_meridian_1794831837908.jpg');
      const comp2LogoImg = loadSeedImageBuffer('/src/assets/images/company_logo_nordic_1794831837881.jpg');

      const comp1Id = Number(
        (
          await connExecute(conn, insertCompanySql, [
            'EXP-001',
            'Meridian Global Exports B.V.',
            null,
            comp1LogoImg?.buffer ?? null,
            comp1LogoImg?.mimeType ?? null,
            comp1LogoImg?.fileName ?? null,
            comp1LogoImg?.sizeBytes ?? null,
            'KVK-84920144',
            'NL862941023B01',
            'EXP-NL-2026-8812',
            'Wilhelminakade 179, Port Maritime District',
            'Rotterdam',
            'Netherlands',
            '3072 AP',
            '+31 10 808 4210',
            '+31 10 808 4299',
            'trade@meridianglobal.eu',
            'https://meridianglobal.eu',
            'European industrial flow-control and renewable energy systems exporter serving EMEA & APAC.',
            'USD',
            'Hendrik van der Berg',
            'Director of International Trade',
            meridianStamp,
            meridianSig,
            'Active',
          ])
        ).insertId
      );
      if (comp1LogoImg) {
        await connExecute(conn, 'UPDATE companies SET logo_url = ? WHERE id = ?', [
          `/api/companies/${comp1Id}/logo?v=1`,
          comp1Id,
        ]);
        await connExecute(
          conn,
          `INSERT INTO company_logos (company_id, asset_type, file_name, file_path, mime_type, size_bytes, image_blob)
           VALUES (?, 'logo', ?, NULL, ?, ?, ?)`,
          [comp1Id, comp1LogoImg.fileName, comp1LogoImg.mimeType, comp1LogoImg.sizeBytes, comp1LogoImg.buffer]
        );
      }

      const comp2Id = Number(
        (
          await connExecute(conn, insertCompanySql, [
            'EXP-002',
            'Nordic Industrial Trading GmbH',
            null,
            comp2LogoImg?.buffer ?? null,
            comp2LogoImg?.mimeType ?? null,
            comp2LogoImg?.fileName ?? null,
            comp2LogoImg?.sizeBytes ?? null,
            'HRB-164829',
            'DE319482710',
            'BAFA-DE-44019',
            'Am Sandtorkai 72, HafenCity',
            'Hamburg',
            'Germany',
            '20457',
            '+49 40 8900 310',
            null,
            'exports@nordic-industrial.de',
            'https://nordic-industrial.de',
            'Precision process engineering and specialty commodity consolidator based in Hamburg.',
            'EUR',
            'Katrin Weber',
            'Head of Export Compliance',
            meridianStamp,
            meridianSig,
            'Active',
          ])
        ).insertId
      );
      if (comp2LogoImg) {
        await connExecute(conn, 'UPDATE companies SET logo_url = ? WHERE id = ?', [
          `/api/companies/${comp2Id}/logo?v=1`,
          comp2Id,
        ]);
        await connExecute(
          conn,
          `INSERT INTO company_logos (company_id, asset_type, file_name, file_path, mime_type, size_bytes, image_blob)
           VALUES (?, 'logo', ?, NULL, ?, ?, ?)`,
          [comp2Id, comp2LogoImg.fileName, comp2LogoImg.mimeType, comp2LogoImg.sizeBytes, comp2LogoImg.buffer]
        );
      }

      // 8. Buyers / Importers
      const insertBuyerSql = `
        INSERT INTO buyers (company_name, tin, city, country, email)
        VALUES (?, ?, ?, ?, ?)
      `;
      const insertBuyerPhoneSql = `
        INSERT INTO buyer_phones (buyer_id, phone_number) VALUES (?, ?)
      `;

      const buyer1Id = Number(
        (
          await connExecute(conn, insertBuyerSql, [
            'Al-Futtaim Industrial Logistics LLC',
            'TRN-100482910400003',
            'Dubai',
            'United Arab Emirates',
            'procurement@alfuttaim-ind.ae',
          ])
        ).insertId
      );
      await connExecute(conn, insertBuyerPhoneSql, [buyer1Id, '+971 4 881 2900']);

      const buyer2Id = Number(
        (
          await connExecute(conn, insertBuyerSql, [
            'Pacific Grid Engineering K.K.',
            'JP-T8010401092811',
            'Tokyo',
            'Japan',
            'import@pacificgrid.jp',
          ])
        ).insertId
      );
      await connExecute(conn, insertBuyerPhoneSql, [buyer2Id, '+81 3 5781 4400']);
      await connExecute(conn, insertBuyerPhoneSql, [buyer2Id, '+81 3 5781 4409']);

      const buyer3Id = Number(
        (
          await connExecute(conn, insertBuyerSql, [
            'RheinWerk Automation AG',
            'CHE-419.820.114 MWST',
            'Basel',
            'Switzerland',
            'supplychain@rheinwerk.ch',
          ])
        ).insertId
      );
      await connExecute(conn, insertBuyerPhoneSql, [buyer3Id, '+41 61 500 8820']);

      const buyer4Id = Number(
        (
          await connExecute(conn, insertBuyerSql, [
            'Atlas Roasters & Specialty Imports Inc.',
            'EIN-94-3829104',
            'Oakland',
            'United States',
            'imports@atlasroasters.com',
          ])
        ).insertId
      );
      await connExecute(conn, insertBuyerPhoneSql, [buyer4Id, '+1 510 555 0194']);

      // 9. Products
      const insertProductSql = `
        INSERT INTO products (
          product_code, name, description, image_url, image_blob, image_mime_type, image_file_name, image_size_bytes,
          sku, hs_code, unit_code,
          default_unit_price, default_currency, country_of_origin, brand, category_id,
          net_weight_per_unit, gross_weight_per_unit, packaging_type, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const prod1Img = loadSeedImageBuffer('/src/assets/images/product_valve_assembly_1794831839453.jpg');
      const prod2Img = loadSeedImageBuffer('/src/assets/images/product_solar_inverter_1794831839288.jpg');
      const prod3Img = loadSeedImageBuffer('/src/assets/images/product_coffee_bags_1794831840503.jpg');

      const prod1Id = Number(
        (
          await connExecute(conn, insertProductSql, [
            'PRD-001',
            'FlowSpec DN80 Pneumatic Flanged Control Valve',
            '316L stainless steel 3-inch ANSI 150# flanged globe control valve with pneumatic diaphragm actuator and I/P positioner',
            null,
            prod1Img?.buffer ?? null,
            prod1Img?.mimeType ?? null,
            prod1Img?.fileName ?? null,
            prod1Img?.sizeBytes ?? null,
            'FS-VLV-DN80-SS',
            '8481.80.99',
            'PCS',
            1420.0,
            'USD',
            'Netherlands',
            'FlowSpec',
            catFlowId,
            24.5,
            28.2,
            'Wooden Crate',
            'Active',
          ])
        ).insertId
      );
      if (prod1Img) {
        await connExecute(conn, 'UPDATE products SET image_url = ? WHERE id = ?', [
          `/api/products/${prod1Id}/image?v=1`,
          prod1Id,
        ]);
      }

      const prod2Id = Number(
        (
          await connExecute(conn, insertProductSql, [
            'PRD-002',
            'Aether 100K Three-Phase Industrial Solar Inverter',
            '100kW 1500V DC commercial string inverter, IP66 aluminum enclosure, dual MPPT with Modbus/RS485 telemetry',
            null,
            prod2Img?.buffer ?? null,
            prod2Img?.mimeType ?? null,
            prod2Img?.fileName ?? null,
            prod2Img?.sizeBytes ?? null,
            'AE-INV-100K-3P',
            '8504.40.95',
            'SET',
            4850.0,
            'USD',
            'Germany',
            'Solaris',
            catEnergyId,
            78.0,
            86.5,
            'ISPM-15 Pallet',
            'Active',
          ])
        ).insertId
      );
      if (prod2Img) {
        await connExecute(conn, 'UPDATE products SET image_url = ? WHERE id = ?', [
          `/api/products/${prod2Id}/image?v=1`,
          prod2Id,
        ]);
      }

      const prod3Id = Number(
        (
          await connExecute(conn, insertProductSql, [
            'PRD-003',
            'Yirgacheffe Grade-1 Specialty Green Coffee (60kg Sack)',
            'Washed Ethiopian highland Arabica green coffee beans, Screen 15+, moisture <11.5%, packed in GrainPro-lined jute bags',
            null,
            prod3Img?.buffer ?? null,
            prod3Img?.mimeType ?? null,
            prod3Img?.fileName ?? null,
            prod3Img?.sizeBytes ?? null,
            'ETH-YIRG-G1-60',
            '0901.11.00',
            'BAG',
            395.0,
            'USD',
            'Ethiopia',
            'Highland Origin',
            catAgriId,
            60.0,
            61.2,
            'Jute Bag w/ Liner',
            'Active',
          ])
        ).insertId
      );
      if (prod3Img) {
        await connExecute(conn, 'UPDATE products SET image_url = ? WHERE id = ?', [
          `/api/products/${prod3Id}/image?v=1`,
          prod3Id,
        ]);
      }

      await connExecute(conn, insertProductSql, [
        'PRD-004',
        'High-Pressure Forged Manifold Block Assembly',
        'CNC-machined duplex stainless steel hydraulic distribution manifold rated to 420 bar, NACE MR0175 compliant',
        null,
        null,
        null,
        null,
        null,
        'MNF-DUP-420',
        '8481.20.10',
        'PCS',
        680.0,
        'EUR',
        'Germany',
        'NordicFlow',
        catFlowId,
        11.2,
        12.8,
        'Export Carton',
        'Active',
      ]);

      const prod5Id = Number(
        (
          await connExecute(conn, insertProductSql, [
            'PRD-005',
            'DC Combiner & Surge Protection Switchgear Box',
            '1500V DC 16-string photovoltaic combiner panel with Type I+II SPD and load-break isolator',
            null,
            null,
            null,
            null,
            null,
            'SWG-DC1500-16',
            '8537.10.98',
            'BOX',
            920.0,
            'USD',
            'Netherlands',
            'Solaris',
            catEnergyId,
            14.0,
            16.4,
            'Corrugated Box',
            'Active',
          ])
        ).insertId
      );

      // 10. Beneficiary Bank Accounts
      const insertBankSql = `
        INSERT INTO bank_accounts (
          account_code, company_id, account_name, account_number, bank_name, bank_address,
          country, iban, swift_bic, branch_name, currency, correspondent_bank, payment_instructions, is_default, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const bank1Id = Number(
        (
          await connExecute(conn, insertBankSql, [
            'BNK-001',
            comp1Id,
            'Meridian Global Exports B.V.',
            '4091827364',
            'ING Bank N.V.',
            'Bijlmerdreef 106, 1102 CT Amsterdam',
            'Netherlands',
            'NL91INGB0004091827',
            'INGBNL2A',
            'Rotterdam Corporate Trade Desk',
            'USD',
            'JPMorgan Chase Bank N.A., New York (CHASUS33)',
            'Quote Invoice Number on MT103 wire reference. All intermediary bank charges for remitter account (OUR).',
            1,
            'Active',
          ])
        ).insertId
      );

      await connExecute(conn, insertBankSql, [
        'BNK-002',
        comp1Id,
        'Meridian Global Exports B.V.',
        '5510293847',
        'ABN AMRO Bank N.V.',
        'Gustav Mahlerlaan 10, 1082 PP Amsterdam',
        'Netherlands',
        'NL44ABNA0551029384',
        'ABNANL2A',
        'Europort Trade Finance',
        'EUR',
        null,
        'SEPA / TARGET2 settlement accepted. Reference Proforma or Commercial Invoice number.',
        1,
        'Active',
      ]);

      await connExecute(conn, insertBankSql, [
        'BNK-003',
        comp2Id,
        'Nordic Industrial Trading GmbH',
        '778291034',
        'Commerzbank AG',
        'Ness 7-9, 20457 Hamburg',
        'Germany',
        'DE89370400440532013000',
        'COBADEFFXXX',
        'Hamburg Maritime Corporate',
        'EUR',
        null,
        'Reference Commercial Invoice No. on remittance advice.',
        1,
        'Active',
      ]);

      // 11. Document Templates
      const insertTemplateSql = `
        INSERT INTO document_templates (
          name, doc_type, orientation, logo_placement, header_title, company_info_display_json,
          table_style, font_family, font_size, primary_color, accent_color,
          margin_top, margin_right, margin_bottom, margin_left,
          signature_position, stamp_position, show_page_numbers, repeat_table_headers,
          default_terms, default_declaration, footer_notes, is_default
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const infoDisplay = JSON.stringify({
        showLogo: true,
        showRegistration: true,
        showTin: true,
        showLicense: true,
        showWebsite: true,
        showEmail: true,
        showPhone: true,
      });

      const piTplId = Number(
        (
          await connExecute(conn, insertTemplateSql, [
            'Modern Minimalist Corporate (PI)',
            'PI',
            'portrait',
            'left',
            'PROFORMA INVOICE',
            infoDisplay,
            'minimal',
            'DM Sans',
            10,
            '#0F172A',
            '#1D4ED8',
            40,
            38,
            44,
            38,
            'right',
            'left',
            1,
            1,
            '1. Validity: This Proforma Invoice is valid for 30 calendar days from the issue date.\n2. Lead Time: Goods ready for dispatch within 14 business days upon receipt of confirmed advance payment.\n3. Force Majeure: Seller shall not be liable for delays caused by customs inspection, port congestion, or force majeure events.',
            '',
            'ExportDocs Standard International Trade Template · Verify local customs rules prior to submission.',
            1,
          ])
        ).insertId
      );

      const ciTplId = Number(
        (
          await connExecute(conn, insertTemplateSql, [
            'Modern Minimalist Corporate (CI)',
            'CI',
            'portrait',
            'left',
            'COMMERCIAL INVOICE',
            infoDisplay,
            'minimal',
            'DM Sans',
            10,
            '#0F172A',
            '#1D4ED8',
            40,
            38,
            44,
            38,
            'right',
            'left',
            1,
            1,
            '1. Title & Risk: Risk and title transfer in accordance with ICC Incoterms® 2020 stated above.\n2. Bank Charges: All remitting and correspondent bank charges are for the Buyer’s account (OUR).',
            'We hereby certify that this Commercial Invoice is true and correct in all particulars, that the goods are of the origin stated herein, and that no other invoice has been or will be issued for this shipment.',
            'Original for Customs & Banking Presentation · Generated via ExportDocs',
            1,
          ])
        ).insertId
      );

      const plTplId = Number(
        (
          await connExecute(conn, insertTemplateSql, [
            'Modern Minimalist Corporate (PL)',
            'PL',
            'portrait',
            'left',
            'PACKING LIST',
            infoDisplay,
            'minimal',
            'DM Sans',
            10,
            '#0F172A',
            '#0D9488',
            40,
            38,
            44,
            38,
            'right',
            'left',
            1,
            1,
            '',
            '',
            'All wooden packaging complies with ISPM-15 phytosanitary heat-treatment standards.',
            1,
          ])
        ).insertId
      );

      await connExecute(conn, insertTemplateSql, [
        'Classic Navy Trade Grid (CI Landscape)',
        'CI',
        'landscape',
        'left',
        'COMMERCIAL INVOICE',
        infoDisplay,
        'bordered',
        'Plus Jakarta Sans',
        10,
        '#091124',
        '#1E40AF',
        36,
        36,
        42,
        36,
        'right',
        'center',
        1,
        1,
        'Settlement strictly in accordance with Documentary Credit terms.',
        'We declare that all values, quantities, and HS classifications shown on this invoice are true and accurate to the best of our knowledge.',
        'International Trade Compliance Copy',
        0,
      ]);

      const comp1Snap = JSON.stringify({
        name: 'Meridian Global Exports B.V.',
        logoUrl: `/api/companies/${comp1Id}/logo?v=1`,
        registrationNumber: 'KVK-84920144',
        tin: 'NL862941023B01',
        exportLicenseNumber: 'EXP-NL-2026-8812',
        address: 'Wilhelminakade 179, Port Maritime District',
        city: 'Rotterdam',
        country: 'Netherlands',
        postalCode: '3072 AP',
        phone: '+31 10 808 4210',
        email: 'trade@meridianglobal.eu',
        website: 'https://meridianglobal.eu',
        signatoryName: 'Hendrik van der Berg',
        signatoryPosition: 'Director of International Trade',
        stampUrl: meridianStamp,
        signatureUrl: meridianSig,
      });

      const buyer1Snap = JSON.stringify({
        companyName: 'Al-Futtaim Industrial Logistics LLC',
        tin: 'TRN-100482910400003',
        phoneNumbers: ['+971 4 881 2900'],
        phone: '+971 4 881 2900',
        city: 'Dubai',
        country: 'United Arab Emirates',
        email: 'procurement@alfuttaim-ind.ae',
      });

      const buyer2Snap = JSON.stringify({
        companyName: 'Pacific Grid Engineering K.K.',
        tin: 'JP-T8010401092811',
        phoneNumbers: ['+81 3 5781 4400', '+81 3 5781 4409'],
        phone: '+81 3 5781 4400, +81 3 5781 4409',
        city: 'Tokyo',
        country: 'Japan',
        email: 'import@pacificgrid.jp',
      });

      const buyer4Snap = JSON.stringify({
        companyName: 'Atlas Roasters & Specialty Imports Inc.',
        tin: 'EIN-94-3829104',
        phoneNumbers: ['+1 510 555 0194'],
        phone: '+1 510 555 0194',
        city: 'Oakland',
        country: 'United States',
        email: 'imports@atlasroasters.com',
      });

      const bank1Snap = JSON.stringify({
        accountName: 'Meridian Global Exports B.V.',
        accountNumber: '4091827364',
        bankName: 'ING Bank N.V.',
        bankAddress: 'Bijlmerdreef 106, 1102 CT Amsterdam',
        country: 'Netherlands',
        iban: 'NL91INGB0004091827',
        swiftBic: 'INGBNL2A',
        branchName: 'Rotterdam Corporate Trade Desk',
        currency: 'USD',
        correspondentBank: 'JPMorgan Chase Bank N.A., New York (CHASUS33)',
        paymentInstructions:
          'Quote Invoice Number on MT103 wire reference. All intermediary bank charges for remitter account (OUR).',
      });

      // 12. Sample Proforma Invoices
      const insertPISql = `
        INSERT INTO proforma_invoices (
          document_number, status, version, company_id, buyer_id, bank_account_id, template_id,
          issue_date, expiry_date, estimated_shipment_date, buyer_reference, quotation_reference,
          country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
          mode_of_transport, incoterms, payment_terms, currency, document_heading,
          section_order_json, hidden_sections_json, custom_fields_json,
          exporter_snapshot_json, buyer_snapshot_json, bank_snapshot_json,
          subtotal, discount, freight_charges, insurance_charges, other_charges, other_charges_label,
          tax_rate, tax_amount, grand_total, amount_in_words, notes, terms_and_conditions,
          created_by, issued_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const pi1Grand = 1420 * 18 + 920 * 6 - 500 + 1850 + 240;
      const pi1Id = Number(
        (
          await connExecute(conn, insertPISql, [
            'PI-2026-0001',
            'Issued',
            1,
            comp1Id,
            buyer1Id,
            bank1Id,
            piTplId,
            '2026-10-18',
            '2026-11-18',
            '2026-11-05',
            'AFI-PO-902',
            'QT-2026-119',
            'Netherlands',
            'United Arab Emirates',
            'Port of Rotterdam (NLRTM)',
            'Jebel Ali Port (AEJEA)',
            'Jebel Ali Free Zone Warehouse S204',
            'Ocean Freight (FCL)',
            'CIF',
            '30% Advance T/T, 70% Against Copy of B/L',
            'USD',
            'PROFORMA INVOICE',
            JSON.stringify(['header', 'parties', 'shipment', 'items', 'totals', 'bank', 'terms', 'signatures']),
            JSON.stringify({}),
            JSON.stringify([
              { label: 'End-Use Certificate', value: 'Industrial Process Facility — Phase II', placement: 'shipment' },
            ]),
            comp1Snap,
            buyer1Snap,
            bank1Snap,
            31080,
            500,
            1850,
            240,
            0,
            'Inspection Fee',
            0,
            0,
            pi1Grand,
            numberToWords(pi1Grand, 'USD'),
            'Goods will ship in 1 x 20ft FCL container with ISPM-15 certified crating.',
            '1. Validity: 30 calendar days from issue date.\n2. Production Lead Time: 14 business days.',
            officerUserId,
            '2026-10-18 10:30:00',
          ])
        ).insertId
      );

      const insertPIItemSql = `
        INSERT INTO proforma_invoice_items (
          proforma_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      await connExecute(conn, insertPIItemSql, [
        pi1Id,
        1,
        prod1Id,
        'FlowSpec DN80 Pneumatic Flanged Control Valve',
        '316L stainless steel 3-inch ANSI 150# flanged globe control valve with pneumatic diaphragm actuator',
        '8481.80.99',
        'Netherlands',
        18,
        'PCS',
        1420,
        25560,
      ]);
      await connExecute(conn, insertPIItemSql, [
        pi1Id,
        2,
        prod5Id,
        'DC Combiner & Surge Protection Switchgear Box',
        '1500V DC 16-string photovoltaic combiner panel with Type I+II SPD',
        '8537.10.98',
        'Netherlands',
        6,
        'BOX',
        920,
        5520,
      ]);

      const pi2Grand = 4850 * 10 + 2400;
      const pi2Id = Number(
        (
          await connExecute(conn, insertPISql, [
            'PI-2026-0002',
            'Pending Approval',
            1,
            comp1Id,
            buyer2Id,
            bank1Id,
            piTplId,
            '2026-11-12',
            '2026-12-12',
            '2026-12-01',
            'PGE-2026-44',
            'QT-2026-142',
            'Germany',
            'Japan',
            'Port of Rotterdam (NLRTM)',
            'Port of Yokohama (JPYOK)',
            'Shinagawa Logistics Hub, Tokyo',
            'Ocean Freight (FCL)',
            'FOB',
            '100% Irrevocable L/C at Sight',
            'USD',
            'PROFORMA INVOICE',
            JSON.stringify(['header', 'parties', 'shipment', 'items', 'totals', 'bank', 'terms', 'signatures']),
            JSON.stringify({}),
            JSON.stringify([]),
            comp1Snap,
            buyer2Snap,
            bank1Snap,
            48500,
            0,
            2400,
            0,
            0,
            'Other Charges',
            0,
            0,
            pi2Grand,
            numberToWords(pi2Grand, 'USD'),
            'Pre-shipment inspection certificates (JET/PSE) enclosed.',
            '1. Validity: 30 calendar days from issue date.\n2. Partial shipments not permitted.',
            officerUserId,
            null,
          ])
        ).insertId
      );
      await connExecute(conn, insertPIItemSql, [
        pi2Id,
        1,
        prod2Id,
        'Aether 100K Three-Phase Industrial Solar Inverter',
        '100kW 1500V DC commercial string inverter, IP66 aluminum enclosure, dual MPPT',
        '8504.40.95',
        'Germany',
        10,
        'SET',
        4850,
        48500,
      ]);

      // 13. Sample Commercial Invoices
      const insertCISql = `
        INSERT INTO commercial_invoices (
          document_number, status, version, company_id, buyer_id, bank_account_id, template_id,
          source_doc_type, source_doc_id, issue_date, shipment_date, export_reference, proforma_reference, purchase_order_number,
          country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
          mode_of_transport, incoterms, payment_terms, currency, bill_of_lading_number, container_number,
          document_heading, section_order_json, hidden_sections_json, custom_fields_json,
          exporter_snapshot_json, buyer_snapshot_json, bank_snapshot_json,
          subtotal, discount, freight_charges, insurance_charges, other_charges, other_charges_label,
          tax_rate, tax_amount, grand_total, amount_in_words, notes, terms_and_conditions, declaration_text,
          created_by, approved_by, approved_at, issued_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const ci1Id = Number(
        (
          await connExecute(conn, insertCISql, [
            'CI-2026-0001',
            'Issued',
            1,
            comp1Id,
            buyer1Id,
            bank1Id,
            ciTplId,
            'PI',
            pi1Id,
            '2026-11-04',
            '2026-11-05',
            'EXP-REF-2026-881',
            'PI-2026-0001',
            'AFI-PO-902',
            'Netherlands',
            'United Arab Emirates',
            'Port of Rotterdam (NLRTM)',
            'Jebel Ali Port (AEJEA)',
            'Jebel Ali Free Zone Warehouse S204',
            'Ocean Freight (FCL)',
            'CIF',
            '30% Advance T/T, 70% Against Copy of B/L',
            'USD',
            'MAEU948201744',
            'MSKU4829104',
            'COMMERCIAL INVOICE',
            JSON.stringify(['header', 'parties', 'shipment', 'items', 'totals', 'bank', 'declaration', 'signatures']),
            JSON.stringify({}),
            JSON.stringify([
              { label: 'Vessel / Voyage', value: 'M/V Maersk Eindhoven / V.412E', placement: 'shipment' },
            ]),
            comp1Snap,
            buyer1Snap,
            bank1Snap,
            31080,
            500,
            1850,
            240,
            0,
            'Other Charges',
            0,
            0,
            pi1Grand,
            numberToWords(pi1Grand, 'USD'),
            'Origin Certificates & Packing List attached.',
            'Title and risk pass under CIF Jebel Ali per ICC Incoterms® 2020.',
            'We hereby certify that this Commercial Invoice is true and correct in all particulars and that the goods are of Netherlands origin.',
            managerUserId,
            managerUserId,
            '2026-11-04 14:00:00',
            '2026-11-04 14:05:00',
          ])
        ).insertId
      );

      const insertCIItemSql = `
        INSERT INTO commercial_invoice_items (
          commercial_invoice_id, line_order, product_id, product_name, description, hs_code, country_of_origin, quantity, unit, unit_price, total_amount
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      await connExecute(conn, insertCIItemSql, [
        ci1Id,
        1,
        prod1Id,
        'FlowSpec DN80 Pneumatic Flanged Control Valve',
        '316L stainless steel 3-inch ANSI 150# flanged globe control valve with pneumatic diaphragm actuator',
        '8481.80.99',
        'Netherlands',
        18,
        'PCS',
        1420,
        25560,
      ]);
      await connExecute(conn, insertCIItemSql, [
        ci1Id,
        2,
        prod5Id,
        'DC Combiner & Surge Protection Switchgear Box',
        '1500V DC 16-string photovoltaic combiner panel with Type I+II SPD',
        '8537.10.98',
        'Netherlands',
        6,
        'BOX',
        920,
        5520,
      ]);

      const ci2Grand = 395 * 120 + 1450;
      const ci2Id = Number(
        (
          await connExecute(conn, insertCISql, [
            'CI-2026-0002',
            'Approved',
            1,
            comp1Id,
            buyer4Id,
            bank1Id,
            ciTplId,
            null,
            null,
            '2026-11-14',
            '2026-11-16',
            'EXP-REF-2026-894',
            null,
            'AR-OAK-77',
            'Ethiopia',
            'United States',
            'Port of Rotterdam (NLRTM)',
            'Port of Oakland (USOAK)',
            'Oakland Maritime Terminal B',
            'Ocean Freight (FCL)',
            'CFR',
            '50% Advance T/T, 50% Prior to Shipment',
            'USD',
            'COSU639182740',
            'CBHU9182041',
            'COMMERCIAL INVOICE',
            JSON.stringify(['header', 'parties', 'shipment', 'items', 'totals', 'bank', 'declaration', 'signatures']),
            JSON.stringify({}),
            JSON.stringify([]),
            comp1Snap,
            buyer4Snap,
            bank1Snap,
            47400,
            0,
            1450,
            0,
            0,
            'Other Charges',
            0,
            0,
            ci2Grand,
            numberToWords(ci2Grand, 'USD'),
            'ICO Certificate of Origin No. ETH-2026-4419 enclosed.',
            'Settlement in USD via SWIFT MT103.',
            'We hereby declare that the goods specified herein are of Ethiopian origin and the prices stated represent the true transaction value.',
            officerUserId,
            managerUserId,
            '2026-11-14 16:10:00',
            null,
          ])
        ).insertId
      );
      await connExecute(conn, insertCIItemSql, [
        ci2Id,
        1,
        prod3Id,
        'Yirgacheffe Grade-1 Specialty Green Coffee (60kg Sack)',
        'Washed Ethiopian highland Arabica green coffee beans, Screen 15+, moisture <11.5%',
        '0901.11.00',
        'Ethiopia',
        120,
        'BAG',
        395,
        47400,
      ]);

      // 14. Sample Packing List
      const insertPLSql = `
        INSERT INTO packing_lists (
          document_number, status, version, company_id, buyer_id, template_id,
          source_doc_type, source_doc_id, issue_date, commercial_invoice_reference, proforma_reference, export_reference,
          country_of_origin, country_of_destination, port_of_loading, port_of_discharge, place_of_delivery,
          mode_of_transport, incoterms, container_number, seal_number, bill_of_lading_number,
          document_heading, section_order_json, hidden_sections_json, custom_fields_json,
          exporter_snapshot_json, buyer_snapshot_json,
          total_packages, total_quantity, total_net_weight, total_gross_weight, total_volume_cbm,
          shipping_marks, handling_instructions, remarks, created_by, issued_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const pl1Id = Number(
        (
          await connExecute(conn, insertPLSql, [
            'PL-2026-0001',
            'Issued',
            1,
            comp1Id,
            buyer1Id,
            plTplId,
            'CI',
            ci1Id,
            '2026-11-04',
            'CI-2026-0001',
            'PI-2026-0001',
            'EXP-REF-2026-881',
            'Netherlands',
            'United Arab Emirates',
            'Port of Rotterdam (NLRTM)',
            'Jebel Ali Port (AEJEA)',
            'Jebel Ali Free Zone Warehouse S204',
            'Ocean Freight (FCL)',
            'CIF',
            'MSKU4829104',
            'SL-994810',
            'MAEU948201744',
            'PACKING LIST',
            JSON.stringify(['header', 'parties', 'shipment', 'items', 'packing_summary', 'marks', 'signatures']),
            JSON.stringify({}),
            JSON.stringify([]),
            comp1Snap,
            buyer1Snap,
            12,
            24,
            525.0,
            606.0,
            6.45,
            'AFI-DUBAI / PO: AFI-PO-902\nPKG NO. 1-12\nMADE IN NETHERLANDS',
            'Keep dry. Forklift from bottom base only. Do not double stack wooden crates.',
            'All wooden crates heat-treated and stamped per ISPM-15.',
            managerUserId,
            '2026-11-04 14:20:00',
          ])
        ).insertId
      );

      const insertPLItemSql = `
        INSERT INTO packing_list_items (
          packing_list_id, line_order, product_id, product_name, description, hs_code,
          package_number, packaging_type, number_of_packages, quantity, unit,
          net_weight, gross_weight, dimensions, volume_cbm
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      await connExecute(conn, insertPLItemSql, [
        pl1Id,
        1,
        prod1Id,
        'FlowSpec DN80 Pneumatic Flanged Control Valve',
        '316L stainless steel 3-inch ANSI 150# flanged globe control valve',
        '8481.80.99',
        'CRATE 01–09',
        'Wooden Crate',
        9,
        18,
        'PCS',
        441.0,
        507.6,
        '120 x 80 x 65 cm',
        5.62,
      ]);
      await connExecute(conn, insertPLItemSql, [
        pl1Id,
        2,
        prod5Id,
        'DC Combiner & Surge Protection Switchgear Box',
        '1500V DC 16-string photovoltaic combiner panel',
        '8537.10.98',
        'BOX 10–12',
        'Corrugated Box',
        3,
        6,
        'BOX',
        84.0,
        98.4,
        '80 x 60 x 58 cm',
        0.83,
      ]);

      // 15. Seed Revisions & Audit Logs
      const revSql =
        'INSERT INTO document_revisions (doc_type, document_id, version, action, summary, changed_by, snapshot_json) VALUES (?, ?, ?, ?, ?, ?, ?)';
      await connExecute(conn, revSql, [
        'PI',
        pi1Id,
        1,
        'Issued',
        'Initial Proforma Invoice issued to Al-Futtaim Industrial Logistics LLC',
        officerUserId,
        JSON.stringify({ documentNumber: 'PI-2026-0001', grandTotal: pi1Grand }),
      ]);
      await connExecute(conn, revSql, [
        'PI',
        pi2Id,
        1,
        'Submitted for Approval',
        'Proforma Invoice submitted for Export Manager review',
        officerUserId,
        JSON.stringify({ documentNumber: 'PI-2026-0002', grandTotal: pi2Grand }),
      ]);
      await connExecute(conn, revSql, [
        'CI',
        ci1Id,
        1,
        'Issued',
        'Commercial Invoice converted from PI-2026-0001 and issued',
        managerUserId,
        JSON.stringify({ documentNumber: 'CI-2026-0001', grandTotal: pi1Grand }),
      ]);
      await connExecute(conn, revSql, [
        'CI',
        ci2Id,
        1,
        'Approved',
        'Commercial Invoice approved by Export Manager',
        managerUserId,
        JSON.stringify({ documentNumber: 'CI-2026-0002', grandTotal: ci2Grand }),
      ]);
      await connExecute(conn, revSql, [
        'PL',
        pl1Id,
        1,
        'Issued',
        'Packing List generated from CI-2026-0001 and issued',
        managerUserId,
        JSON.stringify({ documentNumber: 'PL-2026-0001', totalGrossWeight: 606.0 }),
      ]);

      const auditSql =
        'INSERT INTO audit_logs (user_id, user_name, action, module, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)';
      await connExecute(conn, auditSql, [
        superUserId,
        'Elena Vance',
        'SEED_SYSTEM',
        'Settings',
        'System',
        'INIT',
        'Initialized ExportDocs workspace with sample trade entities and documents',
      ]);
      await connExecute(conn, auditSql, [
        officerUserId,
        'Claire Beaumont',
        'ISSUE_DOCUMENT',
        'Documents',
        'PI',
        String(pi1Id),
        'Issued Proforma Invoice PI-2026-0001 (USD 32,670.00)',
      ]);
      await connExecute(conn, auditSql, [
        managerUserId,
        'Tariq Al-Mansoor',
        'CONVERT_PI_TO_CI',
        'Documents',
        'CI',
        String(ci1Id),
        'Converted PI-2026-0001 to Commercial Invoice CI-2026-0001',
      ]);
      await connExecute(conn, auditSql, [
        managerUserId,
        'Tariq Al-Mansoor',
        'CONVERT_CI_TO_PL',
        'Documents',
        'PL',
        String(pl1Id),
        'Converted CI-2026-0001 to Packing List PL-2026-0001',
      ]);

      // Ensure default product_units row exists for every seeded product
      const allProds = await connQueryOne<{ c: number }>(conn, 'SELECT COUNT(*) as c FROM products');
      if (Number(allProds?.c || 0) > 0) {
        await connExecute(
          conn,
          `INSERT IGNORE INTO product_units (product_id, unit_code, unit_price, net_weight_per_unit, gross_weight_per_unit, packaging_type, is_default)
           SELECT id, unit_code, default_unit_price, net_weight_per_unit, gross_weight_per_unit, packaging_type, 1
           FROM products WHERE deleted_at IS NULL`
        );
      }
    });
  }

  // Ensure multi-unit options exist on sample products (idempotent)
  const ensureProductUnit = async (
    sku: string,
    unitCode: string,
    unitPrice: number,
    netWt: number | null,
    grossWt: number | null,
    pkgType: string | null,
    isDefault = 0
  ) => {
    const prod = await queryOne<{ id: number }>(
      'SELECT id FROM products WHERE sku = ? AND deleted_at IS NULL',
      [sku]
    );
    if (!prod) return;
    await execute(
      `INSERT IGNORE INTO product_units (
        product_id, unit_code, unit_price, net_weight_per_unit, gross_weight_per_unit, packaging_type, is_default
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [prod.id, unitCode, unitPrice, netWt, grossWt, pkgType, isDefault]
    );
  };

  await ensureProductUnit('ETH-YIRG-G1-60', 'KG', 6.65, 1.0, 1.02, 'Bulk Vacuum Liner');
  await ensureProductUnit('ETH-YIRG-G1-60', 'PLT', 3900.0, 600.0, 628.0, '10-Bag Euro Pallet');
  await ensureProductUnit('ETH-YIRG-G1-60', 'MT', 6450.0, 1000.0, 1020.0, 'Bulk Container Liner');
  await ensureProductUnit('FS-VLV-DN80-SS', 'BOX', 2800.0, 49.0, 56.4, '2-Unit Export Crate');
  await ensureProductUnit('AE-INV-100K-3P', 'PLT', 19200.0, 296.0, 344.0, '4-Unit ISPM-15 Pallet');

  // Migrate any existing seeded/legacy rows referencing /src/assets/images/... into MySQL LONGBLOBs
  await migrateLegacyAssetImagesToBlobs();
}

async function migrateLegacyAssetImagesToBlobs(): Promise<void> {
  const companiesToMigrate = await query<{ id: number; logo_url: string | null }>(
    "SELECT id, logo_url FROM companies WHERE logo_blob IS NULL AND logo_url LIKE '/src/assets/images/%'"
  );
  for (const c of companiesToMigrate) {
    if (!c.logo_url) continue;
    const loaded = loadSeedImageBuffer(c.logo_url);
    if (!loaded) continue;
    const canonicalUrl = `/api/companies/${c.id}/logo?v=1`;
    await execute(
      `UPDATE companies
       SET logo_url = ?, logo_blob = ?, logo_mime_type = ?, logo_file_name = ?, logo_size_bytes = ?
       WHERE id = ?`,
      [canonicalUrl, loaded.buffer, loaded.mimeType, loaded.fileName, loaded.sizeBytes, c.id]
    );
    await execute("DELETE FROM company_logos WHERE company_id = ? AND asset_type = 'logo'", [c.id]);
    await execute(
      `INSERT INTO company_logos (company_id, asset_type, file_name, file_path, mime_type, size_bytes, image_blob)
       VALUES (?, 'logo', ?, NULL, ?, ?, ?)`,
      [c.id, loaded.fileName, loaded.mimeType, loaded.sizeBytes, loaded.buffer]
    );
  }

  const productsToMigrate = await query<{ id: number; image_url: string | null }>(
    "SELECT id, image_url FROM products WHERE image_blob IS NULL AND image_url LIKE '/src/assets/images/%'"
  );
  for (const p of productsToMigrate) {
    if (!p.image_url) continue;
    const loaded = loadSeedImageBuffer(p.image_url);
    if (!loaded) continue;
    const canonicalUrl = `/api/products/${p.id}/image?v=1`;
    await execute(
      `UPDATE products
       SET image_url = ?, image_blob = ?, image_mime_type = ?, image_file_name = ?, image_size_bytes = ?
       WHERE id = ?`,
      [canonicalUrl, loaded.buffer, loaded.mimeType, loaded.fileName, loaded.sizeBytes, p.id]
    );
  }

  // Update exporter snapshots on existing documents if they still reference /src/assets/images/...
  for (const table of ['proforma_invoices', 'commercial_invoices', 'packing_lists']) {
    const rows = await query<{ id: number; company_id: number; exporter_snapshot_json: string }>(
      `SELECT id, company_id, exporter_snapshot_json
       FROM ${table}
       WHERE exporter_snapshot_json LIKE '%/src/assets/images/%'`
    );
    for (const r of rows) {
      try {
        const snap = JSON.parse(r.exporter_snapshot_json);
        if (typeof snap?.logoUrl === 'string' && snap.logoUrl.startsWith('/src/assets/images/')) {
          snap.logoUrl = `/api/companies/${r.company_id}/logo?v=1`;
          await execute(`UPDATE ${table} SET exporter_snapshot_json = ? WHERE id = ?`, [
            JSON.stringify(snap),
            r.id,
          ]);
        }
      } catch {
        // ignore invalid JSON
      }
    }
  }
}
