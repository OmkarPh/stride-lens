# Color Theme & Visual Design Tokens

This document details the complete color palette, design tokens, HUD overlay styling, and 3D map layer aesthetics used throughout GPX Flyover.

---

## 1. Application UI Themes (Dark & Light Mode)

The web application supports both dark and light modes, with automatic system detection (`prefers-color-scheme`) and an instant header toggle. Tokens are defined in [`src/ui/app.css`](../src/ui/app.css).

| CSS Variable | Dark Theme (`[data-theme="dark"]`) | Light Theme (`[data-theme="light"]`) | Role & Usage |
|---|---|---|---|
| `--bg` | `#0B0D11` | `#F8FAFC` | Primary app canvas & window backdrop |
| `--bg-2` | `#12151B` | `#FFFFFF` | Top navigation bar background |
| `--panel` | `#161A21` | `#FFFFFF` | Sidebar background & select dropdowns |
| `--panel-2` | `#1D222B` | `#F1F5F9` | Elevated cards, segmented buttons, input containers |
| `--line` | `#262C37` | `#E2E8F0` | Borders, dividers, subtle structural strokes |
| `--fg` | `#EEF1F5` | `#0F172A` | Primary text and bright foreground icons |
| `--muted` | `#8B95A5` | `#64748B` | Secondary text, field labels, metadata pills |
| `--accent` | `#FF5A1F` | `#FF5A1F` | Brand sports orange, active states, action CTAs |
| `--accent-ink` | `#FFFFFF` | `#FFFFFF` | Text color on primary accent buttons |
| `--danger` | `#FF7A7A` | `#EF4444` | Error messages and destructive state warnings |
| Stage Vignette | `radial-gradient(ellipse ... #161B24 → #0B0D11)` | `radial-gradient(ellipse ... #E2E8F0 → #CBD5E1)` | Ambient glow behind the preview viewport |
| Preview Frame | `#0E1116` | `#0E1116` | Background of the virtual video stage viewport |
| FPS Counter | `#9FF0B5` on `rgba(0,0,0,0.55)` | `#9FF0B5` on `rgba(0,0,0,0.55)` | Terminal green telemetry readout |

---

## 2. User-Selectable Accent Palette

The user can customize their ride/run accent color via the sidebar picker (`ACCENTS` in [`src/ui/Sidebar.tsx`](../src/ui/Sidebar.tsx)). This color ties together the video HUD, the completed GPS track on the 3D map, and the runner dot.

| Color Name | Hex Code | Swatch Preview | Character & Best Use |
|---|---|---|---|
| **Blaze Orange** *(Default)* | `#FF5A1F` | ![#FF5A1F](https://placehold.co/14x14/FF5A1F/FF5A1F.png) | High-energy sports orange; high contrast against green hills and satellite imagery |
| **Strava Orange** | `#FC4C02` | ![#FC4C02](https://placehold.co/14x14/FC4C02/FC4C02.png) | Classic athletic brand orange |
| **Electric Yellow** | `#FFC800` | ![#FFC800](https://placehold.co/14x14/FFC800/FFC800.png) | High visibility on dark forest, mountain, and urban routes |
| **Neon Green** | `#2ED47A` | ![#2ED47A](https://placehold.co/14x14/2ED47A/2ED47A.png) | High-contrast spring green for desert and city routes |
| **Cyan Sky** | `#22B8F0` | ![#22B8F0](https://placehold.co/14x14/22B8F0/22B8F0.png) | Crisp electric blue; stands out against red rock or desert terrain |
| **Vivid Purple** | `#8B5CF6` | ![#8B5CF6](https://placehold.co/14x14/8B5CF6/8B5CF6.png) | Distinctive, modern trail running aesthetic |
| **Hot Pink** | `#FF3D7F` | ![#FF3D7F](https://placehold.co/14x14/FF3D7F/FF3D7F.png) | Punchy high-contrast magenta |
| **Alpine White** | `#FFFFFF` | ![#FFFFFF](https://placehold.co/14x14/FFFFFF/FFFFFF.png) | Clean, minimalist monochrome line over dark satellite textures |

---

## 3. Map Layers & Track Rendering

Track geometry and position markers are rendered directly in the MapLibre WebGL context ([`src/core/map/route.ts`](../src/core/map/route.ts) and [`src/core/map/createMap.ts`](../src/core/map/createMap.ts)).

| Layer ID | Color | Width / Opacity | Purpose |
|---|---|---|---|
| `route-casing` | `#000000` | 7px width, 35% opacity, 1.5px blur | Soft drop shadow so the route never blends into bright snow or pale rock |
| `route-ahead` | `#FFFFFF` | 3.5px width, 90% opacity | Shows the remaining course ahead of the athlete |
| `route-done` | Dynamic `accent` | 5.5px width, 100% opacity | Progress trail behind the runner |
| `dot-halo` | Dynamic `accent` | 13px radius, 30% opacity | Ambient pulse circle around the runner location |
| `dot` | Dynamic `accent` | 6.5px radius, 2.5px `#FFFFFF` border | Core runner location pin |

---

## 4. Atmospheric Sky & Terrain Lighting

Natural atmosphere configuration for MapLibre 3D terrain ([`src/core/map/createMap.ts`](../src/core/map/createMap.ts)):

| Parameter | Value | Visual Purpose |
|---|---|---|
| `sky-color` | `#6FA8DC` | Natural daytime sky at zenith |
| `horizon-color` | `#DCEBF5` | Soft pale blue horizon haze |
| `fog-color` | `#E6EEF2` | Gentle distance fog |
| `sky-horizon-blend` | `0.5` | Smooth transition from zenith to horizon |
| `horizon-fog-blend` | `0.1` | Crisp horizon line preventing muddy terrain wash |
| `hillshade-shadow` | `#000000` | Deep valley shadow accentuation (0.28–0.40 exaggeration) |
| `hillshade-highlight` | `#FFFFFF` | Mountain ridge sunlit crest highlights |

---

## 5. Video HUD & Canvas Overlay Colors

Video cards and metrics are rendered onto an HTML5 2D canvas overlay in sync with the WebGL map canvas ([`src/core/overlays/render.ts`](../src/core/overlays/render.ts)).

| Element | Color / Alpha | Notes |
|---|---|---|
| Card Background | `rgba(10, 12, 16, cardOpacity)` | Default opacity `0.42` (`cardOpacity` slider 0.00–0.85) |
| Card Value Text | `#FFFFFF` | High-contrast tabular numbers (`Archivo`, `Inter`, `Oswald`) |
| Card Labels & Units | `rgba(255, 255, 255, 0.72)` | Clean legible secondary text |
| Elevation Profile Fill | `rgba(255, 255, 255, 0.16)` | Translucent terrain silhouette |
| Elevation Profile Line | `rgba(255, 255, 255, 0.85)` | Route altitude trace curve |
| Profile Grid Lines | `rgba(255, 255, 255, 0.50)` | Subtle horizontal elevation guide markers |
| Profile Scrubber Dot | Dynamic `accent` | Current position dot on the elevation profile sparkline |
| Text Drop Shadows | `rgba(0, 0, 0, 0.55)` to `0.85` | Ensures text readability against all map backgrounds and bright snow |
| Watermark & Credits | `rgba(255, 255, 255, 0.88)` | MapLibre & data provider legal attribution with drop shadow |

---

## 6. App Icon & Brand Assets

The brand icon features a pure alpine white backdrop with an active runner marker (`#FF5A1F` circle at cx=694, cy=512) and three speed/stride trail lines (`stroke-width: 60`, rounded caps) indicating velocity and flight.

In the application header, the icon uses a subtle border (`1px solid var(--line)`) and micro-shadow (`0 1px 3px rgba(0,0,0,0.1)`) with rounded corners (`borderRadius: 6`). This ensures the white squircle maintains crisp definition and high contrast against both dark (`#12151B`) and light (`#FFFFFF`) header backgrounds.

### Asset Formats & Locations

| File | Format | Dimensions | Purpose |
|---|---|---|---|
| `public/app-icon-white.svg` | SVG | 1024×1024 | Master vector source (square white background) |
| `public/favicon.svg` | SVG | 1024×1024 | Responsive vector favicon with 20% squircle radius (`rx="200"`) |
| `public/favicon.ico` | Multi-res ICO | 16×16, 32×32 | Legacy browser tab & desktop shortcut icon |
| `public/favicon-16x16.png` | PNG | 16×16 | Standard desktop browser tab favicon |
| `public/favicon-32x32.png` | PNG | 32×32 | High-DPI / Retina browser tab favicon |
| `public/apple-touch-icon.png` | PNG | 180×180 | Apple iOS home screen bookmark icon |
| `public/icon-192.png` | PNG | 192×192 | Android & PWA web manifest standard icon |
| `public/icon-512.png` | PNG | 512×512 | PWA splash screen & high-resolution app store icon |
| `public/app-icon.png` | PNG | 1024×1024 | Full resolution master app icon (squircle) |
| `public/app-icon-square.png` | PNG | 1024×1024 | Full resolution master app icon (full bleed square) |
| `public/manifest.json` | Web App Manifest | — | Standalone PWA installation metadata |

