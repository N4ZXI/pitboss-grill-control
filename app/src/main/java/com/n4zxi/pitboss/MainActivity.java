package com.n4zxi.pitboss;

import android.app.Activity;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Single-activity shell: a WebView runs the control panel UI from assets/www
 * and calls back into this class through the "Native" JavaScript bridge.
 * All network work (grill RPC and the web page installer) happens here.
 */
public class MainActivity extends Activity {

    private static final int MIN_FREE = 20 * 1024;
    private static final int CHUNK = 768;

    private WebView web;
    private MediaPlayer player;
    private int rpcId = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setBackgroundColor(0xFF0f1115);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(), "Native");
        setContentView(web);
        web.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.evaluateJavascript("window.__paused=true;", null);
        stopSoundNow();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.__paused=false;", null);
    }

    @Override
    protected void onDestroy() {
        stopSoundNow();
        if (web != null) {
            web.removeJavascriptInterface("Native");
            web.destroy();
        }
        super.onDestroy();
    }

    // ------------------------------------------------------------------
    // JavaScript bridge
    // ------------------------------------------------------------------

    class Bridge {
        @JavascriptInterface
        public String info() {
            JSONObject o = new JSONObject();
            try {
                o.put("version", "1.0");
                o.put("sdk", android.os.Build.VERSION.SDK_INT);
            } catch (Exception ignored) {
            }
            return o.toString();
        }

        /** POST one JSON-RPC call to the grill. Returns {"ok":true,"resp":{...}} or {"ok":false,"error":"..."}. */
        @JavascriptInterface
        public String rpc(String ip, String method, String paramsJson) {
            JSONObject out = new JSONObject();
            try {
                JSONObject params = null;
                if (paramsJson != null && !paramsJson.trim().isEmpty()) {
                    params = new JSONObject(paramsJson);
                }
                JSONObject resp = rpcCall(ip, method, params, 8000);
                out.put("ok", true);
                out.put("resp", resp);
            } catch (Exception e) {
                try {
                    out.put("ok", false);
                    out.put("error", errText(e));
                } catch (Exception ignored) {
                }
            }
            return out.toString();
        }

        /** Install the bundled control page on the grill (same steps as portable/install.py). */
        @JavascriptInterface
        public String updateWeb(String ip, String board, String model) {
            return doInstall(ip, board, model).toString();
        }

        /** Read a file from the app assets (used for models.json). */
        @JavascriptInterface
        public String asset(String name) {
            try {
                return readAsset(name);
            } catch (Exception e) {
                return "";
            }
        }

        /** Play an alarm or reach sound natively (works even when WebView audio is blocked). */
        @JavascriptInterface
        public void beep(String kind) {
            playSound(kind);
        }

        @JavascriptInterface
        public void stopSound() {
            stopSoundNow();
        }
    }

    private static String errText(Exception e) {
        String m = e.getMessage();
        return (m == null || m.isEmpty()) ? e.getClass().getSimpleName() : m;
    }

    // ------------------------------------------------------------------
    // RPC
    // ------------------------------------------------------------------

    static class RpcError extends Exception {
        final int code;

        RpcError(int code, String message) {
            super(message);
            this.code = code;
        }
    }

    private synchronized JSONObject rpcCall(String ip, String method, JSONObject params, int readTimeoutMs)
            throws Exception {
        URL u = new URL("http://" + ip.trim() + "/rpc");
        HttpURLConnection c = (HttpURLConnection) u.openConnection();
        c.setConnectTimeout(4000);
        c.setReadTimeout(readTimeoutMs);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "text/plain;charset=UTF-8");
        JSONObject body = new JSONObject();
        body.put("id", ++rpcId);
        body.put("method", method);
        if (params != null) body.put("params", params);
        byte[] out = body.toString().getBytes(StandardCharsets.UTF_8);
        try (OutputStream os = c.getOutputStream()) {
            os.write(out);
        }
        int code = c.getResponseCode();
        InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
        String txt = "";
        if (is != null) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
            is.close();
            txt = bos.toString("UTF-8");
        }
        if (code == 401) throw new RpcError(401, "unauthorized (grill password is set)");
        if (code >= 400) throw new RpcError(code, "HTTP " + code + " from " + method);
        JSONObject j = new JSONObject(txt);
        if (j.has("error") && !j.isNull("error")) {
            Object e = j.get("error");
            if (e instanceof JSONObject) {
                throw new RpcError(((JSONObject) e).optInt("code", 0),
                        ((JSONObject) e).optString("message", "RPC error"));
            }
            throw new RpcError(0, String.valueOf(e));
        }
        return j;
    }

    private Object rpcResult(String ip, String method, JSONObject params, int timeoutMs) throws Exception {
        JSONObject j = rpcCall(ip, method, params, timeoutMs);
        return j.isNull("result") ? null : j.opt("result");
    }

    private String httpGet(String ip, String path, int timeoutMs) throws Exception {
        URL u = new URL("http://" + ip.trim() + path);
        HttpURLConnection c = (HttpURLConnection) u.openConnection();
        c.setConnectTimeout(4000);
        c.setReadTimeout(timeoutMs);
        int code = c.getResponseCode();
        if (code != 200) throw new RuntimeException("GET " + path + " -> HTTP " + code);
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (InputStream is = c.getInputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
        }
        return bos.toString("UTF-8");
    }

    // ------------------------------------------------------------------
    // Web page installer (mirrors portable/install.py)
    // ------------------------------------------------------------------

    private String readAsset(String name) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (InputStream is = getAssets().open(name)) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
        }
        return bos.toString("UTF-8");
    }

    private static String sha256Hex(byte[] data) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] d = md.digest(data);
        StringBuilder sb = new StringBuilder();
        for (byte b : d) sb.append(String.format(Locale.US, "%02x", b & 0xff));
        return sb.toString();
    }

    private List<JSONObject> listExt(String ip) throws Exception {
        List<JSONObject> list = new ArrayList<>();
        Object r = rpcResult(ip, "FS.ListExt", new JSONObject(), 8000);
        if (r instanceof JSONArray) {
            JSONArray a = (JSONArray) r;
            for (int i = 0; i < a.length(); i++) {
                if (a.optJSONObject(i) != null) list.add(a.getJSONObject(i));
            }
        }
        return list;
    }

    private int sizeOf(String ip, String name) throws Exception {
        for (JSONObject x : listExt(ip)) {
            if (name.equals(x.optString("name"))) return x.optInt("size", -1);
        }
        return -1;
    }

    private byte[] readFile(String ip, String name) throws Exception {
        int size = sizeOf(ip, name);
        if (size < 0) throw new RuntimeException(name + " is not on the device");
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        int off = 0;
        while (off < size) {
            JSONObject p = new JSONObject();
            p.put("filename", name);
            p.put("offset", off);
            p.put("len", Math.min(512, size - off));
            Object r = rpcResult(ip, "FS.Get", p, 8000);
            if (!(r instanceof JSONObject)) break;
            JSONObject ro = (JSONObject) r;
            byte[] c = Base64.decode(ro.optString("data", ""), Base64.DEFAULT);
            bos.write(c);
            off += c.length;
            if (!ro.optBoolean("left", false)) break;
            if (c.length == 0) break;
        }
        return bos.toByteArray();
    }

    private void putFile(String ip, String name, byte[] data) throws Exception {
        int off = 0;
        while (off < data.length) {
            int n = Math.min(CHUNK, data.length - off);
            byte[] piece = new byte[n];
            System.arraycopy(data, off, piece, 0, n);
            boolean done = false;
            Exception last = null;
            for (int attempt = 0; attempt < 6 && !done; attempt++) {
                try {
                    JSONObject p = new JSONObject();
                    p.put("filename", name);
                    p.put("data", Base64.encodeToString(piece, Base64.NO_WRAP));
                    p.put("append", off > 0);
                    rpcResult(ip, "FS.Put", p, 10000);
                    if (sizeOf(ip, name) == off + n) {
                        done = true;
                        break;
                    }
                } catch (Exception e) {
                    last = e;
                }
                Thread.sleep(1000);
                try {
                    if (sizeOf(ip, name) == off + n) done = true;
                } catch (Exception ignored) {
                }
            }
            if (!done) {
                int cur = -1;
                try {
                    cur = sizeOf(ip, name);
                } catch (Exception ignored) {
                }
                if (cur != off && cur != off + n) {
                    throw new RuntimeException("upload size went wrong at " + off + ": device has " + cur);
                }
                if (cur != off + n) {
                    throw new RuntimeException("upload failed at offset " + off + ": "
                            + (last == null ? "size not confirmed" : errText(last)));
                }
            }
            off += n;
        }
    }

    private JSONObject waitUp(String ip, int prevUptime, int limitSec) throws Exception {
        long t0 = System.currentTimeMillis();
        Exception last = null;
        while (System.currentTimeMillis() - t0 < limitSec * 1000L) {
            try {
                Object r = rpcResult(ip, "Sys.GetInfo", new JSONObject(), 5000);
                if (r instanceof JSONObject) {
                    JSONObject info = (JSONObject) r;
                    if (prevUptime < 0 || info.optInt("uptime", Integer.MAX_VALUE) < prevUptime) {
                        return info;
                    }
                }
            } catch (Exception e) {
                last = e;
            }
            Thread.sleep(2000);
        }
        throw new RuntimeException("module did not answer within " + limitSec + " s"
                + (last == null ? "" : " (" + errText(last) + ")"));
    }

    private JSONObject doInstall(String ipIn, String boardIn, String model) {
        JSONObject res = new JSONObject();
        StringBuilder log = new StringBuilder();
        String ip = ipIn == null ? "" : ipIn.trim();
        try {
            if (ip.isEmpty()) throw new RuntimeException("enter the grill IP address first");
            String board = boardIn == null ? "" : boardIn.trim().toUpperCase(Locale.US);
            JSONObject models = new JSONObject(readAsset("models.json"));
            JSONObject boards = models.getJSONObject("boards");
            JSONObject mods = models.getJSONObject("models");
            if (!boards.has(board)) throw new RuntimeException("board " + board + " is not supported");
            if (!mods.has(model)) throw new RuntimeException("model " + model + " is not in the model table");
            JSONArray ma = mods.getJSONArray(model);
            if (!board.equals(ma.getString(0))) {
                throw new RuntimeException("model " + model + " uses board " + ma.getString(0) + ", not " + board);
            }
            int min = ma.getInt(1), max = ma.getInt(2), probes = ma.getInt(4);
            String inc = models.getJSONArray("incs").getString(ma.getInt(3));
            boolean lights = ma.getBoolean(5);
            int tLen = boards.getJSONArray(board).getInt(0);
            int sLen = boards.getJSONArray(board).getInt(1);

            // 1. HTTP must answer.
            String body;
            try {
                body = httpGet(ip, "/", 8000);
            } catch (Exception e) {
                throw new RuntimeException("no HTTP page from " + ip + " (" + errText(e)
                        + "). This module serves no HTTP, so a local page cannot run on it. Nothing was changed.");
            }
            log.append("GET / -> HTTP 200, ").append(body.length()).append(" bytes\n");

            // 2. RPC and identity.
            rpcResult(ip, "RPC.Ping", new JSONObject(), 8000);
            Object r = rpcResult(ip, "Sys.GetInfo", new JSONObject(), 8000);
            if (!(r instanceof JSONObject)) throw new RuntimeException("Sys.GetInfo returned no data");
            JSONObject info = (JSONObject) r;
            int fsFree = info.optInt("fs_free", -1);
            int fsSize = info.optInt("fs_size", -1);
            log.append("unit: ").append(info.optString("id"))
                    .append("  app=").append(info.optString("app"))
                    .append("  mg_version=").append(info.optString("mg_version"))
                    .append("  fw=").append(info.optString("fw_version")).append("\n");
            log.append("fs_size=").append(fsSize).append("  fs_free=").append(fsFree).append("\n");
            if (fsFree < 0 || fsFree < MIN_FREE) {
                throw new RuntimeException("fs_free is " + fsFree + " bytes, under the " + MIN_FREE
                        + " byte limit. Nothing was changed.");
            }

            // 3. State must be readable without a grill password.
            JSONObject state;
            try {
                Object sr = rpcResult(ip, "PB.GetState", new JSONObject(), 8000);
                state = (sr instanceof JSONObject) ? (JSONObject) sr : new JSONObject();
            } catch (RpcError e) {
                if (e.code == 401) {
                    throw new RuntimeException("PB.GetState returned 401 Unauthorized: a grill password is set. "
                            + "Not touching it. Nothing was changed.");
                }
                throw e;
            }
            String sc12 = state.optString("sc_12", "");
            String sc11 = state.optString("sc_11", "");
            if (sc12.length() < tLen * 2 || !sc12.toUpperCase(Locale.US).startsWith("FE0C")) {
                throw new RuntimeException("sc_12 does not look like an FE0C frame for board " + board
                        + " (got " + sc12 + ")");
            }
            log.append("PB.GetState: sc_12 ").append(sc12.length() / 2).append(" bytes (needs >= ")
                    .append(tLen).append("), sc_11 ").append(sc11.length() / 2).append(" bytes\n");

            // 4. Back up current index.html by rename; never touch index.orig.
            List<JSONObject> files = listExt(ip);
            boolean hasIndex = false;
            for (JSONObject x : files) {
                if ("index.html".equals(x.optString("name"))) {
                    hasIndex = true;
                    break;
                }
            }
            if (!hasIndex) throw new RuntimeException("index.html is not on the volume; refusing to start.");
            String ts = new SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(new Date());
            String bak = "index." + ts;
            for (JSONObject x : files) {
                if (bak.equals(x.optString("name"))) {
                    bak = "index." + ts + "-" + new SimpleDateFormat("ss", Locale.US).format(new Date());
                    break;
                }
            }
            int oldSize = sizeOf(ip, "index.html");
            JSONObject rp = new JSONObject();
            rp.put("src", "index.html");
            rp.put("dst", bak);
            rpcResult(ip, "FS.Rename", rp, 8000);
            if (sizeOf(ip, bak) != oldSize || sizeOf(ip, "index.html") != -1) {
                throw new RuntimeException("backup rename failed; index.html is still in place.");
            }
            log.append("backup: index.html -> ").append(bak).append(" (").append(oldSize).append(" bytes)\n");

            // 5. Render the CFG line and upload the page.
            String src = readAsset("grillpage.html");
            JSONObject cfg = new JSONObject();
            cfg.put("board", board);
            cfg.put("model", model);
            cfg.put("min", min);
            cfg.put("max", max);
            cfg.put("inc", inc);
            cfg.put("probes", probes);
            cfg.put("lights", lights);
            String cfgLine = "const CFG=" + cfg.toString() + ";";
            String[] lines = src.split("\n", -1);
            StringBuilder sb = new StringBuilder();
            int hit = 0;
            for (int i = 0; i < lines.length; i++) {
                String ln = lines[i];
                if (ln.startsWith("const CFG=") && ln.trim().endsWith(";")) {
                    sb.append(cfgLine);
                    hit++;
                } else {
                    sb.append(ln);
                }
                if (i < lines.length - 1) sb.append("\n");
            }
            if (hit != 1) throw new RuntimeException("CFG line not found exactly once in the page");
            byte[] data = sb.toString().getBytes(StandardCharsets.UTF_8);
            String wantSha = sha256Hex(data);
            log.append("local page: ").append(data.length).append(" bytes  sha256 ").append(wantSha).append("\n");

            try {
                putFile(ip, "index.html", data);
            } catch (Exception e) {
                log.append("upload failed: ").append(errText(e)).append("; restoring backup\n");
                try {
                    JSONObject rmv = new JSONObject();
                    rmv.put("filename", "index.html");
                    rpcResult(ip, "FS.Remove", rmv, 8000);
                    JSONObject rr = new JSONObject();
                    rr.put("src", bak);
                    rr.put("dst", "index.html");
                    rpcResult(ip, "FS.Rename", rr, 8000);
                } catch (Exception ignored) {
                }
                throw new RuntimeException("upload failed; original index.html restored.");
            }

            byte[] got = readFile(ip, "index.html");
            String gotSha = sha256Hex(got);
            log.append("read back: ").append(got.length).append(" bytes  sha256 ").append(gotSha).append("\n");
            if (!gotSha.equals(wantSha)) {
                try {
                    JSONObject rmv = new JSONObject();
                    rmv.put("filename", "index.html");
                    rpcResult(ip, "FS.Remove", rmv, 8000);
                    JSONObject rr = new JSONObject();
                    rr.put("src", bak);
                    rr.put("dst", "index.html");
                    rpcResult(ip, "FS.Rename", rr, 8000);
                } catch (Exception ignored) {
                }
                throw new RuntimeException("sha mismatch; original index.html restored.");
            }

            // 6. Reboot and verify again from the running device.
            int before = info.optInt("uptime", 0);
            try {
                rpcResult(ip, "Sys.Reboot", new JSONObject(), 5000);
            } catch (Exception ignored) {
            }
            Thread.sleep(8000);
            JSONObject info2 = waitUp(ip, before + 1, 120);
            log.append("up: uptime=").append(info2.optInt("uptime")).append("\n");
            byte[] got2 = readFile(ip, "index.html");
            String got2Sha = sha256Hex(got2);
            log.append("after reboot: ").append(got2.length).append(" bytes  sha256 ").append(got2Sha).append("\n");
            String served = httpGet(ip, "/", 8000);
            String httpSha = sha256Hex(served.getBytes(StandardCharsets.UTF_8));
            log.append("GET /: HTTP 200  ").append(served.length()).append(" bytes  sha256 ")
                    .append(httpSha).append("\n");
            if (!got2Sha.equals(wantSha) || !httpSha.equals(wantSha)) {
                throw new RuntimeException("installed page does not match after reboot. Backup is " + bak
                        + " on the device.");
            }
            log.append("OK installed: board=").append(board).append(" model=").append(model)
                    .append(" backup=").append(bak).append(" sha256=").append(wantSha);
            res.put("ok", true);
            res.put("sha", wantSha);
            res.put("backup", bak);
            res.put("log", log.toString());
        } catch (Exception e) {
            try {
                log.append("STOP: ").append(errText(e));
                res.put("ok", false);
                res.put("error", errText(e));
                res.put("log", log.toString());
            } catch (Exception ignored) {
            }
        }
        return res;
    }

    // ------------------------------------------------------------------
    // Alarm sound and vibration
    // ------------------------------------------------------------------

    private void playSound(String kind) {
        final boolean urgent = "alarm".equals(kind);
        final boolean reach = "reach".equals(kind);
        runOnUiThread(() -> {
            stopSoundNow();
            try {
                int type = urgent ? RingtoneManager.TYPE_ALARM : RingtoneManager.TYPE_NOTIFICATION;
                Uri u = RingtoneManager.getDefaultUri(type);
                if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                if (u != null) {
                    MediaPlayer mp = new MediaPlayer();
                    mp.setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ALARM)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build());
                    mp.setDataSource(this, u);
                    mp.prepare();
                    mp.start();
                    player = mp;
                }
            } catch (Exception ignored) {
            }
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null && v.hasVibrator()) {
                    long[] pat = urgent
                            ? new long[]{0, 500, 250, 500, 250, 500, 250, 500}
                            : new long[]{0, 300, 150, 300};
                    v.vibrate(VibrationEffect.createWaveform(pat, -1));
                }
            } catch (Exception ignored) {
            }
        });
    }

    private void stopSoundNow() {
        runOnUiThread(() -> {
            try {
                if (player != null) {
                    if (player.isPlaying()) player.stop();
                    player.release();
                }
            } catch (Exception ignored) {
            }
            player = null;
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) v.cancel();
            } catch (Exception ignored) {
            }
        });
    }
}
