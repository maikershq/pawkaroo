package com.pawkaroo.seeker;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;

/** Native display control for the signed-out park entry, without browser fullscreen UI. */
@CapacitorPlugin(name = "ParkDisplay")
public final class ParkDisplayPlugin extends Plugin {
    private static final String CHANNEL = "zoofolioParkDisplay";
    private static final String APP_ORIGIN = "https://localhost";

    @Override
    public void load() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(getBridge().getWebView(), CHANNEL, Collections.singleton(APP_ORIGIN),
            (view, message, origin, mainFrame, reply) -> {
                if (!mainFrame || !APP_ORIGIN.equals(origin.toString())
                    || message.getType() != WebMessageCompat.TYPE_STRING) return;
                setDisplay(message.getData(), reply);
            });
    }

    @Override
    protected void handleOnDestroy() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.removeWebMessageListener(getBridge().getWebView(), CHANNEL);
    }

    private void setDisplay(String mode, JavaScriptReplyProxy reply) {
        MainActivity activity = getActivity() instanceof MainActivity ? (MainActivity) getActivity() : null;
        if (activity == null || (!"immersive".equals(mode) && !"normal".equals(mode))) {
            reply.postMessage("invalid");
            return;
        }
        activity.setParkConnectImmersive("immersive".equals(mode));
        reply.postMessage("ok");
    }
}
