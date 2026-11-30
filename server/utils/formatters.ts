const CURRENCY_NAMES: Record<string, { major: string; minor: string }> = {
  USD: { major: 'US Dollars', minor: 'Cents' },
  EUR: { major: 'Euros', minor: 'Cents' },
  GBP: { major: 'British Pounds', minor: 'Pence' },
  JPY: { major: 'Japanese Yen', minor: 'Sen' },
  AED: { major: 'UAE Dirhams', minor: 'Fils' },
  CNY: { major: 'Chinese Yuan', minor: 'Fen' },
  CHF: { major: 'Swiss Francs', minor: 'Centimes' },
  CAD: { major: 'Canadian Dollars', minor: 'Cents' },
  AUD: { major: 'Australian Dollars', minor: 'Cents' },
  SGD: { major: 'Singapore Dollars', minor: 'Cents' },
  ETB: { major: 'Ethiopian Birr', minor: 'Santim' },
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

export function numberToWords(amount: number, currencyCode = 'USD'): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const rounded = Math.round(safe * 100) / 100;
  const whole = Math.floor(rounded);
  const cents = Math.round((rounded - whole) * 100);

  let n = whole;
  const parts: string[] = [];
  let scaleIdx = 0;
  if (n === 0) {
    parts.push('Zero');
  } else {
    while (n > 0) {
      const chunk = n % 1000;
      if (chunk > 0) {
        const words = convertChunk(chunk);
        parts.unshift(SCALES[scaleIdx] ? `${words} ${SCALES[scaleIdx]}` : words);
      }
      n = Math.floor(n / 1000);
      scaleIdx++;
    }
  }

  const info = CURRENCY_NAMES[currencyCode.toUpperCase()] ?? {
    major: currencyCode.toUpperCase(),
    minor: 'Cents',
  };
  const wholeWords = parts.join(' ').trim();
  if (cents > 0) {
    return `${wholeWords} ${info.major} and ${convertChunk(cents)} ${info.minor} Only`;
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

export function formatDateDisplay(isoDate: string | null | undefined, dateFormat = 'YYYY-MM-DD'): string {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return String(isoDate);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  if (dateFormat === 'DD/MM/YYYY') return `${dd}/${mm}/${yyyy}`;
  if (dateFormat === 'MM/DD/YYYY') return `${mm}/${dd}/${yyyy}`;
  return `${yyyy}-${mm}-${dd}`;
}
