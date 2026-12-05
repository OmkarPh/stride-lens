# StrideLens MCP & Cloud Sync Design Plan

**Status:** Proposed  
**Budget:** $0 / Hobby tier  
**Storage:** MongoDB Atlas M0 (Free Tier, 512 MB)

---

## 1. Goals

1. Expose StrideLens running data, training load, race predictions, and run comparisons to AI assistants via **MCP (Model Context Protocol)**.
2. Keep costs at **$0** using an existing **MongoDB Atlas M0** free-tier cluster.
3. Enable lightweight **cross-device sync** (Android, Web, iOS PWA) for activity summaries and analytics without hitting Atlas storage limits.

---

## 2. Storage Sizing & Data Boundary (MongoDB Atlas M0 — 512 MB)

| Data Type | Size / Run | 1,000 Runs | 10,000 Runs | Where Stored |
|---|---:|---:|---:|---|
| `StoredActivity` (`bestEfforts`, `paceBuckets`, `paceHist`, `thumbnailPoints`, per-km splits) | ~3–5 KB | ~4 MB | ~40 MB | **MongoDB Atlas M0** |
| Full 1 Hz `rawArrays` (`lon`, `lat`, `ele`, `time`, `hr` as JSON arrays) | ~250–350 KB | ~300 MB | Exceeds 512 MB | **Local IndexedDB only** |
| Gzipped `rawArrays` (`BinData`, optional future phase) | ~40–60 KB | ~50 MB | ~500 MB | Optional `activity_streams` |

### Key Decision
- **Do not store raw 1 Hz GPS streams in Atlas M0 by default.** Keep `rawArrays` in on-device IndexedDB (`idb-keyval` via `src/state/activitiesStore.ts`) for 3D map flyovers and video exports.
- Sync **activity summaries + pre-computed analytics** (`bestEfforts`, `paceBuckets`, `paceHist`, `thumbnailPoints`, `splitsSummary`) to MongoDB Atlas. This uses `< 1%` of the 512 MB quota for 1,000 runs while giving MCP 100% of the coaching and analytics context.

*(Note: Atlas M0 clusters pause after 60 days of zero connections; regular app syncs or MCP queries prevent pausing.)*

---

## 3. Architecture ($0 Hobby Stack)

Cloudflare Workers (used for `worker/strava-auth`) cannot natively open raw TCP `mongodb+srv://` connections without extra paid/complex setup, and MongoDB's HTTPS Data API has been retired.

To use MongoDB Atlas M0 at **$0**:

```text
┌──────────────────────────┐        HTTPS + Shared Key         ┌─────────────────────────────┐
│ StrideLens App           │ ─────────────────────────────────▶ │ Sync + Remote MCP API       │
│ (Android / Web / PWA)    │   POST /api/sync                   │ (Vercel Hobby — Free Node)  │
└──────────────────────────┘   GET  /api/sync?since=...         └──────────────┬──────────────┘
                                                                               │ mongodb+srv://
                                                                               ▼
┌──────────────────────────┐        stdio (local)               ┌─────────────────────────────┐
│ Antigravity / Claude     │ ◀────────────────────────────────▶ │ MongoDB Atlas M0 (512 MB)   │
│ Desktop / Cursor         │   mcp/server.ts (Node SDK)         │ - activities                │
└──────────────────────────┘                                    │ - user_profile              │
                                                                └─────────────────────────────┘
```

### Two MCP Access Modes
1. **Local `stdio` MCP (`mcp/server.ts`) — Phase 2:**
   - Runs locally via `@modelcontextprotocol/sdk` + official `mongodb` Node driver.
   - Zero cold starts, zero hosting overhead, works directly in Antigravity, Claude Desktop, and Cursor.
2. **Remote Streamable HTTP MCP (`/api/mcp` on Vercel Hobby) — Phase 3:**
   - Vercel Hobby (free tier) runs Node.js serverless functions, so `mongodb+srv://` works natively.
   - Serves both `/api/sync` and `/api/mcp` behind Bearer token auth for mobile/web AI clients.

> **Alternative ($0 All-Cloudflare):** If zero extra hosting providers are preferred over MongoDB Atlas, **Cloudflare D1** (5 GB free SQLite) inside `worker/` can host both sync and Remote MCP natively.

---

## 4. MongoDB Schema

Database: `stridelens`

### Collection: `activities` (~4 KB / document)
Mirrors `StoredActivity` in `src/core/activity/types.ts` plus pre-computed splits:

```ts
interface ActivityDoc {
  _id: string;                // StoredActivity.id
  userId: string;             // "default" for single-user hobby setup
  source: "strava" | "samsung" | "garmin" | "gpx_manual";
  externalId?: string;
  dedupHash: string;
  name: string;
  sport: "run" | "trail_run" | "walk" | "hike" | "ride";
  startTime: number;          // Epoch ms
  durationSec: number;
  distanceMeters: number;
  elevationGainMeters: number;
  avgPaceSecPerKm: number;
  avgHeartRate?: number;
  startCoordinate: [number, number];
  thumbnailPoints: [number, number][]; // <= 48 pts (~1 KB) for cross-device thumbnails
  bestEfforts?: Record<string, number>;
  paceBuckets?: Record<string, number>;
  paceHist?: Record<string, number>;
  splitsSummary?: Array<{
    km: number;
    paceSec: number;
    avgHr?: number;
    elevDelta?: number;
  }>;
  updatedAt: number;          // Epoch ms for incremental sync
}
```

**Indexes:**
- `{ userId: 1, startTime: -1 }` — timeline, date-range, and training load queries
- `{ userId: 1, sport: 1, startTime: -1 }` — sport-filtered stats
- `{ userId: 1, dedupHash: 1 }` — duplicate detection

### Collection: `user_profile` (1 document)
```ts
interface UserProfileDoc {
  _id: string;                // userId ("default")
  hrZoneConfig: {
    maxHr: number;
    restingHr?: number;
    zones: Array<{ zone: number; minBpm: number; maxBpm: number }>;
  };
  updatedAt: number;
}
```

---

## 5. MCP Tool Surface

Expose **6 domain-specific tools** (reusing logic from `src/core/activity/`) instead of raw DB queries to minimize LLM token usage and keep calculations consistent with the app:

| Tool | Inputs | Output | Source Logic |
|---|---|---|---|
| `list_activities` | `limit`, `sport`, `fromDate`, `toDate`, `search` | Compact activity list (excludes `thumbnailPoints` & `paceBuckets`) | `activities` query |
| `get_activity_details` | `activityId` | Full summary, per-km splits, `bestEfforts`, HR zone breakdown | `splits.ts`, `zones.ts` |
| `get_training_load` | `days` (default `42`) | CTL, ATL, TSB, ACWR, overtraining status, 7d/28d volume | `trainingLoad.ts` |
| `get_fitness_summary` | `timeframe` (`7d \| 30d \| 90d \| 1y \| all`) | Total distance, runs, elevation, pace/HR trends, PRs | `stats.ts`, `bestEfforts.ts` |
| `get_race_predictions` | — | Projected 5K, 10K, Half Marathon, Marathon finish times | `predictor.ts` |
| `compare_runs` | `activityIds[]` (2–5) | Side-by-side pace, HR, elevation, GAP, and splits | `splits.ts`, `stats.ts` |

---

## 6. App Sync & Security Design

### Incremental Sync (`src/state/activitiesStore.ts`)
- **Push:** After any Strava, Garmin, Samsung, or GPX import completes, send a non-blocking background `POST /api/sync` with new/updated `ActivityDoc` items. Offline failures are queued/ignored and retried on the next sync.
- **Pull:** On app startup/hydration (or manual refresh), call `GET /api/sync?since=<lastPulledAt>` and merge missing activities into IndexedDB using `id` / `dedupHash`.

### Authentication (Single-User Hobby Setup)
- **Sync API:** `x-stridelens-key` header checked against `SYNC_API_KEY` env var.
- **Remote MCP:** `Authorization: Bearer <token>` checked against `MCP_AUTH_TOKEN` env var.
- **Atlas Network Access:** Restrict DB user permissions to `readWrite` on the `stridelens` database only.

---

## 7. User Setup: What StrideLens Gives You & How to Connect AI Clients

### What the User Gets from StrideLens (in-app "Connect AI / MCP" section)
Once cloud sync is enabled, the app displays a simple **AI / MCP Access** panel with copy buttons:
1. **Remote MCP Server URL:** e.g. `https://<your-vercel-app>.vercel.app/api/mcp`
2. **Bearer Token (API Key):** e.g. `sl_mcp_...` (with a **Copy** button; can be rotated in Vercel env vars)
3. **Sync Status:** Last synced timestamp + synced activity count (plus a **Sync Now** button)
4. **Copy Local Config JSON:** One-tap JSON snippet for desktop `stdio` clients (Claude Desktop, Cursor, Antigravity)

---

### What to Paste into Claude / ChatGPT / Desktop Clients

#### A. Claude.ai & Claude Mobile (Remote MCP)
1. Open **Settings → Connectors** (or **Integrations**) → **Add custom connector**.
2. Paste:
   - **Name:** `StrideLens`
   - **Remote MCP server URL:** `https://<your-vercel-app>.vercel.app/api/mcp`
   - **Authentication:** Bearer Token → paste the token copied from StrideLens (`Authorization: Bearer <MCP_AUTH_TOKEN>`).
3. Enable the connector in your chat and ask questions right away.

#### B. ChatGPT (Developer Mode / Remote MCP)
1. Open **Settings → Apps & Connectors** (with Developer Mode enabled) → **Create / Add MCP Server**.
2. Paste:
   - **Name:** `StrideLens`
   - **MCP Server URL:** `https://<your-vercel-app>.vercel.app/api/mcp`
   - **Authentication:** Bearer Token → paste the token from StrideLens.
3. *(Fallback if using a Custom GPT without MCP)*: Point a Custom GPT Action at the same Vercel backend using an OpenAPI spec + Bearer token.

#### C. Claude Desktop / Antigravity / Cursor (Local `stdio`)
Paste into `claude_desktop_config.json` (or `mcp_config.json`):

```json
{
  "mcpServers": {
    "stridelens": {
      "command": "node",
      "args": ["/Users/<you>/projects/gpx-flyover/mcp/dist/server.js"],
      "env": {
        "MONGODB_URI": "mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/stridelens"
      }
    }
  }
}
```

#### Example Prompts Once Connected
- *"Am I overtraining right now based on my last 42 days?"*
- *"Compare my last 3 runs over 10 km — how did my pace and HR hold up?"*
- *"What are my current race predictions for a Half Marathon?"*
- *"Summarize my running volume and elevation gain for this month."*

---

## 8. Implementation Phases

1. **Phase 1 — Atlas + Sync API:**
   - Provision `stridelens` DB and indexes on Atlas M0.
   - Deploy `api/sync.ts` on Vercel Hobby (`MONGODB_URI`, `SYNC_API_KEY`).
   - Wire background push/pull into `activitiesStore.ts` and run a one-time backfill of existing activities.
2. **Phase 2 — Local `stdio` MCP:**
   - Implement `mcp/server.ts` with the 6 tools above.
   - Register in Antigravity / Claude Desktop MCP config and verify coaching/analytics queries.
3. **Phase 3 — Remote Streamable HTTP MCP (Optional):**
   - Add `api/mcp.ts` on Vercel Hobby with Bearer auth for mobile/web AI clients.
