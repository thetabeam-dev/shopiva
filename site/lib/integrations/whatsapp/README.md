# WhatsApp Embedded Signup (main site)

Integrated into the DeeDyte Next.js site — not a separate app.

## Vendor UI

- Settings: `/entrepreneur/settings/integrations/whatsapp` (primary website flow)
- Alias: `/dashboard/settings/integrations/whatsapp` → settings page
- Standalone page: `/whatsapp/connect` (mints ticket from vendor session; optional `#ticket=` for mobile)

Both website and mobile can start onboarding. Neither is required.

## Coexistence (WhatsApp Business app)

`FB.login` extras include `featureType: "whatsapp_business_app_onboarding"` so vendors can keep their existing WhatsApp Business app number.

## Public env (site)

```env
NEXT_PUBLIC_META_APP_ID=
NEXT_PUBLIC_META_CONFIG_ID=
NEXT_PUBLIC_META_GRAPH_API_VERSION=v22.0
NEXT_PUBLIC_DEEDYTE_DEEP_LINK=deedyte://whatsapp-connected
NEXT_PUBLIC_BACKEND_URL=
```

## Backend (Express)

Routes under `/api/whatsapp/*` (proxied as `/api/backend/api/whatsapp/*`).

Secrets stay on Node: `META_APP_ID`, `META_APP_SECRET`, optional `WHATSAPP_TOKEN_ENCRYPTION_KEY` (64-char hex).

Run migration `065_create_whatsapp_vendor_connections.sql`.

## Meta Dashboard

Allow `https://www.deedyte.com` (and local HTTPS) for Login for Business / JS SDK domains. Use Embedded Signup v4 configuration ID.
