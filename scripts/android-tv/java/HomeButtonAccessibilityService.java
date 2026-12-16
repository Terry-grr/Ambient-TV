package com.ambient.tvlauncher;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class HomeButtonAccessibilityService extends AccessibilityService {
    private static final String LOG_TAG = "AmbientHomeA11y";
    private static final String PREFS_NAME = "ambient_tv_prefs";
    public static final String KEY_HOME_INTERCEPT_ENABLED = "home_intercept_enabled";
    public static final String KEY_WAKE_COVER_ENABLED = "wake_cover_enabled";
    private static final String KEY_HAS_CONNECTED_ONCE = "a11y_has_connected_once";
    private static final String KEY_LAST_HANDLED_BOOT_COUNT = "a11y_last_handled_boot_count";
    private static final String KEY_BOOT_LAUNCH_PENDING = "a11y_boot_launch_pending";

    private static final long DOUBLE_PRESS_WINDOW_MS = 750L;
    private static final long FALLBACK_DOUBLE_PRESS_WINDOW_MS = 1350L;
    private static final long FOREGROUND_GRACE_MS = 950L;
    private static final long REDIRECT_DEBOUNCE_MS = 280L;
    private static final long WAKE_REDIRECT_DEBOUNCE_MS = 120L;
    private static final long STOCK_BYPASS_CLEAR_GRACE_MS = 1500L;
    private static final long SETTINGS_KEY_GRACE_MS = 3000L;
    private static final long WAKE_WINDOW_MS = 3200L;
    private static final long WAKE_COVER_LOGO_DELAY_MS = 500L;
    private static final long WAKE_COVER_MAX_MS = 4000L;
    private static final long WAKE_COVER_RESUMED_FALLBACK_DISMISS_MS = 420L;
    private static final long LAUNCHER_CACHE_TTL_MS = 30000L;
    private static final long[] WAKE_VERIFY_DELAYS_MS = new long[] { 200L, 650L, 1400L, 2500L };

    private static final List<String> KNOWN_STOCK_LAUNCHERS = Arrays.asList(
        "com.google.android.apps.tv.launcherx",
        "com.google.android.tvlauncher",
        "com.android.tv.launcher"
    );

    private static final Set<String> IGNORED_SYSTEM_PACKAGES = new HashSet<>(Arrays.asList(
        "android",
        "com.android.systemui",
        "com.android.settings",
        "com.android.tv.settings",
        "com.google.android.tungsten.setupwraith",
        "com.google.android.packageinstaller",
        "com.android.packageinstaller"
    ));

    private static final List<String> NON_HOME_WINDOW_KEYWORDS = Arrays.asList(
        "setting",
        "quicksetting",
        "dashboard",
        "panel",
        "drawer",
        "overlay",
        "dialog",
        "popup",
        "menu",
        "alert",
        "toast",
        "layout",
        "viewgroup",
        "picker",
        "chooser",
        "account",
        "profile",
        "input",
        "source",
        "assistant",
        "search",
        "voice",
        "volume",
        "bluetooth",
        "wifi",
        "network",
        "ambient",
        "screensaver",
        "dream",
        "notification",
        "setup"
    );

    private static volatile boolean serviceConnected = false;
    private static volatile boolean mainActivityInForeground = false;
    private static volatile boolean mainActivityWindowFocused = false;
    private static volatile long lastMainActivityForegroundAtMs = 0L;
    private static volatile HomeButtonAccessibilityService activeInstance = null;

    private volatile boolean stockBypassActive = false;
    private volatile long stockBypassActivatedAtMs = 0L;
    private volatile long lastForegroundHomeKeyAtMs = 0L;
    private volatile long lastHomeRedirectAtMs = 0L;
    private volatile long lastSystemActionKeyAtMs = 0L;
    private volatile long lastScreenOffElapsedMs = 0L;
    private volatile long wakeStartedAtUptimeMs = 0L;
    private volatile boolean wakeSequenceActive = false;
    private volatile boolean wakeUserOpenedOtherApp = false;
    private volatile String lastForegroundPackage = "";
    private volatile boolean lastRedirectWasFromAmbientForeground = false;
    private boolean consumedLastHomeDown = false;
    private boolean screenReceiverRegistered = false;

    private final Handler wakeHandler = new Handler(Looper.getMainLooper());
    private FrameLayout wakeCoverView = null;
    private View wakeCoverLogoGroup = null;
    private boolean wakeCoverDismissing = false;
    private Set<String> cachedStockLaunchers = new HashSet<>();
    private Map<String, Set<String>> cachedStockHomeActivities = new HashMap<>();
    private long lastLauncherCacheRefreshAtMs = 0L;

    private final Runnable wakeCoverRevealLogoRunnable = () -> {
        if (wakeCoverView == null || wakeCoverDismissing || wakeCoverLogoGroup == null) {
            return;
        }
        try {
            wakeCoverLogoGroup.setAlpha(0f);
            wakeCoverLogoGroup.setVisibility(View.VISIBLE);
            wakeCoverLogoGroup.animate()
                .alpha(1f)
                .setDuration(180L)
                .start();
        } catch (Throwable ignored) {
            if (wakeCoverLogoGroup != null) {
                wakeCoverLogoGroup.setVisibility(View.VISIBLE);
                wakeCoverLogoGroup.setAlpha(1f);
            }
        }
    };

    private final Runnable wakeCoverTimeoutRunnable = () -> {
        Log.d(LOG_TAG, "Wake cover failsafe timeout reached -> dismissing overlay.");
        dismissWakeCover(false);
    };

    private final Runnable wakeCoverFallbackDismissRunnable = () -> dismissWakeCover(false);

    private final List<Runnable> activeWakeStageRunnables = new java.util.ArrayList<>();

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }

    private void cancelWakeVerifyStages() {
        for (Runnable r : activeWakeStageRunnables) {
            wakeHandler.removeCallbacks(r);
        }
        activeWakeStageRunnables.clear();
    }

    private void stopWakeSequence(boolean dismissCoverNow) {
        wakeSequenceActive = false;
        cancelWakeVerifyStages();
        if (dismissCoverNow) {
            dismissWakeCover(true);
        }
    }

    private void showWakeCoverIfEnabled() {
        if (!serviceConnected || !isInterceptEnabled(this) || !isWakeCoverEnabled(this) || !canDrawWakeOverlay(this)) {
            return;
        }
        if (mainActivityInForeground && mainActivityWindowFocused) {
            return;
        }
        if (wakeCoverView != null && !wakeCoverDismissing) {
            return;
        }
        if (wakeCoverView != null) {
            dismissWakeCover(true);
        }

        try {
            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm == null) {
                return;
            }

            FrameLayout root = new FrameLayout(this);
            root.setBackgroundColor(0xFF050608);
            root.setClickable(false);
            root.setFocusable(false);
            root.setFocusableInTouchMode(false);

            LinearLayout logoGroup = new LinearLayout(this);
            logoGroup.setOrientation(LinearLayout.VERTICAL);
            logoGroup.setGravity(Gravity.CENTER_HORIZONTAL);
            int pad = dp(24);
            logoGroup.setPadding(pad, pad, pad, pad);

            RetroTvSplashLogoView logoView = new RetroTvSplashLogoView(this);
            int logoSize = dp(168);
            logoGroup.addView(logoView, new LinearLayout.LayoutParams(logoSize, logoSize));

            TextView label = new TextView(this);
            label.setText("Starting Ambient TV...");
            label.setTextColor(0x99F8FAFC);
            label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            LinearLayout.LayoutParams labelParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            labelParams.topMargin = dp(18);
            logoGroup.addView(label, labelParams);

            // Hidden for the first 0.5s; fades in with sun-arc animation only if still waiting
            logoGroup.setVisibility(View.INVISIBLE);
            logoGroup.setAlpha(0f);

            FrameLayout.LayoutParams groupParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            );
            groupParams.gravity = Gravity.CENTER;
            root.addView(logoGroup, groupParams);

            int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                    | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
            );
            lp.gravity = Gravity.CENTER;

            wm.addView(root, lp);
            wakeCoverView = root;
            wakeCoverLogoGroup = logoGroup;
            wakeCoverDismissing = false;

            wakeHandler.removeCallbacks(wakeCoverRevealLogoRunnable);
            wakeHandler.removeCallbacks(wakeCoverTimeoutRunnable);
            wakeHandler.removeCallbacks(wakeCoverFallbackDismissRunnable);
            wakeHandler.postDelayed(wakeCoverRevealLogoRunnable, WAKE_COVER_LOGO_DELAY_MS);
            wakeHandler.postDelayed(wakeCoverTimeoutRunnable, WAKE_COVER_MAX_MS);
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Unable to attach wake cover overlay", ex);
            wakeCoverView = null;
            wakeCoverLogoGroup = null;
            wakeCoverDismissing = false;
        }
    }

    private void removeWakeCoverFromWindow(FrameLayout targetView) {
        if (targetView == null) {
            return;
        }
        try {
            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm != null) {
                wm.removeViewImmediate(targetView);
            }
        } catch (Throwable ignored) {
            try {
                WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
                if (wm != null) {
                    wm.removeView(targetView);
                }
            } catch (Throwable ignoredAgain) {
                // Already detached
            }
        }
        if (wakeCoverView == targetView) {
            wakeCoverView = null;
            wakeCoverLogoGroup = null;
            wakeCoverDismissing = false;
        }
    }

    private void dismissWakeCover(boolean immediate) {
        wakeHandler.removeCallbacks(wakeCoverRevealLogoRunnable);
        wakeHandler.removeCallbacks(wakeCoverTimeoutRunnable);
        wakeHandler.removeCallbacks(wakeCoverFallbackDismissRunnable);

        final FrameLayout view = wakeCoverView;
        if (view == null) {
            wakeCoverLogoGroup = null;
            wakeCoverDismissing = false;
            return;
        }
        if (immediate) {
            try {
                view.animate().cancel();
                if (wakeCoverLogoGroup != null) {
                    wakeCoverLogoGroup.animate().cancel();
                }
            } catch (Throwable ignored) {
                // Ignore animation cancel errors
            }
            removeWakeCoverFromWindow(view);
            return;
        }
        if (wakeCoverDismissing) {
            return;
        }
        wakeCoverDismissing = true;
        try {
            view.animate()
                .alpha(0f)
                .setDuration(160L)
                .withEndAction(() -> removeWakeCoverFromWindow(view))
                .start();
        } catch (Throwable ignored) {
            removeWakeCoverFromWindow(view);
        }
    }

    private void scheduleWakeVerificationStages(long[] delaysMs) {
        cancelWakeVerifyStages();
        final int total = delaysMs.length;
        for (int i = 0; i < total; i++) {
            final boolean isFinal = (i == total - 1);
            final long delay = delaysMs[i];
            final Runnable stage = () -> {
                if (!serviceConnected || !isInterceptEnabled(this) || !wakeSequenceActive || wakeUserOpenedOtherApp) {
                    if (isFinal) {
                        wakeSequenceActive = false;
                    }
                    return;
                }
                long nowUptime = SystemClock.uptimeMillis();
                if (lastSystemActionKeyAtMs > 0L && (nowUptime - lastSystemActionKeyAtMs) < SETTINGS_KEY_GRACE_MS) {
                    stopWakeSequence(true);
                    return;
                }
                if (mainActivityInForeground && mainActivityWindowFocused) {
                    wakeSequenceActive = false;
                    cancelWakeVerifyStages();
                    dismissWakeCover(false);
                    return;
                }
                if (!mainActivityInForeground) {
                    Log.i(LOG_TAG, "Wake verify (+" + delay + "ms) -> bringing Ambient TV Launcher to foreground (prevPkg=" + lastForegroundPackage + ").");
                    lastRedirectWasFromAmbientForeground = false;
                    lastHomeRedirectAtMs = nowUptime;
                    launchAmbientLauncher();
                }
                if (isFinal) {
                    wakeSequenceActive = false;
                }
            };
            activeWakeStageRunnables.add(stage);
            wakeHandler.postDelayed(stage, delay);
        }
    }

    private final BroadcastReceiver screenStateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) {
                return;
            }
            String action = intent.getAction();
            if (Intent.ACTION_SCREEN_OFF.equals(action)) {
                lastScreenOffElapsedMs = SystemClock.elapsedRealtime();
                stockBypassActive = false;
                lastRedirectWasFromAmbientForeground = false;
                wakeUserOpenedOtherApp = false;
                stopWakeSequence(true);
                return;
            }
            if (Intent.ACTION_SCREEN_ON.equals(action)
                || Intent.ACTION_USER_PRESENT.equals(action)
                || Intent.ACTION_DREAMING_STOPPED.equals(action)) {
                if (!isInterceptEnabled(HomeButtonAccessibilityService.this)) {
                    return;
                }
                long nowUptime = SystemClock.uptimeMillis();
                boolean ongoingWakeWindow = wakeSequenceActive
                    && (nowUptime - wakeStartedAtUptimeMs) < WAKE_WINDOW_MS;

                if (ongoingWakeWindow) {
                    if (!mainActivityInForeground
                        && !wakeUserOpenedOtherApp
                        && !(lastSystemActionKeyAtMs > 0L && (nowUptime - lastSystemActionKeyAtMs) < SETTINGS_KEY_GRACE_MS)) {
                        showWakeCoverIfEnabled();
                        if ((nowUptime - lastHomeRedirectAtMs) >= WAKE_REDIRECT_DEBOUNCE_MS) {
                            lastHomeRedirectAtMs = nowUptime;
                            launchAmbientLauncher();
                        }
                    }
                    return;
                }

                stockBypassActive = false;
                lastSystemActionKeyAtMs = 0L;
                lastRedirectWasFromAmbientForeground = false;
                wakeUserOpenedOtherApp = false;
                wakeSequenceActive = true;
                wakeStartedAtUptimeMs = nowUptime;

                long nowElapsed = SystemClock.elapsedRealtime();
                long offDurationMs = lastScreenOffElapsedMs > 0L ? (nowElapsed - lastScreenOffElapsedMs) : -1L;

                if (!mainActivityInForeground || !mainActivityWindowFocused) {
                    Log.i(
                        LOG_TAG,
                        "TV wake (" + action + ", offMs=" + offDurationMs + ", prevPkg=" + lastForegroundPackage + ") -> always waking to Ambient TV."
                    );
                    showWakeCoverIfEnabled();
                    if (!mainActivityInForeground) {
                        lastHomeRedirectAtMs = nowUptime;
                        launchAmbientLauncher();
                    }
                }
                scheduleWakeVerificationStages(WAKE_VERIFY_DELAYS_MS);
            }
        }
    };

    public static void notifyMainActivityForeground(boolean inForeground) {
        mainActivityInForeground = inForeground;
        lastMainActivityForegroundAtMs = SystemClock.uptimeMillis();
        if (!inForeground) {
            mainActivityWindowFocused = false;
            return;
        }
        final HomeButtonAccessibilityService instance = activeInstance;
        if (instance != null) {
            instance.wakeHandler.post(() -> {
                if (mainActivityInForeground && instance.wakeCoverView != null && !instance.wakeCoverDismissing) {
                    instance.wakeHandler.removeCallbacks(instance.wakeCoverFallbackDismissRunnable);
                    instance.wakeHandler.postDelayed(
                        instance.wakeCoverFallbackDismissRunnable,
                        WAKE_COVER_RESUMED_FALLBACK_DISMISS_MS
                    );
                }
            });
        }
    }

    public static void notifyMainActivityWindowReady() {
        mainActivityWindowFocused = true;
        final HomeButtonAccessibilityService instance = activeInstance;
        if (instance != null) {
            instance.wakeHandler.post(() -> {
                instance.wakeSequenceActive = false;
                instance.cancelWakeVerifyStages();
                instance.dismissWakeCover(false);
            });
        }
    }

    private static int readDeviceBootCount(Context ctx) {
        if (ctx == null) return -1;
        try {
            return Settings.Global.getInt(ctx.getContentResolver(), Settings.Global.BOOT_COUNT, -1);
        } catch (Throwable ignored) {
            return -1;
        }
    }

    private static boolean startAmbientHomeIntent(Context ctx) {
        if (ctx == null) return false;
        try {
            Intent intent = new Intent(ctx, MainActivity.class);
            intent.setAction(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_HOME);
            intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            );
            ctx.startActivity(intent);
            return true;
        } catch (Throwable ex) {
            Log.e(LOG_TAG, "Failed to launch Ambient TV MainActivity", ex);
            return false;
        }
    }

    public static void handleSystemBootBroadcast(Context ctx, String action) {
        if (ctx == null) return;
        if (!isInterceptEnabled(ctx) || !isAccessibilityServiceActive(ctx)) {
            return;
        }
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            if (!prefs.getBoolean(KEY_HAS_CONNECTED_ONCE, false)) {
                return;
            }
            int currentBootCount = readDeviceBootCount(ctx);
            int lastHandledBootCount = prefs.getInt(KEY_LAST_HANDLED_BOOT_COUNT, -1);
            boolean alreadyHandledBoot = currentBootCount > 0 && currentBootCount == lastHandledBootCount;
            if (alreadyHandledBoot && Intent.ACTION_BOOT_COMPLETED.equals(action)) {
                return;
            }
            SharedPreferences.Editor editor = prefs.edit().putBoolean(KEY_BOOT_LAUNCH_PENDING, true);
            if (currentBootCount > 0) {
                editor.putInt(KEY_LAST_HANDLED_BOOT_COUNT, currentBootCount);
            }
            editor.apply();

            if (serviceConnected && !mainActivityInForeground) {
                if (startAmbientHomeIntent(ctx)) {
                    prefs.edit().putBoolean(KEY_BOOT_LAUNCH_PENDING, false).apply();
                }
            }
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Error handling system boot broadcast", ex);
        }
    }

    public static boolean isInterceptEnabled(Context ctx) {
        if (ctx == null) return true;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            return prefs.getBoolean(KEY_HOME_INTERCEPT_ENABLED, true);
        } catch (Throwable ignored) {
            return true;
        }
    }

    public static void setInterceptEnabled(Context ctx, boolean enabled) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putBoolean(KEY_HOME_INTERCEPT_ENABLED, enabled).apply();
        } catch (Throwable ignored) {
            // Best-effort preference persistence
        }
        if (!enabled) {
            final HomeButtonAccessibilityService instance = activeInstance;
            if (instance != null) {
                instance.wakeHandler.post(() -> instance.stopWakeSequence(true));
            }
        }
    }

    public static boolean isWakeCoverEnabled(Context ctx) {
        if (ctx == null) return false;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            return prefs.getBoolean(KEY_WAKE_COVER_ENABLED, false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static void setWakeCoverEnabled(Context ctx, boolean enabled) {
        if (ctx == null) return;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putBoolean(KEY_WAKE_COVER_ENABLED, enabled).apply();
        } catch (Throwable ignored) {
            // Best-effort preference persistence
        }
        if (!enabled) {
            final HomeButtonAccessibilityService instance = activeInstance;
            if (instance != null) {
                instance.wakeHandler.post(() -> instance.dismissWakeCover(true));
            }
        }
    }

    public static boolean canDrawWakeOverlay(Context ctx) {
        if (ctx == null) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        try {
            return Settings.canDrawOverlays(ctx);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean isAccessibilityServiceActive(Context ctx) {
        if (serviceConnected) {
            return true;
        }
        if (ctx == null) {
            return false;
        }
        String pkg = ctx.getPackageName();
        String fullClass = HomeButtonAccessibilityService.class.getName();
        String shortClass = "." + HomeButtonAccessibilityService.class.getSimpleName();
        String flatFull = pkg + "/" + fullClass;
        String flatShort = pkg + "/" + shortClass;

        try {
            AccessibilityManager am = (AccessibilityManager) ctx.getSystemService(Context.ACCESSIBILITY_SERVICE);
            if (am != null) {
                List<AccessibilityServiceInfo> enabledServices =
                    am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK);
                if (enabledServices != null) {
                    for (AccessibilityServiceInfo info : enabledServices) {
                        if (info == null || info.getId() == null) continue;
                        String id = info.getId();
                        if (id.equals(flatFull) || id.equals(flatShort)
                            || (id.startsWith(pkg + "/") && id.endsWith(HomeButtonAccessibilityService.class.getSimpleName()))) {
                            return true;
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            // Fallback to Settings.Secure check
        }

        try {
            String enabledSetting = Settings.Secure.getString(
                ctx.getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (enabledSetting != null) {
                for (String entry : enabledSetting.split(":")) {
                    String trimmed = entry.trim();
                    if (trimmed.equalsIgnoreCase(flatFull) || trimmed.equalsIgnoreCase(flatShort)) {
                        return true;
                    }
                }
            }
        } catch (Throwable ignored) {
            // Ignore Settings.Secure read errors
        }

        return false;
    }

    public static String resolvePrimaryStockLauncherPackage(Context ctx) {
        if (ctx == null) return null;
        PackageManager pm = ctx.getPackageManager();
        String selfPkg = ctx.getPackageName();

        for (String knownPkg : KNOWN_STOCK_LAUNCHERS) {
            if (!knownPkg.equals(selfPkg) && isPackageInstalled(pm, knownPkg)) {
                return knownPkg;
            }
        }

        Intent[] queries = new Intent[] {
            new Intent(Intent.ACTION_MAIN).addCategory("android.intent.category.LEANBACK_HOME"),
            new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        };
        for (Intent query : queries) {
            try {
                List<ResolveInfo> resolved = pm.queryIntentActivities(query, 0);
                if (resolved == null) continue;
                for (ResolveInfo ri : resolved) {
                    if (ri == null || ri.activityInfo == null) continue;
                    String pkg = ri.activityInfo.packageName;
                    if (pkg != null && !pkg.equals(selfPkg) && !IGNORED_SYSTEM_PACKAGES.contains(pkg)) {
                        return pkg;
                    }
                }
            } catch (Throwable ignored) {
                // Try next query
            }
        }
        return null;
    }

    private static boolean isPackageInstalled(PackageManager pm, String packageName) {
        try {
            pm.getPackageInfo(packageName, 0);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static String normalizeClassName(String pkg, String cls) {
        if (cls == null) return "";
        String trimmed = cls.trim();
        if (trimmed.isEmpty()) return "";
        if (trimmed.startsWith(".") && pkg != null && !pkg.isEmpty()) {
            return pkg + trimmed;
        }
        return trimmed;
    }

    private void refreshStockLauncherCacheLockedIfNeeded() {
        long now = SystemClock.uptimeMillis();
        if (!cachedStockLaunchers.isEmpty() && (now - lastLauncherCacheRefreshAtMs) < LAUNCHER_CACHE_TTL_MS) {
            return;
        }
        Set<String> found = new HashSet<>();
        Map<String, Set<String>> homeActivities = new HashMap<>();
        PackageManager pm = getPackageManager();
        String selfPkg = getPackageName();

        Intent[] queries = new Intent[] {
            new Intent(Intent.ACTION_MAIN).addCategory("android.intent.category.LEANBACK_HOME"),
            new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        };
        for (Intent query : queries) {
            try {
                List<ResolveInfo> resolved = pm.queryIntentActivities(query, 0);
                if (resolved == null) continue;
                for (ResolveInfo ri : resolved) {
                    if (ri == null || ri.activityInfo == null) continue;
                    String pkg = ri.activityInfo.packageName;
                    if (pkg != null && !pkg.equals(selfPkg) && !IGNORED_SYSTEM_PACKAGES.contains(pkg)) {
                        found.add(pkg);
                        Set<String> clsSet = homeActivities.computeIfAbsent(pkg, k -> new HashSet<>());
                        String actName = normalizeClassName(pkg, ri.activityInfo.name);
                        if (!actName.isEmpty()) {
                            clsSet.add(actName);
                        }
                        String targetName = normalizeClassName(pkg, ri.activityInfo.targetActivity);
                        if (!targetName.isEmpty()) {
                            clsSet.add(targetName);
                        }
                    }
                }
            } catch (Throwable ignored) {
                // Continue with remaining queries
            }
        }

        for (String knownPkg : KNOWN_STOCK_LAUNCHERS) {
            if (!knownPkg.equals(selfPkg) && isPackageInstalled(pm, knownPkg)) {
                found.add(knownPkg);
            }
        }

        cachedStockLaunchers = found;
        cachedStockHomeActivities = homeActivities;
        lastLauncherCacheRefreshAtMs = now;
    }

    private Set<String> getStockLauncherPackages() {
        refreshStockLauncherCacheLockedIfNeeded();
        return cachedStockLaunchers;
    }

    private boolean isLikelyStockHomeWindow(String pkg, CharSequence classNameCs) {
        String fullCls = normalizeClassName(pkg, classNameCs != null ? classNameCs.toString() : "");
        if (fullCls.isEmpty()) {
            return false;
        }
        String lowerCls = fullCls.toLowerCase(Locale.ROOT);
        for (String keyword : NON_HOME_WINDOW_KEYWORDS) {
            if (lowerCls.contains(keyword)) {
                return false;
            }
        }

        Set<String> resolvedHomeClasses = cachedStockHomeActivities.get(pkg);
        if (resolvedHomeClasses != null && !resolvedHomeClasses.isEmpty()) {
            if (resolvedHomeClasses.contains(fullCls)) {
                return true;
            }
            // Google TV / Android TV aliases sometimes report target HomeActivity or LauncherActivity
            return lowerCls.endsWith(".homeactivity") || lowerCls.endsWith(".tvlauncheractivity");
        }

        // Fallback when package had no resolved HOME activity metadata: require an Activity-like class inside pkg
        return fullCls.startsWith(pkg + ".") && lowerCls.endsWith("activity");
    }

    private void launchAmbientLauncher() {
        try {
            Intent intent = new Intent(this, MainActivity.class);
            intent.setAction(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_HOME);
            intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                    | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            );
            startActivity(intent);
        } catch (Throwable ex) {
            Log.e(LOG_TAG, "Failed to launch Ambient TV MainActivity from AccessibilityService", ex);
            AmbientDiagnosticsLog.logNative(
                this,
                "warn",
                "native",
                "a11y_home_launch_error",
                AmbientDiagnosticsLog.sanitizeText(ex.getMessage(), 120),
                false
            );
        }
    }

    private boolean launchStockLauncher() {
        PackageManager pm = getPackageManager();
        String selfPkg = getPackageName();
        String preferredPkg = resolvePrimaryStockLauncherPackage(this);

        Intent[] queries = new Intent[] {
            new Intent(Intent.ACTION_MAIN).addCategory("android.intent.category.LEANBACK_HOME"),
            new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        };

        for (Intent query : queries) {
            try {
                List<ResolveInfo> resolved = pm.queryIntentActivities(query, 0);
                if (resolved == null) continue;
                for (ResolveInfo ri : resolved) {
                    if (ri == null || ri.activityInfo == null) continue;
                    String pkg = ri.activityInfo.packageName;
                    if (pkg == null || pkg.equals(selfPkg) || IGNORED_SYSTEM_PACKAGES.contains(pkg)) {
                        continue;
                    }
                    if (preferredPkg != null && !pkg.equals(preferredPkg)) {
                        continue;
                    }
                    Intent launch = new Intent(Intent.ACTION_MAIN);
                    launch.addCategory(
                        query.hasCategory("android.intent.category.LEANBACK_HOME")
                            ? "android.intent.category.LEANBACK_HOME"
                            : Intent.CATEGORY_HOME
                    );
                    launch.setComponent(new ComponentName(pkg, ri.activityInfo.name));
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                    startActivity(launch);
                    return true;
                }
            } catch (Throwable ignored) {
                // Try fallback lookup
            }
        }

        if (preferredPkg != null) {
            try {
                Intent fallback = pm.getLeanbackLaunchIntentForPackage(preferredPkg);
                if (fallback == null) {
                    fallback = pm.getLaunchIntentForPackage(preferredPkg);
                }
                if (fallback != null) {
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
                    startActivity(fallback);
                    return true;
                }
            } catch (Throwable ex) {
                Log.w(LOG_TAG, "Fallback launch for stock launcher failed", ex);
            }
        }
        return false;
    }

    private void registerScreenReceiverIfNeeded() {
        if (screenReceiverRegistered) {
            return;
        }
        try {
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_SCREEN_OFF);
            filter.addAction(Intent.ACTION_SCREEN_ON);
            filter.addAction(Intent.ACTION_USER_PRESENT);
            filter.addAction(Intent.ACTION_DREAMING_STOPPED);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(screenStateReceiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                registerReceiver(screenStateReceiver, filter);
            }
            screenReceiverRegistered = true;
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Unable to register screen-state receiver in AccessibilityService", ex);
        }
    }

    private void unregisterScreenReceiverSafely() {
        stopWakeSequence(true);
        wakeHandler.removeCallbacksAndMessages(null);
        if (!screenReceiverRegistered) {
            return;
        }
        screenReceiverRegistered = false;
        try {
            unregisterReceiver(screenStateReceiver);
        } catch (Throwable ignored) {
            // Receiver already unregistered
        }
    }

    private void handleBootAutoLaunchOnConnect() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            boolean hasConnectedOnce = prefs.getBoolean(KEY_HAS_CONNECTED_ONCE, false);
            int currentBootCount = readDeviceBootCount(this);
            int lastHandledBootCount = prefs.getInt(KEY_LAST_HANDLED_BOOT_COUNT, -1);
            boolean bootPending = prefs.getBoolean(KEY_BOOT_LAUNCH_PENDING, false);

            if (!hasConnectedOnce) {
                SharedPreferences.Editor editor = prefs.edit()
                    .putBoolean(KEY_HAS_CONNECTED_ONCE, true)
                    .putBoolean(KEY_BOOT_LAUNCH_PENDING, false);
                if (currentBootCount > 0) {
                    editor.putInt(KEY_LAST_HANDLED_BOOT_COUNT, currentBootCount);
                }
                editor.apply();
                return;
            }

            boolean freshBootWindow = currentBootCount > 0
                && currentBootCount != lastHandledBootCount
                && SystemClock.elapsedRealtime() < 240000L;

            if (!bootPending && !freshBootWindow) {
                return;
            }

            SharedPreferences.Editor editor = prefs.edit().putBoolean(KEY_BOOT_LAUNCH_PENDING, false);
            if (currentBootCount > 0) {
                editor.putInt(KEY_LAST_HANDLED_BOOT_COUNT, currentBootCount);
            }
            editor.apply();

            if (!isInterceptEnabled(this) || mainActivityInForeground) {
                return;
            }

            Log.i(LOG_TAG, "TV boot connect detected -> scheduling Ambient TV Launcher startup.");
            wakeSequenceActive = true;
            wakeStartedAtUptimeMs = SystemClock.uptimeMillis();
            wakeUserOpenedOtherApp = false;
            showWakeCoverIfEnabled();
            wakeHandler.postDelayed(() -> {
                if (!serviceConnected || !isInterceptEnabled(this) || mainActivityInForeground) {
                    return;
                }
                lastRedirectWasFromAmbientForeground = false;
                lastHomeRedirectAtMs = SystemClock.uptimeMillis();
                launchAmbientLauncher();
            }, 350L);
            scheduleWakeVerificationStages(new long[] { 900L, 1650L, 2600L });
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Boot connect check failed", ex);
        }
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        activeInstance = this;
        serviceConnected = true;
        AccessibilityServiceInfo info = getServiceInfo();
        if (info != null) {
            info.eventTypes = AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED;
            info.feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC;
            info.flags |= AccessibilityServiceInfo.FLAG_REQUEST_FILTER_KEY_EVENTS
                | AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS;
            info.notificationTimeout = 50L;
            setServiceInfo(info);
        }
        getStockLauncherPackages();
        registerScreenReceiverIfNeeded();
        handleBootAutoLaunchOnConnect();
        Log.i(LOG_TAG, "HomeButtonAccessibilityService connected.");
    }

    @Override
    protected boolean onKeyEvent(KeyEvent event) {
        if (event == null) {
            return super.onKeyEvent(null);
        }
        int keyCode = event.getKeyCode();
        if (keyCode == KeyEvent.KEYCODE_SETTINGS
            || keyCode == KeyEvent.KEYCODE_TV_INPUT
            || keyCode == KeyEvent.KEYCODE_GUIDE
            || keyCode == KeyEvent.KEYCODE_SEARCH
            || keyCode == KeyEvent.KEYCODE_ASSIST) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                lastSystemActionKeyAtMs = SystemClock.uptimeMillis();
                stopWakeSequence(true);
            }
            return super.onKeyEvent(event);
        }
        if (keyCode != KeyEvent.KEYCODE_HOME) {
            return super.onKeyEvent(event);
        }
        lastSystemActionKeyAtMs = 0L;
        if (!isInterceptEnabled(this)) {
            consumedLastHomeDown = false;
            return super.onKeyEvent(event);
        }

        int action = event.getAction();
        if (action == KeyEvent.ACTION_DOWN) {
            if (event.getRepeatCount() > 0) {
                return consumedLastHomeDown || super.onKeyEvent(event);
            }
            consumedLastHomeDown = true;
            long now = SystemClock.uptimeMillis();

            if (mainActivityInForeground) {
                if (lastForegroundHomeKeyAtMs > 0L && (now - lastForegroundHomeKeyAtMs) <= DOUBLE_PRESS_WINDOW_MS) {
                    lastForegroundHomeKeyAtMs = 0L;
                    stockBypassActive = true;
                    stockBypassActivatedAtMs = now;
                    lastRedirectWasFromAmbientForeground = false;
                    stopWakeSequence(true);
                    Log.i(LOG_TAG, "Double-press Home in Ambient TV foreground -> opening stock launcher.");
                    if (!launchStockLauncher()) {
                        stockBypassActive = false;
                        launchAmbientLauncher();
                    }
                    return true;
                }
                lastForegroundHomeKeyAtMs = now;
                stockBypassActive = false;
                lastHomeRedirectAtMs = now;
                lastRedirectWasFromAmbientForeground = true;
                launchAmbientLauncher();
                return true;
            }

            lastForegroundHomeKeyAtMs = 0L;
            stockBypassActive = false;
            lastHomeRedirectAtMs = now;
            lastRedirectWasFromAmbientForeground = false;
            launchAmbientLauncher();
            return true;
        }

        if (action == KeyEvent.ACTION_UP) {
            if (consumedLastHomeDown) {
                consumedLastHomeDown = false;
                return true;
            }
        }
        return super.onKeyEvent(event);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            return;
        }
        if (!isInterceptEnabled(this)) {
            return;
        }

        CharSequence pkgCs = event.getPackageName();
        if (pkgCs == null) {
            return;
        }
        String pkg = pkgCs.toString();
        if (pkg.isEmpty()) {
            return;
        }

        long now = SystemClock.uptimeMillis();
        if (!IGNORED_SYSTEM_PACKAGES.contains(pkg) && !pkg.contains("inputmethod")) {
            lastForegroundPackage = pkg;
        }
        if (pkg.equals(getPackageName())) {
            if (stockBypassActive && (now - stockBypassActivatedAtMs) > STOCK_BYPASS_CLEAR_GRACE_MS) {
                stockBypassActive = false;
            }
            return;
        }

        Set<String> stockLaunchers = getStockLauncherPackages();
        if (!stockLaunchers.contains(pkg)) {
            if (!IGNORED_SYSTEM_PACKAGES.contains(pkg) && !pkg.contains("inputmethod")) {
                if (wakeSequenceActive && (now - wakeStartedAtUptimeMs) > 350L) {
                    wakeUserOpenedOtherApp = true;
                    stopWakeSequence(true);
                }
                if (stockBypassActive && (now - stockBypassActivatedAtMs) > STOCK_BYPASS_CLEAR_GRACE_MS) {
                    stockBypassActive = false;
                }
            }
            return;
        }

        // Ignore Google TV / stock launcher Settings, Quick Settings, Dashboard, Dialog, or overlay windows
        if (!isLikelyStockHomeWindow(pkg, event.getClassName())) {
            return;
        }

        if (stockBypassActive) {
            return;
        }

        if (lastSystemActionKeyAtMs > 0L && (now - lastSystemActionKeyAtMs) < SETTINGS_KEY_GRACE_MS) {
            return;
        }

        long activeDebounceMs = (wakeSequenceActive && (now - wakeStartedAtUptimeMs) < WAKE_WINDOW_MS)
            ? WAKE_REDIRECT_DEBOUNCE_MS
            : REDIRECT_DEBOUNCE_MS;
        if ((now - lastHomeRedirectAtMs) < activeDebounceMs) {
            return;
        }

        if (lastRedirectWasFromAmbientForeground
            && (now - lastHomeRedirectAtMs) <= FALLBACK_DOUBLE_PRESS_WINDOW_MS) {
            stockBypassActive = true;
            stockBypassActivatedAtMs = now;
            lastRedirectWasFromAmbientForeground = false;
            Log.i(LOG_TAG, "Fallback double-press Home detected -> allowing stock launcher (" + pkg + ").");
            return;
        }

        boolean fromAmbientFg = mainActivityInForeground
            || (now - lastMainActivityForegroundAtMs) <= FOREGROUND_GRACE_MS;
        lastRedirectWasFromAmbientForeground = fromAmbientFg;
        lastHomeRedirectAtMs = now;
        Log.d(LOG_TAG, "Redirecting stock launcher foreground (" + pkg + ", cls=" + event.getClassName() + ") -> Ambient TV.");
        launchAmbientLauncher();
    }

    @Override
    public void onInterrupt() {
        Log.d(LOG_TAG, "HomeButtonAccessibilityService interrupted.");
    }

    @Override
    public boolean onUnbind(Intent intent) {
        if (activeInstance == this) {
            activeInstance = null;
        }
        serviceConnected = false;
        stockBypassActive = false;
        unregisterScreenReceiverSafely();
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        serviceConnected = false;
        stockBypassActive = false;
        unregisterScreenReceiverSafely();
        super.onDestroy();
    }
}
