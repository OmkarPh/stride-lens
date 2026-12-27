package com.stridelens.app;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SamsungHealthPlugin.class);
        registerPlugin(FolderPickerPlugin.class);
        registerPlugin(RunRecorderPlugin.class);
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(0xFF12151B);
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
                Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
        }
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void setTheme(boolean isDark) {
                    runOnUiThread(() -> applyNativeTheme(isDark));
                }

                @JavascriptInterface
                public void sendBugReport(String toEmail, String subject, String body, String filename, String fileContent) {
                    runOnUiThread(() -> launchBugReportEmail(toEmail, subject, body, filename, fileContent));
                }

                @JavascriptInterface
                public String saveVideoToDownloads(String fileName, String base64Data) {
                    return writeMediaToDownloads(fileName, "video/mp4", base64Data);
                }

                @JavascriptInterface
                public String shareVideo(String fileName, String title, String base64Data) {
                    return launchMediaShare(fileName, "video/mp4", "Share Flyover Video", title, base64Data);
                }

                @JavascriptInterface
                public String saveImageToDownloads(String fileName, String base64Data) {
                    return writeMediaToDownloads(fileName, "image/png", base64Data);
                }

                @JavascriptInterface
                public String saveFileToDownloads(String fileName, String mimeType, String base64Data) {
                    return writeMediaToDownloads(fileName, mimeType, base64Data);
                }

                @JavascriptInterface
                public String shareImage(String fileName, String title, String base64Data) {
                    return launchMediaShare(fileName, "image/png", "Share Run Card", title, base64Data);
                }

                @JavascriptInterface
                public String shareFile(String fileName, String mimeType, String title, String base64Data) {
                    return launchMediaShare(fileName, mimeType, "Share to Strava or App", title, base64Data);
                }

                @JavascriptInterface
                public void setKeepScreenOn(boolean keepOn) {
                    runOnUiThread(() -> {
                        if (keepOn) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    });
                }

                @JavascriptInterface
                public boolean isDebugBuild() {
                    return (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
                }

                @JavascriptInterface
                public String readClipboardText() {
                    try {
                        android.content.ClipboardManager cm =
                            (android.content.ClipboardManager) getSystemService(android.content.Context.CLIPBOARD_SERVICE);
                        if (cm == null || !cm.hasPrimaryClip()) return "";
                        ClipData clip = cm.getPrimaryClip();
                        if (clip == null || clip.getItemCount() == 0) return "";
                        CharSequence seq = clip.getItemAt(0).coerceToText(MainActivity.this);
                        return seq != null ? seq.toString() : "";
                    } catch (Exception e) {
                        return "";
                    }
                }

                @JavascriptInterface
                public boolean shareText(String title, String text) {
                    try {
                        Intent intent = new Intent(Intent.ACTION_SEND);
                        intent.setType("text/plain");
                        intent.putExtra(Intent.EXTRA_SUBJECT, title != null ? title : "Stride Lens");
                        intent.putExtra(Intent.EXTRA_TEXT, text);
                        Intent chooser = Intent.createChooser(intent, title != null ? title : "Share Stride Lens");
                        runOnUiThread(() -> startActivity(chooser));
                        return true;
                    } catch (Exception e) {
                        return false;
                    }
                }

                @JavascriptInterface
                public boolean openInExternalBrowser(String url) {
                    try {
                        Intent probe = new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com"));
                        probe.addCategory(Intent.CATEGORY_BROWSABLE);
                        android.content.pm.ResolveInfo resolved = getPackageManager().resolveActivity(
                            probe,
                            android.content.pm.PackageManager.MATCH_DEFAULT_ONLY
                        );
                        String browserPkg = (resolved != null && resolved.activityInfo != null)
                            ? resolved.activityInfo.packageName
                            : null;

                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        intent.addCategory(Intent.CATEGORY_BROWSABLE);
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        if (browserPkg != null && !"android".equals(browserPkg) && !browserPkg.contains("resolver")) {
                            intent.setPackage(browserPkg);
                        }
                        runOnUiThread(() -> startActivity(intent));
                        return true;
                    } catch (Exception e) {
                        return false;
                    }
                }
            }, "StrideLensNative");
        }
    }

    private void applyNativeTheme(boolean isDark) {
        Window w = getWindow();
        int topBg = isDark ? 0xFF0B0D11 : 0xFFF8FAFC;
        int navBg = isDark ? 0xFF12151B : 0xFFFFFFFF;
        w.setStatusBarColor(topBg);
        w.setNavigationBarColor(navBg);
        View content = findViewById(android.R.id.content);
        if (content != null) content.setBackgroundColor(navBg);
        WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(w, w.getDecorView());
        if (ctrl != null) {
            ctrl.setAppearanceLightStatusBars(!isDark);
            ctrl.setAppearanceLightNavigationBars(!isDark);
        }
    }

    private void launchBugReportEmail(String toEmail, String subject, String body, String filename, String fileContent) {
        try {
            File outFile = new File(getCacheDir(), filename);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(fileContent.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", outFile);
            Intent intent = new Intent(Intent.ACTION_SEND);
            intent.setType("text/plain");
            intent.putExtra(Intent.EXTRA_EMAIL, new String[] { toEmail });
            intent.putExtra(Intent.EXTRA_SUBJECT, subject);
            intent.putExtra(Intent.EXTRA_TEXT, body);
            intent.putExtra(Intent.EXTRA_STREAM, uri);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(Intent.createChooser(intent, "Send Diagnostic Report"));
        } catch (Exception ignored) {
        }
    }

    private String writeMediaToDownloads(String fileName, String mimeType, String base64Data) {
        try {
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/StrideLens");
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) return "{\"ok\":false,\"error\":\"Could not create download entry\"}";
                try (OutputStream os = resolver.openOutputStream(uri)) {
                    if (os == null) return "{\"ok\":false,\"error\":\"Could not open output stream\"}";
                    os.write(bytes);
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, values, null, null);
                return "{\"ok\":true,\"path\":\"Downloads/StrideLens/" + fileName.replace("\"", "") + "\"}";
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "StrideLens");
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, fileName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
                return "{\"ok\":true,\"path\":\"" + outFile.getAbsolutePath().replace("\"", "") + "\"}";
            }
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"" + String.valueOf(e.getMessage()).replace("\"", "'") + "\"}";
        }
    }

    private String launchMediaShare(String fileName, String mimeType, String chooserTitle, String title, String base64Data) {
        try {
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            File outFile = new File(getCacheDir(), fileName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(bytes);
            }
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", outFile);
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType(mimeType);
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                intent.putExtra(Intent.EXTRA_SUBJECT, title);
                intent.putExtra(Intent.EXTRA_TEXT, title);
                intent.setClipData(ClipData.newRawUri("", uri));
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(intent, chooserTitle);
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(chooser);
            });
            return "{\"ok\":true}";
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"" + String.valueOf(e.getMessage()).replace("\"", "'") + "\"}";
        }
    }
}
