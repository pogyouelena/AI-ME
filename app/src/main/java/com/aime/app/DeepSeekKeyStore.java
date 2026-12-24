package com.aime.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class DeepSeekKeyStore {
    private static final String STORAGE = "deepseek-local-demo";
    private static final String KEY_ALIAS = "aime-deepseek-key";
    private static final String ENCRYPTED_KEY = "encrypted";
    private static final String IV = "iv";
    private final SharedPreferences preferences;

    DeepSeekKeyStore(Context context) {
        preferences = context.getSharedPreferences(STORAGE, Context.MODE_PRIVATE);
    }

    boolean isConfigured() {
        return preferences.contains(ENCRYPTED_KEY) && preferences.contains(IV);
    }

    synchronized String read() throws GeneralSecurityException, IOException {
        if (!isConfigured()) return null;
        try {
            byte[] ciphertext = Base64.decode(preferences.getString(ENCRYPTED_KEY, ""), Base64.NO_WRAP);
            byte[] iv = Base64.decode(preferences.getString(IV, ""), Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, encryptionKey(false), new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException exception) {
            throw new GeneralSecurityException("Invalid credential storage", exception);
        }
    }

    synchronized void save(String apiKey) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, encryptionKey(true));
        byte[] encrypted = cipher.doFinal(apiKey.getBytes(StandardCharsets.UTF_8));
        boolean saved = preferences.edit()
            .putString(ENCRYPTED_KEY, Base64.encodeToString(encrypted, Base64.NO_WRAP))
            .putString(IV, Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
            .commit();
        if (!saved) throw new IOException("Could not save local credential");
    }

    synchronized void clear() throws IOException {
        if (!preferences.edit().clear().commit()) throw new IOException("Could not clear local credential");
    }

    private SecretKey encryptionKey(boolean create) throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) {
            return (SecretKey) store.getKey(KEY_ALIAS, null);
        }
        if (!create) throw new GeneralSecurityException("Local encryption key is missing");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
        return generator.generateKey();
    }
}
