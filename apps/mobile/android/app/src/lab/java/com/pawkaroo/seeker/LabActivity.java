package com.pawkaroo.seeker;

import android.net.Uri;
import android.os.Bundle;

/**
 * The look lab (apps/lab) inside the app's own WebView, for measuring it there. Lab build type only.
 *
 *   python3 apps/lab/serve.py
 *   adb reverse tcp:8798 tcp:8798
 *   adb shell am start -S -n com.pawkaroo.seeker.lab/com.pawkaroo.seeker.LabActivity -d 'http://127.0.0.1:8798/?scale=1.15'
 *
 * WebView may hold requestAnimationFrame at 60 Hz for this install through a server-side
 * experiment (ThrottleMainFrameTo60HzWebView; see the baked-habitat spec). To measure one launch
 * without it, delete the install's copy of the experiment seed first:
 *
 *   adb shell run-as com.pawkaroo.seeker.lab rm -f app_webview/variations_seed app_webview/variations_stamp
 */
public class LabActivity extends MainActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri page = getIntent().getData();
        bridge.getWebView().loadUrl(page != null ? page.toString() : "http://127.0.0.1:8798/");
    }
}
