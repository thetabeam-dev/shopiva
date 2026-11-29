import * as Updates from 'expo-updates';

/**
 * Check EAS Update, download if available, then reload so the new bundle runs now.
 * No-op in Metro/dev and when expo-updates is disabled on the binary.
 * @returns {Promise<{ checked: boolean; updated: boolean; reason?: string }>}
 */
export async function checkAndApplyExpoUpdate() {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    return { checked: false, updated: false, reason: 'dev' };
  }
  if (!Updates.isEnabled) {
    return { checked: false, updated: false, reason: 'disabled' };
  }

  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) {
      return { checked: true, updated: false, reason: 'up-to-date' };
    }

    await Updates.fetchUpdateAsync();
    await Updates.reloadAsync();
    return { checked: true, updated: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[updates] expo OTA check failed:', message);
    return { checked: true, updated: false, reason: message };
  }
}
