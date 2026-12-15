package com.pawkaroo.seeker;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;

@CapacitorPlugin(name = "ParkPhotos")
public final class ParkPhotosPlugin extends Plugin {
    private static final String CHANNEL = "zoofolioParkPhotos";
    private static final String APP_ORIGIN = "https://localhost";
    private static final String MIME_TYPE = "image/jpeg";
    private static final String FILE_NAME = "pawkaroo-park-photo.jpg";
    private static final int MAX_BYTES = 5 * 1024 * 1024;
    private static final int MAX_BASE64_LENGTH = ((MAX_BYTES + 2) / 3) * 4;

    private ActivityResultLauncher<Intent> picker;
    private Request pending;

    @Override
    public void load() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        picker = getBridge().registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), this::onPickerResult
        );
        // Capacitor can log plugin call options. Keep photo bytes off that channel.
        WebViewCompat.addWebMessageListener(getBridge().getWebView(), CHANNEL, Collections.singleton(APP_ORIGIN),
            (view, message, origin, mainFrame, reply) -> {
                if (mainFrame && APP_ORIGIN.equals(origin.toString()) && message.getType() == WebMessageCompat.TYPE_STRING) {
                    receive(message.getData(), reply);
                }
            });
    }

    @Override
    protected void handleOnDestroy() {
        pending = null;
        if (picker == null) return;
        picker.unregister();
        picker = null;
        WebViewCompat.removeWebMessageListener(getBridge().getWebView(), CHANNEL);
    }

    private void receive(String data, JavaScriptReplyProxy reply) {
        if (pending != null) {
            reply.postMessage("busy");
            return;
        }
        if (data == null || data.length() > MAX_BASE64_LENGTH) {
            reply.postMessage("invalid");
            return;
        }
        Request request = new Request(reply);
        pending = request;
        execute(() -> {
            byte[] jpeg = decodeJpeg(data);
            getActivity().runOnUiThread(() -> {
                if (pending != request) return;
                if (jpeg == null) {
                    complete(request, "invalid");
                    return;
                }
                request.jpeg = jpeg;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(MIME_TYPE)
                    .putExtra(Intent.EXTRA_TITLE, FILE_NAME);
                try {
                    picker.launch(intent);
                } catch (RuntimeException failure) {
                    complete(request, "unsupported");
                }
            });
        });
    }

    private static byte[] decodeJpeg(String data) {
        try {
            byte[] jpeg = Base64.decode(data, Base64.NO_WRAP);
            if (jpeg.length < 5 || jpeg.length > MAX_BYTES || jpeg[0] != (byte) 0xff || jpeg[1] != (byte) 0xd8
                || jpeg[2] != (byte) 0xff || jpeg[jpeg.length - 2] != (byte) 0xff
                || jpeg[jpeg.length - 1] != (byte) 0xd9) {
                return null;
            }
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(jpeg, 0, jpeg.length, options);
            return MIME_TYPE.equals(options.outMimeType) && options.outWidth > 0 && options.outHeight > 0 ? jpeg : null;
        } catch (IllegalArgumentException failure) {
            return null;
        }
    }

    private void onPickerResult(ActivityResult result) {
        Request request = pending;
        if (result.getResultCode() == Activity.RESULT_CANCELED) {
            if (request != null) complete(request, "cancelled");
            return;
        }
        Intent data = result.getData();
        Uri destination = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || destination == null
            || !ContentResolver.SCHEME_CONTENT.equals(destination.getScheme())) {
            if (request != null) complete(request, "failed");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        byte[] jpeg = request == null ? null : request.jpeg;
        // A recreated process can receive a result from the old picker. Without
        // the original bytes we cannot distinguish a new file from a replacement.
        if (jpeg == null) return;
        execute(() -> {
            String status = writeDocument(resolver, destination, jpeg);
            getActivity().runOnUiThread(() -> complete(request, status));
        });
    }

    private static String writeDocument(ContentResolver resolver, Uri destination, byte[] jpeg) {
        try (OutputStream output = resolver.openOutputStream(destination, "wt")) {
            if (output == null) throw new IOException("No output stream");
            output.write(jpeg);
        } catch (IOException | RuntimeException failure) {
            return "failed";
        }
        return "saved";
    }

    private void complete(Request request, String status) {
        if (pending != request) return;
        pending = null;
        request.jpeg = null;
        request.reply.postMessage(status);
    }

    private static final class Request {
        final JavaScriptReplyProxy reply;
        byte[] jpeg;

        Request(JavaScriptReplyProxy reply) {
            this.reply = reply;
        }
    }
}
