# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **Hate Fatak**, please **do not** open a public issue with exploit details.

Instead, please report it privately via GitHub Security Advisories:
- Go to the repository's **Security** tab → **Report a vulnerability**.

Please include:
- A clear description of the issue and its potential impact
- Steps to reproduce (or the affected file/function)
- Any suggested fix or mitigation (optional)

## Scope & Known Limitations

- **Client-side BYOK keys:** Optional Google Maps, Mappls, and RapidAPI keys are stored in the user's browser `localStorage` and sent directly to those providers.
- **Anonymous crowd voting:** Because Hate Fatak currently requires no login, `supabase_fix.sql` enforces schema validation, uniqueness per `(crossing_id, device_id, time_bucket)`, and column-level privacy for voter coordinates, but server-side rate limiting and authentication-backed Sybil resistance remain active roadmap items.
- **Production vs. dev server:** Always deploy the built `dist/` bundle via a static host (such as Vercel) with the headers defined in `vercel.json`. Do not expose the Vite dev server directly to the public internet.

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `main` (v1.x) | Yes |
