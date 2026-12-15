package com.pawkaroo.seeker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.util.AtomicFile;
import android.util.Base64;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;
import androidx.lifecycle.Lifecycle;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.solana.mobilewalletadapter.clientlib.protocol.JsonRpc20Client.JsonRpc20RemoteException;
import com.solana.mobilewalletadapter.clientlib.protocol.MobileWalletAdapterClient;
import com.solana.mobilewalletadapter.clientlib.scenario.LocalAssociationIntentCreator;
import com.solana.mobilewalletadapter.clientlib.scenario.LocalAssociationScenario;
import com.solana.mobilewalletadapter.common.ProtocolContract;
import com.solana.mobilewalletadapter.common.protocol.SessionProperties.ProtocolVersion;
import com.solana.mobilewalletadapter.common.util.Base58;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;
import org.json.JSONObject;

final class SeekerWalletBridge {
    private static final String CHANNEL = "zoofolioWallet";
    private static final String APP_ORIGIN = "https://localhost";
    private static final Uri WALLET_IDENTITY = Uri.parse("https://zoofolio.maikers.com");
    private static final String CHAIN = "solana:mainnet";
    private static final int CLIENT_TIMEOUT_MS = 120_000;
    private static final int ERROR_CHAIN_NOT_SUPPORTED = -7; // Mobile Wallet Adapter 2.0

    private final MainActivity activity;
    private final WebView webView;
    private final AtomicFile authorizationFile;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ActivityResultLauncher<Intent> walletLauncher;
    private AlertDialog walletChooser;
    private Request pending;
    private Request launched;
    private volatile boolean closed;

    SeekerWalletBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        authorizationFile = new AtomicFile(new File(activity.getNoBackupFilesDir(), "wallet-authorization.json"));
        walletLauncher = activity.registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), result -> {
                Request request = launched;
                launched = null;
                if (request != null && result.getResultCode() == Activity.RESULT_CANCELED) {
                    request.walletClosed = true;
                    if (!request.associated && request.scenario != null) request.scenario.close();
                }
            }
        );
        // AndroidX WebKit feature detection handles WebView provider support on every
        // supported app API level; MWA itself supports API 19+.
        if (webView == null) return;
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.addWebMessageListener(webView, CHANNEL, Collections.singleton(APP_ORIGIN),
            (view, message, origin, mainFrame, reply) -> {
                if (!closed && mainFrame && APP_ORIGIN.equals(origin.toString())
                    && message.getType() == WebMessageCompat.TYPE_STRING) {
                    receive(message.getData(), reply);
                }
            });
    }

    void close() {
        closed = true;
        if (walletChooser != null) walletChooser.dismiss();
        if (pending != null && pending.scenario != null) pending.scenario.close();
        walletLauncher.unregister();
        worker.shutdownNow();
        if (webView == null) return;
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return;
        WebViewCompat.removeWebMessageListener(webView, CHANNEL);
    }

    private void receive(String data, JavaScriptReplyProxy reply) {
        if (data == null || data.length() > 2_500) return;
        Request request = null;
        try {
            JSONObject message = new JSONObject(data);
            request = new Request(message.getString("id"), message.getString("method"), reply);
            if (request.id.length() > 80) return;
            if (pending != null) throw new WalletFailure("WALLET_BUSY", "A wallet request is already open.");
            if (!"restore".equals(request.method) && (launched != null
                || !activity.getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED))) {
                throw new WalletFailure("WALLET_BUSY", "Return to Pawkaroo to continue with your wallet.");
            }
            Session session = readSession();
            switch (request.method) {
                case "restore":
                    reply(request, session == null ? JSONObject.NULL : object("address", session.address), null);
                    break;
                case "connect":
                    chooseWallet(request);
                    break;
                case "disconnect":
                    authorizationFile.delete();
                    if (session == null) reply(request, JSONObject.NULL, null);
                    else launch(request, session.wallet, session, null);
                    break;
                case "send":
                    String address = message.getString("address");
                    if (session == null) throw new WalletFailure("WALLET_AUTHORIZATION", "Connect your wallet first.");
                    if (!session.address.equals(address)) throw accountChanged();
                    byte[] transaction = readTransaction(message.getString("transaction"), address);
                    launch(request, session.wallet, session, transaction);
                    break;
                default:
                    throw new WalletFailure("WALLET_FAILED", "Unknown wallet request.");
            }
        } catch (JSONException failure) {
            if (request != null) reply(request, null, new WalletFailure("WALLET_FAILED", "Invalid wallet request."));
        } catch (WalletFailure failure) {
            if (request != null) reply(request, null, failure);
        }
    }

    private void chooseWallet(Request request) throws WalletFailure {
        LocalAssociationScenario scenario = new LocalAssociationScenario(CLIENT_TIMEOUT_MS);
        try {
            PackageManager manager = activity.getPackageManager();
            Intent intent = LocalAssociationIntentCreator.createAssociationIntent(null, scenario.getPort(), scenario.getSession());
            List<ResolveInfo> matches = manager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY);
            Map<String, ResolveInfo> apps = new LinkedHashMap<>();
            for (ResolveInfo match : matches) {
                if (!apps.containsKey(match.activityInfo.packageName)) apps.put(match.activityInfo.packageName, match);
            }
            List<ResolveInfo> wallets = new ArrayList<>(apps.values());
            if (wallets.isEmpty()) throw new WalletFailure("WALLET_UNAVAILABLE", "Install a compatible Solana wallet to connect.");
            if (wallets.size() == 1) {
                launch(request, component(wallets.get(0)), null, null);
                return;
            }
            CharSequence[] labels = new CharSequence[wallets.size()];
            for (int i = 0; i < wallets.size(); i++) labels[i] = wallets.get(i).loadLabel(manager);
            pending = request;
            walletChooser = new AlertDialog.Builder(activity)
                .setTitle("Connect a Solana wallet")
                .setItems(labels, (dialog, index) -> launch(request, component(wallets.get(index)), null, null))
                .setOnCancelListener(dialog -> reply(request, null, cancelled()))
                .show();
        } finally {
            scenario.close();
        }
    }

    private static ComponentName component(ResolveInfo info) {
        return new ComponentName(info.activityInfo.packageName, info.activityInfo.name);
    }

    private void launch(Request request, ComponentName wallet, Session session, byte[] transaction) {
        pending = request;
        LocalAssociationScenario scenario = new LocalAssociationScenario(CLIENT_TIMEOUT_MS);
        request.scenario = scenario;
        try {
            Intent intent = LocalAssociationIntentCreator.createAssociationIntent(null, scenario.getPort(), scenario.getSession());
            launched = request;
            walletLauncher.launch(intent.setComponent(wallet));
        } catch (ActivityNotFoundException | SecurityException failure) {
            launched = null;
            scenario.close();
            if ("disconnect".equals(request.method)) {
                reply(request, JSONObject.NULL, null);
            } else {
                reply(request, null, new WalletFailure("WALLET_UNAVAILABLE", "This Solana wallet is unavailable. Reconnect to choose another."));
            }
            return;
        }
        worker.execute(() -> {
            Object value = null;
            WalletFailure error = null;
            try {
                MobileWalletAdapterClient client = scenario.start().get(35, TimeUnit.SECONDS);
                request.associated = true;
                if (closed || request.walletClosed) throw cancelled();
                value = execute(request, client, wallet, session, transaction);
            } catch (Exception failure) {
                if ("disconnect".equals(request.method)) value = JSONObject.NULL;
                else error = classify(request, failure);
            } finally {
                try {
                    scenario.close().get(3, TimeUnit.SECONDS);
                } catch (Exception ignored) {
                    // Closing a session cannot change the result of a submitted transaction.
                }
            }
            Object result = value;
            WalletFailure rejection = error;
            activity.runOnUiThread(() -> reply(request, result, rejection));
        });
    }

    private Object execute(Request request, MobileWalletAdapterClient client, ComponentName wallet,
                           Session session, byte[] transaction) throws Exception {
        if ("disconnect".equals(request.method)) {
            client.deauthorize(session.token).get();
            return JSONObject.NULL;
        }
        ProtocolVersion version = request.scenario.getSession().getSessionProperties().protocolVersion;
        MobileWalletAdapterClient.AuthorizationResult authorization;
        if (session == null) {
            authorization = authorize(client, version, null, null);
        } else {
            byte[] expected = Base58.decode(session.address);
            try {
                authorization = authorize(client, version, session.token, expected);
            } catch (ExecutionException failure) {
                if (remoteCode(failure.getCause()) != ProtocolContract.ERROR_AUTHORIZATION_FAILED) throw failure;
                authorizationFile.delete();
                authorization = authorize(client, version, null, expected);
            }
        }
        String address;
        try {
            address = authorizedAddress(authorization, session == null ? null : session.address);
        } catch (WalletFailure failure) {
            if (session != null) authorizationFile.delete();
            throw failure;
        }
        if (closed || request.walletClosed) throw cancelled();
        writeSession(wallet, address, authorization.authToken);
        if (transaction == null) return object("address", address);
        if (closed || request.walletClosed) throw cancelled();

        request.sending = true;
        byte[][] signatures = client.signAndSendTransactions(
            new byte[][] { transaction }, null, null, false, null, null
        ).get().signatures;
        if (signatures.length != 1 || signatures[0].length != 64) {
            throw new WalletFailure("WALLET_SEND_UNCERTAIN", "The wallet did not return a valid signature. Check wallet activity before retrying.");
        }
        return object("signature", Base58.encode(signatures[0]));
    }

    @SuppressWarnings("deprecation") // Legacy MWA wallets negotiate this protocol explicitly.
    private static MobileWalletAdapterClient.AuthorizationResult authorize(
        MobileWalletAdapterClient client, ProtocolVersion version, String token, byte[] expected
    ) throws Exception {
        if (version == ProtocolVersion.LEGACY) {
            return token == null
                ? client.authorize(WALLET_IDENTITY, null, "Pawkaroo", "mainnet-beta").get()
                : client.reauthorize(WALLET_IDENTITY, null, "Pawkaroo", token).get();
        }
        return client.authorize(WALLET_IDENTITY, null, "Pawkaroo", CHAIN, token, null,
            expected == null ? null : new byte[][] { expected }, null).get();
    }

    private static String authorizedAddress(MobileWalletAdapterClient.AuthorizationResult authorization,
                                            String expected) throws WalletFailure {
        for (MobileWalletAdapterClient.AuthorizationResult.AuthorizedAccount account : authorization.accounts) {
            if (account.publicKey.length != 32) continue;
            if (account.chains != null && !Arrays.asList(account.chains).contains(CHAIN)) continue;
            String address = Base58.encode(account.publicKey);
            if (expected == null || expected.equals(address)) return address;
        }
        if (expected != null) throw accountChanged();
        throw new WalletFailure("WALLET_CHAIN", "Choose a Solana mainnet account.");
    }

    private Session readSession() {
        try {
            JSONObject saved = new JSONObject(new String(authorizationFile.readFully(), StandardCharsets.UTF_8));
            ComponentName wallet = ComponentName.unflattenFromString(saved.getString("wallet"));
            if (wallet != null && saved.getLong("installedAt") == installedAt(wallet)) {
                return new Session(wallet, saved.getString("address"), saved.getString("token"));
            }
        } catch (IOException | JSONException | PackageManager.NameNotFoundException ignored) {
            // Missing, unreadable, or uninstalled wallets have no restorable session.
        }
        authorizationFile.delete();
        return null;
    }

    private void writeSession(ComponentName wallet, String address, String token) throws Exception {
        JSONObject data = object("wallet", wallet.flattenToString());
        data.put("installedAt", installedAt(wallet));
        data.put("address", address);
        data.put("token", token);
        FileOutputStream out = authorizationFile.startWrite();
        try {
            out.write(data.toString().getBytes(StandardCharsets.UTF_8));
            authorizationFile.finishWrite(out);
        } catch (IOException failure) {
            authorizationFile.failWrite(out);
            throw failure;
        }
    }

    private long installedAt(ComponentName wallet) throws PackageManager.NameNotFoundException {
        return activity.getPackageManager().getPackageInfo(wallet.getPackageName(), 0).firstInstallTime;
    }

    private static byte[] readTransaction(String encoded, String address) throws WalletFailure {
        byte[] transaction;
        try {
            transaction = Base64.decode(encoded, Base64.NO_WRAP);
        } catch (IllegalArgumentException failure) {
            throw new WalletFailure("WALLET_TRANSACTION", "Invalid transaction encoding.");
        }
        // One unsigned signature slot, followed by a legacy or v0 message with a single fee payer.
        if (transaction.length < 134 || transaction.length > 1232 || transaction[0] != 1) {
            throw new WalletFailure("WALLET_TRANSACTION", "Invalid Solana transaction.");
        }
        for (int i = 1; i < 65; i++) {
            if (transaction[i] != 0) throw new WalletFailure("WALLET_TRANSACTION", "Expected an unsigned transaction.");
        }
        int header = transaction[65] == (byte) 0x80 ? 66 : 65;
        if (transaction[header] != 1 || transaction[header + 3] <= 0) {
            throw new WalletFailure("WALLET_TRANSACTION", "Expected a single Solana wallet signer.");
        }
        byte[] payer = Arrays.copyOfRange(transaction, header + 4, header + 36);
        if (!Base58.encode(payer).equals(address)) throw accountChanged();
        return transaction;
    }

    private static WalletFailure classify(Request request, Exception failure) {
        Throwable cause = failure instanceof ExecutionException ? failure.getCause() : failure;
        if (cause instanceof WalletFailure) return (WalletFailure) cause;
        int code = remoteCode(cause);
        if (code == ProtocolContract.ERROR_NOT_SIGNED) return cancelled();
        if (code == ERROR_CHAIN_NOT_SUPPORTED) {
            return new WalletFailure("WALLET_CHAIN", "This wallet does not support Solana mainnet.");
        }
        if (code == ProtocolContract.ERROR_AUTHORIZATION_FAILED) {
            return new WalletFailure("WALLET_AUTHORIZATION", "Wallet authorization was declined or expired. Reconnect and try again.");
        }
        if (code == ProtocolContract.ERROR_INVALID_PAYLOADS) {
            return new WalletFailure("WALLET_TRANSACTION", "The wallet rejected the transaction.");
        }
        if (request.sending) {
            return new WalletFailure("WALLET_SEND_UNCERTAIN", "The wallet did not confirm submission. Check wallet activity before retrying.");
        }
        if (request.walletClosed) return cancelled();
        return new WalletFailure("WALLET_FAILED", "Could not communicate with the wallet. Try connecting again.");
    }

    private static int remoteCode(Throwable error) {
        return error instanceof JsonRpc20RemoteException ? ((JsonRpc20RemoteException) error).code : 0;
    }

    private static WalletFailure accountChanged() {
        return new WalletFailure("WALLET_ACCOUNT_CHANGED", "The transaction requires the connected wallet account. Reconnect your wallet and review again.");
    }

    private static WalletFailure cancelled() {
        return new WalletFailure("WALLET_CANCELLED", "Wallet request cancelled.");
    }

    private void reply(Request request, Object value, WalletFailure failure) {
        if (request == pending) pending = null;
        if (closed) return;
        JSONObject result = object("id", request.id);
        try {
            if (failure == null) result.put("result", value);
            else {
                result.put("code", failure.code);
                result.put("message", failure.getMessage());
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                request.reply.postMessage(result.toString());
            }
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    private static JSONObject object(String key, String value) {
        try {
            return new JSONObject().put(key, value);
        } catch (JSONException impossible) {
            throw new AssertionError(impossible);
        }
    }

    private static final class Request {
        final String id;
        final String method;
        final JavaScriptReplyProxy reply;
        LocalAssociationScenario scenario;
        volatile boolean associated;
        volatile boolean walletClosed;
        boolean sending;

        Request(String id, String method, JavaScriptReplyProxy reply) {
            this.id = id;
            this.method = method;
            this.reply = reply;
        }
    }

    private static final class Session {
        final ComponentName wallet;
        final String address;
        final String token;

        Session(ComponentName wallet, String address, String token) {
            this.wallet = wallet;
            this.address = address;
            this.token = token;
        }
    }

    private static final class WalletFailure extends Exception {
        final String code;

        WalletFailure(String code, String message) {
            super(message);
            this.code = code;
        }
    }
}
