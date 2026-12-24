package com.aime.app;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.SystemClock;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.UUID;
import java.util.concurrent.Executor;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;

final class DeepSeekSpeech {
    private static final String ENDPOINT = "https://api.deepseek.com/v1/tools/asr";
    private static final int SAMPLE_RATE = 16_000;
    private static final int MAX_SECONDS = 120;
    private static final int FRAME_SAMPLES = SAMPLE_RATE / 25;
    private static final int RESPONSE_LIMIT = 256 * 1024;
    private static final int MAX_UPLOAD_ATTEMPTS = 2;

    interface Listener {
        void onStatus(String phase);
        void onResult(String transcript, String error);
    }

    private final DeepSeekKeyStore keyStore;
    private final Executor workers;
    private final Listener listener;
    private volatile boolean stopped;
    private volatile boolean cancelled;
    private volatile HttpsURLConnection connection;

    DeepSeekSpeech(DeepSeekKeyStore keyStore, Executor workers, Listener listener) {
        this.keyStore = keyStore;
        this.workers = workers;
        this.listener = listener;
    }

    void start() {
        workers.execute(this::run);
    }

    void stop() {
        stopped = true;
    }

    void cancel() {
        cancelled = true;
        stop();
        HttpsURLConnection current = connection;
        if (current != null) workers.execute(current::disconnect);
    }

    private void run() {
        try {
            String apiKey;
            try {
                apiKey = keyStore.read();
            } catch (GeneralSecurityException | IOException exception) {
                throw new Problem("无法读取 DeepSeek API Key，请重新配置密钥或改用文字输入。");
            }
            if (apiKey == null || apiKey.isEmpty()) {
                throw new Problem("请在 My Notes → 笔记菜单 → DeepSeek API Key 配置密钥，或改用文字输入。");
            }
            if (cancelled) return;
            byte[] audio = capture();
            if (cancelled) return;
            listener.onStatus("cloud-transcribing");
            String transcript = transcribeWithRetry(audio, apiKey);
            if (!cancelled) listener.onResult(transcript, null);
        } catch (Problem error) {
            fail(error.getMessage());
        } catch (SocketTimeoutException error) {
            fail("DeepSeek 语音转写超时，请检查网络后重试或改用文字输入。");
        } catch (UnknownHostException error) {
            fail("无法连接 DeepSeek 语音服务（网络或 DNS 不可达），请检查网络后重试。");
        } catch (SSLException error) {
            fail("DeepSeek 语音服务安全连接失败，请检查网络或代理设置。");
        } catch (JSONException error) {
            fail("DeepSeek 语音转写返回格式异常，请重试或改用文字输入。");
        } catch (IOException error) {
            fail("无法从 DeepSeek 获取语音转写（" + error.getClass().getSimpleName() + "），请检查网络或改用文字输入。");
        } catch (RuntimeException error) {
            fail("无法录制语音，请检查麦克风或改用文字输入。");
        }
    }

    private void fail(String message) {
        if (!cancelled) listener.onResult(null, message);
    }

    @SuppressLint("MissingPermission") // MainActivity requests and checks RECORD_AUDIO before starting.
    private byte[] capture() throws Problem {
        int minimum = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT);
        if (minimum <= 0) throw new Problem("这台设备无法开始录音，请改用文字输入。");
        AudioRecord recorder = new AudioRecord(MediaRecorder.AudioSource.MIC, SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
            Math.max(minimum, FRAME_SAMPLES * 4));
        try {
            if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                throw new Problem("无法打开麦克风，请稍后重试或改用文字输入。");
            }
            if (cancelled || stopped) throw new Problem("这次录音未获得有效语音。");
            recorder.startRecording();
            if (recorder.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) {
                throw new Problem("麦克风正在使用，请稍后重试或改用文字输入。");
            }
            listener.onStatus("cloud-recording");
            ByteArrayOutputStream pcm = new ByteArrayOutputStream();
            short[] frame = new short[FRAME_SAMPLES];
            byte[] frameBytes = new byte[FRAME_SAMPLES * 2];
            long started = SystemClock.elapsedRealtime();
            int voicedSamples = 0;
            while (!stopped && !cancelled) {
                long now = SystemClock.elapsedRealtime();
                if (now - started >= MAX_SECONDS * 1000L ||
                        pcm.size() >= SAMPLE_RATE * MAX_SECONDS * 2) break;
                int count = recorder.read(frame, 0, frame.length, AudioRecord.READ_NON_BLOCKING);
                if (count < 0) throw new Problem("录音中断，请重试或改用文字输入。");
                if (count == 0) SystemClock.sleep(15);
                else {
                    long energy = 0;
                    for (int index = 0; index < count; index++) {
                        int value = frame[index];
                        energy += (long) value * value;
                        frameBytes[index * 2] = (byte) value;
                        frameBytes[index * 2 + 1] = (byte) (value >> 8);
                    }
                    pcm.write(frameBytes, 0, count * 2);
                    if (energy / count >= 120L * 120) {
                        voicedSamples += count;
                    }
                }
            }
            if (pcm.size() < SAMPLE_RATE / 5 || voicedSamples < SAMPLE_RATE / 40) {
                throw new Problem("这次录音时间太短或没有听清，请重试或改用文字输入。");
            }
            return wav(pcm.toByteArray());
        } finally {
            try {
                if (recorder.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) recorder.stop();
            } finally {
                recorder.release();
            }
        }
    }

    private static byte[] wav(byte[] pcm) {
        ByteBuffer result = ByteBuffer.allocate(44 + pcm.length).order(ByteOrder.LITTLE_ENDIAN);
        result.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + pcm.length)
            .put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16)
            .putShort((short) 1).putShort((short) 1).putInt(SAMPLE_RATE).putInt(SAMPLE_RATE * 2)
            .putShort((short) 2).putShort((short) 16)
            .put("data".getBytes(StandardCharsets.US_ASCII)).putInt(pcm.length).put(pcm);
        return result.array();
    }

    private String transcribeWithRetry(byte[] audio, String apiKey) throws IOException, JSONException, Problem {
        IOException lastError = null;
        for (int attempt = 0; attempt < MAX_UPLOAD_ATTEMPTS; attempt++) {
            if (cancelled) throw new IOException("Speech cancelled");
            try {
                return transcribe(audio, apiKey);
            } catch (IOException error) {
                lastError = error;
                if (cancelled || attempt + 1 >= MAX_UPLOAD_ATTEMPTS) throw error;
                SystemClock.sleep(350);
            }
        }
        throw lastError != null ? lastError : new IOException("Speech upload failed");
    }

    private String transcribe(byte[] audio, String apiKey) throws IOException, JSONException, Problem {
        String boundary = "AimeSpeech" + UUID.randomUUID().toString().replace("-", "");
        byte[] header = ("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; " +
            "filename=\"speech.wav\"\r\nContent-Type: audio/wav\r\n\r\n").getBytes(StandardCharsets.US_ASCII);
        byte[] end = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.US_ASCII);
        HttpsURLConnection current = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
        connection = current;
        try {
            if (cancelled) throw new IOException("Speech cancelled");
            current.setInstanceFollowRedirects(false);
            current.setRequestMethod("POST");
            current.setConnectTimeout(15_000);
            current.setReadTimeout(60_000);
            current.setUseCaches(false);
            current.setRequestProperty("Authorization", "Bearer " + apiKey);
            current.setRequestProperty("Accept", "application/json");
            current.setRequestProperty("Connection", "close");
            current.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
            current.setFixedLengthStreamingMode((long) header.length + audio.length + end.length);
            current.setDoOutput(true);
            try (OutputStream stream = current.getOutputStream()) {
                stream.write(header);
                stream.write(audio);
                stream.write(end);
                stream.flush();
            }
            int status = current.getResponseCode();
            if (status == 401 || status == 403) {
                throw new Problem("DeepSeek 拒绝了语音转写请求。请检查 API Key 或改用文字输入。");
            }
            if (status == 402) throw new Problem("DeepSeek 账户余额不足，可改用文字输入。");
            if (status == 429) throw new Problem("DeepSeek 语音请求过于频繁，请稍后重试。");
            if (status != 200) {
                throw new Problem("DeepSeek 暂时无法转写（HTTP " + status + "），可改用文字输入。");
            }
            try (InputStream input = current.getInputStream()) {
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                byte[] bytes = new byte[4096];
                int size;
                while ((size = input.read(bytes)) != -1) {
                    if (body.size() + size > RESPONSE_LIMIT) throw new IOException("ASR response too large");
                    body.write(bytes, 0, size);
                }
                JSONObject parsed = new JSONObject(new String(body.toByteArray(), StandardCharsets.UTF_8));
                String text = extractTranscript(parsed);
                if (text.isEmpty()) {
                    throw new Problem("语音转写为空，请重试或改用文字输入。");
                }
                return text;
            }
        } finally {
            connection = null;
            current.disconnect();
        }
    }

    private static String extractTranscript(JSONObject parsed) {
        Object direct = parsed.opt("text");
        if (direct instanceof String && !((String) direct).trim().isEmpty()) {
            return ((String) direct).trim();
        }
        Object alt = parsed.opt("transcript");
        if (alt instanceof String && !((String) alt).trim().isEmpty()) {
            return ((String) alt).trim();
        }
        JSONObject nested = parsed.optJSONObject("data");
        if (nested != null) {
            Object inner = nested.opt("text");
            if (inner instanceof String && !((String) inner).trim().isEmpty()) {
                return ((String) inner).trim();
            }
        }
        return "";
    }

    private static final class Problem extends Exception {
        Problem(String message) { super(message); }
    }
}
