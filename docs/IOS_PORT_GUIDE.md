# iOS Porting Guide (`com.stridelens.app`)

Checklist and native-bridge mapping for porting Stride Lens to iOS with Capacitor 8.

---

## 1. Bootstrap Capacitor iOS
```bash
npm install @capacitor/ios@^8.6.3
npx cap add ios
npx cap sync ios
```
`capacitor.config.ts` already configures `appId: 'com.stridelens.app'`, `appName: 'Stride Lens'`, `server.iosScheme: 'https'`, and `ios.contentInset: 'automatic'`, and `mobile.css` already uses `env(safe-area-inset-*)`.

---

## 2. `Info.plist` Keys & Capabilities
- **URL Scheme (`CFBundleURLTypes`):** `stridelens` (handles `stridelens://auth/callback` and `stridelens://oauth/strava`).
- **Location & Live Run Tracking:**
  - `NSLocationWhenInUseUsageDescription`: `"Used to display your live GPS position and record outdoor runs."`
  - `NSLocationAlwaysAndWhenInUseUsageDescription`: `"Allows Stride Lens to continue recording your run when the screen is locked."`
  - **Signing & Capabilities → Background Modes:** enable **Location updates**.
- **Photo / Video Saving (if saving to Photos):**
  - `NSPhotoLibraryAddUsageDescription`: `"Allows saving 3D flyover videos and run cards to your Photos library."`

---

## 3. Native Swift Plugins to Mirror Android
The TypeScript side already abstracts native bridges cleanly:

| Feature | Android (Implemented) | iOS Equivalent to Add |
|---|---|---|
| **Live Run Tracking** | `RunRecorderPlugin.kt` + `RunRecorderService.kt` | `RunRecorderPlugin.swift` using `CLLocationManager` (`allowsBackgroundLocationUpdates = true`, `showsBackgroundLocationIndicator = true`, `activityType = .fitness`) implementing the exact contract in `src/core/recording/nativeRecorder.ts`, then update `isNativeRunRecorderAvailable()` to allow `'ios'`. |
| **Folder Picker** | `FolderPickerPlugin.kt` (`ACTION_OPEN_DOCUMENT_TREE`) | Optional `FolderPickerPlugin.swift` via `UIDocumentPickerViewController(forOpeningContentTypes: [.folder])` (`Pick .ZIP` already works on iOS; `UploadTab.tsx` already shows a helpful fallback toast on iOS web). |
| **Share / Export** | `MainActivity.java` `AndroidBridge` (`saveVideoToDownloads`, `shareVideo`, `saveImageToDownloads`, `saveFileToDownloads`) | Install `@capacitor/share` + `@capacitor/filesystem` (or a small `IosBridgePlugin.swift` using `UIActivityViewController` / `PHPhotoLibrary`). |
| **Health Store (Future)** | `SamsungHealthPlugin.kt` | `HealthKitPlugin.swift` reading `HKWorkout` + `HKWorkoutRoute` (`NSHealthShareUsageDescription`). |

---

## 4. App Store Connect Notes
- **Sign in with Apple:** Apple App Store Review requires offering **Sign in with Apple** alongside Google Sign-In if third-party social login is present. Add Apple OAuth to `worker/auth/` + `AuthSheet.tsx` before App Store submission.
- **Privacy & Account Deletion:** Already live at `https://stride-lens.vercel.app/privacy.html#delete-account` and in-app (`Delete Account & Cloud Data`).
