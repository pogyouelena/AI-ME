package com.aime.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.Intent;

import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.InputType;
import android.util.AtomicFile;
import android.view.View;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;


import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Collections;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;



public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String BASE = "https://" + HOST;
    private static final String ENTRY = BASE + "/ui/Index.html";
    private static final int PICK_CODE = 71;
    private static final int CAMERA_CODE = 72;
    private static final int SPEECH_CODE = 73;
    private static final int VOICE_NOTE_CODE = 74;
    private static final int MAX_STATE = 8 * 1024 * 1024;
    private static final int MAX_MEDIA = 24 * 1024 * 1024;
    private static final int MAX_PHOTO = 12 * 1024 * 1024;


    private final ExecutorService storage = Executors.newSingleThreadExecutor();
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final ExecutorService speechWorkers = Executors.newCachedThreadPool();
    private WebView web;
    private DeepSeekKeyStore deepSeekKeys;
    private DeepSeekClient deepSeek;
    private AlertDialog deepSeekDialog;
    private File mediaDirectory;
    private AtomicFile state;
    private SpeechRecognizer recognizer;
    private DeepSeekSpeech cloudSpeech;
    private String speechId;
    private boolean speechStopRequested;
    private MediaRecorder voiceRecorder;
    private File voiceTemporary;
    private String voiceStartId;
    private String pickId;
    private String pickKind;
    private int pickLimit;
    private PermissionRequest camera;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    public void onCreate(Bundle saved) {
        super.onCreate(saved);
        mediaDirectory = new File(getFilesDir(), "media");
        state = new AtomicFile(new File(getFilesDir(), "workspace.json"));
        deepSeekKeys = new DeepSeekKeyStore(this);
        deepSeek = new DeepSeekClient(getAssets(), deepSeekKeys);
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                return !isLocal(url) || !"/ui/Index.html".equals(url.getPath());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return serve(request.getUrl(), request.getMethod());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> requestCamera(request));
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (camera == request) camera = null;
            }
        });
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        setContentView(web);
        web.loadUrl(ENTRY);
    }

    private static boolean isLocal(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getHost()) &&
            (url.getPort() == -1 || url.getPort() == 443) && url.getUserInfo() == null;
    }

    private static WebResourceResponse emptyResponse(int code, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", code, reason,
            Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(new byte[0]));
    }

    private WebResourceResponse serve(Uri url, String method) {
        if (!isLocal(url) || !"GET".equals(method)) return emptyResponse(403, "Forbidden");
        String path = url.getPath();
        if (path == null) return emptyResponse(404, "Not Found");
        try {
            if (path.startsWith("/ui/") && !path.contains("..") && !path.contains("\\")) {
                String mime = assetMime(path);
                return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                    200, "OK", Collections.singletonMap("X-Content-Type-Options", "nosniff"),
                    getAssets().open(path.substring(1)));
            }
            if (path.startsWith("/media/")) {
                String name = path.substring(7);
                if (!name.matches("[0-9a-f-]{36}\\.[a-z0-9]{1,6}") || name.endsWith(".part")) {
                    return emptyResponse(404, "Not Found");
                }
                String mime = assetMime(name);
                return new WebResourceResponse(mime, null, 200, "OK",
                    Collections.singletonMap("X-Content-Type-Options", "nosniff"),
                    new FileInputStream(new File(mediaDirectory, name)));
            }
        } catch (IOException ignored) {
            return emptyResponse(404, "Not Found");
        }
        return emptyResponse(404, "Not Found");
    }

    private static String assetMime(String path) {
        int dot = path.lastIndexOf('.');
        String extension = dot >= 0 ? path.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        switch (extension) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "svg": return "image/svg+xml";
            case "jpg":
            case "jpeg": return "image/jpeg";
            case "png": return "image/png";
            case "webp": return "image/webp";
            case "gif": return "image/gif";
            case "avif": return "image/avif";
            case "heic":
            case "heif": return "image/heic";
            case "bmp": return "image/bmp";
            case "mp3": return "audio/mpeg";
            case "m4a": return "audio/mp4";
            case "wav": return "audio/wav";
            case "ogg": return "audio/ogg";
            case "woff": return "font/woff";
            case "woff2": return "font/woff2";
            case "ttf": return "font/ttf";
            case "otf": return "font/otf";
            default: return "application/octet-stream";
        }
    }

    private void requestCamera(PermissionRequest request) {
        if (!isLocal(request.getOrigin()) || camera != null) {
            request.deny();
            return;
        }
        boolean video = false;
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) video = true;
        }
        if (!video) {
            request.deny();
        } else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            camera = request;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_CODE);
        }
    }

    public final class Bridge {
        @JavascriptInterface
        public void request(String id, String action, String payloadJson) {
            if (id == null || id.length() > 100 || action == null) return;
            if (payloadJson == null || payloadJson.length() > MAX_STATE * 2) {
                error(id, "请求内容过大或无效。");
                return;
            }
            JSONObject payload;
            try {
                payload = new JSONObject(payloadJson);
            } catch (JSONException exception) {
                error(id, "请求格式无效。");
                return;
            }
            switch (action) {
                case "load": storage.execute(() -> load(id)); break;
                case "save": storage.execute(() -> save(id, payload)); break;
                case "savePhoto": storage.execute(() -> savePhoto(id, payload)); break;
                case "pick": runOnUiThread(() -> pick(id, payload)); break;
                case "speech": runOnUiThread(() -> beginSpeech(id)); break;
                case "stopSpeech": runOnUiThread(() -> stopSpeech(id)); break;
                case "cancelSpeech": runOnUiThread(() -> cancelSpeech(id)); break;
                case "startVoiceNote": runOnUiThread(() -> beginVoiceNote(id)); break;
                case "stopVoiceNote": runOnUiThread(() -> stopVoiceNote(id)); break;
                case "cancelVoiceNote": runOnUiThread(() -> reply(id, true, cancelVoiceNote())); break;
                case "aiStatus": reply(id, true, deepSeekKeys.isConfigured()); break;
                case "configureAi": runOnUiThread(() -> configureAi(id)); break;
                case "ai": network.execute(() -> requestModel(id, payload)); break;
                case "aiPhoto":
                case "aiPhotoAgent":
                    network.execute(() -> describePhoto(id, payload));
                    break;
                default: error(id, "未知操作。");
            }
        }
    }

    private void reply(String id, boolean succeeded, Object content) {
        JSONObject message = new JSONObject();
        try {
            message.put("ok", succeeded);
            message.put(succeeded ? "value" : "error", content == null ? JSONObject.NULL : content);
        } catch (JSONException ignored) {
            return;
        }
        String script = "typeof window.aiMeNativeResult==='function' && window.aiMeNativeResult(" +
            JSONObject.quote(id) + "," + message + ")";
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript(script, null);
        });
    }

    private void error(String id, String message) {
        reply(id, false, message);
    }

    private void load(String id) {
        if (!state.getBaseFile().exists()) {
            reply(id, true, null);
            return;
        }
        try (InputStream input = state.openRead()) {
            reply(id, true, new JSONObject(new String(readLimited(input, MAX_STATE), StandardCharsets.UTF_8)));
        } catch (IOException | JSONException exception) {
            error(id, "无法读取本机笔记。");
        }
    }

    private void save(String id, JSONObject payload) {
        byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_STATE) {
            error(id, "记录索引过大。");
            return;
        }
        FileOutputStream output = null;
        try {
            output = state.startWrite();
            output.write(bytes);
            state.finishWrite(output);
            reply(id, true, true);
        } catch (IOException exception) {
            if (output != null) state.failWrite(output);
            error(id, "无法保存本机笔记，请检查存储空间。");
        }
    }

    private void pick(String id, JSONObject payload) {
        if (pickId != null) {
            error(id, "已有文件选择窗口打开。");
            return;
        }
        String kind = payload.optString("kind", "file");
        if (!"image".equals(kind) && !"audio".equals(kind) && !"file".equals(kind)) {
            error(id, "文件类型无效。");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image".equals(kind) ? "image/*" : "audio".equals(kind) ? "audio/*" : "*/*");
        boolean multiple = payload.optBoolean("multiple", false);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        pickLimit = multiple ? Math.min(20, Math.max(1, payload.optInt("limit", 5))) : 1;
        pickKind = kind;
        pickId = id;
        try {
            startActivityForResult(intent, PICK_CODE);
        } catch (RuntimeException exception) {
            pickId = null;
            error(id, "无法打开系统文件选择器。");
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK_CODE || pickId == null) return;
        String id = pickId;
        int limit = pickLimit;
        String kind = pickKind;
        pickId = null;
        if (result != RESULT_OK || data == null) {
            reply(id, true, new JSONArray());
            return;
        }
        LinkedHashSet<Uri> files = new LinkedHashSet<>();
        if (data.getData() != null) files.add(data.getData());
        ClipData chosen = data.getClipData();
        if (chosen != null) {
            for (int index = 0; index < chosen.getItemCount(); index++) {
                Uri uri = chosen.getItemAt(index).getUri();
                if (uri != null) files.add(uri);
            }
        }
        if (files.size() > limit) {
            error(id, "最多还能选 " + limit + " 项。");
            return;
        }
        storage.execute(() -> importFiles(id, kind, files));
    }

    private void importFiles(String id, String kind, LinkedHashSet<Uri> files) {
        JSONArray picked = new JSONArray();
        LinkedHashSet<File> created = new LinkedHashSet<>();
        try {
            for (Uri uri : files) {
                if (!"content".equals(uri.getScheme())) throw new IOException();
                String name = displayName(uri);
                String mime = getContentResolver().getType(uri);
                String extension = safeExtension(mime, name, kind);
                mime = assetMime("file." + extension);
                File target = newMedia(extension);
                created.add(target);
                try (InputStream input = getContentResolver().openInputStream(uri);
                     OutputStream output = new FileOutputStream(target)) {
                    if (input == null) throw new IOException();
                    copyLimited(input, output, MAX_MEDIA);
                }
                picked.put(mediaResponse(target, name, mime));
            }
            reply(id, true, picked);
        } catch (IOException | JSONException | SecurityException exception) {
            for (File target : created) target.delete();
            error(id, "无法读取附件。请检查文件格式及大小，单个文件上限为 24 MB。");
        }
    }

    private String displayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME},
                null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.trim().isEmpty()) return name.substring(0, Math.min(150, name.length()));
            }
        } catch (RuntimeException ignored) {
            // Providers can supply an unnamed document.
        }
        return "附件";
    }

    private static String safeExtension(String mime, String name, String kind) throws IOException {
        String normalizedMime = mime == null ? "" : mime.toLowerCase(Locale.ROOT).trim();
        String extension;
        switch (normalizedMime) {
            case "image/jpeg":
            case "image/jpg":
            case "image/pjpeg": extension = "jpg"; break;
            case "image/png": extension = "png"; break;
            case "image/webp": extension = "webp"; break;
            case "image/gif": extension = "gif"; break;
            case "image/avif": extension = "avif"; break;
            case "image/heic":
            case "image/heif": extension = "heic"; break;
            case "image/bmp":
            case "image/x-ms-bmp": extension = "bmp"; break;
            case "audio/mpeg": extension = "mp3"; break;
            case "audio/mp4":
            case "audio/x-m4a": extension = "m4a"; break;
            case "audio/wav":
            case "audio/x-wav": extension = "wav"; break;
            case "audio/ogg": extension = "ogg"; break;
            default: extension = inferExtensionFromName(name, kind);
        }
        String managedMime = assetMime("file." + extension);
        if ("image".equals(kind) && !managedMime.startsWith("image/")) throw new IOException();
        if ("audio".equals(kind) && !managedMime.startsWith("audio/")) throw new IOException();
        return extension;
    }

    private static String inferExtensionFromName(String name, String kind) {
        if (name != null) {
            int dot = name.lastIndexOf('.');
            if (dot >= 0 && dot + 1 < name.length()) {
                String ext = name.substring(dot + 1).toLowerCase(Locale.ROOT);
                switch (ext) {
                    case "jpg":
                    case "jpeg": return "jpg";
                    case "png":
                    case "webp":
                    case "gif":
                    case "avif":
                    case "heic":
                    case "heif":
                    case "bmp":
                    case "mp3":
                    case "m4a":
                    case "wav":
                    case "ogg": return ext;
                    default: break;
                }
            }
        }
        if ("image".equals(kind)) return "jpg";
        return "dat";
    }

    private JSONObject mediaResponse(File target, String name, String mime) throws JSONException {
        return new JSONObject().put("url", BASE + "/media/" + target.getName())
            .put("name", name).put("mime", mime);
    }

    private File newMedia(String extension) throws IOException {
        if (!mediaDirectory.isDirectory() && !mediaDirectory.mkdirs()) throw new IOException();
        return new File(mediaDirectory, UUID.randomUUID() + "." + extension);
    }

    private void savePhoto(String id, JSONObject payload) {
        String value = payload.optString("dataUrl");
        String prefix = "data:image/jpeg;base64,";
        if (!value.startsWith(prefix) || value.length() > MAX_PHOTO * 4 / 3 + prefix.length() + 4) {
            error(id, "照片格式无效或文件过大。");
            return;
        }
        File target = null;
        try {
            byte[] bytes = Base64.decode(value.substring(prefix.length()), Base64.DEFAULT);
            if (bytes.length < 3 || bytes.length > MAX_PHOTO || (bytes[0] & 255) != 255 ||
                    (bytes[1] & 255) != 216 || (bytes[2] & 255) != 255) throw new IOException();
            target = newMedia("jpg");
            try (OutputStream output = new FileOutputStream(target)) {
                output.write(bytes);
            }
            reply(id, true, mediaResponse(target, "拍摄照片.jpg", "image/jpeg"));
        } catch (IOException | IllegalArgumentException | JSONException exception) {
            if (target != null) target.delete();
            error(id, "无法保存照片。");
        }
    }

    private void beginSpeech(String id) {
        if (speechId != null) {
            error(id, "语音识别已经开始。");
            return;
        }
        if (voiceStartId != null || voiceRecorder != null) {
            error(id, "正在录制语音附件。");
            return;
        }
        speechId = id;
        speechStopRequested = false;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, SPEECH_CODE);
        } else {
            startRecognizer();
        }
    }

    private void startRecognizer() {
        String session = speechId;
        if (session == null) return;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            startCloudSpeech();
            return;
        }
        try {
            SpeechRecognizer system = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer = system;
            system.setRecognitionListener(new RecognitionListener() {
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rms) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onPartialResults(Bundle partial) {}
                @Override public void onEvent(int type, Bundle params) {}
                @Override public void onError(int code) {
                    if (!session.equals(speechId) || recognizer != system) return;
                    if (code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                        finishSpeech(null, "没有识别到语音，请重新试一次。");
                    } else if (canUseSpeechFallback(code) && !speechStopRequested) {
                        startCloudSpeech();
                    } else {
                        finishSpeech(null, "语音识别失败，请检查设备的语音服务或网络。");
                    }
                }
                @Override public void onResults(Bundle results) {
                    if (!session.equals(speechId) || recognizer != system) return;
                    java.util.ArrayList<String> alternatives =
                        results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    String transcript = alternatives == null || alternatives.isEmpty() ? "" : alternatives.get(0);
                    finishSpeech(transcript, transcript == null || transcript.trim().isEmpty() ? "没有识别到语音。" : null);
                }
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN")
                .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            system.startListening(intent);
            speechStatus("system");
        } catch (RuntimeException exception) {
            startCloudSpeech();
        }
    }

    private static boolean canUseSpeechFallback(int code) {
        return code == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ||
            code == SpeechRecognizer.ERROR_NETWORK ||
            code == SpeechRecognizer.ERROR_SERVER ||
            code == SpeechRecognizer.ERROR_CLIENT ||
            code == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ||
            code == SpeechRecognizer.ERROR_SERVER_DISCONNECTED ||
            code == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ||
            code == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE;
    }

    private void startCloudSpeech() {
        String session = speechId;
        if (session == null || cloudSpeech != null) return;
        destroyRecognizer();
        if (!deepSeekKeys.isConfigured()) {
            finishSpeech(null, "系统语音服务不可用。请在 My Notes → 笔记菜单 → DeepSeek API Key 配置密钥，或改用文字输入。");
            return;
        }
        cloudSpeech = new DeepSeekSpeech(deepSeekKeys, speechWorkers, new DeepSeekSpeech.Listener() {
            @Override public void onStatus(String phase) {
                runOnUiThread(() -> {
                    if (session.equals(speechId)) speechStatus(phase);
                });
            }

            @Override public void onResult(String transcript, String failure) {
                runOnUiThread(() -> {
                    if (session.equals(speechId)) finishSpeech(transcript, failure);
                });
            }
        });
        cloudSpeech.start();
    }

    private void speechStatus(String phase) {
        if (web == null) return;
        web.evaluateJavascript("if (typeof window.aiMeSpeechStatus==='function') window.aiMeSpeechStatus(" +
            JSONObject.quote(phase) + ")", null);
    }

    private void stopSpeech(String id) {
        if (speechId == null || (recognizer == null && cloudSpeech == null)) {
            reply(id, true, false);
            return;
        }
        speechStopRequested = true;
        if (cloudSpeech != null) {
            cloudSpeech.stop();
            reply(id, true, true);
            return;
        }
        try {
            recognizer.stopListening();
            reply(id, true, true);
        } catch (RuntimeException exception) {
            finishSpeech(null, "无法完成本次语音识别。");
            error(id, "无法停止语音识别。");
        }
    }

    private void cancelSpeech(String id) {
        if (speechId == null) {
            reply(id, true, false);
            return;
        }
        finishSpeech(null, "已取消本次录音。");
        reply(id, true, true);
    }

    private void finishSpeech(String transcript, String failure) {
        String id = speechId;
        speechId = null;
        destroyRecognizer();
        if (cloudSpeech != null) {
            cloudSpeech.cancel();
            cloudSpeech = null;
        }
        if (id == null) return;
        if (failure != null) error(id, failure);
        else reply(id, true, transcript);
    }

    private void destroyRecognizer() {
        SpeechRecognizer system = recognizer;
        recognizer = null;
        if (system != null) system.destroy();
    }

    private void beginVoiceNote(String id) {
        if (speechId != null || voiceStartId != null || voiceRecorder != null) {
            error(id, "已有语音操作正在进行。");
            return;
        }
        voiceStartId = id;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, VOICE_NOTE_CODE);
        } else {
            startVoiceRecorder();
        }
    }

    private void startVoiceRecorder() {
        String id = voiceStartId;
        voiceStartId = null;
        try {
            voiceTemporary = newMedia("part");
            voiceRecorder = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(this) : new MediaRecorder();
            voiceRecorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            voiceRecorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            voiceRecorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            voiceRecorder.setAudioEncodingBitRate(96000);
            voiceRecorder.setOutputFile(voiceTemporary.getAbsolutePath());
            voiceRecorder.prepare();
            voiceRecorder.start();
            reply(id, true, true);
        } catch (IOException | RuntimeException exception) {
            cancelVoiceNote();
            error(id, "无法启动语音附件录制。");
        }
    }

    private void stopVoiceNote(String id) {
        if (voiceRecorder == null || voiceTemporary == null) {
            error(id, "目前没有可保存的录音。");
            return;
        }
        File temporary = voiceTemporary;
        File target = null;
        try {
            voiceRecorder.stop();
            if (temporary.length() == 0 || temporary.length() > MAX_MEDIA) throw new IOException();
            target = newMedia("m4a");
            if (!temporary.renameTo(target)) throw new IOException();
            reply(id, true, mediaResponse(target, "语音附件.m4a", "audio/mp4"));
        } catch (IOException | RuntimeException | JSONException exception) {
            if (target != null) target.delete();
            error(id, "无法保存语音附件。请检查录音长度及可用存储空间。");
        } finally {
            cancelVoiceNote();
        }
    }

    private boolean cancelVoiceNote() {
        boolean active = voiceStartId != null || voiceRecorder != null;
        if (voiceStartId != null) {
            error(voiceStartId, "已取消语音附件录制。");
            voiceStartId = null;
        }
        if (voiceRecorder != null) {
            voiceRecorder.release();
            voiceRecorder = null;
        }
        if (voiceTemporary != null) {
            voiceTemporary.delete();
            voiceTemporary = null;
        }
        return active;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        boolean granted = results.length != 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (code == CAMERA_CODE) {
            PermissionRequest request = camera;
            camera = null;
            if (request != null) {
                if (granted) request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else request.deny();
            }
        } else if (code == SPEECH_CODE && speechId != null) {
            if (granted) startRecognizer();
            else finishSpeech(null, "麦克风权限未开启。");
        } else if (code == VOICE_NOTE_CODE && voiceStartId != null) {
            if (granted) {
                startVoiceRecorder();
            } else {
                error(voiceStartId, "麦克风权限未开启。");
                voiceStartId = null;
            }
        }
    }

    private void configureAi(String id) {
        if (deepSeekDialog != null) {
            error(id, "DeepSeek 设置已打开。");
            return;
        }
        boolean configured = deepSeekKeys.isConfigured();
        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        if (Build.VERSION.SDK_INT >= 26) field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setHint(configured ? "已保存，可填写新 Key" : "DeepSeek API Key");
        field.setContentDescription("DeepSeek API Key");
        LinearLayout content = new LinearLayout(this);
        int inset = Math.round(24 * getResources().getDisplayMetrics().density);
        content.setPadding(inset, 0, inset, 0);
        content.addView(field, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        AlertDialog.Builder builder = new AlertDialog.Builder(this)
            .setTitle("DeepSeek 设置")
            .setMessage("模型：" + DeepSeekClient.MODEL + "。Key 加密保存在这台手机。使用 AI 功能时，App 会向 DeepSeek 发送该操作所需的内容，包括云端转写的语音、当前识别的照片、转写文本、已选笔记或聊天。")
            .setView(content)
            .setPositiveButton("保存", null)
            .setNegativeButton("取消", null);
        if (configured) builder.setNeutralButton("清除 Key", null);
        AlertDialog dialog = builder.create();
        deepSeekDialog = dialog;
        dialog.setOnDismissListener(ignored -> {
            field.getText().clear();
            deepSeekDialog = null;
            reply(id, true, deepSeekKeys.isConfigured());
        });
        dialog.setOnShowListener(ignored -> {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button -> {
                String key = field.getText().toString().trim();
                if (key.isEmpty() && configured) {
                    dialog.dismiss();
                    return;
                }
                if (!key.matches("[!-~]{1,512}")) {
                    field.setError("请输入有效的 API Key。");
                    return;
                }
                commitAiKey(dialog, field, key);
            });
            if (configured) {
                dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(
                    button -> commitAiKey(dialog, field, null));
            }
            if (dialog.getWindow() != null) {
                dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
        });
        dialog.show();
    }

    private void commitAiKey(AlertDialog dialog, EditText field, String key) {
        setAiDialogEnabled(dialog, field, false);
        storage.execute(() -> {
            try {
                if (key == null) deepSeekKeys.clear();
                else deepSeekKeys.save(key);
                runOnUiThread(() -> {
                    if (deepSeekDialog == dialog) dialog.dismiss();
                });
            } catch (GeneralSecurityException | IOException ignored) {
                runOnUiThread(() -> {
                    if (deepSeekDialog != dialog) return;
                    setAiDialogEnabled(dialog, field, true);
                    field.setError("无法更新手机上的 API Key，请重试。");
                });
            }
        });
    }

    private static void setAiDialogEnabled(AlertDialog dialog, EditText field, boolean enabled) {
        field.setEnabled(enabled);
        dialog.setCancelable(enabled);
        dialog.setCanceledOnTouchOutside(enabled);
        for (int button : new int[]{AlertDialog.BUTTON_POSITIVE, AlertDialog.BUTTON_NEUTRAL,
            AlertDialog.BUTTON_NEGATIVE}) {
            if (dialog.getButton(button) != null) dialog.getButton(button).setEnabled(enabled);
        }
    }

    private void requestModel(String id, JSONObject payload) {
        try {
            reply(id, true, deepSeek.execute(payload));
        } catch (DeepSeekClient.Problem problem) {
            error(id, problem.getMessage());
        }
    }
    private void describePhoto(String id, JSONObject payload) {
        try {
            reply(id, true, deepSeek.analyzePhotoAgent(
                payload.optString("dataUrl"),
                payload.optString("userText", "")
            ));
        } catch (DeepSeekClient.Problem problem) {
            error(id, problem.getMessage());
        }
    }

    private static byte[] readLimited(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        copyLimited(input, buffer, limit);
        return buffer.toByteArray();
    }

    private static void copyLimited(InputStream source, OutputStream destination, int limit) throws IOException {
        byte[] block = new byte[8192];
        int total = 0;
        int size;
        while ((size = source.read(block)) != -1) {
            total += size;
            if (total > limit) throw new IOException();
            destination.write(block, 0, size);
        }
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("typeof window.aiMeAndroidBack==='function' && window.aiMeAndroidBack()", handled -> {
            if (!"true".equals(handled)) super.onBackPressed();
        });
    }

    @Override
    protected void onStop() {
        if (recognizer != null || cloudSpeech != null) finishSpeech(null, "语音识别已结束。");
        if (voiceRecorder != null) cancelVoiceNote();
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        finishSpeech(null, "语音识别已结束。");
        cancelVoiceNote();
        if (camera != null) {
            camera.deny();
            camera = null;
        }
        if (deepSeekDialog != null) deepSeekDialog.dismiss();
        if (web != null) {
            web.removeJavascriptInterface("AndroidApp");
            web.destroy();
            web = null;
        }
        storage.shutdown();
        network.shutdownNow();
        speechWorkers.shutdown();
        super.onDestroy();
    }
}





