import type { DocumentLineItem, DocType } from '../types/domain';

const CURRENCY_NAMES: Record<string, { major: string; minor: string; symbol: string }> = {
  USD: { major: 'US Dollars', minor: 'Cents', symbol: '$' },
  EUR: { major: 'Euros', minor: 'Cents', symbol: '€' },
  GBP: { major: 'British Pounds', minor: 'Pence', symbol: '£' },
  JPY: { major: 'Japanese Yen', minor: 'Sen', symbol: '¥' },
  AED: { major: 'UAE Dirhams', minor: 'Fils', symbol: 'AED ' },
  CNY: { major: 'Chinese Yuan', minor: 'Fen', symbol: '¥' },
  CHF: { major: 'Swiss Francs', minor: 'Centimes', symbol: 'CHF ' },
  CAD: { major: 'Canadian Dollars', minor: 'Cents', symbol: 'CA$' },
  AUD: { major: 'Australian Dollars', minor: 'Cents', symbol: 'A$' },
  SGD: { major: 'Singapore Dollars', minor: 'Cents', symbol: 'S$' },
  ETB: { major: 'Ethiopian Birr', minor: 'Santim', symbol: 'ETB ' },
};

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const SCALES = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];

function convertChunk(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const o = n % 10;
    return o ? `${TENS[t]}-${ONES[o]}` : TENS[t];
  }
  const h = Math.floor(n / 100);
  const rem = n % 100;
  return rem ? `${ONES[h]} Hundred ${convertChunk(rem)}` : `${ONES[h]} Hundred`;
}

export function integerToWords(num: number): string {
  if (num === 0) return 'Zero';
  let n = Math.floor(Math.abs(num));
  const parts: string[] = [];
  let scaleIdx = 0;
  while (n > 0) {
    const chunk = n % 1000;
    if (chunk > 0) {
      const words = convertChunk(chunk);
      parts.unshift(SCALES[scaleIdx] ? `${words} ${SCALES[scaleIdx]}` : words);
    }
    n = Math.floor(n / 1000);
    scaleIdx++;
  }
  return parts.join(' ').trim();
}

export function numberToWords(amount: number, currencyCode = 'USD'): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const rounded = Math.round(safe * 100) / 100;
  const whole = Math.floor(rounded);
  const cents = Math.round((rounded - whole) * 100);
  const info = CURRENCY_NAMES[currencyCode.toUpperCase()] ?? {
    major: currencyCode.toUpperCase(),
    minor: 'Cents',
    symbol: `${currencyCode} `,
  };

  const wholeWords = integerToWords(whole);
  if (cents > 0) {
    return `${wholeWords} ${info.major} and ${integerToWords(cents)} ${info.minor} Only`;
  }
  return `${wholeWords} ${info.major} Only`;
}

export function formatCurrency(amount: number, currencyCode = 'USD', decimals = 2): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode || 'USD',
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(safe);
  } catch {
    return `${currencyCode} ${safe.toFixed(decimals)}`;
  }
}

export function formatNumber(val: number, decimals = 2): string {
  const safe = Number.isFinite(val) ? val : 0;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function calculateDocumentTotals(params: {
  items: DocumentLineItem[];
  discount: number;
  freightCharges: number;
  insuranceCharges: number;
  otherCharges: number;
  taxRate: number;
  currency: string;
}) {
  const normalizedItems = params.items.map((item, idx) => {
    const qty = Number(item.quantity) || 0;
    const price = Number(item.unitPrice) || 0;
    const lineTotal = Math.round(qty * price * 100) / 100;
    return {
      ...item,
      lineOrder: idx + 1,
      totalAmount: lineTotal,
    };
  });

  const subtotal = Math.round(normalizedItems.reduce((sum, it) => sum + it.totalAmount, 0) * 100) / 100;
  const discount = Math.max(0, Number(params.discount) || 0);
  const freightCharges = Math.max(0, Number(params.freightCharges) || 0);
  const insuranceCharges = Math.max(0, Number(params.insuranceCharges) || 0);
  const otherCharges = Math.max(0, Number(params.otherCharges) || 0);
  const taxRate = Math.max(0, Number(params.taxRate) || 0);

  const taxableBase = Math.max(0, subtotal - discount + freightCharges + insuranceCharges + otherCharges);
  const taxAmount = Math.round(taxableBase * (taxRate / 100) * 100) / 100;
  const grandTotal = Math.round((taxableBase + taxAmount) * 100) / 100;
  const amountInWords = numberToWords(grandTotal, params.currency || 'USD');

  const totalPackages = normalizedItems.reduce((sum, it) => sum + (Number(it.numberOfPackages) || 0), 0);
  const totalQuantity = Math.round(normalizedItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0) * 1000) / 1000;
  const totalNetWeight = Math.round(normalizedItems.reduce((sum, it) => sum + (Number(it.netWeight) || 0), 0) * 1000) / 1000;
  const totalGrossWeight = Math.round(normalizedItems.reduce((sum, it) => sum + (Number(it.grossWeight) || 0), 0) * 1000) / 1000;
  const totalVolumeCbm = Math.round(normalizedItems.reduce((sum, it) => sum + (Number(it.volumeCbm) || 0), 0) * 1000) / 1000;

  return {
    items: normalizedItems,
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

export function getDocTypeLabel(docType: DocType): string {
  switch (docType) {
    case 'PI':
      return 'Proforma Invoice';
    case 'CI':
      return 'Commercial Invoice';
    case 'PL':
      return 'Packing List';
  }
}

export function getStatusAccent(status: string): { text: string; dot: string; label: string } {
  switch (status) {
    case 'Issued':
      return { text: 'text-teal-700', dot: 'bg-teal-600', label: 'Issued' };
    case 'Approved':
      return { text: 'text-emerald-700', dot: 'bg-emerald-600', label: 'Approved' };
    case 'Pending Approval':
      return { text: 'text-amber-700', dot: 'bg-amber-600', label: 'Pending Approval' };
    case 'Cancelled':
      return { text: 'text-rose-700', dot: 'bg-rose-600', label: 'Cancelled' };
    default:
      return { text: 'text-slate-600', dot: 'bg-slate-400', label: status || 'Draft' };
  }
}
