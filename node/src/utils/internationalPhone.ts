import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";
import { formatPhoneNumber } from "./phone.js";

export type NormalizedPhone = {
  e164: string;
  country: string;
  national: string;
  subscriber: string | null;
};

export function normalizeInternationalPhone(
  value: unknown,
  defaultCountry: CountryCode = "NG",
): NormalizedPhone | null {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const parsed = parsePhoneNumberFromString(raw, defaultCountry);
  if (!parsed || !parsed.isValid()) return null;
  const e164 = parsed.format("E.164");
  const subscriber = parsed.country === "NG" ? formatPhoneNumber(e164) : null;
  if (parsed.country === "NG" && (!subscriber || subscriber.length !== 10 || !/^[789]/.test(subscriber))) {
    return null;
  }
  return {
    e164,
    country: parsed.country ?? defaultCountry,
    national: parsed.nationalNumber,
    subscriber: subscriber && subscriber.length === 10 ? subscriber : null,
  };
}

export function requireInternationalPhone(value: unknown, defaultCountry: CountryCode = "NG"): NormalizedPhone {
  const normalized = normalizeInternationalPhone(value, defaultCountry);
  if (!normalized) {
    throw Object.assign(new Error("Enter a valid international phone number."), { status: 400 });
  }
  return normalized;
}
