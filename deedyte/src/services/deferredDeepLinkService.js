import AsyncStorage from '@react-native-async-storage/async-storage';
import Clipboard from '@react-native-clipboard/clipboard';
import { Platform } from 'react-native';
import { apiFetch } from '../api/client';
import { linkFromResolvedPayload } from '../navigation/DeepLinkResolver';

const TOKEN_PREFIX = 'DEEDYTE_LINK:';
const CHECKED_KEY = '@deedyte/ios_deferred_clipboard_checked';
const RECOVERY_KEY = '@deedyte/ios_deferred_recovery';

/** @type {Promise<string | null> | null} */
let firstLaunchRead = null;

/** @param {unknown} value */
function tokenFromClipboard(value) {
  const text = String(value || '').trim();
  if (!text.startsWith(TOKEN_PREFIX)) return '';
  const token = text.slice(TOKEN_PREFIX.length).trim();
  return /^[A-Za-z0-9_-]{20,80}$/.test(token) ? token : '';
}

/** @param {string} token */
async function resolveToken(token) {
  const response = await apiFetch('/api/deferred-links/resolve', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return null;
  return linkFromResolvedPayload(data);
}

/**
 * iOS first launch only. Reads the clipboard once, then asks the backend to
 * resolve a DeeDyte token. Android install-referrer handling stays elsewhere.
 * @returns {Promise<string | null>}
 */
export function consumeIosClipboardDeferredLink() {
  if (Platform.OS !== 'ios') return Promise.resolve(null);
  if (!firstLaunchRead) {
    firstLaunchRead = (async () => {
      const checked = await AsyncStorage.getItem(CHECKED_KEY).catch(() => null);
      if (checked) return null;
      await AsyncStorage.setItem(CHECKED_KEY, '1').catch(() => {});
      try {
        const clipboard = await Clipboard.getString();
        const token = tokenFromClipboard(clipboard);
        if (!token) return null;
        return await resolveToken(token);
      } catch {
        await AsyncStorage.setItem(RECOVERY_KEY, '1').catch(() => {});
        return null;
      }
    })();
  }
  return firstLaunchRead;
}

/** @returns {Promise<boolean>} */
export async function iosDeferredRecoveryNeeded() {
  if (Platform.OS !== 'ios') return false;
  const flag = await AsyncStorage.getItem(RECOVERY_KEY).catch(() => null);
  return flag === '1';
}

export async function clearIosDeferredRecovery() {
  await AsyncStorage.removeItem(RECOVERY_KEY).catch(() => {});
}

/**
 * Manual recovery after the user declined paste access or clipboard read failed.
 * The user taps to paste; the clipboard is not read automatically again.
 * @returns {Promise<string | null>}
 */
export async function recoverIosDeferredLinkFromPaste() {
  if (Platform.OS !== 'ios') return null;
  try {
    const clipboard = await Clipboard.getString();
    const token = tokenFromClipboard(clipboard);
    await clearIosDeferredRecovery();
    if (!token) return null;
    return await resolveToken(token);
  } catch {
    return null;
  }
}
