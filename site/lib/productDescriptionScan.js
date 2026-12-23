/**
 * Product-description contact scan. Matches the mobile create-product rule:
 * descriptions cannot include phone numbers, emails, or off-platform links.
 */

const RE_EMAIL = /\b[a-z0-9][a-z0-9._%+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}\b/i;
const RE_URL =
  /\b(?:https?:\/\/|www\.)(?:[^\s<>()]+|\((?:[^\s()<>]+|(?:\([^\s()<>]+\)))*\))+/i;
const RE_SHORT_LINK =
  /\b(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|rb\.gy|cutt\.ly|short\.link|wa\.me|t\.me)\/[^\s]+/i;
const RE_PHONE_NG =
  /\b(?:\+?234[\s\-/]?|0)(?:7[0-9]|8[01]|9[01])\d{1}[\s\-/]?\d{3}[\s\-/]?\d{4}\b/;
const RE_PHONE_INTL_PLUS = /\+(?:[1-9]\d{0,2})[\s\-]?(?:\d[\s\-]?){8,14}\d\b/;
const RE_PHONE_GROUPED = /\b(?:\(\d{3}\)|\d{3})[\s.\-]?\d{3}[\s.\-]?\d{4}\b/;
const RE_DIGIT_RUN_SPACED = /\b\d(?:[\s.\-_/]+\d){5,}\b/;
const RE_LONG_DIGIT_RUN = /\b\d{10,}\b/;
const RE_SOCIAL_WORD =
  /\b(?:whatsapp|whats?\s*app|what[\s.\-_]*sapp|wa\b|telegram|instagram|insta\b|facebook|fb\b|messenger|twitter|x\.com|tiktok|snapchat|discord|signal|viber|linkedin|youtube\.com|youtu\.be)\b/i;
const RE_AT_HANDLE = /@[a-z0-9_]{2,30}\b/i;
const RE_OFF_PLATFORM_INTENT = new RegExp(
  [
    "\\bdm\\s+me\\b",
    "\\bpm\\s+me\\b",
    "\\bmessage\\s+me\\s+on\\b",
    "\\bwhatsapp\\s+me\\b",
    "\\bcall\\s+me\\b",
    "\\breach\\s+me\\s+at\\b",
    "\\bcontact\\s+me\\b",
    "\\btext\\s+me\\b",
    "\\badd\\s+me\\s+on\\b",
    "\\bhit\\s+me\\s+up\\b",
    "\\bmy\\s+(?:number|phone|whatsapp|wa|telegram|email)\\b",
  ].join("|"),
  "i",
);

/**
 * @param {string} message
 * @returns {{ isAllowed: boolean }}
 */
export function scanProductDescription(message) {
  const trimmed = String(message ?? "").trim();
  if (!trimmed) return { isAllowed: true };

  const blocked =
    RE_EMAIL.test(trimmed) ||
    RE_URL.test(trimmed) ||
    RE_SHORT_LINK.test(trimmed) ||
    RE_PHONE_NG.test(trimmed) ||
    RE_PHONE_INTL_PLUS.test(trimmed) ||
    RE_PHONE_GROUPED.test(trimmed) ||
    RE_DIGIT_RUN_SPACED.test(trimmed) ||
    RE_LONG_DIGIT_RUN.test(trimmed) ||
    RE_SOCIAL_WORD.test(trimmed) ||
    RE_AT_HANDLE.test(trimmed) ||
    RE_OFF_PLATFORM_INTENT.test(trimmed);

  return { isAllowed: !blocked };
}
