# HotelHub branding — remaining work

## Official logo assets

Installed from `Downloads` into `frontend/public/branding/`:

- `hotelhub-logo.png` ← `HotelHub_Logo_Transparent.png`
- `hotelhub-logo-dark.png` ← `HotelHub_Logo.png`
- `hotelhub-icon.png` / `favicon.png` ← transparent logo copies

Optional later: crop a square icon-only variant for collapsed sidebar / favicon if the full wordmark logo feels large there.

## Somali business / user guide

No Somali business guide existed in this source tree to rename. When authored, use:

`HOTELHUB_BUSINESS_USER_GUIDE_SO.md`

## Tenant branding configuration (not implemented)

Still planned (roadmap P1). Not built in this rebrand:

- Company / hotel logo upload
- Invoice and receipt letterhead configuration
- Tenant brand colors
- White-label login per tenant

Today, hotel workspaces show the hotel and tenant **names** from `/api/hms/context` and **Powered by HotelHub**. Platform branding remains HotelHub and is isolated from tenant identity.
