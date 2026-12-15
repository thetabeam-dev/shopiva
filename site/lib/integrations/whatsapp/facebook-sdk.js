const SDK_SRC = "https://connect.facebook.net/en_US/sdk.js";
const SDK_LOAD_TIMEOUT_MS = 20_000;

let loadPromise = null;

export function getMetaPublicConfig() {
  return {
    appId: (process.env.NEXT_PUBLIC_META_APP_ID || "").trim(),
    version: (process.env.NEXT_PUBLIC_META_GRAPH_API_VERSION || "v22.0").trim(),
    configId: (process.env.NEXT_PUBLIC_META_CONFIG_ID || "").trim(),
  };
}

export function isMetaPublicConfigReady() {
  const { appId, version, configId } = getMetaPublicConfig();
  return Boolean(appId && version && configId);
}

function initFacebookSDK() {
  const { appId, version } = getMetaPublicConfig();
  if (!appId) throw new Error("Meta App ID is not configured.");
  if (typeof window === "undefined" || !window.FB) {
    throw new Error("Facebook SDK is not available.");
  }

  window.FB.init({
    appId,
    autoLogAppEvents: true,
    xfbml: false,
    version,
  });

  return window.FB;
}

/** Load Meta JS SDK once and initialize FB.init (Embedded Signup v4). */
export function loadFacebookSDK() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Facebook SDK can only load in the browser."));
  }

  if (window.FB) {
    return Promise.resolve(initFacebookSDK());
  }

  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      loadPromise = null;
      reject(new Error("Timed out while loading the Meta JavaScript SDK."));
    }, SDK_LOAD_TIMEOUT_MS);

    const previousInit = window.fbAsyncInit;
    window.fbAsyncInit = () => {
      try {
        if (typeof previousInit === "function") previousInit();
        const sdk = initFacebookSDK();
        window.clearTimeout(timeout);
        resolve(sdk);
      } catch (error) {
        window.clearTimeout(timeout);
        loadPromise = null;
        reject(error instanceof Error ? error : new Error("FB.init failed."));
      }
    };

    const existing = document.querySelector(`script[src="${SDK_SRC}"]`);
    if (existing) return;

    const script = document.createElement("script");
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.src = SDK_SRC;
    script.onerror = () => {
      window.clearTimeout(timeout);
      loadPromise = null;
      reject(new Error("Failed to load the Meta JavaScript SDK."));
    };
    document.body.appendChild(script);
  });

  return loadPromise;
}

export function launchEmbeddedSignup(callback) {
  const { configId } = getMetaPublicConfig();
  if (!configId) throw new Error("Meta Embedded Signup configuration ID is not set.");
  if (!window.FB) throw new Error("Facebook SDK is not initialized.");

  // Embedded Signup v4 + WhatsApp Business App Coexistence.
  // Official: featureType "whatsapp_business_app_onboarding"
  // https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
  window.FB.login(callback, {
    config_id: configId,
    response_type: "code",
    override_default_response_type: true,
    extras: {
      setup: {},
      featureType: "whatsapp_business_app_onboarding",
      sessionInfoVersion: "3",
    },
  });
}
