import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';

export const DEFAULT_COUNTRY = 'NG';

export function countryOptions() {
  return getCountries()
    .map((country) => ({
      country,
      callingCode: `+${getCountryCallingCode(country)}`,
    }))
    .sort((a, b) => {
      if (a.country === DEFAULT_COUNTRY) return -1;
      if (b.country === DEFAULT_COUNTRY) return 1;
      return a.country.localeCompare(b.country);
    });
}

export function normalizePhone(nationalNumber, country = DEFAULT_COUNTRY) {
  const raw = String(nationalNumber ?? '').trim();
  if (!raw) return null;
  const parsed = raw.startsWith('+')
    ? parsePhoneNumberFromString(raw)
    : parsePhoneNumberFromString(raw, country);
  if (!parsed || !parsed.isValid()) return null;
  return {
    e164: parsed.format('E.164'),
    country: parsed.country || country,
    national: parsed.nationalNumber,
  };
}

export function nigerianSubscriber(e164) {
  const parsed = parsePhoneNumberFromString(String(e164 ?? ''));
  if (!parsed || parsed.country !== 'NG') return '';
  return parsed.nationalNumber;
}
