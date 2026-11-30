export type DocType = 'PI' | 'CI' | 'PL';
export type DocStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Issued' | 'Cancelled';
export type EntityStatus = 'Active' | 'Inactive';
export type Orientation = 'portrait' | 'landscape';

export interface RoleSummary {
  id: number;
  code: string;
  name: string;
  description: string;
}

export interface PermissionItem {
  id: number;
  module: string;
  submodule: string;
  action: string;
  description: string;
}

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  status: EntityStatus;
  roles: RoleSummary[];
  permissions: string[]; // "Module:Action"
  lastLoginAt?: string | null;
}

export interface CompanyPhone {
  id: number;
  companyId: number;
  phoneNumber: string;
}

export interface Company {
  id: number;
  name: string;
  tin: string;
  logoUrl: string | null;
  logoMimeType: string | null;
  logoFileName: string | null;
  logoSizeBytes: number | null;
  address: string;
  phoneNumbers: CompanyPhone[];
  city: string;
  country: string;
  email: string;
  website: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BuyerPhone {
  id: number;
  buyerId: number;
  phoneNumber: string;
}

export interface Buyer {
  id: number;
  companyName: string;
  tin: string;
  phoneNumbers: BuyerPhone[];
  city: string;
  country: string;
  email: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductCategory {
  id: number;
  name: string;
  description: string | null;
  status: EntityStatus;
}

export interface UnitOfMeasure {
  id: number;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

export interface CountryItem {
  id: number;
  iso2: string;
  iso3: string;
  name: string;
  isActive: boolean;
}

export interface CurrencyItem {
  id: number;
  code: string;
  name: string;
  symbol: string;
  decimalPlaces: number;
  isActive: boolean;
}

export interface ProductUnit {
  id?: number;
  unitCode: string;
  unitPrice: number;
  netWeightPerUnit: number | null;
  grossWeightPerUnit: number | null;
  packagingType: string | null;
  isDefault: boolean;
}

export interface Product {
  id: number;
  productCode: string;
  name: string;
  description: string;
  imageUrl: string | null;
  sku: string;
  hsCode: string;
  unitCode: string;
  defaultUnitPrice: number;
  defaultCurrency: string;
  countryOfOrigin: string;
  brand: string | null;
  categoryId: number | null;
  categoryName?: string | null;
  netWeightPerUnit: number | null;
  grossWeightPerUnit: number | null;
  packagingType: string | null;
  units: ProductUnit[];
  status: EntityStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BankAccount {
  id: number;
  accountName: string;
  accountNumber: string;
  bankName: string;
  bankAddress: string;
  iban: string;
  swiftBic: string;
  currency: string;
  status: EntityStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentTemplate {
  id: number;
  name: string;
  docType: DocType;
  orientation: Orientation;
  logoPlacement: 'left' | 'center' | 'right';
  headerTitle: string;
  companyInfoDisplay: {
    showLogo: boolean;
    showRegistration: boolean;
    showTin: boolean;
    showLicense: boolean;
    showWebsite: boolean;
    showEmail: boolean;
    showPhone: boolean;
  };
  tableStyle: 'minimal' | 'bordered' | 'striped';
  fontFamily: 'DM Sans' | 'Plus Jakarta Sans' | 'Times' | 'Courier';
  fontSize: number;
  primaryColor: string;
  accentColor: string;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
  signaturePosition: 'left' | 'right';
  stampPosition: 'left' | 'right' | 'center';
  showPageNumbers: boolean;
  repeatTableHeaders: boolean;
  defaultTerms: string;
  defaultDeclaration: string;
  footerNotes: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomFieldEntry {
  label: string;
  value: string;
  placement?: 'document' | 'shipment' | 'additional';
}

export interface DocumentLineItem {
  id?: number;
  lineOrder: number;
  productId: number | null;
  productName: string;
  description: string;
  hsCode: string;
  countryOfOrigin: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalAmount: number;
  // Packing List specific fields
  packageNumber: string;
  packagingType: string;
  numberOfPackages: number;
  netWeight: number;
  grossWeight: number;
  dimensions: string;
  volumeCbm: number;
}

export interface ExporterSnapshot {
  name: string;
  tin: string;
  logoUrl: string | null;
  address: string;
  phoneNumbers?: string[];
  phone?: string;
  city: string;
  country: string;
  email: string;
  website: string | null;
  // Optional legacy snapshot fields for historical documents
  registrationNumber?: string;
  exportLicenseNumber?: string | null;
  postalCode?: string;
  signatoryName?: string;
  signatoryPosition?: string;
  stampUrl?: string | null;
  signatureUrl?: string | null;
}

export interface BuyerSnapshot {
  companyName: string;
  tin?: string;
  phoneNumbers?: string[];
  phone?: string;
  city: string;
  country: string;
  email: string;
  // Optional legacy snapshot fields for previously issued historical documents
  contactPerson?: string;
  address?: string;
  stateProvince?: string | null;
  postalCode?: string | null;
  taxRegistrationNumber?: string | null;
  buyerReferenceNumber?: string | null;
}

export interface BankSnapshot {
  accountName: string;
  accountNumber: string;
  bankName: string;
  bankAddress: string;
  iban: string;
  swiftBic?: string;
  currency: string;
  status?: EntityStatus;
}

export interface HiddenSectionsConfig {
  bankDetails?: boolean;
  shipmentDetails?: boolean;
  terms?: boolean;
  notes?: boolean;
  declaration?: boolean;
  signatureStamp?: boolean;
  amountInWords?: boolean;
  shippingMarks?: boolean;
}

export interface ExportDocument {
  id: number;
  docType: DocType;
  documentNumber: string;
  status: DocStatus;
  version: number;
  companyId: number;
  buyerId: number;
  bankAccountId: number | null;
  templateId: number | null;
  sourceDocType: DocType | null;
  sourceDocId: number | null;
  issueDate: string;
  expiryDate: string | null;
  estimatedShipmentDate: string | null;
  shipmentDate: string | null;
  buyerReference: string | null;
  quotationReference: string | null;
  exportReference: string | null;
  proformaReference: string | null;
  commercialInvoiceReference: string | null;
  purchaseOrderNumber: string | null;
  countryOfOrigin: string;
  countryOfDestination: string;
  portOfLoading: string;
  portOfDischarge: string;
  placeOfDelivery: string;
  modeOfTransport: string;
  incoterms: string;
  paymentTerms: string;
  currency: string;
  billOfLadingNumber: string | null;
  containerNumber: string | null;
  sealNumber: string | null;
  documentHeading: string;
  sectionOrder: string[];
  hiddenSections: HiddenSectionsConfig;
  customFields: CustomFieldEntry[];
  exporterSnapshot: ExporterSnapshot;
  buyerSnapshot: BuyerSnapshot;
  bankSnapshot: BankSnapshot | null;
  items: DocumentLineItem[];
  subtotal: number;
  discount: number;
  freightCharges: number;
  insuranceCharges: number;
  otherCharges: number;
  otherChargesLabel: string;
  taxRate: number;
  taxAmount: number;
  grandTotal: number;
  amountInWords: string;
  totalPackages: number;
  totalQuantity: number;
  totalNetWeight: number;
  totalGrossWeight: number;
  totalVolumeCbm: number;
  notes: string;
  termsAndConditions: string;
  declarationText: string;
  shippingMarks: string;
  handlingInstructions: string;
  remarks: string;
  createdBy: number;
  createdByName?: string;
  approvedBy: number | null;
  approvedByName?: string | null;
  approvedAt: string | null;
  issuedAt: string | null;
  createdAt: string;
  updatedAt: string;
  linkedDocuments?: LinkedExportDocuments | null;
}

export interface LinkedExportDocuments {
  exportReference?: string | null;
  PI?: ExportDocument | null;
  CI?: ExportDocument | null;
  PL?: ExportDocument | null;
}

export interface DocumentRevision {
  id: number;
  docType: DocType;
  documentId: number;
  version: number;
  action: string;
  summary: string;
  changedBy: number;
  changedByName: string;
  snapshotJson: string;
  createdAt: string;
}

export interface SystemSettings {
  requireApproval: boolean;
  defaultDateFormat: string;
  defaultNumberFormat: string;
  defaultTaxRate: number;
  defaultCurrency: string;
  defaultCountryOfOrigin?: string;
  defaultCountryOfDestination?: string;
  defaultPlaceOfDelivery?: string;
  incotermsList: string[];
  paymentTermsList: string[];
  shippingMethodsList: string[];
  complianceDisclaimer: string;
}

export interface DocumentSequence {
  id: number;
  docType: DocType;
  prefix: string;
  formatMask: string;
  currentSeq: number;
  resetYearly: boolean;
  lastYear: number;
}

export interface AuditLogEntry {
  id: number;
  userId: number | null;
  userName: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface ActivityLogEntry {
  id: number;
  userId: number | null;
  userName: string | null;
  userEmail: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId: string;
  entityLabel: string | null;
  description: string;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface ActivityLogsResponse {
  items: ActivityLogEntry[];
  total: number;
  limit: number;
  offset: number;
  modules: string[];
  entityTypes: string[];
}

export interface DocumentAttachment {
  id: number;
  docType: DocType;
  documentId: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  uploadedBy: number;
  uploadedByName?: string;
  createdAt: string;
  updatedAt?: string;
}

