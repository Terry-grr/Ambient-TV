package com.ambient.tvlauncher;

import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;
import android.webkit.WebView;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Lightweight, no-ADB Smart Cleanup manager using standard Android APIs:
 * - ActivityManager.killBackgroundProcesses(pkg) off the main thread
 * - AlarmManager.setAndAllowWhileIdle for nightly runs (no SCHEDULE_EXACT_ALARM needed)
 * - Dynamic ACTION_SCREEN_OFF handling while launcher process is alive
 * - Optional WebView cache clearing posted to the WebView thread
 *
 * Never kills foreground services, the launcher itself, or protected system packages,
 * and never attempts reboot, pm trim-caches, or fstrim.
 */
public final class SmartCleanupManager {
    private static final String LOG_TAG = "AmbientSmartCleanup";
    private static final String PREFS_NAME = "ambient_tv_prefs";

    public static final String ACTION_NIGHTLY_CLEANUP =
        "com.ambient.tvlauncher.ACTION_NIGHTLY_CLEANUP";
    private static final int NIGHTLY_ALARM_REQUEST_CODE = 44012;

    private static final String KEY_NIGHTLY_ENABLED = "smart_cleanup_nightly_enabled";
    private static final String KEY_NIGHTLY_TIME = "smart_cleanup_nightly_time";
    private static final String KEY_SCREEN_OFF_ENABLED = "smart_cleanup_screen_off_enabled";
    private static final String KEY_TRIM_CACHES = "smart_cleanup_trim_caches";
    private static final String KEY_ENABLED_PACKAGES = "smart_cleanup_enabled_packages";
    private static final String KEY_LAST_RESULT_JSON = "smart_cleanup_last_result_json";

    private static final Pattern SAFE_PKG_PATTERN = Pattern.compile("^[a-zA-Z0-9_.]+$");
    private static final Pattern TIME_PATTERN = Pattern.compile("^([01]?\\d|2[0-3]):([0-5]\\d)$");

    private static final ExecutorService CLEANUP_EXECUTOR =
        Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "AmbientSmartCleanup");
            t.setDaemon(true);
            return t;
        });

    private static final AtomicBoolean CLEANUP_IN_FLIGHT = new AtomicBoolean(false);
    private static volatile boolean launcherForeground = false;
    private static volatile boolean arcadeActive = false;
    private static volatile WeakReference<WebView> activeWebViewRef = new WeakReference<>(null);
    private static volatile ResultListener resultListener = null;

    public interface CompletionCallback {
        void onComplete(JSONObject result);
    }

    public interface ResultListener {
        void onCleanupCompleted(JSONObject result);
    }

    private SmartCleanupManager() {}

    public static void setResultListener(ResultListener listener) {
        resultListener = listener;
    }

    public static void setActiveWebView(WebView webView) {
        activeWebViewRef = new WeakReference<>(webView);
    }

    public static void setLauncherForeground(boolean foreground) {
        launcherForeground = foreground;
    }

    public static void setArcadeActive(boolean active) {
        arcadeActive = active;
    }

    public static boolean isArcadeActive() {
        return arcadeActive;
    }

    public static boolean isLauncherForeground() {
        return launcherForeground;
    }

    public static boolean isProtectedPackage(Context ctx, String pkg) {
        if (pkg == null) return true;
        String clean = pkg.trim();
        if (clean.isEmpty() || clean.length() > 200 || !SAFE_PKG_PATTERN.matcher(clean).matches()) {
            return true;
        }
        String ownPkg = ctx != null ? ctx.getPackageName() : "";
        if (!ownPkg.isEmpty() && clean.equals(ownPkg)) {
            return true;
        }
        if (clean.startsWith("com.android.")) {
            return true;
        }
        if (clean.equals("com.google.android.gms")
            || clean.equals("com.google.android.apps.tv.launcherx")
            || clean.equals("com.google.android.tungsten.setupwraith")) {
            return true;
        }
        return false;
    }

    public static String normalizeTime(String raw) {
        if (raw == null) return "03:00";
        String trimmed = raw.trim();
        java.util.regex.Matcher m = TIME_PATTERN.matcher(trimmed);
        if (!m.matches()) return "03:00";
        int hour = Integer.parseInt(m.group(1));
        int minute = Integer.parseInt(m.group(2));
        return String.format(Locale.US, "%02d:%02d", hour, minute);
    }

    public static void saveConfig(
        Context ctx,
        boolean nightlyEnabled,
        String nightlyTime,
        boolean screenOffEnabled,
        boolean trimCaches,
        List<String> enabledPackages
    ) {
        if (ctx == null) return;
        String normalizedTime = normalizeTime(nightlyTime);
        JSONArray pkgArray = new JSONArray();
        Set<String> seen = new LinkedHashSet<>();
        if (enabledPackages != null) {
            for (String raw : enabledPackages) {
                if (raw == null) continue;
                String clean = raw.trim();
                if (clean.isEmpty() || isProtectedPackage(ctx, clean) || !seen.add(clean)) {
                    continue;
                }
                pkgArray.put(clean);
            }
        }

        SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean(KEY_NIGHTLY_ENABLED, nightlyEnabled)
            .putString(KEY_NIGHTLY_TIME, normalizedTime)
            .putBoolean(KEY_SCREEN_OFF_ENABLED, screenOffEnabled)
            .putBoolean(KEY_TRIM_CACHES, trimCaches)
            .putString(KEY_ENABLED_PACKAGES, pkgArray.toString())
            .apply();

        if (nightlyEnabled) {
            scheduleNightlyAlarm(ctx.getApplicationContext(), normalizedTime);
        } else {
            cancelNightlyAlarm(ctx.getApplicationContext());
        }
    }

    public static JSONObject getLastResult(Context ctx) {
        if (ctx == null) return null;
        try {
            SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_LAST_RESULT_JSON, null);
            if (raw == null || raw.trim().isEmpty()) return null;
            return new JSONObject(raw);
        } catch (Throwable ignored) {
            return null;
        }
    }

    public static void rescheduleIfEnabled(Context ctx) {
        if (ctx == null) return;
        try {
            Context appCtx = ctx.getApplicationContext();
            SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            if (prefs.getBoolean(KEY_NIGHTLY_ENABLED, false)) {
                String time = normalizeTime(prefs.getString(KEY_NIGHTLY_TIME, "03:00"));
                scheduleNightlyAlarm(appCtx, time);
            } else {
                cancelNightlyAlarm(appCtx);
            }
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Unable to reschedule Smart Cleanup alarm", ex);
        }
    }

    private static PendingIntent buildNightlyPendingIntent(Context ctx, int flags) {
        Intent intent = new Intent(ctx, SmartCleanupReceiver.class);
        intent.setAction(ACTION_NIGHTLY_CLEANUP);
        int piFlags = flags;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(ctx, NIGHTLY_ALARM_REQUEST_CODE, intent, piFlags);
    }

    public static void scheduleNightlyAlarm(Context ctx, String timeHHmm) {
        if (ctx == null) return;
        try {
            Context appCtx = ctx.getApplicationContext();
            AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;

            String normalized = normalizeTime(timeHHmm);
            String[] parts = normalized.split(":");
            int hour = Integer.parseInt(parts[0]);
            int minute = Integer.parseInt(parts[1]);

            Calendar cal = Calendar.getInstance();
            cal.set(Calendar.HOUR_OF_DAY, hour);
            cal.set(Calendar.MINUTE, minute);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);

            long now = System.currentTimeMillis();
            if (cal.getTimeInMillis() <= now + 60_000L) {
                cal.add(Calendar.DAY_OF_YEAR, 1);
            }

            PendingIntent pi = buildNightlyPendingIntent(appCtx, PendingIntent.FLAG_UPDATE_CURRENT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), pi);
            }
            Log.i(LOG_TAG, "Scheduled nightly Smart Cleanup for " + normalized + " (" + cal.getTime() + ")");
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Failed to schedule nightly Smart Cleanup alarm", ex);
        }
    }

    public static void cancelNightlyAlarm(Context ctx) {
        if (ctx == null) return;
        try {
            Context appCtx = ctx.getApplicationContext();
            AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            PendingIntent pi = buildNightlyPendingIntent(appCtx, PendingIntent.FLAG_NO_CREATE);
            if (pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Failed to cancel nightly Smart Cleanup alarm", ex);
        }
    }

    private static boolean isDeviceInteractive(Context ctx) {
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
                return pm.isInteractive();
            }
            return pm.isScreenOn();
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static void runCleanup(
        Context ctx,
        String trigger,
        CompletionCallback callback
    ) {
        if (ctx == null) {
            if (callback != null) callback.onComplete(new JSONObject());
            return;
        }
        final Context appCtx = ctx.getApplicationContext();
        final String safeTrigger =
            ("nightly".equals(trigger) || "screen-off".equals(trigger)) ? trigger : "manual";

        if (!CLEANUP_IN_FLIGHT.compareAndSet(false, true)) {
            JSONObject busy = buildResult(safeTrigger, "skipped-busy", new ArrayList<>(), new ArrayList<>(), false, "Cleanup is already running.");
            if (callback != null) callback.onComplete(busy);
            return;
        }

        CLEANUP_EXECUTOR.execute(() -> {
            JSONObject result;
            try {
                SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                boolean nightlyEnabled = prefs.getBoolean(KEY_NIGHTLY_ENABLED, false);
                boolean screenOffEnabled = prefs.getBoolean(KEY_SCREEN_OFF_ENABLED, false);
                boolean trimCaches = prefs.getBoolean(KEY_TRIM_CACHES, true);

                if ("nightly".equals(safeTrigger) && !nightlyEnabled) {
                    result = buildResult(safeTrigger, "skipped-disabled", new ArrayList<>(), new ArrayList<>(), false, "Nightly cleanup is disabled.");
                } else if ("screen-off".equals(safeTrigger) && !screenOffEnabled) {
                    result = buildResult(safeTrigger, "skipped-disabled", new ArrayList<>(), new ArrayList<>(), false, "Screen-off cleanup is disabled.");
                } else if (arcadeActive) {
                    result = buildResult(safeTrigger, "skipped-arcade", new ArrayList<>(), new ArrayList<>(), false, "Deferred while an Arcade game is active.");
                } else if ("nightly".equals(safeTrigger) && launcherForeground && isDeviceInteractive(appCtx)) {
                    result = buildResult(safeTrigger, "skipped-active", new ArrayList<>(), new ArrayList<>(), false, "Deferred while launcher is active on screen.");
                } else {
                    List<String> targets = readEnabledPackages(prefs);
                    List<String> cleaned = new ArrayList<>();
                    List<String> skipped = new ArrayList<>();

                    ActivityManager am = (ActivityManager) appCtx.getSystemService(Context.ACTIVITY_SERVICE);
                    Set<String> seen = new LinkedHashSet<>();
                    for (String pkg : targets) {
                        if (pkg == null) continue;
                        String cleanPkg = pkg.trim();
                        if (cleanPkg.isEmpty() || !seen.add(cleanPkg)) continue;
                        if (isProtectedPackage(appCtx, cleanPkg)) {
                            skipped.add(cleanPkg);
                            continue;
                        }
                        if (am != null) {
                            try {
                                // Only terminates backgrounded non-foreground processes (OS-enforced).
                                am.killBackgroundProcesses(cleanPkg);
                                cleaned.add(cleanPkg);
                            } catch (Throwable ex) {
                                Log.w(LOG_TAG, "killBackgroundProcesses failed for " + cleanPkg, ex);
                                skipped.add(cleanPkg);
                            }
                        } else {
                            skipped.add(cleanPkg);
                        }
                    }

                    boolean didTrimWebView = false;
                    final boolean clearDiskCache = "manual".equals(safeTrigger);
                    if (trimCaches) {
                        WebView wv = activeWebViewRef.get();
                        if (wv != null) {
                            didTrimWebView = true;
                            wv.post(() -> {
                                try {
                                    wv.clearCache(clearDiskCache);
                                } catch (Throwable ignored) {
                                    // Best-effort cache clear
                                }
                            });
                        }
                    }

                    String note = cleaned.isEmpty()
                        ? (trimCaches ? "Launcher caches trimmed." : "No background apps selected.")
                        : ("Cleaned " + cleaned.size() + " background app" + (cleaned.size() == 1 ? "" : "s") + (trimCaches ? " and trimmed launcher caches." : "."));

                    result = buildResult(safeTrigger, "completed", cleaned, skipped, trimCaches || didTrimWebView, note);
                }

                // Persist last result (except skipped-disabled noise)
                if (!"skipped-disabled".equals(result.optString("status"))) {
                    prefs.edit().putString(KEY_LAST_RESULT_JSON, result.toString()).apply();
                }

                try {
                    JSONArray cleanedJson = result.optJSONArray("cleanedPackages");
                    AmbientDiagnosticsLog.logNative(
                        appCtx,
                        "info",
                        "smart_cleanup",
                        result.optString("status", "completed"),
                        "trigger=" + safeTrigger
                            + " cleaned=" + (cleanedJson != null ? cleanedJson.length() : 0)
                            + " trim=" + result.optBoolean("trimmedCaches"),
                        false
                    );
                } catch (Throwable ignored) {
                    // Diagnostics log optional
                }

                if (!"skipped-disabled".equals(result.optString("status"))) {
                    notifyJs(result);
                }
            } catch (Throwable ex) {
                Log.w(LOG_TAG, "Unexpected error during Smart Cleanup", ex);
                result = buildResult(safeTrigger, "error", new ArrayList<>(), new ArrayList<>(), false, "Cleanup encountered an error.");
            } finally {
                CLEANUP_IN_FLIGHT.set(false);
            }

            if (callback != null) {
                callback.onComplete(result);
            }
        });
    }

    private static List<String> readEnabledPackages(SharedPreferences prefs) {
        List<String> out = new ArrayList<>();
        try {
            String raw = prefs.getString(KEY_ENABLED_PACKAGES, "[]");
            JSONArray arr = new JSONArray(raw != null ? raw : "[]");
            for (int i = 0; i < arr.length(); i++) {
                String pkg = arr.optString(i, null);
                if (pkg != null && !pkg.trim().isEmpty()) {
                    out.add(pkg.trim());
                }
            }
        } catch (Throwable ignored) {
            // Treat malformed pref as empty list
        }
        return out;
    }

    private static JSONObject buildResult(
        String trigger,
        String status,
        List<String> cleaned,
        List<String> skipped,
        boolean trimmedCaches,
        String message
    ) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("timestamp", System.currentTimeMillis());
            obj.put("trigger", trigger);
            obj.put("status", status);
            obj.put("trimmedCaches", trimmedCaches);
            obj.put("message", message != null ? message : "");
            JSONArray cleanedArr = new JSONArray();
            for (String p : cleaned) cleanedArr.put(p);
            obj.put("cleanedPackages", cleanedArr);
            JSONArray skippedArr = new JSONArray();
            for (String p : skipped) skippedArr.put(p);
            obj.put("skippedPackages", skippedArr);
        } catch (Throwable ignored) {
            // Ignore JSON encoding errors
        }
        return obj;
    }

    private static void notifyJs(JSONObject result) {
        ResultListener listener = resultListener;
        if (listener != null) {
            try {
                listener.onCleanupCompleted(result);
                return;
            } catch (Throwable ignored) {
                // Fall back to direct WebView event dispatch below
            }
        }
        WebView wv = activeWebViewRef.get();
        if (wv != null) {
            final String json = result.toString();
            wv.post(() -> {
                try {
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('smart-cleanup-completed', { detail: " + json + " }));",
                        null
                    );
                } catch (Throwable ignored) {
                    // Best-effort event delivery
                }
            });
        }
    }
}
