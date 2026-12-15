package com.pawkaroo.seeker;

import android.os.Bundle;
import android.os.Build;
import android.webkit.WebView;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private SeekerWalletBridge seekerWallet;
    private boolean parkConnectImmersive;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ParkPhotosPlugin.class);
        registerPlugin(ParkDisplayPlugin.class);
        super.onCreate(savedInstanceState);
        // An open sheet takes Back first, then the WebView history, then Android.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            private boolean pending;

            @Override
            public void handleOnBackPressed() {
                if (pending) return;
                WebView web = bridge == null ? null : bridge.getWebView();
                if (web == null) {
                    finishBack(null);
                } else {
                    pending = true;
                    web.evaluateJavascript("window.dispatchEvent(new Event('zoofolio:back',{cancelable:true}))", result -> {
                        pending = false;
                        if (!"false".equals(result) && !isFinishing() && !isDestroyed()) finishBack(web);
                    });
                }
            }

            private void finishBack(WebView web) {
                if (web != null && web.canGoBack()) web.goBack();
                else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }

    @Override
    protected void load() {
        WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
        seekerWallet = new SeekerWalletBridge(this, webView);
        super.load();
    }

    /** Keep the signed-out painted entry edge-to-edge; Home keeps ordinary system bars. */
    void setParkConnectImmersive(boolean immersive) {
        parkConnectImmersive = immersive;
        applyParkDisplayMode();
    }

    @Override
    public void onResume() {
        super.onResume();
        // The wallet association temporarily owns the foreground. Restore the
        // requested Connect presentation after it returns or is cancelled.
        applyParkDisplayMode();
    }

    private void applyParkDisplayMode() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            int bars = WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars();
            getWindow().setDecorFitsSystemWindows(!parkConnectImmersive);
            if (controller == null) return;
            if (parkConnectImmersive) {
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(bars);
            } else {
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_DEFAULT);
                controller.show(bars);
            }
            return;
        }
        getWindow().getDecorView().setSystemUiVisibility(parkConnectImmersive
            ? View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            : View.SYSTEM_UI_FLAG_VISIBLE);
    }

    @Override
    public void onDestroy() {
        if (seekerWallet != null) seekerWallet.close();
        super.onDestroy();
    }
}
