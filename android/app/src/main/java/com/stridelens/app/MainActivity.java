package com.stridelens.app;

import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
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
}
