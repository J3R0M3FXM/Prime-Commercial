package ph.primenetwork.prime;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PluginMethod;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;
import ph.primenetwork.prime.smsbridge.BridgeNetwork;
import ph.primenetwork.prime.smsbridge.BridgeStore;
import ph.primenetwork.prime.smsbridge.ListenerService;
import ph.primenetwork.prime.smsbridge.SyncJob;

@CapacitorPlugin(name = "SecureAdminAuth", permissions = {
    @Permission(alias = "sms", strings = {android.Manifest.permission.RECEIVE_SMS})
})
public class SecureAdminAuthPlugin extends Plugin {
    private static final String KEY_ALIAS = "prime_admin_session_v1";
    private static final String PREFS = "prime_secure_admin";
    private static final String CIPHERTEXT = "ciphertext";
    private static final String IV = "iv";

    /** Used only by the user-enabled native foreground service while the UI is closed. */
    public static String readStoredSession(Context context) throws Exception {
        android.content.SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String ciphertext = prefs.getString(CIPHERTEXT, "");
        String iv = prefs.getString(IV, "");
        if (ciphertext.isEmpty() || iv.isEmpty()) return "";
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getKeyForContext(context), new GCMParameterSpec(128, android.util.Base64.decode(iv, android.util.Base64.NO_WRAP)));
        return new String(cipher.doFinal(android.util.Base64.decode(ciphertext, android.util.Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    private static SecretKey getKeyForContext(Context context) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) store.getEntry(KEY_ALIAS, null)).getSecretKey();
        throw new IllegalStateException("Admin session key is unavailable");
    }

    @PluginMethod
    public void store(PluginCall call) {
        String value = call.getString("value", "");
        if (value == null || value.isEmpty()) { call.reject("A session value is required."); return; }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            android.content.SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            prefs.edit().putString(CIPHERTEXT, android.util.Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), android.util.Base64.NO_WRAP))
                .putString(IV, android.util.Base64.encodeToString(cipher.getIV(), android.util.Base64.NO_WRAP)).apply();
            call.resolve();
        } catch (Exception error) { call.reject("Could not protect the Admin session.", error); }
    }

    @PluginMethod
    public void read(PluginCall call) {
        try {
            android.content.SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String ciphertext = prefs.getString(CIPHERTEXT, "");
            String iv = prefs.getString(IV, "");
            if (ciphertext.isEmpty() || iv.isEmpty()) { call.resolve(new JSObject()); return; }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, android.util.Base64.decode(iv, android.util.Base64.NO_WRAP)));
            JSObject result = new JSObject();
            result.put("value", new String(cipher.doFinal(android.util.Base64.decode(ciphertext, android.util.Base64.NO_WRAP)), StandardCharsets.UTF_8));
            call.resolve(result);
        } catch (Exception error) { call.reject("Could not read the protected Admin session.", error); }
    }

    @PluginMethod
    public void startAdminAlerts(PluginCall call) {
        try (BridgeStore store = new BridgeStore(getContext())) {
            if (readStoredSession(getContext()).isEmpty()) throw new Exception("Sign in before enabling Admin alerts.");
            store.prefs().edit().putBoolean("adminAlertsEnabled", true).commit();
            ListenerService.start(getContext());
            call.resolve();
        } catch (Exception error) { call.reject(error.getMessage(), error); }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
        try (BridgeStore store = new BridgeStore(getContext())) {
            store.prefs().edit().putBoolean("adminAlertsEnabled", false).commit();
        }
        call.resolve();
    }

    @PluginMethod
    public void smsStatus(PluginCall call) {
        try (BridgeStore store = new BridgeStore(getContext())) {
            JSObject result = new JSObject();
            result.put("paired", store.paired()); result.put("enabled", store.enabled());
            result.put("status", store.prefs().getString("status", "")); result.put("counts", store.counts());
            call.resolve(result);
        } catch (Exception error) { call.reject("Could not read SMS bridge status.", error); }
    }

    @PluginMethod
    public void pairSms(PluginCall call) {
        String code = call.getString("code", "").trim().toLowerCase(java.util.Locale.US);
        if (!code.matches("[a-f0-9]{32}")) { call.reject("Enter a valid pairing code."); return; }
        new Thread(() -> {
            try (BridgeStore store = new BridgeStore(getContext())) {
                BridgeNetwork.Reply reply = BridgeNetwork.post("/sms/pair", new JSONObject().put("code", code).put("deviceId", store.deviceId()).toString(), null);
                String token = reply.data.optString("token", "");
                if (reply.status != 200 || !token.matches("[a-f0-9]{64}")) throw new Exception("Pairing failed. Create a fresh code in Admin.");
                store.saveToken(token); store.status("Paired. Enable forwarding to grant SMS access.");
                getActivity().runOnUiThread(() -> call.resolve());
            } catch (Exception error) { getActivity().runOnUiThread(() -> call.reject(error.getMessage(), error)); }
        }, "prime-sms-pair").start();
    }

    @PluginMethod
    public void pauseSms(PluginCall call) {
        try (BridgeStore store = new BridgeStore(getContext())) { store.prefs().edit().putBoolean("enabled", false).commit(); ListenerService.start(getContext()); store.status("Forwarding paused."); call.resolve(); }
        catch (Exception error) { call.reject("Could not pause SMS forwarding.", error); }
    }

    @PluginMethod
    public void enableSms(PluginCall call) {
        if (getContext().checkSelfPermission(android.Manifest.permission.RECEIVE_SMS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("sms", call, "smsPermissionResult"); return;
        }
        try (BridgeStore store = new BridgeStore(getContext())) {
            if (!store.paired()) throw new Exception("Pair this payment phone first.");
            store.prefs().edit().putBoolean("enabled", true).commit(); ListenerService.start(getContext()); SyncJob.schedule(getContext());
            store.status("Enabled. Only new matching MayaBiz confirmations are forwarded."); call.resolve();
        } catch (Exception error) { call.reject(error.getMessage(), error); }
    }

    @PermissionCallback
    private void smsPermissionResult(PluginCall call) {
        if (getContext().checkSelfPermission(android.Manifest.permission.RECEIVE_SMS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            call.reject("SMS permission is required to receive payment confirmations."); return;
        }
        enableSms(call);
    }

    @PluginMethod
    public void syncSms(PluginCall call) {
        try (BridgeStore store = new BridgeStore(getContext())) { if (!store.enabled()) throw new Exception("Enable SMS forwarding first."); SyncJob.schedule(getContext()); store.status("Sync scheduled. Delivery is not yet confirmed."); call.resolve(); }
        catch (Exception error) { call.reject(error.getMessage(), error); }
    }

    @PluginMethod
    public void unlock(PluginCall call) {
        KeyguardManager manager = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        if (manager == null || !manager.isKeyguardSecure()) { call.reject("Set an Android screen lock before opening Admin."); return; }
        Intent intent = manager.createConfirmDeviceCredentialIntent("Unlock PRIME Admin", "Confirm your device screen lock to continue.");
        if (intent == null) { call.reject("Android device authentication is unavailable."); return; }
        startActivityForResult(call, intent, "unlockResult");
    }

    @ActivityCallback
    private void unlockResult(PluginCall call, ActivityResult result) {
        if (result.getResultCode() == Activity.RESULT_OK) call.resolve();
        else call.reject("Device authentication was cancelled.");
    }

    @PluginMethod
    public void saveSupportAttachment(PluginCall call) {
        String name = call.getString("name", "attachment.txt");
        String type = call.getString("contentType", "");
        String data = call.getString("data", "");
        if (!java.util.Arrays.asList("image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", "text/plain", "video/mp4", "text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").contains(type)
            || data.isEmpty() || data.length() > 6990508 || !data.matches("[A-Za-z0-9+/]+={0,2}")) {
            call.reject("Invalid support attachment."); return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(type);
        intent.putExtra(Intent.EXTRA_TITLE, name.replaceAll("[\\\\/\\x00-\\x1f]", "_"));
        startActivityForResult(call, intent, "supportAttachmentDestination");
    }

    @ActivityCallback
    private void supportAttachmentDestination(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("Saving was cancelled. The attachment is still available."); return;
        }
        android.net.Uri destination = result.getData().getData();
        getBridge().execute(() -> {
            try {
                byte[] bytes = android.util.Base64.decode(call.getString("data", ""), android.util.Base64.DEFAULT);
                if (bytes.length < 1 || bytes.length > 5 * 1024 * 1024) throw new Exception("Invalid attachment size.");
                try (java.io.OutputStream output = getContext().getContentResolver().openOutputStream(destination, "w")) {
                    if (output == null) throw new Exception("The selected file could not be opened.");
                    output.write(bytes);
                }
                call.resolve();
            } catch (Exception error) { call.reject("Attachment could not be saved. Retry.", error); }
        });
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) store.getEntry(KEY_ALIAS, null)).getSecretKey();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setUserAuthenticationRequired(false).build());
        return generator.generateKey();
    }
}
