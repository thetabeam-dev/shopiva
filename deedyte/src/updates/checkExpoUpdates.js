import * as Updates from 'expo-updates';

/**
 * Check EAS Update, download if available, then reload so the new bundle runs now.
 * No-op in Metro/dev and when expo-updates is disabled on the binary.
 * @returns {Promise<{ checked: boolean; updated: boolean; reason?: string; meta?: Record<string, unknown> }>}
 */
export async function checkAndApplyExpoUpdate() {
  const meta = {
    channel: Updates.channel ?? null,
    runtimeVersion: Updates.runtimeVersion ?? null,
    updateId: Updates.updateId ?? null,
    isEmbeddedLaunch: Updates.isEmbeddedLaunch,
    isEnabled: Updates.isEnabled,
  };

  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    return { checked: false, updated: false, reason: 'dev', meta };
  }
  if (!Updates.isEnabled) {
    console.warn(
      '[updates] expo-updates is disabled on this binary. On iOS, Expo.plist must be in the app bundle (Copy Bundle Resources).',
      meta,
    );
    return { checked: false, updated: false, reason: 'disabled', meta };
  }

  try {
    console.log('[updates] checking for OTA', meta);
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) {
      console.log('[updates] no update available', meta);
      return { checked: true, updated: false, reason: 'up-to-date', meta };
    }

    console.log('[updates] fetching update…');
    await Updates.fetchUpdateAsync();
    await Updates.reloadAsync();
    return { checked: true, updated: true, meta };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[updates] expo OTA check failed:', message, meta);
    return { checked: true, updated: false, reason: message, meta };
  }
}
