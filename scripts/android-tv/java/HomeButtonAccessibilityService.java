package com.ambient.tvlauncher;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.AppOpsManager;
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
import android.os.PowerManager;
import android.os.Process;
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
    public static final String KEY_PREVENT_STOCK_AMBIENT = "prevent_stock_ambient_mode";
    private static final String KEY_HAS_CONNECTED_ONCE = "a11y_has_connected_once";
    private static final String KEY_LAST_HANDLED_BOOT_COUNT = "a11y_last_handled_boot_count";
    private static final String KEY_BOOT_LAUNCH_PENDING = "a11y_boot_launch_pending";

    private static final long DOUBLE_PRESS_WINDOW_MS = 750L;
    private static final long FALLBACK_DOUBLE_PRESS_WINDOW_MS = 1350L;
    private static final long FOREGROUND_GRACE_MS = 950L;
    private static final long REDIRECT_DEBOUNCE_MS = 280L;
    private static final long WAKE_REDIRECT_DEBOUNCE_MS = 180L;
    private static final long STOCK_BYPASS_CLEAR_GRACE_MS = 1500L;
    private static final long SETTINGS_KEY_GRACE_MS = 3000L;
    private static final long WAKE_WINDOW_MS = 5200L;
    private static final long LONG_WAKE_THRESHOLD_MS = 60000L;
    private static final long LONG_WAKE_WINDOW_MS = 12500L;
    private static final long WAKE_COVER_LOGO_DELAY_MS = 500L;
    private static final long WAKE_COVER_MAX_MS = 4000L;
    private static final long LAUNCHER_CACHE_TTL_MS = 30000L;
    private static final long DREAM_DIVERT_DEBOUNCE_MS = 2500L;
    private static final long DREAM_DIVERT_STOP_GRACE_MS = 8000L;
    private static final long[] WAKE_VERIFY_DELAYS_MS = new long[] { 150L, 450L, 950L, 1700L, 2800L, 4200L };
    private static final long[] LONG_WAKE_VERIFY_DELAYS_MS = new long[] { 150L, 450L, 950L, 1700L, 2800L, 4200L, 6200L, 8600L, 11400L };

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
        "com.android.bluetooth",
        "com.google.android.bluetooth",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.google.android.tungsten.setupwraith",
        "com.google.android.packageinstaller",
        "com.android.packageinstaller"
    ));

    private static final Set<String> SENSITIVE_SYSTEM_PACKAGES = new HashSet<>(Arrays.asList(
        "com.android.settings",
        "com.android.tv.settings",
        "com.android.bluetooth",
        "com.google.android.bluetooth",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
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
    private static volatile int activeActivityToken = 0;
    private static volatile boolean mainActivityInForeground = false;
    private static volatile boolean mainActivityWindowFocused = false;
    private static volatile long lastMainActivityForegroundAtMs = 0L;
    private static volatile long lastDreamDivertAtUptimeMs = 0L;
    private static volatile HomeButtonAccessibilityService activeInstance = null;

    private volatile boolean stockBypassActive = false;
    private volatile long stockBypassActivatedAtMs = 0L;
    private volatile long lastForegroundHomeKeyAtMs = 0L;
    private volatile long lastHomeRedirectAtMs = 0L;
    private volatile long lastSystemActionKeyAtMs = 0L;
    private volatile long lastScreenOffElapsedMs = 0L;
    private volatile long wakeStartedAtUptimeMs = 0L;
    private volatile long activeWakeWindowMs = WAKE_WINDOW_MS;
    private volatile boolean pendingPostWakeFocus = false;
    private volatile boolean wakeSequenceActive = false;
    private volatile boolean wakeUserOpenedOtherApp = false;
    private volatile boolean wakeConfirmedAmbientOnce = false;
    private volatile long lastWindowsChangedVerifyAtMs = 0L;
    private volatile long lastWakeDiagLogAtMs = 0L;
    private volatile String lastForegroundPackage = "";
    private volatile boolean lastRedirectWasFromAmbientForeground = false;
    private volatile boolean keyFilterSuspendedForSystemDialog = false;
    private boolean consumedLastHomeDown = false;
    private boolean screenReceiverRegistered = false;

    private final Handler wakeHandler = new Handler(Looper.getMainLooper());
    private FrameLayout wakeCoverView = null;
    private View wakeCoverLogoGroup = null;
    private boolean wakeCoverDismissing = false;
    private long wakeCoverShownAtUptimeMs = 0L;
    private Set<String> cachedStockLaunchers = new HashSet<>();
    private Map<String, Set<String>> cachedStockHomeActivities = new HashMap<>();
    private long lastLauncherCacheRefreshAtMs = 0L;

    private static final class WindowSnapshot {
        boolean inspected;
        boolean ambientWindowPresent;
        boolean ambientWindowFocused;
        int ambientLayer = -1;
        boolean stockLauncherVisible;
        boolean stockLauncherFocused;
        int stockLayer = -1;
        String topFocusedPkg = "";
        String visibleOtherAppPkg = "";

        boolean isStockAboveAmbient() {
            if (stockLauncherFocused) {
                return true;
            }
            if (!stockLauncherVisible) {
                return false;
            }
            return !ambientWindowPresent || !ambientWindowFocused || stockLayer >= ambientLayer;
        }
    }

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
        dismissWakeCover(false, "failsafe_timeout");
    };

    private final List<Runnable> activeWakeStageRunnables = new java.util.ArrayList<>();
    private Runnable pendingDreamBackRunnable = null;
    private Runnable pendingDreamHomeRunnable = null;
    private Runnable pendingDreamRelaunchRunnable = null;
    private static volatile long lastStockDreamExitAtUptimeMs = 0L;

    private void cancelStockDreamExitSequence() {
        if (pendingDreamBackRunnable != null) {
            wakeHandler.removeCallbacks(pendingDreamBackRunnable);
            pendingDreamBackRunnable = null;
        }
        if (pendingDreamHomeRunnable != null) {
            wakeHandler.removeCallbacks(pendingDreamHomeRunnable);
            pendingDreamHomeRunnable = null;
        }
        if (pendingDreamRelaunchRunnable != null) {
            wakeHandler.removeCallbacks(pendingDreamRelaunchRunnable);
            pendingDreamRelaunchRunnable = null;
        }
    }

    public static boolean openPowerDialog() {
        final HomeButtonAccessibilityService instance = activeInstance;
        if (instance == null || !serviceConnected) {
            return false;
        }
        try {
            return instance.performGlobalAction(GLOBAL_ACTION_POWER_DIALOG);
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "GLOBAL_ACTION_POWER_DIALOG failed", ex);
            return false;
        }
    }

    public static void requestExitStockDream(Context ctx) {
        final HomeButtonAccessibilityService instance = activeInstance;
        if (instance == null || AmbientDreamService.isRunning() || !isDeviceInteractive(ctx)) {
            return;
        }
        long nowUptime = SystemClock.uptimeMillis();
        if (lastStockDreamExitAtUptimeMs > 0L && (nowUptime - lastStockDreamExitAtUptimeMs) < 8000L) {
            return;
        }
        lastStockDreamExitAtUptimeMs = nowUptime;
        instance.wakeHandler.post(() -> {
            instance.cancelStockDreamExitSequence();
            if (AmbientDreamService.isRunning() || !instance.isScreenInteractive() || mainActivityWindowFocused) {
                return;
            }
            instance.pendingDreamBackRunnable = () -> {
                instance.pendingDreamBackRunnable = null;
                if (AmbientDreamService.isRunning() || !instance.isScreenInteractive() || mainActivityWindowFocused) {
                    return;
                }
                MainActivity.suppressBackForDreamExit(1100L);
                boolean backOk = false;
                try {
                    backOk = instance.performGlobalAction(GLOBAL_ACTION_BACK);
                } catch (Throwable ex) {
                    Log.w(LOG_TAG, "GLOBAL_ACTION_BACK for stock dream exit failed", ex);
                }
                AmbientDiagnosticsLog.logNative(
                    instance,
                    backOk ? "info" : "warn",
                    "native",
                    "dream_awaken_step",
                    "step=back ok=" + backOk + " focus=" + mainActivityWindowFocused,
                    true
                );
            };
            instance.pendingDreamHomeRunnable = () -> {
                instance.pendingDreamHomeRunnable = null;
                if (AmbientDreamService.isRunning() || !instance.isScreenInteractive() || mainActivityWindowFocused) {
                    return;
                }
                boolean homeOk = false;
                try {
                    homeOk = instance.performGlobalAction(GLOBAL_ACTION_HOME);
                } catch (Throwable ex) {
                    Log.w(LOG_TAG, "GLOBAL_ACTION_HOME for stock dream exit failed", ex);
                }
                AmbientDiagnosticsLog.logNative(
                    instance,
                    homeOk ? "info" : "warn",
                    "native",
                    "dream_awaken_step",
                    "step=home ok=" + homeOk + " focus=" + mainActivityWindowFocused,
                    true
                );
                instance.pendingDreamRelaunchRunnable = () -> {
                    instance.pendingDreamRelaunchRunnable = null;
                    if (!instance.isScreenInteractive()) {
                        return;
                    }
                    if (!mainActivityWindowFocused || !mainActivityInForeground) {
                        startAmbientModeFromDream(instance);
                    }
                };
                instance.wakeHandler.postDelayed(instance.pendingDreamRelaunchRunnable, 220L);
            };
            instance.wakeHandler.postDelayed(instance.pendingDreamBackRunnable, 180L);
            instance.wakeHandler.postDelayed(instance.pendingDreamHomeRunnable, 900L);
        });
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }

    private boolean isScreenInteractive() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            return pm == null || pm.isInteractive();
        } catch (Throwable ignored) {
            return true;
        }
    }

    private void logWakeDiag(String event, String detail, boolean throttle) {
        long now = SystemClock.uptimeMillis();
        if (throttle && (now - lastWakeDiagLogAtMs) < 350L) {
            return;
        }
        lastWakeDiagLogAtMs = now;
        AmbientDiagnosticsLog.logNative(this, "info", "native", event, detail, false);
    }

    private WindowSnapshot inspectLiveWindowState() {
        // android:canRetrieveWindowContent="false" -> keep service strictly event-driven with zero window IPC.
        return new WindowSnapshot();
    }


    private boolean isAmbientConfirmedReady(WindowSnapshot snap) {
        if (!mainActivityInForeground || !mainActivityWindowFocused) {
            return false;
        }
        if (snap != null && snap.inspected) {
            if (snap.isStockAboveAmbient()) {
                return false;
            }
            if (!snap.ambientWindowFocused) {
                return false;
            }
        }
        return true;
    }

    private void cancelWakeVerifyStages() {
        for (Runnable r : activeWakeStageRunnables) {
            wakeHandler.removeCallbacks(r);
        }
        activeWakeStageRunnables.clear();
    }

    private void stopWakeSequence(boolean dismissCoverNow, String reason) {
        wakeSequenceActive = false;
        cancelWakeVerifyStages();
        if (dismissCoverNow) {
            dismissWakeCover(true, reason);
        }
    }

    private void showWakeCoverIfEnabled() {
        if (!serviceConnected || !isInterceptEnabled(this) || !isWakeCoverEnabled(this) || !canDrawWakeOverlay(this)) {
            return;
        }
        if (!isScreenInteractive()) {
            return;
        }
        WindowSnapshot snap = inspectLiveWindowState();
        if (isAmbientConfirmedReady(snap)) {
            return;
        }
        if (wakeCoverView != null && !wakeCoverDismissing) {
            return;
        }
        if (wakeCoverView != null) {
            dismissWakeCover(true, "reattach");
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
            wakeCoverShownAtUptimeMs = SystemClock.uptimeMillis();

            wakeHandler.removeCallbacks(wakeCoverRevealLogoRunnable);
            wakeHandler.removeCallbacks(wakeCoverTimeoutRunnable);
            wakeHandler.postDelayed(wakeCoverRevealLogoRunnable, WAKE_COVER_LOGO_DELAY_MS);
            wakeHandler.postDelayed(wakeCoverTimeoutRunnable, WAKE_COVER_MAX_MS);
            logWakeDiag(
                "wake_cover_show",
                "fg=" + mainActivityInForeground
                    + " focus=" + mainActivityWindowFocused
                    + " top=" + (snap.topFocusedPkg.isEmpty() ? "none" : snap.topFocusedPkg),
                false
            );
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
            wakeCoverShownAtUptimeMs = 0L;
        }
    }

    private void dismissWakeCover(boolean immediate, String reason) {
        wakeHandler.removeCallbacks(wakeCoverRevealLogoRunnable);
        wakeHandler.removeCallbacks(wakeCoverTimeoutRunnable);

        final FrameLayout view = wakeCoverView;
        if (view == null) {
            wakeCoverLogoGroup = null;
            wakeCoverDismissing = false;
            return;
        }
        long shownMs = wakeCoverShownAtUptimeMs > 0L
            ? Math.max(0L, SystemClock.uptimeMillis() - wakeCoverShownAtUptimeMs)
            : 0L;
        if (immediate) {
            logWakeDiag(
                "wake_cover_dismiss",
                "mode=immediate reason=" + reason + " shownMs=" + shownMs,
                false
            );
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
        logWakeDiag(
            "wake_cover_dismiss",
            "mode=fade reason=" + reason + " shownMs=" + shownMs,
            false
        );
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

    private void verifyWakeOwnership(String source, boolean isFinalStage) {
        if (!serviceConnected || !isInterceptEnabled(this) || !wakeSequenceActive || wakeUserOpenedOtherApp) {
            if (isFinalStage) {
                wakeSequenceActive = false;
            }
            return;
        }
        if (!isScreenInteractive()) {
            stopWakeSequence(true, "non_interactive");
            return;
        }
        long nowUptime = SystemClock.uptimeMillis();
        if (stockBypassActive) {
            stopWakeSequence(true, "stock_bypass");
            return;
        }
        if (lastSystemActionKeyAtMs > 0L && (nowUptime - lastSystemActionKeyAtMs) < SETTINGS_KEY_GRACE_MS) {
            stopWakeSequence(true, "system_key");
            return;
        }

        WindowSnapshot snap = inspectLiveWindowState();
        if (isAmbientConfirmedReady(snap)) {
            wakeConfirmedAmbientOnce = true;
            if (wakeCoverView != null) {
                dismissWakeCover(false, "verify_" + source);
            }
            if (isFinalStage) {
                wakeSequenceActive = false;
                logWakeDiag(
                    "wake_window_state",
                    "stage=" + source + " status=confirmed elapsedMs=" + Math.max(0L, nowUptime - wakeStartedAtUptimeMs),
                    false
                );
            }
            return;
        }

        // If the user actively switched into another non-launcher app after Ambient already held focus, stop overriding
        if (wakeConfirmedAmbientOnce && !snap.stockLauncherVisible && !snap.visibleOtherAppPkg.isEmpty()) {
            wakeUserOpenedOtherApp = true;
            stopWakeSequence(true, "other_app");
            return;
        }

        if ((nowUptime - lastHomeRedirectAtMs) >= WAKE_REDIRECT_DEBOUNCE_MS) {
            String topPkg = snap.inspected && !snap.topFocusedPkg.isEmpty() ? snap.topFocusedPkg : "unknown";
            Log.i(
                LOG_TAG,
                "Wake verify (" + source + ") -> launching Ambient TV (fg="
                    + mainActivityInForeground + ", focus=" + mainActivityWindowFocused
                    + ", stockVis=" + snap.stockLauncherVisible + ", top=" + topPkg + ")."
            );
            logWakeDiag(
                "wake_relaunch",
                "stage=" + source
                    + " elapsedMs=" + Math.max(0L, nowUptime - wakeStartedAtUptimeMs)
                    + " fg=" + mainActivityInForeground
                    + " focus=" + mainActivityWindowFocused
                    + " stockVis=" + snap.stockLauncherVisible
                    + " stockFocus=" + snap.stockLauncherFocused
                    + " top=" + topPkg,
                false
            );
            lastRedirectWasFromAmbientForeground = false;
            lastHomeRedirectAtMs = nowUptime;
            launchAmbientLauncher(true);
        }

        if (isFinalStage) {
            wakeSequenceActive = false;
        }
    }

    private void scheduleWakeVerificationStages(long[] delaysMs) {
        cancelWakeVerifyStages();
        final int total = delaysMs.length;
        for (int i = 0; i < total; i++) {
            final boolean isFinal = (i == total - 1);
            final long delay = delaysMs[i];
            final Runnable stage = () -> verifyWakeOwnership("+" + delay + "ms", isFinal);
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
                lastDreamDivertAtUptimeMs = 0L;
                stockBypassActive = false;
                lastRedirectWasFromAmbientForeground = false;
                wakeUserOpenedOtherApp = false;
                wakeConfirmedAmbientOnce = false;
                pendingPostWakeFocus = true;
                mainActivityWindowFocused = false;
                setKeyFilterSuspended(false, "screen_off");
                cancelStockDreamExitSequence();
                stopWakeSequence(true, "screen_off");
                return;
            }
            if (Intent.ACTION_DREAMING_STARTED.equals(action)) {
                if (AmbientDreamService.isRunning()) {
                    AmbientDiagnosticsLog.logNative(
                        HomeButtonAccessibilityService.this,
                        "info",
                        "native",
                        "dream_broadcast_skipped",
                        "reason=dream_service_running",
                        false
                    );
                    return;
                }
                if (!isInterceptEnabled(HomeButtonAccessibilityService.this)) {
                    AmbientDiagnosticsLog.logNative(
                        HomeButtonAccessibilityService.this,
                        "info",
                        "native",
                        "dream_broadcast_skipped",
                        "reason=intercept_off",
                        false
                    );
                    return;
                }
                if (!isPreventStockAmbientEnabled(HomeButtonAccessibilityService.this)) {
                    AmbientDiagnosticsLog.logNative(
                        HomeButtonAccessibilityService.this,
                        "info",
                        "native",
                        "dream_broadcast_skipped",
                        "reason=prevent_stock_ambient_off",
                        false
                    );
                    return;
                }
                if (!isDeviceInteractive(HomeButtonAccessibilityService.this)) {
                    AmbientDiagnosticsLog.logNative(
                        HomeButtonAccessibilityService.this,
                        "info",
                        "native",
                        "dream_broadcast_skipped",
                        "reason=non_interactive",
                        false
                    );
                    return;
                }
                long nowUptime = SystemClock.uptimeMillis();
                long prevDivert = lastDreamDivertAtUptimeMs;
                if (prevDivert > 0L && (nowUptime - prevDivert) < DREAM_DIVERT_DEBOUNCE_MS) {
                    return;
                }
                markDreamDivertedNow();
                stockBypassActive = false;
                lastRedirectWasFromAmbientForeground = false;
                wakeUserOpenedOtherApp = false;
                stopWakeSequence(true, "dream_divert");
                boolean launched = startAmbientModeFromDream(HomeButtonAccessibilityService.this);
                Log.i(
                    LOG_TAG,
                    "ACTION_DREAMING_STARTED -> diverting idle screensaver to Ambient TV Mode (launched=" + launched + ")."
                );
                AmbientDiagnosticsLog.logNative(
                    HomeButtonAccessibilityService.this,
                    launched ? "info" : "warn",
                    "native",
                    "dream_broadcast_divert",
                    "launched=" + launched
                        + " viaA11y=" + (activeInstance != null)
                        + " prevPkg=" + (lastForegroundPackage.isEmpty() ? "none" : lastForegroundPackage),
                    true
                );
                if (launched) {
                    requestExitStockDream(HomeButtonAccessibilityService.this);
                }
                return;
            }
            if (Intent.ACTION_SCREEN_ON.equals(action)
                || Intent.ACTION_USER_PRESENT.equals(action)
                || Intent.ACTION_DREAMING_STOPPED.equals(action)) {
                if (Intent.ACTION_DREAMING_STOPPED.equals(action)) {
                    long divertedAt = lastDreamDivertAtUptimeMs;
                    if (divertedAt > 0L && (SystemClock.uptimeMillis() - divertedAt) < DREAM_DIVERT_STOP_GRACE_MS) {
                        Log.d(LOG_TAG, "Skipping wake recovery for ACTION_DREAMING_STOPPED after dream diversion.");
                        return;
                    }
                }
                if (!isInterceptEnabled(HomeButtonAccessibilityService.this)) {
                    return;
                }
                long nowUptime = SystemClock.uptimeMillis();
                boolean ongoingWakeWindow = wakeSequenceActive
                    && (nowUptime - wakeStartedAtUptimeMs) < activeWakeWindowMs;

                if (ongoingWakeWindow) {
                    WindowSnapshot snap = inspectLiveWindowState();
                    if ((!isAmbientConfirmedReady(snap) || pendingPostWakeFocus)
                        && !wakeUserOpenedOtherApp
                        && !(lastSystemActionKeyAtMs > 0L && (nowUptime - lastSystemActionKeyAtMs) < SETTINGS_KEY_GRACE_MS)) {
                        showWakeCoverIfEnabled();
                        if ((nowUptime - lastHomeRedirectAtMs) >= WAKE_REDIRECT_DEBOUNCE_MS) {
                            lastHomeRedirectAtMs = nowUptime;
                            launchAmbientLauncher(true);
                        }
                    } else if (isAmbientConfirmedReady(snap)) {
                        dismissWakeCover(false, "wake_signal_confirmed");
                    }
                    return;
                }

                long nowElapsed = SystemClock.elapsedRealtime();
                long offDurationMs = lastScreenOffElapsedMs > 0L ? (nowElapsed - lastScreenOffElapsedMs) : -1L;
                boolean isLongWake = (lastScreenOffElapsedMs <= 0L) || (offDurationMs >= LONG_WAKE_THRESHOLD_MS);
                activeWakeWindowMs = isLongWake ? LONG_WAKE_WINDOW_MS : WAKE_WINDOW_MS;

                stockBypassActive = false;
                lastSystemActionKeyAtMs = 0L;
                lastRedirectWasFromAmbientForeground = false;
                wakeUserOpenedOtherApp = false;
                wakeConfirmedAmbientOnce = false;
                wakeSequenceActive = true;
                wakeStartedAtUptimeMs = nowUptime;
                if (isLongWake) {
                    pendingPostWakeFocus = true;
                    mainActivityWindowFocused = false;
                }

                WindowSnapshot snap = inspectLiveWindowState();
                boolean readyNow = !pendingPostWakeFocus && isAmbientConfirmedReady(snap);

                logWakeDiag(
                    "wake_start",
                    "action=" + action.replace("android.intent.action.", "")
                        + " offMs=" + offDurationMs
                        + " longWake=" + isLongWake
                        + " fg=" + mainActivityInForeground
                        + " focus=" + mainActivityWindowFocused
                        + " ready=" + readyNow
                        + " stockVis=" + snap.stockLauncherVisible
                        + " top=" + (snap.topFocusedPkg.isEmpty() ? "none" : snap.topFocusedPkg),
                    false
                );

                if (!readyNow) {
                    Log.i(
                        LOG_TAG,
                        "TV wake (" + action + ", offMs=" + offDurationMs + ", longWake=" + isLongWake
                            + ", fg=" + mainActivityInForeground
                            + ", focus=" + mainActivityWindowFocused + ", stockVis=" + snap.stockLauncherVisible
                            + ", top=" + snap.topFocusedPkg + ") -> waking to Ambient TV."
                    );
                    showWakeCoverIfEnabled();
                    lastHomeRedirectAtMs = nowUptime;
                    launchAmbientLauncher(true);
                } else {
                    wakeConfirmedAmbientOnce = true;
                }
                scheduleWakeVerificationStages(isLongWake ? LONG_WAKE_VERIFY_DELAYS_MS : WAKE_VERIFY_DELAYS_MS);
            }
        }
    };

    public static void notifyMainActivityForeground(int activityToken, boolean inForeground) {
        if (inForeground) {
            activeActivityToken = activityToken;
            mainActivityInForeground = true;
            lastMainActivityForegroundAtMs = SystemClock.uptimeMillis();
            return;
        }
        if (activeActivityToken != 0 && activityToken != activeActivityToken) {
            return;
        }
        mainActivityInForeground = false;
        mainActivityWindowFocused = false;
        lastMainActivityForegroundAtMs = SystemClock.uptimeMillis();
    }

    public static void notifyMainActivityWindowFocus(int activityToken, boolean hasFocus) {
        if (!hasFocus) {
            if (activeActivityToken != 0 && activityToken != activeActivityToken) {
                return;
            }
            mainActivityWindowFocused = false;
            return;
        }
        activeActivityToken = activityToken;
        mainActivityInForeground = true;
        mainActivityWindowFocused = true;
        lastMainActivityForegroundAtMs = SystemClock.uptimeMillis();
        final HomeButtonAccessibilityService instance = activeInstance;
        if (instance != null) {
            instance.wakeHandler.post(() -> {
                instance.cancelStockDreamExitSequence();
                if (!mainActivityInForeground || !mainActivityWindowFocused || !instance.isScreenInteractive()) {
                    return;
                }
                WindowSnapshot snap = instance.inspectLiveWindowState();
                if (snap.inspected && snap.isStockAboveAmbient()) {
                    instance.logWakeDiag(
                        "wake_window_state",
                        "status=focus_blocked_by_stock stockFocus=" + snap.stockLauncherFocused
                            + " stockVis=" + snap.stockLauncherVisible
                            + " stockLayer=" + snap.stockLayer
                            + " ambientLayer=" + snap.ambientLayer
                            + " top=" + snap.topFocusedPkg,
                        true
                    );
                    return;
                }
                instance.pendingPostWakeFocus = false;
                instance.wakeConfirmedAmbientOnce = true;
                instance.setKeyFilterSuspended(false, "ambient_focus");
                instance.dismissWakeCover(false, "window_ready");
            });
        }
    }

    public static void notifySystemDialogOpened(String reason) {
        final HomeButtonAccessibilityService instance = activeInstance;
        if (instance == null) {
            return;
        }
        instance.wakeHandler.post(() -> instance.setKeyFilterSuspended(true, reason != null ? reason : "system_dialog"));
    }

    private void setKeyFilterSuspended(boolean suspend, String reason) {
        if (!serviceConnected) {
            keyFilterSuspendedForSystemDialog = false;
            return;
        }
        try {
            AccessibilityServiceInfo info = getServiceInfo();
            if (info == null) {
                return;
            }
            boolean currentlyFiltered = (info.flags & AccessibilityServiceInfo.FLAG_REQUEST_FILTER_KEY_EVENTS) != 0;
            boolean shouldFilter = !suspend;
            if (currentlyFiltered != shouldFilter) {
                if (shouldFilter) {
                    info.flags |= AccessibilityServiceInfo.FLAG_REQUEST_FILTER_KEY_EVENTS;
                } else {
                    info.flags &= ~AccessibilityServiceInfo.FLAG_REQUEST_FILTER_KEY_EVENTS;
                }
                setServiceInfo(info);
                Log.i(
                    LOG_TAG,
                    (suspend ? "Suspended" : "Restored")
                        + " Home key filter ("
                        + reason
                        + ")."
                );
            }
            keyFilterSuspendedForSystemDialog = suspend;
            if (suspend) {
                stopWakeSequence(true, "system_dialog_" + reason);
            }
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Failed to update key filter state (" + reason + ")", ex);
        }
    }

    private boolean isSensitiveSystemConfirmationWindow(String pkg, CharSequence classNameCs) {
        if (pkg == null) return false;
        String lowerPkg = pkg.toLowerCase(Locale.ROOT);
        if (SENSITIVE_SYSTEM_PACKAGES.contains(lowerPkg)
            || lowerPkg.contains("bluetooth")
            || lowerPkg.contains("permissioncontroller")
            || lowerPkg.contains("packageinstaller")) {
            return true;
        }
        if (classNameCs == null) return false;
        String lowerCls = classNameCs.toString().toLowerCase(Locale.ROOT);
        if (lowerCls.contains("bluetooth")
            || lowerCls.contains("pairing")
            || lowerCls.contains("pairdialog")
            || lowerCls.contains("grantpermission")
            || lowerCls.contains("packageinstaller")
            || lowerCls.contains("installconfirm")
            || lowerCls.contains("accessibility")) {
            return true;
        }
        return (lowerPkg.equals("android") || lowerPkg.contains("systemui"))
            && (lowerCls.contains("pair") || lowerCls.contains("permission"));
    }

    private static int readDeviceBootCount(Context ctx) {
        if (ctx == null) return -1;
        try {
            return Settings.Global.getInt(ctx.getContentResolver(), Settings.Global.BOOT_COUNT, -1);
        } catch (Throwable ignored) {
            return -1;
        }
    }

    public static void markDreamDivertedNow() {
        lastDreamDivertAtUptimeMs = SystemClock.uptimeMillis();
    }

    private static boolean isPreventStockAmbientEnabled(Context ctx) {
        if (ctx == null) return true;
        try {
            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            return prefs.getBoolean(KEY_PREVENT_STOCK_AMBIENT, true);
        } catch (Throwable ignored) {
            return true;
        }
    }

    private static boolean isDeviceInteractive(Context ctx) {
        if (ctx == null) return true;
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            return pm == null || pm.isInteractive();
        } catch (Throwable ignored) {
            return true;
        }
    }

    @SuppressWarnings("deprecation")
    public static void wakeScreenForDreamExit(Context ctx) {
        if (ctx == null || !isDeviceInteractive(ctx)) {
            return;
        }
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm == null) {
                return;
            }
            int flags = PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP;
            PowerManager.WakeLock wl = pm.newWakeLock(flags, "ambienttv:dream_exit");
            wl.setReferenceCounted(false);
            wl.acquire(1200L);
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Best-effort dream exit wake lock failed", ex);
        }
    }

    public static boolean startAmbientModeFromDream(Context ctx) {
        if (ctx == null) return false;
        Context launchCtx = activeInstance != null ? activeInstance : ctx;
        try {
            if (!AmbientDreamService.isRunning()) {
                wakeScreenForDreamExit(launchCtx);
            }
            Intent intent = new Intent(launchCtx, MainActivity.class);
            intent.setAction(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_HOME);
            intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            intent.putExtra(MainActivity.EXTRA_ENTER_AMBIENT_MODE, true);
            launchCtx.startActivity(intent);
            return true;
        } catch (Throwable ex) {
            Log.e(LOG_TAG, "Failed to launch Ambient TV Mode from screensaver trigger", ex);
            return false;
        }
    }

    private static boolean startAmbientHomeIntent(Context ctx, boolean fromWakeRecovery) {
        if (ctx == null) return false;
        try {
            Intent intent = new Intent(ctx, MainActivity.class);
            intent.setAction(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_HOME);
            intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            if (fromWakeRecovery) {
                intent.putExtra("ambient_wake_recover", true);
            }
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
                if (startAmbientHomeIntent(ctx, false)) {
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
                instance.wakeHandler.post(() -> instance.stopWakeSequence(true, "intercept_disabled"));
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
                instance.wakeHandler.post(() -> instance.dismissWakeCover(true, "wake_cover_disabled"));
            }
        }
    }

    public static boolean canDrawWakeOverlay(Context ctx) {
        if (ctx == null) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        Context appCtx = ctx.getApplicationContext() != null ? ctx.getApplicationContext() : ctx;
        try {
            if (Settings.canDrawOverlays(appCtx)) {
                return true;
            }
        } catch (Throwable ignored) {
            // Fall through to AppOpsManager check
        }
        // Fallback for Android 8-11 TV builds where Settings.canDrawOverlays can lag
        // or return false immediately after granting Display over other apps.
        try {
            AppOpsManager appOps = (AppOpsManager) appCtx.getSystemService(Context.APP_OPS_SERVICE);
            if (appOps != null) {
                int mode;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    mode = appOps.unsafeCheckOpNoThrow(
                        AppOpsManager.OPSTR_SYSTEM_ALERT_WINDOW,
                        Process.myUid(),
                        appCtx.getPackageName()
                    );
                } else {
                    mode = appOps.checkOpNoThrow(
                        AppOpsManager.OPSTR_SYSTEM_ALERT_WINDOW,
                        Process.myUid(),
                        appCtx.getPackageName()
                    );
                }
                if (mode == AppOpsManager.MODE_ALLOWED) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
            // Ignore AppOps read failures
        }
        return false;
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
        Set<String> resolvedHomeClasses = cachedStockHomeActivities.get(pkg);
        if (resolvedHomeClasses != null && resolvedHomeClasses.contains(fullCls)) {
            return true;
        }
        String lowerCls = fullCls.toLowerCase(Locale.ROOT);
        for (String keyword : NON_HOME_WINDOW_KEYWORDS) {
            if (lowerCls.contains(keyword)) {
                return false;
            }
        }

        if (resolvedHomeClasses != null && !resolvedHomeClasses.isEmpty()) {
            // Google TV / Android TV aliases sometimes report target HomeActivity or LauncherActivity
            return lowerCls.endsWith(".homeactivity") || lowerCls.endsWith(".tvlauncheractivity");
        }

        // Fallback when package had no resolved HOME activity metadata: require an Activity-like class inside pkg
        return fullCls.startsWith(pkg + ".") && lowerCls.endsWith("activity");
    }

    private void launchAmbientLauncher() {
        launchAmbientLauncher(false);
    }

    private void launchAmbientLauncher(boolean fromWakeRecovery) {
        try {
            if (!startAmbientHomeIntent(this, fromWakeRecovery)) {
                throw new IllegalStateException("startAmbientHomeIntent returned false");
            }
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
            filter.addAction(Intent.ACTION_DREAMING_STARTED);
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
        stopWakeSequence(true, "unbind");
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

            if (!isInterceptEnabled(this) || (mainActivityInForeground && mainActivityWindowFocused)) {
                return;
            }

            Log.i(LOG_TAG, "TV boot connect detected -> scheduling Ambient TV Launcher startup.");
            wakeSequenceActive = true;
            activeWakeWindowMs = LONG_WAKE_WINDOW_MS;
            pendingPostWakeFocus = true;
            wakeStartedAtUptimeMs = SystemClock.uptimeMillis();
            wakeUserOpenedOtherApp = false;
            wakeConfirmedAmbientOnce = false;
            showWakeCoverIfEnabled();
            wakeHandler.postDelayed(() -> {
                if (!serviceConnected || !isInterceptEnabled(this) || (mainActivityInForeground && mainActivityWindowFocused)) {
                    return;
                }
                lastRedirectWasFromAmbientForeground = false;
                lastHomeRedirectAtMs = SystemClock.uptimeMillis();
                launchAmbientLauncher(true);
            }, 350L);
            scheduleWakeVerificationStages(new long[] { 900L, 1650L, 2600L, 3800L, 6200L, 9000L });
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Boot connect check failed", ex);
        }
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        activeInstance = this;
        serviceConnected = true;
        keyFilterSuspendedForSystemDialog = false;
        AccessibilityServiceInfo info = getServiceInfo();
        if (info != null) {
            info.eventTypes = AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED;
            info.feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC;
            info.flags &= ~(AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS
                | AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS);
            info.flags |= AccessibilityServiceInfo.FLAG_REQUEST_FILTER_KEY_EVENTS;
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
                stopWakeSequence(true, "system_key");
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

            if (mainActivityInForeground && mainActivityWindowFocused) {
                if (lastForegroundHomeKeyAtMs > 0L && (now - lastForegroundHomeKeyAtMs) <= DOUBLE_PRESS_WINDOW_MS) {
                    lastForegroundHomeKeyAtMs = 0L;
                    stockBypassActive = true;
                    stockBypassActivatedAtMs = now;
                    lastRedirectWasFromAmbientForeground = false;
                    stopWakeSequence(true, "double_home_bypass");
                    Log.i(LOG_TAG, "Double-press Home in Ambient TV foreground -> opening stock launcher.");
                    if (!launchStockLauncher()) {
                        stockBypassActive = false;
                        launchAmbientLauncher(false);
                    }
                    return true;
                }
                lastForegroundHomeKeyAtMs = now;
                stockBypassActive = false;
                lastHomeRedirectAtMs = now;
                lastRedirectWasFromAmbientForeground = true;
                launchAmbientLauncher(false);
                return true;
            }

            if (wakeStartedAtUptimeMs > 0L && (now - wakeStartedAtUptimeMs) <= 15000L) {
                WindowSnapshot snap = inspectLiveWindowState();
                logWakeDiag(
                    "wake_home_recover",
                    "sinceWakeMs=" + (now - wakeStartedAtUptimeMs)
                        + " fg=" + mainActivityInForeground
                        + " focus=" + mainActivityWindowFocused
                        + " stockVis=" + snap.stockLauncherVisible
                        + " top=" + (snap.topFocusedPkg.isEmpty() ? "none" : snap.topFocusedPkg),
                    false
                );
            }
            lastForegroundHomeKeyAtMs = 0L;
            stockBypassActive = false;
            lastHomeRedirectAtMs = now;
            lastRedirectWasFromAmbientForeground = false;
            launchAmbientLauncher(false);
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

    private boolean isBlockedSettingsOrOverlayClass(CharSequence classNameCs) {
        if (classNameCs == null) return false;
        String lowerCls = classNameCs.toString().toLowerCase(Locale.ROOT);
        return lowerCls.contains("setting")
            || lowerCls.contains("quicksetting")
            || lowerCls.contains("account")
            || lowerCls.contains("profile")
            || lowerCls.contains("input")
            || lowerCls.contains("source")
            || lowerCls.contains("volume")
            || lowerCls.contains("bluetooth")
            || lowerCls.contains("wifi")
            || lowerCls.contains("network")
            || lowerCls.contains("assistant")
            || lowerCls.contains("search");
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || !isInterceptEnabled(this)) {
            return;
        }
        int eventType = event.getEventType();
        if (eventType == AccessibilityEvent.TYPE_WINDOWS_CHANGED) {
            if (!wakeSequenceActive || stockBypassActive || wakeUserOpenedOtherApp) {
                return;
            }
            long now = SystemClock.uptimeMillis();
            if ((now - wakeStartedAtUptimeMs) >= activeWakeWindowMs) {
                return;
            }
            if ((now - lastWindowsChangedVerifyAtMs) < 120L) {
                return;
            }
            lastWindowsChangedVerifyAtMs = now;
            verifyWakeOwnership("windows_changed", false);
            return;
        }
        if (eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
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
        if (isSensitiveSystemConfirmationWindow(pkg, event.getClassName())) {
            setKeyFilterSuspended(true, pkg);
            return;
        }
        if (!IGNORED_SYSTEM_PACKAGES.contains(pkg) && !pkg.contains("inputmethod")) {
            lastForegroundPackage = pkg;
            if (keyFilterSuspendedForSystemDialog) {
                setKeyFilterSuspended(false, "left_to:" + pkg);
            }
        }
        if (pkg.equals(getPackageName())) {
            if (keyFilterSuspendedForSystemDialog) {
                setKeyFilterSuspended(false, "ambient_window");
            }
            if (stockBypassActive && (now - stockBypassActivatedAtMs) > STOCK_BYPASS_CLEAR_GRACE_MS) {
                stockBypassActive = false;
            }
            return;
        }

        Set<String> stockLaunchers = getStockLauncherPackages();
        boolean inWakeWindow = wakeSequenceActive && (now - wakeStartedAtUptimeMs) < activeWakeWindowMs;
        if (!stockLaunchers.contains(pkg)) {
            if (!IGNORED_SYSTEM_PACKAGES.contains(pkg) && !pkg.contains("inputmethod")) {
                if (inWakeWindow && !pendingPostWakeFocus && wakeConfirmedAmbientOnce && (now - wakeStartedAtUptimeMs) > 650L) {
                    wakeUserOpenedOtherApp = true;
                    stopWakeSequence(true, "other_app_event");
                }
                if (stockBypassActive && (now - stockBypassActivatedAtMs) > STOCK_BYPASS_CLEAR_GRACE_MS) {
                    stockBypassActive = false;
                }
            }
            return;
        }

        if (stockBypassActive) {
            return;
        }

        if (lastSystemActionKeyAtMs > 0L && (now - lastSystemActionKeyAtMs) < SETTINGS_KEY_GRACE_MS) {
            return;
        }

        if (inWakeWindow) {
            if (isBlockedSettingsOrOverlayClass(event.getClassName())) {
                return;
            }
        } else if (!isLikelyStockHomeWindow(pkg, event.getClassName())) {
            // Outside active wake window, ignore Google TV Settings, Quick Settings, Dashboard, Dialog, or overlay windows
            return;
        }

        long activeDebounceMs = inWakeWindow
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
            && mainActivityWindowFocused
            && (now - lastMainActivityForegroundAtMs) <= FOREGROUND_GRACE_MS;
        lastRedirectWasFromAmbientForeground = fromAmbientFg;
        lastHomeRedirectAtMs = now;
        Log.d(LOG_TAG, "Redirecting stock launcher foreground (" + pkg + ", cls=" + event.getClassName() + ") -> Ambient TV.");
        if (inWakeWindow) {
            logWakeDiag(
                "wake_relaunch",
                "stage=window_event pkg=" + pkg
                    + " elapsedMs=" + Math.max(0L, now - wakeStartedAtUptimeMs),
                false
            );
        }
        launchAmbientLauncher(inWakeWindow);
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
