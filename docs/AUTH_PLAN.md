# Stride Lens Optional Auth & Google Sign-In Plan

**Status:** Planned (OAuth Consent, Privacy/Terms, and Search Console verification files added)  
**Budget:** $0 / Hobby tier  
**Backend:** Cloudflare Workers + D1 (`worker/stridelens-api`)

---

## 1. Goals & Principles

1. **100% Optional:** The app works completely offline/logged-out (Timeline, GPX/FIT/Samsung/Strava imports, Stats, 3D Flyovers).
2. **Gated Cloud Features:** Accessing **Cloud Sync & MCP** (from Settings or Import) prompts the user to sign in first, then continues automatically into `CloudSyncPage`.
3. **Cross-Device Identity:** Signing in links Android, iOS PWA, and Web to the same `userId`, cloud runs, and persistent personal MCP Bearer token.

---

## 2. UI / UX Design

- **Title Bar (`<HeaderAccountButton />`):**
  - Compact Login / Account pill on the right side of `.m-header` across main mobile tabs (`TimelineTab`, `StatsTab`, `FlyoverTab`, `UploadTab`, `SettingsTab`).
  - Signed out → opens `AuthSheet`.
  - Signed in → shows user avatar/initial; tapping opens Account sheet (profile, **Cloud Sync & MCP**, **Sign Out**).
- **Login Dialog (`AuthSheet.tsx`):**
  - **Continue with Google** (primary button)
  - `or` divider
  - **Email + Password** form with **Sign In / Create Account** toggle
- **Cloud Sync Gate:**
  - Opening **Cloud Sync & MCP** while signed out opens `AuthSheet` and automatically proceeds to `CloudSyncPage` once authenticated.

---

## 3. Auth Methods ($0 Stack)

### A. Google Sign-In ($0 Forever)
- **Scopes:** `openid`, `email`, `profile` only (non-sensitive; no Google security audit required).
- **Flow:** OAuth redirect via `stridelens-api` (`@capacitor/browser` + `stridelens://auth/callback` on Android; standard redirect/popup on Web/PWA) — zero native Google SDKs or keystore SHA-1 issues.
- **Google Cloud Console Setup:**
  - **App Homepage:** `https://omkarph.github.io/stride-lens/`
  - **Privacy Policy:** `https://omkarph.github.io/stride-lens/privacy.html` (`public/privacy.html`)
  - **Terms of Service:** `https://omkarph.github.io/stride-lens/terms.html` (`public/terms.html`)
  - **Authorized Domains (top private domains):** `omkarph.github.io`, `stridelens.workers.dev`, `stridelens.pages.dev`
  - **Search Console Verification File:** `public/google0f69f39329cb708b.html`
  - **Redirect URI:** `https://stridelens-api.stridelens.workers.dev/api/auth/google/callback`
  - **Worker Secrets:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`

### B. Email + Password ($0, Zero External Services)
- Passwords hashed in Cloudflare Workers using native Web Crypto `PBKDF2-SHA256` with per-user random salt.
- *(Optional future phase)* **Email OTP** via Resend (3,000/mo free) or Brevo (300/day free) once a custom domain is verified.

---

## 4. Backend Schema & Endpoints (`worker/stridelens-api`)

### D1 `users` Table Additions
- `email TEXT UNIQUE`
- `password_hash TEXT`
- `google_sub TEXT UNIQUE`
- `display_name TEXT`
- `auth_provider TEXT` (`'google' | 'email' | 'anon'`)

### Session Tokens
- Stateless HMAC-SHA256 JWTs signed with `AUTH_JWT_SECRET` (`{ sub: userId, email, exp }`).

### Endpoints
- `GET /api/auth/google/start` & `GET /api/auth/google/callback`
- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/auth/mcp-token/rotate`
- `/api/sync` accepts `Authorization: Bearer <session_jwt>` (while keeping `x-stridelens-key` backward compatibility).

---

## 5. Phased Implementation

1. **Phase 1:** D1 `users` migration + PBKDF2/JWT helpers + `/api/auth/signup`, `/api/auth/login`, `/api/auth/me` + frontend `authStore.ts`.
2. **Phase 2:** `<HeaderAccountButton />`, `<AuthSheet />`, and Cloud Sync & MCP login gate.
3. **Phase 3:** Google OAuth endpoints (`/api/auth/google/*`) + Android `stridelens://auth/callback` deep link.
4. **Phase 4 (Optional):** Email OTP via Resend/Brevo if a custom domain is added.
5. **Phase 5 (Future Enhancement):** Native Android Google One-Tap / Credential Manager bottom sheet — add an Android OAuth Client ID (`com.stridelens.app` + debug/release SHA-1 fingerprints) and pass the Web Client ID as `serverClientId` for a 1-tap native sign-in UX.
