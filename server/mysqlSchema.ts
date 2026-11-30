import { pool, markDbInitialized, isSqliteActive, getSqliteDb } from './db.ts';


const TABLE_DDL_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(191) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(160) NOT NULL,
    status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
    last_login_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,
    UNIQUE KEY uq_users_email (email),
    KEY idx_users_status_deleted (status, deleted_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS roles (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(120) NOT NULL,
    description VARCHAR(255) NOT NULL,
    is_system TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_roles_code (code)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS permissions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    module VARCHAR(64) NOT NULL,
    submodule VARCHAR(64) NOT NULL DEFAULT 'General',
    action VARCHAR(64) NOT NULL,
    description VARCHAR(255) NOT NULL,
    UNIQUE KEY uq_perm_module_sub_action (module, submodule, action)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS role_permissions (
    role_id BIGINT UNSIGNED NOT NULL,
    permission_id BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (role_id, permission_id),
    CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
    CONSTRAINT fk_rp_permission FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS user_roles (
    user_id BIGINT UNSIGNED NOT NULL,
    role_id BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (user_id, role_id),
    CONSTRAINT fk_ur_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_ur_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS refresh_tokens (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    token_hash VARCHAR(128) NOT NULL,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_refresh_token_hash (token_hash),
    KEY idx_refresh_user (user_id),
    CONSTRAINT fk_rt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS companies (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    tin VARCHAR(80) NOT NULL,
    logo_url LONGTEXT NULL,
    logo_blob LONGBLOB NULL,
    logo_mime_type VARCHAR(100) NULL,
    logo_file_name VARCHAR(255) NULL,
    logo_size_bytes INT UNSIGNED NULL,
    address VARCHAR(255) NOT NULL,
    city VARCHAR(100) NOT NULL,
    country VARCHAR(100) NOT NULL,
    email VARCHAR(191) NOT NULL,
    website VARCHAR(191) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,
    KEY idx_companies_deleted_name (deleted_at, name),
    KEY idx_companies_country (country),
    KEY idx_companies_tin (tin)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS company_phones (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    company_id BIGINT UNSIGNED NOT NULL,
    phone_number VARCHAR(50) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_company_phones_company_number (company_id, phone_number),
    KEY idx_company_phones_company (company_id),
    KEY idx_company_phones_number (phone_number),
    CONSTRAINT fk_company_phones_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS buyers (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    company_name VARCHAR(160) NOT NULL,
    tin VARCHAR(80) NOT NULL,
    city VARCHAR(100) NOT NULL,
    country VARCHAR(100) NOT NULL,
    email VARCHAR(191) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,
    KEY idx_buyers_deleted_company (deleted_at, company_name),
    KEY idx_buyers_country (country),
    KEY idx_buyers_tin (tin)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS buyer_phones (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    buyer_id BIGINT UNSIGNED NOT NULL,
    phone_number VARCHAR(50) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_buyer_phones_buyer_number (buyer_id, phone_number),
    KEY idx_buyer_phones_buyer (buyer_id),
    KEY idx_buyer_phones_number (phone_number),
    CONSTRAINT fk_buyer_phones_buyer FOREIGN KEY (buyer_id) REFERENCES buyers(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS product_categories (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    description VARCHAR(255) NULL,
    status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
    UNIQUE KEY uq_category_name (name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS units (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(20) NOT NULL,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(255) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    UNIQUE KEY uq_units_code (code)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS countries (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    iso2 CHAR(2) NOT NULL,
    iso3 CHAR(3) NOT NULL,
    name VARCHAR(120) NOT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    UNIQUE KEY uq_countries_iso2 (iso2),
    UNIQUE KEY uq_countries_name (name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS currencies (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(10) NOT NULL,
    name VARCHAR(100) NOT NULL,
    symbol VARCHAR(16) NOT NULL,
    decimal_places TINYINT UNSIGNED NOT NULL DEFAULT 2,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    UNIQUE KEY uq_currencies_code (code)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS products (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    product_code VARCHAR(32) NOT NULL,
    name VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    image_url LONGTEXT NULL,
    image_blob LONGBLOB NULL,
    image_mime_type VARCHAR(100) NULL,
    image_file_name VARCHAR(255) NULL,
    image_size_bytes INT UNSIGNED NULL,
    sku VARCHAR(80) NOT NULL,
    hs_code VARCHAR(30) NOT NULL,
    unit_code VARCHAR(20) NOT NULL,
    default_unit_price DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    default_currency VARCHAR(10) NOT NULL DEFAULT 'USD',
    country_of_origin VARCHAR(100) NOT NULL,
    brand VARCHAR(100) NULL,
    category_id BIGINT UNSIGNED NULL,
    net_weight_per_unit DECIMAL(15,4) NULL,
    gross_weight_per_unit DECIMAL(15,4) NULL,
    packaging_type VARCHAR(100) NULL,
    status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,
    UNIQUE KEY uq_products_code (product_code),
    UNIQUE KEY uq_products_sku (sku),
    KEY idx_products_category (category_id),
    KEY idx_products_status_deleted (status, deleted_at),
    CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES product_categories(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS product_units (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    product_id BIGINT UNSIGNED NOT NULL,
    unit_code VARCHAR(20) NOT NULL,
    unit_price DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    net_weight_per_unit DECIMAL(15,4) NULL,
    gross_weight_per_unit DECIMAL(15,4) NULL,
    packaging_type VARCHAR(100) NULL,
    is_default TINYINT(1) NOT NULL DEFAULT 0,
    UNIQUE KEY uq_product_unit (product_id, unit_code),
    KEY idx_pu_product (product_id),
    CONSTRAINT fk_pu_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS bank_accounts (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    account_code VARCHAR(32) NOT NULL,
    company_id BIGINT UNSIGNED NOT NULL,
    account_name VARCHAR(160) NOT NULL,
    account_number VARCHAR(80) NOT NULL,
    bank_name VARCHAR(160) NOT NULL,
    bank_address VARCHAR(255) NOT NULL,
    country VARCHAR(100) NOT NULL DEFAULT '',
    iban VARCHAR(80) NOT NULL DEFAULT '',
    swift_bic VARCHAR(32) NOT NULL DEFAULT '',
    branch_name VARCHAR(120) NULL,
    currency VARCHAR(10) NOT NULL DEFAULT 'USD',
    correspondent_bank VARCHAR(200) NULL,
    payment_instructions TEXT NULL,
    is_default TINYINT(1) NOT NULL DEFAULT 0,
    status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,
    UNIQUE KEY uq_bank_account_code (account_code),
    KEY idx_bank_company (company_id),
    KEY idx_bank_status_deleted (status, deleted_at),
    CONSTRAINT fk_bank_company FOREIGN KEY (company_id) REFERENCES companies(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS document_templates (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(140) NOT NULL,
    doc_type ENUM('PI', 'CI', 'PL') NOT NULL,
    orientation ENUM('portrait', 'landscape') NOT NULL DEFAULT 'portrait',
    logo_placement ENUM('left', 'center', 'right') NOT NULL DEFAULT 'left',
    header_title VARCHAR(140) NOT NULL,
    company_info_display_json TEXT NOT NULL,
    table_style VARCHAR(32) NOT NULL DEFAULT 'minimal',
    font_family VARCHAR(64) NOT NULL DEFAULT 'DM Sans',
    font_size INT UNSIGNED NOT NULL DEFAULT 10,
    primary_color VARCHAR(16) NOT NULL DEFAULT '#0F172A',
    accent_color VARCHAR(16) NOT NULL DEFAULT '#1D4ED8',
    margin_top INT UNSIGNED NOT NULL DEFAULT 42,
    margin_right INT UNSIGNED NOT NULL DEFAULT 40,
    margin_bottom INT UNSIGNED NOT NULL DEFAULT 48,
    margin_left INT UNSIGNED NOT NULL DEFAULT 40,
    signature_position VARCHAR(16) NOT NULL DEFAULT 'right',
    stamp_position VARCHAR(16) NOT NULL DEFAULT 'left',
    show_page_numbers TINYINT(1) NOT NULL DEFAULT 1,
    repeat_table_headers TINYINT(1) NOT NULL DEFAULT 1,
    default_terms TEXT NOT NULL,
    default_declaration TEXT NOT NULL,
    footer_notes TEXT NOT NULL,
    is_default TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_templates_doctype (doc_type, is_default)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS document_sequences (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    doc_type ENUM('PI', 'CI', 'PL') NOT NULL,
    prefix VARCHAR(24) NOT NULL,
    format_mask VARCHAR(64) NOT NULL DEFAULT '{PREFIX}-{YYYY}-{SEQ}',
    current_seq INT UNSIGNED NOT NULL DEFAULT 0,
    reset_yearly TINYINT(1) NOT NULL DEFAULT 1,
    last_year INT UNSIGNED NOT NULL DEFAULT 2026,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_seq_doc_type (doc_type)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS proforma_invoices (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    document_number VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'Draft',
    version INT UNSIGNED NOT NULL DEFAULT 1,
    company_id BIGINT UNSIGNED NOT NULL,
    buyer_id BIGINT UNSIGNED NOT NULL,
    bank_account_id BIGINT UNSIGNED NULL,
    template_id BIGINT UNSIGNED NULL,
    source_doc_type VARCHAR(8) NULL,
    source_doc_id BIGINT UNSIGNED NULL,
    issue_date VARCHAR(20) NOT NULL,
    expiry_date VARCHAR(20) NULL,
    estimated_shipment_date VARCHAR(20) NULL,
    buyer_reference VARCHAR(120) NULL,
    quotation_reference VARCHAR(120) NULL,
    export_reference VARCHAR(120) NULL,
    country_of_origin VARCHAR(100) NOT NULL,
    country_of_destination VARCHAR(100) NOT NULL,
    port_of_loading VARCHAR(120) NOT NULL,
    port_of_discharge VARCHAR(120) NOT NULL,
    place_of_delivery VARCHAR(160) NOT NULL,
    mode_of_transport VARCHAR(80) NOT NULL,
    incoterms VARCHAR(20) NOT NULL,
    payment_terms VARCHAR(255) NOT NULL,
    currency VARCHAR(10) NOT NULL,
    document_heading VARCHAR(120) NOT NULL DEFAULT 'PROFORMA INVOICE',
    section_order_json TEXT NOT NULL,
    hidden_sections_json TEXT NOT NULL,
    custom_fields_json LONGTEXT NOT NULL,
    exporter_snapshot_json LONGTEXT NOT NULL,
    buyer_snapshot_json LONGTEXT NOT NULL,
    bank_snapshot_json LONGTEXT NULL,
    subtotal DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    discount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    freight_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    insurance_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    other_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    other_charges_label VARCHAR(120) NOT NULL DEFAULT 'Other Charges',
    tax_rate DECIMAL(8,4) NOT NULL DEFAULT 0.0000,
    tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    grand_total DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    amount_in_words TEXT NOT NULL,
    notes TEXT NOT NULL,
    terms_and_conditions TEXT NOT NULL,
    created_by BIGINT UNSIGNED NOT NULL,
    approved_by BIGINT UNSIGNED NULL,
    approved_at DATETIME NULL,
    issued_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,
    UNIQUE KEY uq_pi_doc_number (document_number),
    KEY idx_pi_company (company_id),
    KEY idx_pi_buyer (buyer_id),
    KEY idx_pi_status (status),
    KEY idx_pi_issue_date (issue_date),
    KEY idx_pi_expiry_date (expiry_date),
    KEY idx_pi_deleted (deleted_at),
    CONSTRAINT fk_pi_company FOREIGN KEY (company_id) REFERENCES companies(id),
    CONSTRAINT fk_pi_buyer FOREIGN KEY (buyer_id) REFERENCES buyers(id),
    CONSTRAINT fk_pi_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL,
    CONSTRAINT fk_pi_template FOREIGN KEY (template_id) REFERENCES document_templates(id) ON DELETE SET NULL,
    CONSTRAINT fk_pi_created_by FOREIGN KEY (created_by) REFERENCES users(id),
    CONSTRAINT fk_pi_approved_by FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS proforma_invoice_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    proforma_invoice_id BIGINT UNSIGNED NOT NULL,
    line_order INT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NULL,
    product_name VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    hs_code VARCHAR(30) NOT NULL,
    country_of_origin VARCHAR(100) NOT NULL,
    quantity DECIMAL(15,4) NOT NULL,
    unit VARCHAR(20) NOT NULL,
    unit_price DECIMAL(15,4) NOT NULL,
    total_amount DECIMAL(15,2) NOT NULL,
    KEY idx_pii_pi (proforma_invoice_id),
    KEY idx_pii_product (product_id),
    CONSTRAINT fk_pii_pi FOREIGN KEY (proforma_invoice_id) REFERENCES proforma_invoices(id) ON DELETE CASCADE,
    CONSTRAINT fk_pii_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS commercial_invoices (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    document_number VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'Draft',
    version INT UNSIGNED NOT NULL DEFAULT 1,
    company_id BIGINT UNSIGNED NOT NULL,
    buyer_id BIGINT UNSIGNED NOT NULL,
    bank_account_id BIGINT UNSIGNED NULL,
    template_id BIGINT UNSIGNED NULL,
    source_doc_type VARCHAR(8) NULL,
    source_doc_id BIGINT UNSIGNED NULL,
    issue_date VARCHAR(20) NOT NULL,
    shipment_date VARCHAR(20) NULL,
    export_reference VARCHAR(120) NULL,
    proforma_reference VARCHAR(120) NULL,
    purchase_order_number VARCHAR(120) NULL,
    country_of_origin VARCHAR(100) NOT NULL,
    country_of_destination VARCHAR(100) NOT NULL,
    port_of_loading VARCHAR(120) NOT NULL,
    port_of_discharge VARCHAR(120) NOT NULL,
    place_of_delivery VARCHAR(160) NOT NULL,
    mode_of_transport VARCHAR(80) NOT NULL,
    incoterms VARCHAR(20) NOT NULL,
    payment_terms VARCHAR(255) NOT NULL,
    currency VARCHAR(10) NOT NULL,
    bill_of_lading_number VARCHAR(120) NULL,
    container_number VARCHAR(120) NULL,
    document_heading VARCHAR(120) NOT NULL DEFAULT 'COMMERCIAL INVOICE',
    section_order_json TEXT NOT NULL,
    hidden_sections_json TEXT NOT NULL,
    custom_fields_json LONGTEXT NOT NULL,
    exporter_snapshot_json LONGTEXT NOT NULL,
    buyer_snapshot_json LONGTEXT NOT NULL,
    bank_snapshot_json LONGTEXT NULL,
    subtotal DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    discount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    freight_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    insurance_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    other_charges DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    other_charges_label VARCHAR(120) NOT NULL DEFAULT 'Other Charges',
    tax_rate DECIMAL(8,4) NOT NULL DEFAULT 0.0000,
    tax_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    grand_total DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    amount_in_words TEXT NOT NULL,
    notes TEXT NOT NULL,
    terms_and_conditions TEXT NOT NULL,
    declaration_text TEXT NOT NULL,
    created_by BIGINT UNSIGNED NOT NULL,
    approved_by BIGINT UNSIGNED NULL,
    approved_at DATETIME NULL,
    issued_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,
    UNIQUE KEY uq_ci_doc_number (document_number),
    KEY idx_ci_company (company_id),
    KEY idx_ci_buyer (buyer_id),
    KEY idx_ci_status (status),
    KEY idx_ci_issue_date (issue_date),
    KEY idx_ci_deleted (deleted_at),
    CONSTRAINT fk_ci_company FOREIGN KEY (company_id) REFERENCES companies(id),
    CONSTRAINT fk_ci_buyer FOREIGN KEY (buyer_id) REFERENCES buyers(id),
    CONSTRAINT fk_ci_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL,
    CONSTRAINT fk_ci_template FOREIGN KEY (template_id) REFERENCES document_templates(id) ON DELETE SET NULL,
    CONSTRAINT fk_ci_created_by FOREIGN KEY (created_by) REFERENCES users(id),
    CONSTRAINT fk_ci_approved_by FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS commercial_invoice_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    commercial_invoice_id BIGINT UNSIGNED NOT NULL,
    line_order INT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NULL,
    product_name VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    hs_code VARCHAR(30) NOT NULL,
    country_of_origin VARCHAR(100) NOT NULL,
    quantity DECIMAL(15,4) NOT NULL,
    unit VARCHAR(20) NOT NULL,
    unit_price DECIMAL(15,4) NOT NULL,
    total_amount DECIMAL(15,2) NOT NULL,
    KEY idx_cii_ci (commercial_invoice_id),
    KEY idx_cii_product (product_id),
    CONSTRAINT fk_cii_ci FOREIGN KEY (commercial_invoice_id) REFERENCES commercial_invoices(id) ON DELETE CASCADE,
    CONSTRAINT fk_cii_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS packing_lists (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    document_number VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'Draft',
    version INT UNSIGNED NOT NULL DEFAULT 1,
    company_id BIGINT UNSIGNED NOT NULL,
    buyer_id BIGINT UNSIGNED NOT NULL,
    template_id BIGINT UNSIGNED NULL,
    source_doc_type VARCHAR(8) NULL,
    source_doc_id BIGINT UNSIGNED NULL,
    issue_date VARCHAR(20) NOT NULL,
    commercial_invoice_reference VARCHAR(120) NULL,
    proforma_reference VARCHAR(120) NULL,
    export_reference VARCHAR(120) NULL,
    country_of_origin VARCHAR(100) NOT NULL,
    country_of_destination VARCHAR(100) NOT NULL,
    port_of_loading VARCHAR(120) NOT NULL,
    port_of_discharge VARCHAR(120) NOT NULL,
    place_of_delivery VARCHAR(160) NOT NULL,
    mode_of_transport VARCHAR(80) NOT NULL,
    incoterms VARCHAR(20) NOT NULL,
    container_number VARCHAR(120) NULL,
    seal_number VARCHAR(120) NULL,
    bill_of_lading_number VARCHAR(120) NULL,
    document_heading VARCHAR(120) NOT NULL DEFAULT 'PACKING LIST',
    section_order_json TEXT NOT NULL,
    hidden_sections_json TEXT NOT NULL,
    custom_fields_json LONGTEXT NOT NULL,
    exporter_snapshot_json LONGTEXT NOT NULL,
    buyer_snapshot_json LONGTEXT NOT NULL,
    total_packages INT UNSIGNED NOT NULL DEFAULT 0,
    total_quantity DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    total_net_weight DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    total_gross_weight DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    total_volume_cbm DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    shipping_marks TEXT NOT NULL,
    handling_instructions TEXT NOT NULL,
    remarks TEXT NOT NULL,
    created_by BIGINT UNSIGNED NOT NULL,
    approved_by BIGINT UNSIGNED NULL,
    approved_at DATETIME NULL,
    issued_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,
    UNIQUE KEY uq_pl_doc_number (document_number),
    KEY idx_pl_company (company_id),
    KEY idx_pl_buyer (buyer_id),
    KEY idx_pl_status (status),
    KEY idx_pl_issue_date (issue_date),
    KEY idx_pl_deleted (deleted_at),
    CONSTRAINT fk_pl_company FOREIGN KEY (company_id) REFERENCES companies(id),
    CONSTRAINT fk_pl_buyer FOREIGN KEY (buyer_id) REFERENCES buyers(id),
    CONSTRAINT fk_pl_template FOREIGN KEY (template_id) REFERENCES document_templates(id) ON DELETE SET NULL,
    CONSTRAINT fk_pl_created_by FOREIGN KEY (created_by) REFERENCES users(id),
    CONSTRAINT fk_pl_approved_by FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS packing_list_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    packing_list_id BIGINT UNSIGNED NOT NULL,
    line_order INT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NULL,
    product_name VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    hs_code VARCHAR(30) NOT NULL,
    package_number VARCHAR(64) NOT NULL DEFAULT '',
    packaging_type VARCHAR(80) NOT NULL DEFAULT '',
    number_of_packages INT UNSIGNED NOT NULL DEFAULT 1,
    quantity DECIMAL(15,4) NOT NULL,
    unit VARCHAR(20) NOT NULL,
    net_weight DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    gross_weight DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    dimensions VARCHAR(120) NOT NULL DEFAULT '',
    volume_cbm DECIMAL(15,4) NOT NULL DEFAULT 0.0000,
    KEY idx_pli_pl (packing_list_id),
    KEY idx_pli_product (product_id),
    CONSTRAINT fk_pli_pl FOREIGN KEY (packing_list_id) REFERENCES packing_lists(id) ON DELETE CASCADE,
    CONSTRAINT fk_pli_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS document_revisions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    doc_type VARCHAR(8) NOT NULL,
    document_id BIGINT UNSIGNED NOT NULL,
    version INT UNSIGNED NOT NULL,
    action VARCHAR(80) NOT NULL,
    summary TEXT NOT NULL,
    changed_by BIGINT UNSIGNED NOT NULL,
    snapshot_json LONGTEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_revisions_doc (doc_type, document_id),
    CONSTRAINT fk_rev_user FOREIGN KEY (changed_by) REFERENCES users(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS document_approvals (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    doc_type VARCHAR(8) NOT NULL,
    document_id BIGINT UNSIGNED NOT NULL,
    decision VARCHAR(32) NOT NULL,
    comment TEXT NULL,
    decided_by BIGINT UNSIGNED NOT NULL,
    decided_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_approvals_doc (doc_type, document_id),
    CONSTRAINT fk_app_user FOREIGN KEY (decided_by) REFERENCES users(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS document_attachments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    doc_type VARCHAR(8) NOT NULL,
    document_id BIGINT UNSIGNED NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_path VARCHAR(500) NULL,
    mime_type VARCHAR(100) NOT NULL,
    size_bytes INT UNSIGNED NOT NULL,
    file_blob LONGBLOB NULL,
    uploaded_by BIGINT UNSIGNED NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_attach_doc (doc_type, document_id),
    CONSTRAINT fk_att_user FOREIGN KEY (uploaded_by) REFERENCES users(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS app_images (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    entity_type VARCHAR(40) NOT NULL DEFAULT 'general',
    entity_id BIGINT UNSIGNED NULL,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    size_bytes INT UNSIGNED NOT NULL,
    image_blob LONGBLOB NOT NULL,
    created_by BIGINT UNSIGNED NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_app_images_entity (entity_type, entity_id),
    CONSTRAINT fk_app_images_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NULL,
    user_name VARCHAR(160) NULL,
    action VARCHAR(64) NOT NULL,
    module VARCHAR(64) NOT NULL,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(64) NOT NULL,
    details TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_audit_module (module, created_at),
    KEY idx_audit_user (user_id),
    CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS activity_logs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NULL,
    user_name VARCHAR(160) NULL,
    user_email VARCHAR(191) NULL,
    action VARCHAR(64) NOT NULL,
    module VARCHAR(64) NOT NULL,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(64) NOT NULL,
    entity_label VARCHAR(191) NULL,
    description TEXT NOT NULL,
    metadata_json LONGTEXT NULL,
    ip_address VARCHAR(64) NULL,
    user_agent VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_activity_created (created_at),
    KEY idx_activity_user (user_id, created_at),
    KEY idx_activity_module_action (module, action),
    KEY idx_activity_entity (entity_type, entity_id),
    CONSTRAINT fk_activity_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS system_settings (
    setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
    value_json LONGTEXT NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

const STORED_PROCEDURES: Array<{ name: string; createSql: string }> = [
  {
    name: 'sp_log_audit',
    createSql: `CREATE PROCEDURE sp_log_audit(
      IN p_user_id BIGINT UNSIGNED,
      IN p_user_name VARCHAR(160),
      IN p_action VARCHAR(64),
      IN p_module VARCHAR(64),
      IN p_entity_type VARCHAR(64),
      IN p_entity_id VARCHAR(64),
      IN p_details TEXT
    )
    BEGIN
      INSERT INTO audit_logs (user_id, user_name, action, module, entity_type, entity_id, details)
      VALUES (p_user_id, COALESCE(p_user_name, 'System'), p_action, p_module, p_entity_type, p_entity_id, p_details);
    END`,
  },
  {
    name: 'sp_log_activity',
    createSql: `CREATE PROCEDURE sp_log_activity(
      IN p_user_id BIGINT UNSIGNED,
      IN p_user_name VARCHAR(160),
      IN p_user_email VARCHAR(191),
      IN p_action VARCHAR(64),
      IN p_module VARCHAR(64),
      IN p_entity_type VARCHAR(64),
      IN p_entity_id VARCHAR(64),
      IN p_entity_label VARCHAR(191),
      IN p_description TEXT,
      IN p_metadata_json LONGTEXT,
      IN p_ip_address VARCHAR(64),
      IN p_user_agent VARCHAR(255)
    )
    BEGIN
      INSERT INTO activity_logs (
        user_id, user_name, user_email, action, module,
        entity_type, entity_id, entity_label, description,
        metadata_json, ip_address, user_agent
      ) VALUES (
        p_user_id,
        COALESCE(p_user_name, 'System'),
        p_user_email,
        p_action,
        p_module,
        p_entity_type,
        p_entity_id,
        p_entity_label,
        p_description,
        p_metadata_json,
        p_ip_address,
        p_user_agent
      );
    END`,
  },
  {
    name: 'sp_generate_next_document_number',
    createSql: `CREATE PROCEDURE sp_generate_next_document_number(
      IN p_doc_type VARCHAR(8)
    )
    BEGIN
      DECLARE v_prefix VARCHAR(24);
      DECLARE v_mask VARCHAR(64);
      DECLARE v_seq INT UNSIGNED;
      DECLARE v_reset TINYINT(1);
      DECLARE v_last_year INT UNSIGNED;
      DECLARE v_year INT UNSIGNED;
      DECLARE v_month VARCHAR(4);
      DECLARE v_padded VARCHAR(16);
      DECLARE v_result VARCHAR(64);

      DECLARE EXIT HANDLER FOR SQLEXCEPTION
      BEGIN
        ROLLBACK;
        RESIGNAL;
      END;

      SET v_year = YEAR(CURDATE());
      SET v_month = LPAD(MONTH(CURDATE()), 2, '0');

      START TRANSACTION;

      SELECT prefix, format_mask, current_seq, reset_yearly, last_year
      INTO v_prefix, v_mask, v_seq, v_reset, v_last_year
      FROM document_sequences
      WHERE doc_type = p_doc_type
      FOR UPDATE;

      IF v_prefix IS NULL THEN
        INSERT INTO document_sequences (doc_type, prefix, format_mask, current_seq, reset_yearly, last_year)
        VALUES (p_doc_type, p_doc_type, '{PREFIX}-{YYYY}-{SEQ}', 1, 1, v_year);
        SET v_prefix = p_doc_type;
        SET v_mask = '{PREFIX}-{YYYY}-{SEQ}';
        SET v_seq = 1;
      ELSE
        IF v_reset = 1 AND v_last_year <> v_year THEN
          SET v_seq = 1;
        ELSE
          SET v_seq = v_seq + 1;
        END IF;

        UPDATE document_sequences
        SET current_seq = v_seq, last_year = v_year, updated_at = NOW()
        WHERE doc_type = p_doc_type;
      END IF;

      COMMIT;

      SET v_padded = LPAD(v_seq, 4, '0');
      SET v_result = REPLACE(v_mask, '{PREFIX}', v_prefix);
      SET v_result = REPLACE(v_result, '{YYYY}', CAST(v_year AS CHAR));
      SET v_result = REPLACE(v_result, '{MM}', v_month);
      SET v_result = REPLACE(v_result, '{SEQ}', v_padded);

      SELECT v_result AS documentNumber;
    END`,
  },
  {
    name: 'sp_transition_document_status',
    createSql: `CREATE PROCEDURE sp_transition_document_status(
      IN p_doc_type VARCHAR(8),
      IN p_doc_id BIGINT UNSIGNED,
      IN p_action VARCHAR(20),
      IN p_user_id BIGINT UNSIGNED,
      IN p_user_name VARCHAR(160),
      IN p_comment TEXT
    )
    BEGIN
      DECLARE v_new_status VARCHAR(32);
      DECLARE v_doc_number VARCHAR(64);
      DECLARE v_affected INT DEFAULT 0;

      DECLARE EXIT HANDLER FOR SQLEXCEPTION
      BEGIN
        ROLLBACK;
        RESIGNAL;
      END;

      IF p_action = 'submit' THEN
        SET v_new_status = 'Pending Approval';
      ELSEIF p_action = 'approve' THEN
        SET v_new_status = 'Approved';
      ELSEIF p_action = 'reject' THEN
        SET v_new_status = 'Draft';
      ELSEIF p_action = 'issue' THEN
        SET v_new_status = 'Issued';
      ELSEIF p_action = 'cancel' THEN
        SET v_new_status = 'Cancelled';
      ELSE
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Unsupported status action';
      END IF;

      START TRANSACTION;

      IF p_doc_type = 'PI' THEN
        SELECT document_number INTO v_doc_number FROM proforma_invoices WHERE id = p_doc_id AND deleted_at IS NULL FOR UPDATE;
        IF v_doc_number IS NULL THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Document not found';
        END IF;
        IF p_action = 'approve' THEN
          UPDATE proforma_invoices SET status = v_new_status, approved_by = p_user_id, approved_at = NOW(), updated_at = NOW() WHERE id = p_doc_id;
        ELSEIF p_action = 'issue' THEN
          UPDATE proforma_invoices SET status = v_new_status, issued_at = NOW(), approved_by = COALESCE(approved_by, p_user_id), approved_at = COALESCE(approved_at, NOW()), updated_at = NOW() WHERE id = p_doc_id;
        ELSE
          UPDATE proforma_invoices SET status = v_new_status, updated_at = NOW() WHERE id = p_doc_id;
        END IF;
        SET v_affected = ROW_COUNT();
      ELSEIF p_doc_type = 'CI' THEN
        SELECT document_number INTO v_doc_number FROM commercial_invoices WHERE id = p_doc_id AND deleted_at IS NULL FOR UPDATE;
        IF v_doc_number IS NULL THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Document not found';
        END IF;
        IF p_action = 'approve' THEN
          UPDATE commercial_invoices SET status = v_new_status, approved_by = p_user_id, approved_at = NOW(), updated_at = NOW() WHERE id = p_doc_id;
        ELSEIF p_action = 'issue' THEN
          UPDATE commercial_invoices SET status = v_new_status, issued_at = NOW(), approved_by = COALESCE(approved_by, p_user_id), approved_at = COALESCE(approved_at, NOW()), updated_at = NOW() WHERE id = p_doc_id;
        ELSE
          UPDATE commercial_invoices SET status = v_new_status, updated_at = NOW() WHERE id = p_doc_id;
        END IF;
        SET v_affected = ROW_COUNT();
      ELSEIF p_doc_type = 'PL' THEN
        SELECT document_number INTO v_doc_number FROM packing_lists WHERE id = p_doc_id AND deleted_at IS NULL FOR UPDATE;
        IF v_doc_number IS NULL THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Document not found';
        END IF;
        IF p_action = 'approve' THEN
          UPDATE packing_lists SET status = v_new_status, approved_by = p_user_id, approved_at = NOW(), updated_at = NOW() WHERE id = p_doc_id;
        ELSEIF p_action = 'issue' THEN
          UPDATE packing_lists SET status = v_new_status, issued_at = NOW(), approved_by = COALESCE(approved_by, p_user_id), approved_at = COALESCE(approved_at, NOW()), updated_at = NOW() WHERE id = p_doc_id;
        ELSE
          UPDATE packing_lists SET status = v_new_status, updated_at = NOW() WHERE id = p_doc_id;
        END IF;
        SET v_affected = ROW_COUNT();
      ELSE
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid document type';
      END IF;

      IF p_action = 'approve' THEN
        INSERT INTO document_approvals (doc_type, document_id, decision, comment, decided_by)
        VALUES (p_doc_type, p_doc_id, 'Approved', p_comment, p_user_id);
      ELSEIF p_action = 'reject' THEN
        INSERT INTO document_approvals (doc_type, document_id, decision, comment, decided_by)
        VALUES (p_doc_type, p_doc_id, 'Rejected', p_comment, p_user_id);
      END IF;

      INSERT INTO audit_logs (user_id, user_name, action, module, entity_type, entity_id, details)
      VALUES (p_user_id, COALESCE(p_user_name, 'System'), CONCAT('DOC_', UPPER(p_action)), 'Documents', p_doc_type, CAST(p_doc_id AS CHAR), CONCAT(v_doc_number, ' transitioned to ', v_new_status));

      INSERT INTO activity_logs (user_id, user_name, user_email, action, module, entity_type, entity_id, entity_label, description, metadata_json)
      VALUES (
        p_user_id,
        COALESCE(p_user_name, 'System'),
        (SELECT email FROM users WHERE id = p_user_id LIMIT 1),
        CONCAT('DOC_', UPPER(p_action)),
        'Documents',
        p_doc_type,
        CAST(p_doc_id AS CHAR),
        v_doc_number,
        CONCAT(v_doc_number, ' transitioned to ', v_new_status),
        JSON_OBJECT('documentNumber', v_doc_number, 'newStatus', v_new_status, 'comment', p_comment)
      );

      COMMIT;

      SELECT v_doc_number AS documentNumber, v_new_status AS newStatus, v_affected AS affectedRows;
    END`,
  },
  {
    name: 'sp_soft_delete_document',
    createSql: `CREATE PROCEDURE sp_soft_delete_document(
      IN p_doc_type VARCHAR(8),
      IN p_doc_id BIGINT UNSIGNED,
      IN p_user_id BIGINT UNSIGNED,
      IN p_user_name VARCHAR(160)
    )
    BEGIN
      DECLARE v_doc_number VARCHAR(64);

      DECLARE EXIT HANDLER FOR SQLEXCEPTION
      BEGIN
        ROLLBACK;
        RESIGNAL;
      END;

      START TRANSACTION;

      IF p_doc_type = 'PI' THEN
        SELECT document_number INTO v_doc_number FROM proforma_invoices WHERE id = p_doc_id AND deleted_at IS NULL FOR UPDATE;
        IF v_doc_number IS NULL THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Document not found';
        END IF;
        UPDATE proforma_invoices SET deleted_at = NOW(), updated_at = NOW() WHERE id = p_doc_id;
      ELSEIF p_doc_type = 'CI' THEN
        SELECT document_number INTO v_doc_number FROM commercial_invoices WHERE id = p_doc_id AND deleted_at IS NULL FOR UPDATE;
        IF v_doc_number IS NULL THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Document not found';
        END IF;
        UPDATE commercial_invoices SET deleted_at = NOW(), updated_at = NOW() WHERE id = p_doc_id;
      ELSEIF p_doc_type = 'PL' THEN
        SELECT document_number INTO v_doc_number FROM packing_lists WHERE id = p_doc_id AND deleted_at IS NULL FOR UPDATE;
        IF v_doc_number IS NULL THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Document not found';
        END IF;
        UPDATE packing_lists SET deleted_at = NOW(), updated_at = NOW() WHERE id = p_doc_id;
      ELSE
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid document type';
      END IF;

      INSERT INTO audit_logs (user_id, user_name, action, module, entity_type, entity_id, details)
      VALUES (p_user_id, COALESCE(p_user_name, 'System'), 'DELETE_DOCUMENT', 'Documents', p_doc_type, CAST(p_doc_id AS CHAR), CONCAT('Deleted ', p_doc_type, ' ', v_doc_number));

      INSERT INTO activity_logs (user_id, user_name, user_email, action, module, entity_type, entity_id, entity_label, description, metadata_json)
      VALUES (
        p_user_id,
        COALESCE(p_user_name, 'System'),
        (SELECT email FROM users WHERE id = p_user_id LIMIT 1),
        'DELETE_DOCUMENT',
        'Documents',
        p_doc_type,
        CAST(p_doc_id AS CHAR),
        v_doc_number,
        CONCAT('Deleted ', p_doc_type, ' ', v_doc_number),
        JSON_OBJECT('docType', p_doc_type, 'documentNumber', v_doc_number)
      );

      COMMIT;

      SELECT v_doc_number AS documentNumber;
    END`,
  },
  {
    name: 'sp_get_dashboard_kpis',
    createSql: `CREATE PROCEDURE sp_get_dashboard_kpis(
      IN p_company_id BIGINT UNSIGNED,
      IN p_date_from VARCHAR(20),
      IN p_date_to VARCHAR(20)
    )
    BEGIN
      DECLARE v_month_prefix VARCHAR(7);
      SET v_month_prefix = DATE_FORMAT(CURDATE(), '%Y-%m');

      SELECT
        COUNT(*) AS totalDocs,
        SUM(CASE WHEN doc_type = 'PI' THEN 1 ELSE 0 END) AS totalPI,
        SUM(CASE WHEN doc_type = 'CI' THEN 1 ELSE 0 END) AS totalCI,
        SUM(CASE WHEN doc_type = 'PL' THEN 1 ELSE 0 END) AS totalPL,
        SUM(CASE WHEN status = 'Pending Approval' THEN 1 ELSE 0 END) AS pendingApproval,
        SUM(CASE WHEN status IN ('Approved', 'Issued') THEN 1 ELSE 0 END) AS approvedDocs,
        SUM(CASE WHEN LEFT(COALESCE(DATE_FORMAT(created_at, '%Y-%m-%d'), issue_date), 7) = v_month_prefix THEN 1 ELSE 0 END) AS docsThisMonth,
        (SELECT COUNT(*) FROM buyers WHERE deleted_at IS NULL) AS activeBuyers
      FROM (
        SELECT 'PI' AS doc_type, company_id, status, issue_date, created_at FROM proforma_invoices WHERE deleted_at IS NULL
        UNION ALL
        SELECT 'CI' AS doc_type, company_id, status, issue_date, created_at FROM commercial_invoices WHERE deleted_at IS NULL
        UNION ALL
        SELECT 'PL' AS doc_type, company_id, status, issue_date, created_at FROM packing_lists WHERE deleted_at IS NULL
      ) AS all_docs
      WHERE (p_company_id IS NULL OR company_id = p_company_id)
        AND (p_date_from IS NULL OR p_date_from = '' OR issue_date >= p_date_from)
        AND (p_date_to IS NULL OR p_date_to = '' OR issue_date <= p_date_to);
    END`,
  },
];

const TRIGGERS: Array<{ name: string; createSql: string }> = [
  {
    name: 'trg_pi_before_insert',
    createSql: `CREATE TRIGGER trg_pi_before_insert
    BEFORE INSERT ON proforma_invoices
    FOR EACH ROW
    BEGIN
      IF NEW.subtotal < 0 OR NEW.grand_total < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Proforma Invoice amounts cannot be negative';
      END IF;
    END`,
  },
  {
    name: 'trg_ci_before_insert',
    createSql: `CREATE TRIGGER trg_ci_before_insert
    BEFORE INSERT ON commercial_invoices
    FOR EACH ROW
    BEGIN
      IF NEW.subtotal < 0 OR NEW.grand_total < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Commercial Invoice amounts cannot be negative';
      END IF;
    END`,
  },
  {
    name: 'trg_pl_before_insert',
    createSql: `CREATE TRIGGER trg_pl_before_insert
    BEFORE INSERT ON packing_lists
    FOR EACH ROW
    BEGIN
      IF NEW.total_net_weight < 0 OR NEW.total_gross_weight < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Packing List weights cannot be negative';
      END IF;
    END`,
  },
  {
    name: 'trg_products_before_insert',
    createSql: `CREATE TRIGGER trg_products_before_insert
    BEFORE INSERT ON products
    FOR EACH ROW
    BEGIN
      IF NEW.default_unit_price < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Product default unit price cannot be negative';
      END IF;
      SET NEW.unit_code = UPPER(TRIM(NEW.unit_code));
    END`,
  },
  {
    name: 'trg_products_before_update',
    createSql: `CREATE TRIGGER trg_products_before_update
    BEFORE UPDATE ON products
    FOR EACH ROW
    BEGIN
      IF NEW.default_unit_price < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Product default unit price cannot be negative';
      END IF;
      SET NEW.unit_code = UPPER(TRIM(NEW.unit_code));
    END`,
  },
];

async function ensureColumn(
  conn: any,
  tableName: string,
  columnName: string,
  definitionSql: string
): Promise<void> {
  const [rows] = await conn.query(
    `SELECT COLUMN_NAME, IS_NULLABLE
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    await conn.query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definitionSql}`);
  }
}

async function ensureBlobSchemaMigrations(conn: any): Promise<void> {
  // Companies logo BLOB columns
  await ensureColumn(conn, 'companies', 'logo_blob', 'LONGBLOB NULL AFTER logo_url');
  await ensureColumn(conn, 'companies', 'logo_mime_type', 'VARCHAR(100) NULL AFTER logo_blob');
  await ensureColumn(conn, 'companies', 'logo_file_name', 'VARCHAR(255) NULL AFTER logo_mime_type');
  await ensureColumn(conn, 'companies', 'logo_size_bytes', 'INT UNSIGNED NULL AFTER logo_file_name');

  // Company logos BLOB column & nullable file_path
  await ensureColumn(conn, 'company_logos', 'file_name', 'VARCHAR(255) NULL AFTER asset_type');
  await ensureColumn(conn, 'company_logos', 'image_blob', 'LONGBLOB NULL AFTER size_bytes');
  await ensureColumn(
    conn,
    'company_logos',
    'updated_at',
    'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at'
  );
  await conn.query('ALTER TABLE `company_logos` MODIFY COLUMN `file_path` VARCHAR(255) NULL');
  await conn.query('ALTER TABLE `company_logos` MODIFY COLUMN `mime_type` VARCHAR(100) NOT NULL');

  // Products image BLOB columns
  await ensureColumn(conn, 'products', 'image_blob', 'LONGBLOB NULL AFTER image_url');
  await ensureColumn(conn, 'products', 'image_mime_type', 'VARCHAR(100) NULL AFTER image_blob');
  await ensureColumn(conn, 'products', 'image_file_name', 'VARCHAR(255) NULL AFTER image_mime_type');
  await ensureColumn(conn, 'products', 'image_size_bytes', 'INT UNSIGNED NULL AFTER image_file_name');

  // Document attachments BLOB column & nullable file_path
  await ensureColumn(conn, 'document_attachments', 'file_blob', 'LONGBLOB NULL AFTER size_bytes');
  await ensureColumn(
    conn,
    'document_attachments',
    'updated_at',
    'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at'
  );
  await conn.query('ALTER TABLE `document_attachments` MODIFY COLUMN `file_path` VARCHAR(500) NULL');
}

async function columnExists(conn: any, tableName: string, columnName: string): Promise<boolean> {
  const [rows] = await conn.query(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function indexExists(conn: any, tableName: string, indexName: string): Promise<boolean> {
  const [rows] = await conn.query(
    `SELECT INDEX_NAME
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [tableName, indexName]
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function ensureBuyerSchemaMigrations(conn: any): Promise<void> {
  // 1. Ensure `tin` column exists and migrate legacy `tax_registration_number`
  await ensureColumn(conn, 'buyers', 'tin', "VARCHAR(80) NOT NULL DEFAULT '' AFTER company_name");

  if (await columnExists(conn, 'buyers', 'tax_registration_number')) {
    await conn.query(
      "UPDATE buyers SET tin = COALESCE(NULLIF(TRIM(tin), ''), NULLIF(TRIM(tax_registration_number), ''), '')"
    );
  }

  // 2. Migrate legacy `phone` and `alt_phone` values into `buyer_phones` 1:N table
  if (await columnExists(conn, 'buyers', 'phone')) {
    await conn.query(
      `INSERT IGNORE INTO buyer_phones (buyer_id, phone_number)
       SELECT id, TRIM(phone) FROM buyers WHERE phone IS NOT NULL AND TRIM(phone) <> ''`
    );
  }
  if (await columnExists(conn, 'buyers', 'alt_phone')) {
    await conn.query(
      `INSERT IGNORE INTO buyer_phones (buyer_id, phone_number)
       SELECT id, TRIM(alt_phone) FROM buyers WHERE alt_phone IS NOT NULL AND TRIM(alt_phone) <> ''`
    );
  }

  // 3. Drop obsolete indexes on `buyers`
  for (const idx of ['uq_buyers_code', 'idx_buyers_status_deleted']) {
    if (await indexExists(conn, 'buyers', idx)) {
      await conn.query(`ALTER TABLE \`buyers\` DROP INDEX \`${idx}\``);
    }
  }

  // 4. Drop obsolete columns on `buyers` after data migration
  const obsoleteBuyerCols = [
    'buyer_code',
    'contact_person',
    'address',
    'state_province',
    'postal_code',
    'phone',
    'alt_phone',
    'website',
    'tax_registration_number',
    'buyer_reference_number',
    'notes',
    'status',
  ];
  for (const col of obsoleteBuyerCols) {
    if (await columnExists(conn, 'buyers', col)) {
      await conn.query(`ALTER TABLE \`buyers\` DROP COLUMN \`${col}\``);
    }
  }

  // 5. Ensure required indexes exist on `buyers`
  if (!(await indexExists(conn, 'buyers', 'idx_buyers_deleted_company'))) {
    await conn.query('ALTER TABLE `buyers` ADD INDEX `idx_buyers_deleted_company` (`deleted_at`, `company_name`)');
  }
  if (!(await indexExists(conn, 'buyers', 'idx_buyers_country'))) {
    await conn.query('ALTER TABLE `buyers` ADD INDEX `idx_buyers_country` (`country`)');
  }
  if (!(await indexExists(conn, 'buyers', 'idx_buyers_tin'))) {
    await conn.query('ALTER TABLE `buyers` ADD INDEX `idx_buyers_tin` (`tin`)');
  }
}

async function ensureCompanySchemaMigrations(conn: any): Promise<void> {
  // 1. Migrate legacy `phone` and `alt_phone` into `company_phones`
  if (await columnExists(conn, 'companies', 'phone')) {
    await conn.query(
      `INSERT IGNORE INTO company_phones (company_id, phone_number)
       SELECT id, TRIM(phone) FROM companies WHERE phone IS NOT NULL AND TRIM(phone) <> ''`
    );
  }
  if (await columnExists(conn, 'companies', 'alt_phone')) {
    await conn.query(
      `INSERT IGNORE INTO company_phones (company_id, phone_number)
       SELECT id, TRIM(alt_phone) FROM companies WHERE alt_phone IS NOT NULL AND TRIM(alt_phone) <> ''`
    );
  }

  // 2. Drop obsolete indexes on `companies`
  for (const idx of ['uq_companies_code', 'idx_companies_status_deleted']) {
    if (await indexExists(conn, 'companies', idx)) {
      await conn.query(`ALTER TABLE \`companies\` DROP INDEX \`${idx}\``);
    }
  }

  // 3. Drop obsolete columns on `companies`
  const obsoleteCompCols = [
    'company_code',
    'registration_number',
    'export_license_number',
    'postal_code',
    'phone',
    'alt_phone',
    'description',
    'default_currency',
    'signatory_name',
    'signatory_position',
    'stamp_url',
    'signature_url',
    'status',
  ];
  for (const col of obsoleteCompCols) {
    if (await columnExists(conn, 'companies', col)) {
      await conn.query(`ALTER TABLE \`companies\` DROP COLUMN \`${col}\``);
    }
  }

  // 4. Ensure indexes exist on `companies`
  if (!(await indexExists(conn, 'companies', 'idx_companies_deleted_name'))) {
    await conn.query('ALTER TABLE `companies` ADD INDEX `idx_companies_deleted_name` (`deleted_at`, `name`)');
  }
  if (!(await indexExists(conn, 'companies', 'idx_companies_country'))) {
    await conn.query('ALTER TABLE `companies` ADD INDEX `idx_companies_country` (`country`)');
  }
  if (!(await indexExists(conn, 'companies', 'idx_companies_tin'))) {
    await conn.query('ALTER TABLE `companies` ADD INDEX `idx_companies_tin` (`tin`)');
  }
}

async function ensureDocumentSchemaMigrations(conn: any): Promise<void> {
  await ensureColumn(conn, 'proforma_invoices', 'export_reference', 'VARCHAR(120) NULL AFTER quotation_reference');
  if (!(await indexExists(conn, 'proforma_invoices', 'idx_pi_export_ref'))) {
    await conn.query('ALTER TABLE `proforma_invoices` ADD INDEX `idx_pi_export_ref` (`export_reference`)');
  }
  if (!(await indexExists(conn, 'commercial_invoices', 'idx_ci_export_ref'))) {
    await conn.query('ALTER TABLE `commercial_invoices` ADD INDEX `idx_ci_export_ref` (`export_reference`)');
  }
  if (!(await indexExists(conn, 'packing_lists', 'idx_pl_export_ref'))) {
    await conn.query('ALTER TABLE `packing_lists` ADD INDEX `idx_pl_export_ref` (`export_reference`)');
  }
}

export const SQLITE_TABLE_DDL_STATEMENTS: string[] = [
  'CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, full_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT "Active", last_login_at TEXT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT NULL)',
  'CREATE TABLE IF NOT EXISTS roles (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL, is_system INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS permissions (id INTEGER PRIMARY KEY AUTOINCREMENT, module TEXT NOT NULL, submodule TEXT NOT NULL DEFAULT "General", action TEXT NOT NULL, description TEXT NOT NULL, UNIQUE(module, submodule, action))',
  'CREATE TABLE IF NOT EXISTS role_permissions (role_id INTEGER NOT NULL, permission_id INTEGER NOT NULL, PRIMARY KEY (role_id, permission_id))',
  'CREATE TABLE IF NOT EXISTS user_roles (user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id))',
  'CREATE TABLE IF NOT EXISTS refresh_tokens (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, revoked_at TEXT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS companies (id INTEGER PRIMARY KEY AUTOINCREMENT, company_code TEXT NULL, name TEXT NOT NULL, tin TEXT NOT NULL DEFAULT "", registration_number TEXT NULL, export_license_number TEXT NULL, logo_url TEXT NULL, logo_blob BLOB NULL, logo_mime_type TEXT NULL, logo_file_name TEXT NULL, logo_size_bytes INTEGER NULL, address TEXT NOT NULL, city TEXT NOT NULL, country TEXT NOT NULL, postal_code TEXT NULL, phone TEXT NULL, alt_phone TEXT NULL, email TEXT NOT NULL, website TEXT NULL, description TEXT NULL, default_currency TEXT NULL, signatory_name TEXT NULL, signatory_position TEXT NULL, stamp_url TEXT NULL, signature_url TEXT NULL, status TEXT NOT NULL DEFAULT "Active", created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT NULL)',
  'CREATE TABLE IF NOT EXISTS company_logos (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, asset_type TEXT NOT NULL DEFAULT "logo", file_name TEXT NULL, file_path TEXT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NULL, image_blob BLOB NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS company_phones (id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, phone_number TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(company_id, phone_number))',
  'CREATE TABLE IF NOT EXISTS buyers (id INTEGER PRIMARY KEY AUTOINCREMENT, company_name TEXT NOT NULL, tin TEXT NOT NULL DEFAULT "", city TEXT NOT NULL, country TEXT NOT NULL, email TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT NULL)',
  'CREATE TABLE IF NOT EXISTS buyer_phones (id INTEGER PRIMARY KEY AUTOINCREMENT, buyer_id INTEGER NOT NULL, phone_number TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(buyer_id, phone_number))',
  'CREATE TABLE IF NOT EXISTS product_categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, description TEXT NULL, status TEXT NOT NULL DEFAULT "Active")',
  'CREATE TABLE IF NOT EXISTS units (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NULL, is_active INTEGER NOT NULL DEFAULT 1)',
  'CREATE TABLE IF NOT EXISTS countries (id INTEGER PRIMARY KEY AUTOINCREMENT, iso2 TEXT NOT NULL UNIQUE, iso3 TEXT NOT NULL, name TEXT NOT NULL UNIQUE, is_active INTEGER NOT NULL DEFAULT 1)',
  'CREATE TABLE IF NOT EXISTS currencies (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, symbol TEXT NOT NULL, decimal_places INTEGER NOT NULL DEFAULT 2, is_active INTEGER NOT NULL DEFAULT 1)',
  'CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY AUTOINCREMENT, product_code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL, image_url TEXT NULL, image_blob BLOB NULL, image_mime_type TEXT NULL, image_file_name TEXT NULL, image_size_bytes INTEGER NULL, sku TEXT NOT NULL UNIQUE, hs_code TEXT NOT NULL, unit_code TEXT NOT NULL, default_unit_price REAL NOT NULL DEFAULT 0.0000, default_currency TEXT NOT NULL DEFAULT "USD", country_of_origin TEXT NOT NULL, brand TEXT NULL, category_id INTEGER NULL, net_weight_per_unit REAL NULL, gross_weight_per_unit REAL NULL, packaging_type TEXT NULL, status TEXT NOT NULL DEFAULT "Active", created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT NULL)',
  'CREATE TABLE IF NOT EXISTS product_units (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, unit_code TEXT NOT NULL, unit_price REAL NOT NULL DEFAULT 0.0000, net_weight_per_unit REAL NULL, gross_weight_per_unit REAL NULL, packaging_type TEXT NULL, is_default INTEGER NOT NULL DEFAULT 0, UNIQUE(product_id, unit_code))',
  'CREATE TABLE IF NOT EXISTS bank_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, account_code TEXT NOT NULL UNIQUE, company_id INTEGER NOT NULL, account_name TEXT NOT NULL, account_number TEXT NOT NULL, bank_name TEXT NOT NULL, bank_address TEXT NOT NULL, country TEXT NOT NULL DEFAULT "", iban TEXT NOT NULL DEFAULT "", swift_bic TEXT NOT NULL DEFAULT "", branch_name TEXT NULL, currency TEXT NOT NULL DEFAULT "USD", correspondent_bank TEXT NULL, payment_instructions TEXT NULL, is_default INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT "Active", created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT NULL)',
  'CREATE TABLE IF NOT EXISTS document_templates (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, doc_type TEXT NOT NULL, orientation TEXT NOT NULL DEFAULT "portrait", logo_placement TEXT NOT NULL DEFAULT "left", header_title TEXT NOT NULL, company_info_display_json TEXT NOT NULL, table_style TEXT NOT NULL DEFAULT "minimal", font_family TEXT NOT NULL DEFAULT "DM Sans", font_size INTEGER NOT NULL DEFAULT 10, primary_color TEXT NOT NULL DEFAULT "#0F172A", accent_color TEXT NOT NULL DEFAULT "#1D4ED8", margin_top INTEGER NOT NULL DEFAULT 42, margin_right INTEGER NOT NULL DEFAULT 40, margin_bottom INTEGER NOT NULL DEFAULT 48, margin_left INTEGER NOT NULL DEFAULT 40, signature_position TEXT NOT NULL DEFAULT "right", stamp_position TEXT NOT NULL DEFAULT "left", show_page_numbers INTEGER NOT NULL DEFAULT 1, repeat_table_headers INTEGER NOT NULL DEFAULT 1, default_terms TEXT NOT NULL, default_declaration TEXT NOT NULL, footer_notes TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS document_sequences (id INTEGER PRIMARY KEY AUTOINCREMENT, doc_type TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL, format_mask TEXT NOT NULL DEFAULT "{PREFIX}-{YYYY}-{SEQ}", current_seq INTEGER NOT NULL DEFAULT 0, reset_yearly INTEGER NOT NULL DEFAULT 1, last_year INTEGER NOT NULL DEFAULT 2026, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS proforma_invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, document_number TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT "Draft", version INTEGER NOT NULL DEFAULT 1, company_id INTEGER NOT NULL, buyer_id INTEGER NOT NULL, bank_account_id INTEGER NULL, template_id INTEGER NULL, source_doc_type TEXT NULL, source_doc_id INTEGER NULL, issue_date TEXT NOT NULL, expiry_date TEXT NULL, estimated_shipment_date TEXT NULL, buyer_reference TEXT NULL, quotation_reference TEXT NULL, export_reference TEXT NULL, country_of_origin TEXT NOT NULL, country_of_destination TEXT NOT NULL, port_of_loading TEXT NOT NULL, port_of_discharge TEXT NOT NULL, place_of_delivery TEXT NOT NULL, mode_of_transport TEXT NOT NULL, incoterms TEXT NOT NULL, payment_terms TEXT NOT NULL, currency TEXT NOT NULL, document_heading TEXT NOT NULL DEFAULT "PROFORMA INVOICE", section_order_json TEXT NOT NULL, hidden_sections_json TEXT NOT NULL, custom_fields_json TEXT NOT NULL, exporter_snapshot_json TEXT NOT NULL, buyer_snapshot_json TEXT NOT NULL, bank_snapshot_json TEXT NULL, subtotal REAL NOT NULL DEFAULT 0.00, discount REAL NOT NULL DEFAULT 0.00, freight_charges REAL NOT NULL DEFAULT 0.00, insurance_charges REAL NOT NULL DEFAULT 0.00, other_charges REAL NOT NULL DEFAULT 0.00, other_charges_label TEXT NOT NULL DEFAULT "Other Charges", tax_rate REAL NOT NULL DEFAULT 0.0000, tax_amount REAL NOT NULL DEFAULT 0.00, grand_total REAL NOT NULL DEFAULT 0.00, amount_in_words TEXT NOT NULL, notes TEXT NOT NULL, terms_and_conditions TEXT NOT NULL, created_by INTEGER NOT NULL, approved_by INTEGER NULL, approved_at TEXT NULL, issued_at TEXT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT NULL)',
  'CREATE TABLE IF NOT EXISTS proforma_invoice_items (id INTEGER PRIMARY KEY AUTOINCREMENT, proforma_invoice_id INTEGER NOT NULL, line_order INTEGER NOT NULL, product_id INTEGER NULL, product_name TEXT NOT NULL, description TEXT NOT NULL, hs_code TEXT NOT NULL, country_of_origin TEXT NOT NULL, quantity REAL NOT NULL, unit TEXT NOT NULL, unit_price REAL NOT NULL, total_amount REAL NOT NULL)',
  'CREATE TABLE IF NOT EXISTS commercial_invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, document_number TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT "Draft", version INTEGER NOT NULL DEFAULT 1, company_id INTEGER NOT NULL, buyer_id INTEGER NOT NULL, bank_account_id INTEGER NULL, template_id INTEGER NULL, source_doc_type TEXT NULL, source_doc_id INTEGER NULL, issue_date TEXT NOT NULL, shipment_date TEXT NULL, export_reference TEXT NULL, proforma_reference TEXT NULL, purchase_order_number TEXT NULL, country_of_origin TEXT NOT NULL, country_of_destination TEXT NOT NULL, port_of_loading TEXT NOT NULL, port_of_discharge TEXT NOT NULL, place_of_delivery TEXT NOT NULL, mode_of_transport TEXT NOT NULL, incoterms TEXT NOT NULL, payment_terms TEXT NOT NULL, currency TEXT NOT NULL, bill_of_lading_number TEXT NULL, container_number TEXT NULL, document_heading TEXT NOT NULL DEFAULT "COMMERCIAL INVOICE", section_order_json TEXT NOT NULL, hidden_sections_json TEXT NOT NULL, custom_fields_json TEXT NOT NULL, exporter_snapshot_json TEXT NOT NULL, buyer_snapshot_json TEXT NOT NULL, bank_snapshot_json TEXT NULL, subtotal REAL NOT NULL DEFAULT 0.00, discount REAL NOT NULL DEFAULT 0.00, freight_charges REAL NOT NULL DEFAULT 0.00, insurance_charges REAL NOT NULL DEFAULT 0.00, other_charges REAL NOT NULL DEFAULT 0.00, other_charges_label TEXT NOT NULL DEFAULT "Other Charges", tax_rate REAL NOT NULL DEFAULT 0.0000, tax_amount REAL NOT NULL DEFAULT 0.00, grand_total REAL NOT NULL DEFAULT 0.00, amount_in_words TEXT NOT NULL, notes TEXT NOT NULL, terms_and_conditions TEXT NOT NULL, declaration_text TEXT NOT NULL, created_by INTEGER NOT NULL, approved_by INTEGER NULL, approved_at TEXT NULL, issued_at TEXT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT NULL)',
  'CREATE TABLE IF NOT EXISTS commercial_invoice_items (id INTEGER PRIMARY KEY AUTOINCREMENT, commercial_invoice_id INTEGER NOT NULL, line_order INTEGER NOT NULL, product_id INTEGER NULL, product_name TEXT NOT NULL, description TEXT NOT NULL, hs_code TEXT NOT NULL, country_of_origin TEXT NOT NULL, quantity REAL NOT NULL, unit TEXT NOT NULL, unit_price REAL NOT NULL, total_amount REAL NOT NULL)',
  'CREATE TABLE IF NOT EXISTS packing_lists (id INTEGER PRIMARY KEY AUTOINCREMENT, document_number TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT "Draft", version INTEGER NOT NULL DEFAULT 1, company_id INTEGER NOT NULL, buyer_id INTEGER NOT NULL, template_id INTEGER NULL, source_doc_type TEXT NULL, source_doc_id INTEGER NULL, issue_date TEXT NOT NULL, commercial_invoice_reference TEXT NULL, proforma_reference TEXT NULL, export_reference TEXT NULL, country_of_origin TEXT NOT NULL, country_of_destination TEXT NOT NULL, port_of_loading TEXT NOT NULL, port_of_discharge TEXT NOT NULL, place_of_delivery TEXT NOT NULL, mode_of_transport TEXT NOT NULL, incoterms TEXT NOT NULL, container_number TEXT NULL, seal_number TEXT NULL, bill_of_lading_number TEXT NULL, document_heading TEXT NOT NULL DEFAULT "PACKING LIST", section_order_json TEXT NOT NULL, hidden_sections_json TEXT NOT NULL, custom_fields_json TEXT NOT NULL, exporter_snapshot_json TEXT NOT NULL, buyer_snapshot_json TEXT NOT NULL, total_packages INTEGER NOT NULL DEFAULT 0, total_quantity REAL NOT NULL DEFAULT 0.0000, total_net_weight REAL NOT NULL DEFAULT 0.0000, total_gross_weight REAL NOT NULL DEFAULT 0.0000, total_volume_cbm REAL NOT NULL DEFAULT 0.0000, shipping_marks TEXT NOT NULL, handling_instructions TEXT NOT NULL, remarks TEXT NOT NULL, created_by INTEGER NOT NULL, approved_by INTEGER NULL, approved_at TEXT NULL, issued_at TEXT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TEXT NULL)',
  'CREATE TABLE IF NOT EXISTS packing_list_items (id INTEGER PRIMARY KEY AUTOINCREMENT, packing_list_id INTEGER NOT NULL, line_order INTEGER NOT NULL, product_id INTEGER NULL, product_name TEXT NOT NULL, description TEXT NOT NULL, hs_code TEXT NOT NULL, package_number TEXT NOT NULL DEFAULT "", packaging_type TEXT NOT NULL DEFAULT "", number_of_packages INTEGER NOT NULL DEFAULT 1, quantity REAL NOT NULL, unit TEXT NOT NULL, net_weight REAL NOT NULL DEFAULT 0.0000, gross_weight REAL NOT NULL DEFAULT 0.0000, dimensions TEXT NOT NULL DEFAULT "", volume_cbm REAL NOT NULL DEFAULT 0.0000)',
  'CREATE TABLE IF NOT EXISTS document_revisions (id INTEGER PRIMARY KEY AUTOINCREMENT, doc_type TEXT NOT NULL, document_id INTEGER NOT NULL, version INTEGER NOT NULL, action TEXT NOT NULL, summary TEXT NOT NULL, changed_by INTEGER NOT NULL, snapshot_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS document_approvals (id INTEGER PRIMARY KEY AUTOINCREMENT, doc_type TEXT NOT NULL, document_id INTEGER NOT NULL, decision TEXT NOT NULL, comment TEXT NULL, decided_by INTEGER NOT NULL, decided_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS document_attachments (id INTEGER PRIMARY KEY AUTOINCREMENT, doc_type TEXT NOT NULL, document_id INTEGER NOT NULL, file_name TEXT NOT NULL, file_path TEXT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL, file_blob BLOB NULL, uploaded_by INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS app_images (id INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL DEFAULT "general", entity_id INTEGER NULL, file_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL, image_blob BLOB NOT NULL, created_by INTEGER NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NULL, user_name TEXT NULL, action TEXT NOT NULL, module TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS activity_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NULL, user_name TEXT NULL, user_email TEXT NULL, action TEXT NOT NULL, module TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, entity_label TEXT NULL, description TEXT NOT NULL, metadata_json TEXT NULL, ip_address TEXT NULL, user_agent TEXT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  'CREATE TABLE IF NOT EXISTS system_settings (setting_key TEXT NOT NULL PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)'
];

export async function initializeDatabaseSchema(): Promise<void> {
  if (isSqliteActive()) {
    const db = getSqliteDb();
    for (const ddl of SQLITE_TABLE_DDL_STATEMENTS) {
      db.exec(ddl);
    }
    markDbInitialized(true);
    return;
  }

  const conn = await pool.getConnection();
  try {
    for (const ddl of TABLE_DDL_STATEMENTS) {
      await conn.query(ddl);
    }

    await ensureBlobSchemaMigrations(conn);
    await ensureBuyerSchemaMigrations(conn);
    await ensureCompanySchemaMigrations(conn);
    await ensureDocumentSchemaMigrations(conn);

    for (const proc of STORED_PROCEDURES) {
      await conn.query(`DROP PROCEDURE IF EXISTS \`${proc.name}\``);
      await conn.query(proc.createSql);
    }

    for (const trg of TRIGGERS) {
      try {
        await conn.query(`DROP TRIGGER IF EXISTS \`${trg.name}\``);
        await conn.query(trg.createSql);
      } catch (err: any) {
        console.warn(`Trigger ${trg.name} skipped (${err?.code || err?.message})`);
      }
    }

    markDbInitialized(true);
  } finally {
    conn.release();
  }
}

