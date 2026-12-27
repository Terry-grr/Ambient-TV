package com.ambient.tvlauncher;

import android.app.ActivityManager;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public final class AmbientDiagnosticsLog {
    private static final String LOG_TAG = "AmbientDiagnostics";
    public static final String PREFS_NAME = "ambient_tv_prefs";
    public static final String KEY_LOG_ENABLED = "troubleshooting_log_enabled";
    private static final String KEY_FREEZE_RESTARTS = "freeze_watchdog_restart_timestamps";
    private static final String KEY_CLEAR_TRANSIENT_OVERLAYS = "clear_transient_overlays_on_boot";

    public static final int MAX_ENTRIES = 500;
    public static final int MAX_BYTES = 262144; // 256 KB
    public static final int MAX_LOG_FILES = 5;
    public static final long FREEZE_WINDOW_MS = 120000L; // 2 minutes
    public static final int MAX_AUTO_RESTARTS_IN_WINDOW = 2; // 3rd freeze in 2m -> Safe Home

    private static final String LOG_DIR_NAME = "logs";
    private static final String LOG_FILE_PREFIX = "ambient-tv-events-";
    private static final String LOG_FILE_EXT = ".log";
    private static final String LEGACY_LOG_FILE_NAME = "ambient-tv-events.log";
    private static final String MIRROR_SUBDIR = "AmbientTV";
    private static final String MIRROR_RELATIVE_PATH = Environment.DIRECTORY_DOWNLOADS + "/" + MIRROR_SUBDIR;

    private static final Object FILE_LOCK = new Object();
    private static final ExecutorService MIRROR_EXECUTOR = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "AmbientDiagMirror");
        t.setDaemon(true);
        return t;
    });
    private static volatile String activeSessionFileName = null;
    private static volatile String cachedMirrorFileName = null;
    private static volatile Uri cachedMirrorUri = null;

    private static final Pattern URL_PATTERN = Pattern.compile("https?://[^\\s\"'<>]+", Pattern.CASE_INSENSITIVE);
    private static final Pattern URI_SCHEME_PATTERN = Pattern.compile("(?:file|content|ftp)://[^\\s\"'<>]+", Pattern.CASE_INSENSITIVE);
    private static final Pattern EMAIL_PATTERN = Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");
    private static final Pattern IPV4_PATTERN = Pattern.compile("\\b(?:\\d{1,3}\\.){3}\\d{1,3}(?::\\d+)?\\b");
    private static final Pattern IPV6_PATTERN = Pattern.compile("\\b(?:[0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{1,4}\\b");
    private static final Pattern LOCAL_PATH_PATTERN = Pattern.compile("/(?:storage|sdcard|data|mnt|Users|home)/[^\\s\"',;]+");
    private static final Pattern DOUBLE_QUOTED_PATTERN = Pattern.compile("\"[^\"]{0,120}\"");
    private static final Pattern SINGLE_QUOTED_PATTERN = Pattern.compile("'[^']{0,120}'");

    private AmbientDiagnosticsLog() {}

    public static boolean isEnabled(Context ctx) {
        if (ctx == null) return false;
        try {
            SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            return prefs.getBoolean(KEY_LOG_ENABLED, false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static void setEnabled(Context ctx, boolean enabled) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putBoolean(KEY_LOG_ENABLED, enabled).commit();
        } catch (Throwable ignored) {
            // Best-effort preference persistence
        }
    }

    public static void setClearTransientOverlaysFlag(Context ctx, boolean active) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putBoolean(KEY_CLEAR_TRANSIENT_OVERLAYS, active).commit();
        } catch (Throwable ignored) {
            // Best-effort flag persistence
        }
    }

    public static boolean consumeClearTransientOverlaysFlag(Context ctx) {
        if (ctx == null) return false;
        try {
            SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            boolean pending = prefs.getBoolean(KEY_CLEAR_TRANSIENT_OVERLAYS, false);
            if (pending) {
                prefs.edit().putBoolean(KEY_CLEAR_TRANSIENT_OVERLAYS, false).apply();
            }
            return pending;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean recordWatchdogRestartAndShouldFallbackToSafeHome(Context ctx, long nowMs) {
        if (ctx == null) return false;
        try {
            SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_FREEZE_RESTARTS, "");
            List<Long> recent = new ArrayList<>();
            if (raw != null && !raw.trim().isEmpty()) {
                for (String token : raw.split(",")) {
                    try {
                        long ts = Long.parseLong(token.trim());
                        if (ts > 0L && (nowMs - ts) <= FREEZE_WINDOW_MS && ts <= nowMs + 5000L) {
                            recent.add(ts);
                        }
                    } catch (NumberFormatException ignored) {
                        // Skip malformed tokens
                    }
                }
            }
            if (recent.size() >= MAX_AUTO_RESTARTS_IN_WINDOW) {
                // Clear stored counter so manual recovery from Safe Home starts fresh
                prefs.edit().remove(KEY_FREEZE_RESTARTS).commit();
                return true;
            }
            recent.add(nowMs);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < recent.size(); i++) {
                if (i > 0) sb.append(',');
                sb.append(recent.get(i));
            }
            prefs.edit().putString(KEY_FREEZE_RESTARTS, sb.toString()).commit();
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static long getAvailMemMb(Context ctx) {
        if (ctx == null) return -1L;
        try {
            ActivityManager am = (ActivityManager) ctx.getApplicationContext().getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return -1L;
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return Math.max(0L, mi.availMem / (1024L * 1024L));
        } catch (Throwable ignored) {
            return -1L;
        }
    }

    public static boolean isLowMemory(Context ctx) {
        if (ctx == null) return false;
        try {
            ActivityManager am = (ActivityManager) ctx.getApplicationContext().getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return false;
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return mi.lowMemory;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static String sanitizeText(String raw, int maxLen) {
        if (raw == null) return "";
        String cleaned = raw
            .replace('\r', ' ')
            .replace('\n', ' ')
            .replace('\t', ' ')
            .replace('|', '/')
            .trim();
        if (cleaned.isEmpty()) return "";
        cleaned = URL_PATTERN.matcher(cleaned).replaceAll("[url]");
        cleaned = URI_SCHEME_PATTERN.matcher(cleaned).replaceAll("[uri]");
        cleaned = EMAIL_PATTERN.matcher(cleaned).replaceAll("[email]");
        cleaned = IPV4_PATTERN.matcher(cleaned).replaceAll("[ip]");
        cleaned = IPV6_PATTERN.matcher(cleaned).replaceAll("[ip]");
        cleaned = LOCAL_PATH_PATTERN.matcher(cleaned).replaceAll("[path]");
        cleaned = DOUBLE_QUOTED_PATTERN.matcher(cleaned).replaceAll("\"[redacted]\"");
        cleaned = SINGLE_QUOTED_PATTERN.matcher(cleaned).replaceAll("'[redacted]'");
        cleaned = cleaned.replaceAll("\\s{2,}", " ").trim();
        if (cleaned.length() > maxLen) {
            return cleaned.substring(0, Math.max(0, maxLen - 3)) + "...";
        }
        return cleaned;
    }

    private static String sanitizeIdentifier(String raw, String fallback, int maxLen) {
        if (raw == null) return fallback;
        String clean = raw.replaceAll("[^A-Za-z0-9_.-]", "_").trim();
        if (clean.isEmpty()) return fallback;
        return clean.length() > maxLen ? clean.substring(0, maxLen) : clean;
    }

    private static String formatIsoUtc(long epochMs) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date(epochMs));
    }

    private static String formatSessionStampLocal(long epochMs) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US);
        return sdf.format(new Date(epochMs));
    }

    private static boolean isDiagnosticLogFileName(String name) {
        if (name == null) return false;
        if (LEGACY_LOG_FILE_NAME.equals(name)) return true;
        return name.startsWith(LOG_FILE_PREFIX) && name.endsWith(LOG_FILE_EXT);
    }

    private static String getOrCreateSessionFileNameLocked(File dir) {
        if (activeSessionFileName != null) {
            return activeSessionFileName;
        }
        String baseStamp = formatSessionStampLocal(System.currentTimeMillis());
        String candidate = LOG_FILE_PREFIX + baseStamp + LOG_FILE_EXT;
        if (dir != null) {
            int suffix = 2;
            while (new File(dir, candidate).exists() && suffix < 50) {
                candidate = LOG_FILE_PREFIX + baseStamp + "-" + suffix + LOG_FILE_EXT;
                suffix++;
            }
        }
        activeSessionFileName = candidate;
        return candidate;
    }

    public static String formatLine(String isoTs, String level, String source, String event, String detail) {
        String ts = (isoTs != null && !isoTs.trim().isEmpty())
            ? sanitizeIdentifier(isoTs.trim(), formatIsoUtc(System.currentTimeMillis()), 32)
            : formatIsoUtc(System.currentTimeMillis());
        String lvl = "INFO";
        if ("warn".equalsIgnoreCase(level) || "warning".equalsIgnoreCase(level)) {
            lvl = "WARN";
        } else if ("error".equalsIgnoreCase(level) || "err".equalsIgnoreCase(level)) {
            lvl = "ERROR";
        }
        String src = sanitizeIdentifier(source, "runtime", 24).toLowerCase(Locale.US);
        String evt = sanitizeIdentifier(event, "event", 48).toLowerCase(Locale.US);
        String det = sanitizeText(detail, 240);
        return det.isEmpty()
            ? (ts + " | " + lvl + " | " + src + " | " + evt)
            : (ts + " | " + lvl + " | " + src + " | " + evt + " | " + det);
    }

    private static File getLogDirectory(Context ctx) {
        Context appCtx = ctx.getApplicationContext();
        File base = null;
        try {
            base = appCtx.getExternalFilesDir(LOG_DIR_NAME);
        } catch (Throwable ignored) {
            base = null;
        }
        if (base == null) {
            base = new File(appCtx.getFilesDir(), LOG_DIR_NAME);
        }
        if (!base.exists()) {
            //noinspection ResultOfMethodCallIgnored
            base.mkdirs();
        }
        return base;
    }

    private static List<File> listPrimaryLogFilesNewestFirstLocked(File dir) {
        List<File> out = new ArrayList<>();
        if (dir == null || !dir.exists()) return out;
        File[] files = dir.listFiles();
        if (files == null || files.length == 0) return out;
        for (File f : files) {
            if (f != null && f.isFile() && isDiagnosticLogFileName(f.getName())) {
                out.add(f);
            }
        }
        Collections.sort(out, (a, b) -> {
            int cmpTime = Long.compare(b.lastModified(), a.lastModified());
            if (cmpTime != 0) return cmpTime;
            return b.getName().compareTo(a.getName());
        });
        return out;
    }

    private static void pruneOldPrimaryLogsLocked(File dir) {
        List<File> files = listPrimaryLogFilesNewestFirstLocked(dir);
        for (int i = MAX_LOG_FILES; i < files.size(); i++) {
            File old = files.get(i);
            try {
                //noinspection ResultOfMethodCallIgnored
                old.delete();
            } catch (Throwable ignored) {
                // Best-effort cleanup
            }
        }
    }

    public static File getPrimaryLogFile(Context ctx) {
        File dir = getLogDirectory(ctx);
        synchronized (FILE_LOCK) {
            return new File(dir, getOrCreateSessionFileNameLocked(dir));
        }
    }

    private static boolean usesDownloadsMirror() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
    }

    public static String getMirrorDisplayPath(Context ctx) {
        String name;
        synchronized (FILE_LOCK) {
            File dir = ctx != null ? getLogDirectory(ctx) : null;
            name = getOrCreateSessionFileNameLocked(dir);
        }
        return "Download/" + MIRROR_SUBDIR + "/" + name;
    }

    public static String getMirrorDisplayPath() {
        String name = activeSessionFileName != null ? activeSessionFileName : (LOG_FILE_PREFIX + "YYYY-MM-DD_HH-mm-ss" + LOG_FILE_EXT);
        return "Download/" + MIRROR_SUBDIR + "/" + name;
    }

    public static String getDisplaySavePath(Context ctx) {
        String primaryPath = getPrimaryLogFile(ctx).getAbsolutePath();
        if (usesDownloadsMirror()) {
            return getMirrorDisplayPath(ctx) + " (keeps last " + MAX_LOG_FILES + ")";
        }
        return primaryPath + " (keeps last " + MAX_LOG_FILES + ")";
    }

    public static void logNative(Context ctx, String level, String source, String event, String detail, boolean syncFlush) {
        if (ctx == null || !isEnabled(ctx)) return;
        String line = formatLine(null, level, source, event, detail);
        List<String> single = new ArrayList<>(1);
        single.add(line);
        appendFormattedLines(ctx, single, syncFlush);
    }

    public static void appendFormattedLines(Context ctx, List<String> newLines, boolean syncMirrorWait) {
        if (ctx == null || newLines == null || newLines.isEmpty() || !isEnabled(ctx)) return;
        final String sessionFileName;
        final String fullSnapshotText;
        synchronized (FILE_LOCK) {
            File dir = getLogDirectory(ctx);
            sessionFileName = getOrCreateSessionFileNameLocked(dir);
            File primary = new File(dir, sessionFileName);
            List<String> lines = readLinesLocked(primary);
            for (String raw : newLines) {
                if (raw == null) continue;
                String trimmed = raw.replace('\r', ' ').replace('\n', ' ').trim();
                if (!trimmed.isEmpty()) {
                    lines.add(trimmed);
                }
            }
            trimRollingLinesLocked(lines);
            fullSnapshotText = joinLines(lines);
            writePrimaryLocked(primary, fullSnapshotText, sessionFileName);
            pruneOldPrimaryLogsLocked(dir);
        }

        if (usesDownloadsMirror()) {
            Future<?> fut = MIRROR_EXECUTOR.submit(() -> writeDownloadsMirror(ctx.getApplicationContext(), sessionFileName, fullSnapshotText));
            if (syncMirrorWait) {
                try {
                    fut.get(300L, TimeUnit.MILLISECONDS);
                } catch (Throwable ignored) {
                    // Primary external-files log is already flushed synchronously
                }
            }
        }
    }

    public static void clearLog(Context ctx) {
        if (ctx == null) return;
        synchronized (FILE_LOCK) {
            File dir = getLogDirectory(ctx);
            List<File> files = listPrimaryLogFilesNewestFirstLocked(dir);
            for (File f : files) {
                try {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                } catch (Throwable ignored) {
                    // Best-effort deletion
                }
            }
            activeSessionFileName = null;
            cachedMirrorFileName = null;
            cachedMirrorUri = null;
        }
        if (usesDownloadsMirror()) {
            Future<?> fut = MIRROR_EXECUTOR.submit(() -> deleteAllDownloadsMirrors(ctx.getApplicationContext()));
            try {
                fut.get(400L, TimeUnit.MILLISECONDS);
            } catch (Throwable ignored) {
                // Best-effort synchronous mirror clear
            }
        }
    }

    public static JSONObject getStatusJson(Context ctx) {
        JSONObject obj = new JSONObject();
        int entryCount = 0;
        long sizeBytes = 0L;
        int logFileCount = 0;
        File activeFile;
        synchronized (FILE_LOCK) {
            File dir = getLogDirectory(ctx);
            List<File> retained = listPrimaryLogFilesNewestFirstLocked(dir);
            logFileCount = Math.min(MAX_LOG_FILES, retained.size());
            activeFile = new File(dir, getOrCreateSessionFileNameLocked(dir));
            if (activeFile.exists()) {
                sizeBytes = activeFile.length();
                entryCount = readLinesLocked(activeFile).size();
            } else if (!retained.isEmpty()) {
                File latest = retained.get(0);
                sizeBytes = latest.length();
                entryCount = readLinesLocked(latest).size();
            }
        }
        try {
            obj.put("enabled", isEnabled(ctx));
            obj.put("entryCount", entryCount);
            obj.put("maxEntries", MAX_ENTRIES);
            obj.put("sizeBytes", sizeBytes);
            obj.put("maxBytes", MAX_BYTES);
            obj.put("maxLogFiles", MAX_LOG_FILES);
            obj.put("logFileCount", logFileCount);
            obj.put("primaryPath", activeFile.getAbsolutePath());
            obj.put("mirrorPath", usesDownloadsMirror() ? getMirrorDisplayPath(ctx) : "");
            obj.put("isMirroredToDownloads", usesDownloadsMirror());
            obj.put("savePath", getDisplaySavePath(ctx));
        } catch (Throwable ignored) {
            // JSON build guard
        }
        return obj;
    }

    public static JSONObject readEventsJson(Context ctx, int limit) {
        int safeLimit = Math.max(1, Math.min(MAX_ENTRIES, limit));
        List<String> combinedNewestFirst = new ArrayList<>();
        long sizeBytes = 0L;
        int totalEntriesAcrossActive = 0;
        int logFileCount = 0;
        File activeFile;
        synchronized (FILE_LOCK) {
            File dir = getLogDirectory(ctx);
            List<File> retained = listPrimaryLogFilesNewestFirstLocked(dir);
            logFileCount = Math.min(MAX_LOG_FILES, retained.size());
            activeFile = new File(dir, getOrCreateSessionFileNameLocked(dir));
            if (activeFile.exists()) {
                sizeBytes = activeFile.length();
                totalEntriesAcrossActive = readLinesLocked(activeFile).size();
            } else if (!retained.isEmpty()) {
                sizeBytes = retained.get(0).length();
                totalEntriesAcrossActive = readLinesLocked(retained.get(0)).size();
            }
            // Read newest-first across retained files (up to MAX_LOG_FILES) so recent crash/relaunch events stay visible
            for (int fIdx = 0; fIdx < Math.min(MAX_LOG_FILES, retained.size()) && combinedNewestFirst.size() < safeLimit; fIdx++) {
                List<String> lines = readLinesLocked(retained.get(fIdx));
                for (int i = lines.size() - 1; i >= 0 && combinedNewestFirst.size() < safeLimit; i--) {
                    combinedNewestFirst.add(lines.get(i));
                }
            }
        }

        JSONArray eventsArr = new JSONArray();
        for (String line : combinedNewestFirst) {
            eventsArr.put(parseLineToJson(line));
        }

        JSONObject status = new JSONObject();
        try {
            status.put("enabled", isEnabled(ctx));
            status.put("entryCount", totalEntriesAcrossActive);
            status.put("maxEntries", MAX_ENTRIES);
            status.put("sizeBytes", sizeBytes);
            status.put("maxBytes", MAX_BYTES);
            status.put("maxLogFiles", MAX_LOG_FILES);
            status.put("logFileCount", logFileCount);
            status.put("primaryPath", activeFile.getAbsolutePath());
            status.put("mirrorPath", usesDownloadsMirror() ? getMirrorDisplayPath(ctx) : "");
            status.put("isMirroredToDownloads", usesDownloadsMirror());
            status.put("savePath", getDisplaySavePath(ctx));
        } catch (Throwable ignored) {
            // JSON build guard
        }

        JSONObject root = new JSONObject();
        try {
            root.put("status", status);
            root.put("events", eventsArr);
        } catch (Throwable ignored) {
            // JSON build guard
        }
        return root;
    }

    private static JSONObject parseLineToJson(String line) {
        JSONObject item = new JSONObject();
        String[] parts = line.split("\\s\\|\\s", 5);
        try {
            item.put("ts", parts.length > 0 ? parts[0].trim() : "");
            String lvlRaw = parts.length > 1 ? parts[1].trim().toLowerCase(Locale.US) : "info";
            if ("warning".equals(lvlRaw)) lvlRaw = "warn";
            if (!"warn".equals(lvlRaw) && !"error".equals(lvlRaw)) lvlRaw = "info";
            item.put("level", lvlRaw);
            item.put("source", parts.length > 2 ? parts[2].trim() : "runtime");
            item.put("event", parts.length > 3 ? parts[3].trim() : "event");
            item.put("detail", parts.length > 4 ? parts[4].trim() : "");
        } catch (Throwable ignored) {
            // JSON parse guard
        }
        return item;
    }

    private static List<String> readLinesLocked(File file) {
        List<String> lines = new ArrayList<>();
        if (file == null || !file.exists()) return lines;
        try (BufferedReader reader = new BufferedReader(
            new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8)
        )) {
            String line;
            while ((line = reader.readLine()) != null) {
                String trimmed = line.trim();
                if (!trimmed.isEmpty()) {
                    lines.add(trimmed);
                }
            }
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Failed reading primary diagnostic log", ex);
        }
        return lines;
    }

    private static void trimRollingLinesLocked(List<String> lines) {
        while (lines.size() > MAX_ENTRIES) {
            lines.remove(0);
        }
        if (lines.isEmpty()) return;

        int totalBytes = 0;
        int[] lineBytes = new int[lines.size()];
        for (int i = 0; i < lines.size(); i++) {
            int b = lines.get(i).getBytes(StandardCharsets.UTF_8).length + 1;
            lineBytes[i] = b;
            totalBytes += b;
        }
        int dropIdx = 0;
        while (totalBytes > MAX_BYTES && dropIdx < lines.size() - 1) {
            totalBytes -= lineBytes[dropIdx];
            dropIdx++;
        }
        if (dropIdx > 0) {
            lines.subList(0, dropIdx).clear();
        }
        if (lines.size() == 1) {
            byte[] single = lines.get(0).getBytes(StandardCharsets.UTF_8);
            if (single.length + 1 > MAX_BYTES) {
                String truncated = new String(single, 0, Math.max(0, MAX_BYTES - 1), StandardCharsets.UTF_8);
                lines.set(0, truncated);
            }
        }
    }

    private static String joinLines(List<String> lines) {
        if (lines.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        for (String line : lines) {
            sb.append(line).append('\n');
        }
        return sb.toString();
    }

    private static void writePrimaryLocked(File primary, String content, String fileName) {
        File parent = primary.getParentFile();
        if (parent != null && !parent.exists()) {
            //noinspection ResultOfMethodCallIgnored
            parent.mkdirs();
        }
        File tmp = new File(parent, fileName + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp, false)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Failed writing temporary diagnostic log", ex);
            return;
        }
        if (primary.exists() && !primary.delete()) {
            //noinspection ResultOfMethodCallIgnored
            primary.setWritable(true);
        }
        if (!tmp.renameTo(primary)) {
            try (FileOutputStream fos = new FileOutputStream(primary, false)) {
                fos.write(content.getBytes(StandardCharsets.UTF_8));
                fos.flush();
            } catch (Throwable ex) {
                Log.w(LOG_TAG, "Failed writing primary diagnostic log", ex);
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private static Uri findExistingDownloadsMirrorUri(ContentResolver resolver, String fileName) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || fileName == null) return null;
        if (cachedMirrorUri != null && fileName.equals(cachedMirrorFileName)) {
            return cachedMirrorUri;
        }
        String[] projection = new String[] { MediaStore.MediaColumns._ID };
        String selection = MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " +
            MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?";
        String[] args = new String[] { fileName, MIRROR_RELATIVE_PATH + "%" };
        try (Cursor cursor = resolver.query(
            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
            projection,
            selection,
            args,
            null
        )) {
            if (cursor != null && cursor.moveToFirst()) {
                long id = cursor.getLong(0);
                cachedMirrorFileName = fileName;
                cachedMirrorUri = ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id);
                return cachedMirrorUri;
            }
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Failed querying Downloads mirror URI", ex);
        }
        return null;
    }

    private static void pruneOldDownloadsMirrors(ContentResolver resolver) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        String[] projection = new String[] {
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.DATE_MODIFIED
        };
        String selection = MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ? AND " +
            MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?";
        String[] args = new String[] { "ambient-tv-events%.log", MIRROR_RELATIVE_PATH + "%" };
        String sortOrder = MediaStore.MediaColumns.DATE_MODIFIED + " DESC, " + MediaStore.MediaColumns.DISPLAY_NAME + " DESC";
        List<Uri> staleUris = new ArrayList<>();
        try (Cursor cursor = resolver.query(
            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
            projection,
            selection,
            args,
            sortOrder
        )) {
            if (cursor != null) {
                int kept = 0;
                while (cursor.moveToNext()) {
                    long id = cursor.getLong(0);
                    String name = cursor.getString(1);
                    if (!isDiagnosticLogFileName(name)) {
                        continue;
                    }
                    kept++;
                    if (kept > MAX_LOG_FILES) {
                        staleUris.add(ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id));
                    }
                }
            }
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Failed querying Downloads mirrors for pruning", ex);
            return;
        }
        for (Uri stale : staleUris) {
            try {
                if (stale.equals(cachedMirrorUri)) {
                    cachedMirrorUri = null;
                    cachedMirrorFileName = null;
                }
                resolver.delete(stale, null, null);
            } catch (Throwable ignored) {
                // Best-effort cleanup
            }
        }
    }

    private static void writeDownloadsMirror(Context ctx, String fileName, String content) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || fileName == null) return;
        ContentResolver resolver = ctx.getContentResolver();
        if (resolver == null) return;
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);

        Uri target = findExistingDownloadsMirrorUri(resolver, fileName);
        if (target != null) {
            try (OutputStream os = resolver.openOutputStream(target, "wt")) {
                if (os != null) {
                    os.write(bytes);
                    os.flush();
                    pruneOldDownloadsMirrors(resolver);
                    return;
                }
            } catch (Throwable ex) {
                // Target may have been deleted externally via TV file explorer; clear cache & recreate
                cachedMirrorUri = null;
                cachedMirrorFileName = null;
            }
        }

        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, MIRROR_RELATIVE_PATH);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);

            Uri created = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (created == null) return;
            cachedMirrorFileName = fileName;
            cachedMirrorUri = created;
            try (OutputStream os = resolver.openOutputStream(created, "w")) {
                if (os != null) {
                    os.write(bytes);
                    os.flush();
                }
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(created, done, null, null);
            pruneOldDownloadsMirrors(resolver);
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Failed mirroring diagnostic log to Downloads", ex);
        }
    }

    private static void deleteAllDownloadsMirrors(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return;
        ContentResolver resolver = ctx.getContentResolver();
        if (resolver == null) return;
        cachedMirrorUri = null;
        cachedMirrorFileName = null;
        try {
            String selection = MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ? AND " +
                MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?";
            String[] args = new String[] { "ambient-tv-events%.log", MIRROR_RELATIVE_PATH + "%" };
            resolver.delete(MediaStore.Downloads.EXTERNAL_CONTENT_URI, selection, args);
        } catch (Throwable ignored) {
            // Best-effort cleanup
        }
    }
}
