# WhatsApp Embedded Signup API

Implemented on Express for the **main DeeDyte website** (`site/`). There is no separate connect.deedyte.com frontend.

## Routes

| Method | Path | Auth |
| --- | --- | --- |
| `POST` | `/api/whatsapp/connect-ticket` | Bearer JWT (vendor) |
| `POST` | `/api/whatsapp/validate-ticket` | Ticket body only |
| `POST` | `/api/whatsapp/embedded-signup` | Ticket + Meta `code` |
| `GET` | `/api/whatsapp/status` | Optional JWT, or `ticket` / `connectionId` |
| `POST` | `/api/whatsapp/disconnect` | Bearer JWT (vendor) |

Site proxy: `/api/backend/api/whatsapp/...` with `entrepreneur_secret` cookie.

## Env (Node only)

```env
META_APP_ID=
META_APP_SECRET=
WHATSAPP_TOKEN_ENCRYPTION_KEY=   # optional 64-char hex; else derived from JWT_SECRET
WHATSAPP_API_VERSION=v22.0
WHATSAPP_CONNECT_SITE_ORIGIN=https://www.deedyte.com
```

Never put `META_APP_SECRET` in the Next.js `NEXT_PUBLIC_*` vars.

## Migration

`065_create_whatsapp_vendor_connections.sql`
