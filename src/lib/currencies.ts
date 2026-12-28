// Currencies in use today. Those with three decimal places (such as KWD) are left out,
// because amounts are stored with two.
export const CURRENCIES: readonly string[] = (
  'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BIF BMD BND BOB BRL BSD BTN BWP BYN BZD ' +
  'CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP ' +
  'GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR ISK JMD JPY KES KGS KHR KMF KPW KRW KYD KZT LAK ' +
  'LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD ' +
  'PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN ' +
  'SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW'
).split(' ');

export const isCurrency = (value: unknown): value is string =>
  typeof value === 'string' && CURRENCIES.includes(value);

const names = new Intl.DisplayNames('en', { type: 'currency' });
export const currencyName = (code: string): string => names.of(code) ?? code;

/** What goes before a number, such as € or R$. Letters keep a space after them. */
export function currencyPrefix(code: string): string {
  const parts = new Intl.NumberFormat('en-IE', {
    style: 'currency', currency: code, currencyDisplay: 'narrowSymbol',
  }).formatToParts(0);
  return parts.slice(0, parts.findIndex((part) => part.type === 'integer')).map((part) => part.value).join('');
}

const decimalPlaces = new Map<string, number>();
export function hasDecimals(code: string): boolean {
  let places = decimalPlaces.get(code);
  if (places === undefined) {
    places = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
    decimalPlaces.set(code, places);
  }
  return places > 0;
}

const REGIONS: Record<string, string> = {
  GB: 'GBP', US: 'USD', IN: 'INR', BR: 'BRL', CA: 'CAD', AU: 'AUD', NZ: 'NZD', CH: 'CHF', LI: 'CHF',
  SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', IS: 'ISK', TR: 'TRY',
  UA: 'UAH', JP: 'JPY', CN: 'CNY', HK: 'HKD', TW: 'TWD', KR: 'KRW', SG: 'SGD', MY: 'MYR', ID: 'IDR',
  TH: 'THB', VN: 'VND', PH: 'PHP', PK: 'PKR', BD: 'BDT', LK: 'LKR', NP: 'NPR', AE: 'AED', SA: 'SAR',
  QA: 'QAR', IL: 'ILS', EG: 'EGP', MA: 'MAD', NG: 'NGN', GH: 'GHS', KE: 'KES', ZA: 'ZAR', MX: 'MXN',
  AR: 'ARS', CL: 'CLP', CO: 'COP', PE: 'PEN', UY: 'UYU',
};
for (const region of 'AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ')) REGIONS[region] = 'EUR';

/** A first guess from a country code such as IE. */
export const currencyForRegion = (region: string): string | undefined => REGIONS[region];

const SIGNS: readonly (readonly [string, string])[] = [
  ['R$', 'BRL'], ['zł', 'PLN'], ['Kč', 'CZK'], ['Rs', 'INR'], ['€', 'EUR'], ['£', 'GBP'], ['₹', 'INR'], ['₺', 'TRY'],
  ['₩', 'KRW'], ['₦', 'NGN'], ['₱', 'PHP'], ['₫', 'VND'], ['₪', 'ILS'], ['₴', 'UAH'], ['฿', 'THB'],
  ['₽', 'RUB'], ['$', 'USD'],
];
// Codes that are also ordinary English words in a heading.
const WORDS = new Set(['ALL', 'CUP', 'MOP', 'PEN', 'TOP', 'TRY']);

/** The currency a heading or amount names, if it names one other than the expected one. */
export function otherCurrency(text: string, expected: string): string | null {
  const codes = (text.match(/\b[A-Z]{3}\b/g) ?? []).filter((code) => isCurrency(code) && !WORDS.has(code));
  if (codes.length > 0) return codes.includes(expected) ? null : codes[0];
  const found = SIGNS.find(([sign]) => (/^\w/.test(sign) ? new RegExp(`(?<!\\p{L})${sign.replace('$', '\\$')}`, 'u').test(text) : text.includes(sign)));
  if (!found || found[1] === expected) return null;
  // Many currencies share a sign: $ fits AUD and CAD, Rs fits PKR and LKR.
  if (currencyPrefix(expected).includes(found[0]) || (found[0] === 'Rs' && /^(?:PKR|LKR|NPR|MUR|SCR)$/.test(expected))) return null;
  return found[1];
}
