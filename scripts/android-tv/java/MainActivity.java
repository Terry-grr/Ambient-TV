package com.ambient.tvlauncher;

import android.app.ActionBar;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.MotionEvent;
import android.view.PointerIcon;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.view.WindowCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static final String LOG_TAG = "AmbientTV";
    private static final String WEBVIEW_CONSOLE_TAG = "AmbientTVWebView";
    private static final String PREFS_NAME = "ambient_tv_prefs";
    private static final String KEY_PREVENT_STOCK_AMBIENT = "prevent_stock_ambient_mode";
    private static final String KEY_PENDING_ENTER_AMBIENT_UNTIL_MS = "pending_enter_ambient_until_ms";
    private static final long PENDING_ENTER_AMBIENT_TTL_MS = 30000L;
    private static final long DREAM_DISMISS_AFTER_JS_DELAY_MS = 180L;
    private static volatile long suppressBackUntilUptimeMs = 0L;
    public static final String EXTRA_ENTER_AMBIENT_MODE = "ambient_enter_ambient_mode";

    public static void suppressBackForDreamExit(long durationMs) {
        suppressBackUntilUptimeMs = SystemClock.uptimeMillis() + Math.max(0L, durationMs);
    }
    private static final int LAUNCHER_BG_COLOR = 0xFF050608;
    private static final long OK_LONG_PRESS_MS = 420L;
    private static final long DPAD_INITIAL_REPEAT_MS = 260L;
    private static final long DPAD_REPEAT_INTERVAL_MS = 135L;
    private static final long DPAD_BOUNCE_SUPPRESS_MS = 55L;
    private static final long DPAD_HAT_AFTER_KEY_COOLDOWN_MS = 90L;
    private static final float JOYSTICK_PRESS_THRESHOLD = 0.55f;
    private static final float JOYSTICK_RELEASE_THRESHOLD = 0.35f;
    private static final float JOYSTICK_AXIS_SWITCH_HYSTERESIS = 0.15f;
    private static final long NATIVE_BOOT_WATCHDOG_MS = 5500L;
    private static final long WARM_RESUME_SPLASH_FAILSAFE_MS = 1500L;
    private static final long FREEZE_WATCHDOG_MS = 15000L;
    private static final long ACTIVE_UI_PROBE_INTERVAL_MS = 4500L;

    private final int activityToken = System.identityHashCode(this);
    private final Handler okHandler = new Handler(Looper.getMainLooper());
    private final Handler motionHandler = new Handler(Looper.getMainLooper());
    private final Handler bootHandler = new Handler(Looper.getMainLooper());
    private final Handler freezeHandler = new Handler(Looper.getMainLooper());
    private boolean okLongPressTriggered = false;
    private boolean interceptingBridgeContentView = false;
    private volatile boolean reactReady = false;
    private volatile boolean reactMounted = false;
    private volatile boolean pageReady = false;
    private volatile boolean hasPausedOnce = false;
    private volatile boolean jsFallbackActive = false;
    private volatile boolean jsTextInputPassthrough = false;
    private volatile boolean activityStopped = false;
    private volatile boolean activityPaused = false;
    private volatile boolean windowHasFocus = false;
    private volatile boolean jsInteractiveActive = false;
    private volatile boolean jsGameModalActive = false;
    private volatile boolean pendingEnterAmbientMode = false;
    private volatile boolean freezeProbeInFlight = false;
    private volatile long freezeProbeArmedAtMs = 0L;
    private volatile long freezeProbeSeq = 0L;
    private volatile String lastFreezeProbeTrigger = "none";
    private volatile boolean rendererEvictedInBackground = false;
    private volatile boolean webViewPaused = false;
    private boolean screenOffReceiverRegistered = false;
    private final BroadcastReceiver smartCleanupScreenOffReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) {
                return;
            }
            String action = intent.getAction();
            if (Intent.ACTION_SCREEN_ON.equals(action)) {
                dispatchLifecycleEventToJs("tv-device-wake");
                return;
            }
            if (!Intent.ACTION_SCREEN_OFF.equals(action)) {
                return;
            }
            SmartCleanupManager.setLauncherForeground(false);
            SmartCleanupManager.runCleanup(
                context != null ? context.getApplicationContext() : getApplicationContext(),
                "screen-off",
                null
            );
        }
    };
    private ValueCallback<Uri[]> pendingFilePathCallback = null;
    private final ActivityResultLauncher<Intent> fileChooserLauncher =
        registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            activityResult -> {
                ValueCallback<Uri[]> callback = pendingFilePathCallback;
                pendingFilePathCallback = null;
                if (callback == null) return;
                Uri[] uris = null;
                try {
                    Intent data = activityResult != null ? activityResult.getData() : null;
                    if (activityResult != null && activityResult.getResultCode() == Activity.RESULT_OK && data != null) {
                        if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                            int count = data.getClipData().getItemCount();
                            uris = new Uri[count];
                            for (int i = 0; i < count; i++) {
                                uris[i] = data.getClipData().getItemAt(i).getUri();
                            }
                        } else if (data.getData() != null) {
                            uris = new Uri[] { data.getData() };
                        }
                    }
                } catch (Throwable ex) {
                    Log.w(LOG_TAG, "Error parsing selected file URI(s)", ex);
                }
                callback.onReceiveValue(uris);
            }
        );
    private volatile boolean cacheClearedWhileStopped = false;
    private volatile boolean recreatePostedAfterEviction = false;
    private boolean bridgeInitFailed = false;
    private volatile String lastWebViewError = null;
    private volatile long nativeDpadSeq = 0L;
    private volatile long jsAckedDpadSeq = 0L;
    private long lastDpadHoldDispatchMs = 0L;
    private long lastDpadKeyDownMs = 0L;
    private long lastDpadKeyUpMs = 0L;
    private String lastDpadKeyDownDir = null;
    private String nativeDpadKeyHeldDir = null;
    private String activeMotionDir = null;
    private final Runnable motionDpadRepeatRunnable = new Runnable() {
        @Override
        public void run() {
            if (activeMotionDir == null
                || !reactReady
                || jsFallbackActive
                || jsTextInputPassthrough
                || activityPaused
                || activityStopped
                || !windowHasFocus) {
                clearActiveMotionDpad(true);
                return;
            }
            dispatchGamepadDpadEvent(activeMotionDir, true);
            motionHandler.postDelayed(this, DPAD_REPEAT_INTERVAL_MS);
        }
    };
    private long lastMemoryTrimLogAtMs = 0L;
    private int lastMemoryTrimLevelLogged = -1;
    private long lastPostReadySubresourceErrorLogMs = 0L;

    private FrameLayout rootHost = null;
    private FrameLayout webViewHost = null;
    private View splashOverlay = null;
    private View nativeFallbackView = null;
    private TextView fallbackTitleView = null;
    private TextView fallbackSubtitleView = null;
    private Button primaryFallbackBtn = null;
    private final Runnable deferredEvictionRecreateRunnable = () -> {
        recreatePostedAfterEviction = false;
        if (isFinishing() || isDestroyed() || activityStopped) {
            return;
        }
        rendererEvictedInBackground = false;
        reactReady = false;
        reactMounted = false;
        pageReady = false;
        try {
            recreate();
        } catch (Throwable ex) {
            Log.e(LOG_TAG, "Recreate on resume failed", ex);
            lastWebViewError = "WebView renderer closed.";
            dismissNativeSplash(true);
            showNativeHomeFallback(
                "WebView failed to load",
                "The WebView renderer closed unexpectedly. Safe Home kept your launcher running."
            );
        }
    };

    private volatile String lastSplashFailsafeReason = "unknown";
    private final Runnable splashFailsafeRunnable = () -> {
        if (isFinishing() || isDestroyed() || activityStopped) {
            return;
        }
        if (splashOverlay == null || nativeFallbackView != null) {
            return;
        }
        if ((reactMounted || reactReady) && !rendererEvictedInBackground && !recreatePostedAfterEviction) {
            Log.i(LOG_TAG, "Splash failsafe dismissing cover for mounted WebView (" + lastSplashFailsafeReason + ").");
            revealWebViewAndDismissSplash(false, true);
            return;
        }
        Log.e(LOG_TAG, "Splash failsafe triggered Safe Home (" + lastSplashFailsafeReason + ").");
        AmbientDiagnosticsLog.logNative(
            this,
            "error",
            "native",
            "splash_failsafe",
            "reason=" + lastSplashFailsafeReason
                + " reactMounted=" + reactMounted
                + " pageReady=" + pageReady
                + " evicted=" + rendererEvictedInBackground
                + " availMemMb=" + AmbientDiagnosticsLog.getAvailMemMb(this),
            true
        );
        dismissNativeSplash(true);
        AmbientDreamService.dismissActiveDream(true);
        showNativeHomeFallback(
            "Launcher took too long to resume",
            "Safe Home kept your TV responsive. Select Reload to restart the launcher."
        );
    };

    private final Runnable activeUiHeartbeatRunnable = () -> {
        if (jsInteractiveActive && canMonitorForegroundFreeze() && !freezeProbeInFlight) {
            triggerForegroundFreezeProbe("active_ui");
        }
    };

    private final Runnable freezeWatchdogTimeoutRunnable = () -> {
        if (!freezeProbeInFlight) {
            return;
        }
        if (!canMonitorForegroundFreeze()) {
            disarmForegroundFreezeWatchdog("left_foreground");
            return;
        }
        final long unresponsiveMs = Math.max(
            FREEZE_WATCHDOG_MS,
            SystemClock.uptimeMillis() - freezeProbeArmedAtMs
        );
        final String trigger = lastFreezeProbeTrigger;
        final boolean interactiveSnapshot = jsInteractiveActive;
        disarmForegroundFreezeWatchdog("freeze_detected");

        final long availMemMb = AmbientDiagnosticsLog.getAvailMemMb(MainActivity.this);
        final boolean lowMem = AmbientDiagnosticsLog.isLowMemory(MainActivity.this);
        final boolean fallbackToSafeHome =
            AmbientDiagnosticsLog.recordWatchdogRestartAndShouldFallbackToSafeHome(
                MainActivity.this,
                System.currentTimeMillis()
            );

        if (fallbackToSafeHome) {
            String detail = "unresponsiveMs=" + unresponsiveMs
                + " trigger=" + trigger
                + " interactive=" + interactiveSnapshot
                + " availMemMb=" + availMemMb
                + " lowMem=" + lowMem
                + " action=safe_home";
            Log.e(LOG_TAG, "Foreground freeze repeat threshold exceeded -> Safe Home: " + detail);
            AmbientDiagnosticsLog.logNative(
                MainActivity.this,
                "error",
                "native",
                "freeze_restart_limit",
                detail,
                true
            );
            lastWebViewError = "Repeated UI freezes detected within 2 minutes.";
            showNativeHomeFallback(
                "Launcher paused auto-restart",
                "The UI became unresponsive multiple times within 2 minutes. Safe Home kept your launcher running without looping."
            );
            return;
        }

        String detail = "unresponsiveMs=" + unresponsiveMs
            + " trigger=" + trigger
            + " interactive=" + interactiveSnapshot
            + " availMemMb=" + availMemMb
            + " lowMem=" + lowMem
            + " action=recreate";
        Log.e(LOG_TAG, "15s foreground freeze watchdog triggered UI restart: " + detail);
        AmbientDiagnosticsLog.logNative(
            MainActivity.this,
            "error",
            "native",
            "freeze_watchdog_restart",
            detail,
            true
        );
        AmbientDiagnosticsLog.setClearTransientOverlaysFlag(MainActivity.this, true);
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().clearCache(false);
            }
        } catch (Throwable ignored) {
            // Best-effort cache cleanup before recreate
        }
        try {
            recreate();
        } catch (Throwable ex) {
            Log.e(LOG_TAG, "Freeze watchdog recreate failed", ex);
            showNativeHomeFallback(
                "Launcher failed to recover",
                "Unable to automatically restart the launcher after a UI freeze."
            );
        }
    };

    private final Runnable bootWatchdogRunnable = () -> {
        if (reactReady || reactMounted || jsFallbackActive || isFinishing() || isDestroyed()) {
            if ((reactMounted || reactReady) && splashOverlay != null && !rendererEvictedInBackground && !recreatePostedAfterEviction) {
                revealWebViewAndDismissSplash(false, true);
            }
            return;
        }
        if (!bridgeInitFailed && getBridge() != null && getBridge().getWebView() != null) {
            // Always resume Chromium timers BEFORE probing JS readiness so evaluation never stalls behind pauseTimers().
            resumeWebViewIfPaused();
            final WebView wv = getBridge().getWebView();
            try {
                wv.evaluateJavascript(
                    "(function(){ return String(Boolean(window.__AMBIENT_TV_MOUNTED__)) + '|' + String(Boolean(window.__AMBIENT_TV_FALLBACK_SHOWN__)); })()",
                    value -> {
                        if (isFinishing() || isDestroyed() || reactReady || reactMounted) {
                            return;
                        }
                        if (value != null && value.contains("true|")) {
                            Log.i(LOG_TAG, "Watchdog confirmed __AMBIENT_TV_MOUNTED__ via evaluateJavascript.");
                            reactMounted = true;
                            pageReady = true;
                            reactReady = true;
                            hideNativeHomeFallback();
                            revealWebViewAndDismissSplash(true);
                            return;
                        }
                        if (value != null && value.contains("|true")) {
                            Log.w(LOG_TAG, "Watchdog detected JS fallback overlay is active.");
                            jsFallbackActive = true;
                            revealWebViewAndDismissSplash(false);
                            return;
                        }
                        showBootTimeoutSafeHome();
                    }
                );
                return;
            } catch (Throwable ex) {
                Log.e(LOG_TAG, "Watchdog JS readiness probe failed", ex);
                lastWebViewError = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            }
        }
        showBootTimeoutSafeHome();
    };

    private final Runnable okLongPressRunnable = () -> {
        okLongPressTriggered = true;
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() ->
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('tv-hardware-ok-longpress'));",
                    null
                )
            );
        }
    };

    private class AmbientWebChromeClient extends BridgeWebChromeClient {
        AmbientWebChromeClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
            if (consoleMessage != null) {
                String msgText = consoleMessage.message() != null ? consoleMessage.message() : "";
                String source = consoleMessage.sourceId() != null ? consoleMessage.sourceId() : "webview";
                int line = consoleMessage.lineNumber();
                String formatted = source + ":" + line + " - " + msgText;
                ConsoleMessage.MessageLevel level = consoleMessage.messageLevel();
                if (level == ConsoleMessage.MessageLevel.ERROR) {
                    if (msgText.contains("Error injecting safe area CSS")) {
                        return super.onConsoleMessage(consoleMessage);
                    } else {
                        Log.e(WEBVIEW_CONSOLE_TAG, formatted);
                        if (!reactReady) {
                            lastWebViewError = msgText.isEmpty() ? formatted : msgText;
                        }
                    }
                } else if (level == ConsoleMessage.MessageLevel.WARNING) {
                    Log.w(WEBVIEW_CONSOLE_TAG, formatted);
                } else if (level == ConsoleMessage.MessageLevel.TIP) {
                    Log.d(WEBVIEW_CONSOLE_TAG, formatted);
                } else {
                    Log.i(WEBVIEW_CONSOLE_TAG, formatted);
                }
            }
            return super.onConsoleMessage(consoleMessage);
        }

        @Override
        public boolean onShowFileChooser(
            WebView webView,
            ValueCallback<Uri[]> filePathCallback,
            FileChooserParams fileChooserParams
        ) {
            if (pendingFilePathCallback != null) {
                try {
                    pendingFilePathCallback.onReceiveValue(null);
                } catch (Throwable ignored) {
                    // Best-effort release of previous callback
                }
                pendingFilePathCallback = null;
            }
            pendingFilePathCallback = filePathCallback;

            boolean allowMultiple =
                fileChooserParams != null &&
                fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;

            Intent contentIntent = new Intent(Intent.ACTION_GET_CONTENT);
            contentIntent.addCategory(Intent.CATEGORY_OPENABLE);
            // Use */* so Android shows the app chooser including file explorers
            // (avoiding the GPS-stripping Photo Picker).
            contentIntent.setType("*/*");
            if (allowMultiple) {
                contentIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            contentIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(contentIntent, "Choose photos with");
            try {
                fileChooserLauncher.launch(chooser);
            } catch (ActivityNotFoundException ex) {
                pendingFilePathCallback = null;
                filePathCallback.onReceiveValue(null);
                dispatchFilePickerError(
                    "No file explorer or photo picker app was found on this TV. Try Phone QR upload instead."
                );
            } catch (Throwable ex) {
                Log.w(LOG_TAG, "Unable to launch file chooser", ex);
                pendingFilePathCallback = null;
                filePathCallback.onReceiveValue(null);
                dispatchFilePickerError(
                    "Could not open the file chooser on this TV. Try Phone QR upload instead."
                );
            }
            return true;
        }
    }

    private void dispatchFilePickerError(String message) {
        String safe = (message != null ? message : "Could not open file chooser.")
            .replace("\\", "\\\\")
            .replace("'", "\\'");
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('tv-file-picker-error', { detail: '" + safe + "' }));",
                    null
                );
            }
        });
    }

    private class AmbientHomeGuard {
        @JavascriptInterface
        public void notifyReactMounted() {
            onWebViewReadySignal("notifyReactMounted");
        }

        @JavascriptInterface
        public void notifyReady() {
            onWebViewReadySignal("notifyReady");
        }

        @JavascriptInterface
        public void notifyJsFallbackActive() {
            Log.w(LOG_TAG, "JS fallback active signal received from WebView.");
            jsFallbackActive = true;
            runOnUiThread(() -> {
                bootHandler.removeCallbacks(bootWatchdogRunnable);
                revealWebViewAndDismissSplash(false);
            });
        }

        @JavascriptInterface
        public void openSystemSettings() {
            runOnUiThread(() -> launchTvSystemSettingsSafe());
        }

        @JavascriptInterface
        public void openHomeChooser() {
            runOnUiThread(() -> launchHomeChooserSafe());
        }

        @JavascriptInterface
        public void reloadLauncher() {
            runOnUiThread(() -> retryLauncherLoad());
        }

        @JavascriptInterface
        public void notifyDpadHandled() {
            jsAckedDpadSeq = nativeDpadSeq;
        }

        @JavascriptInterface
        public void notifyUiAlive(long seq) {
            freezeHandler.post(() -> onFrontendUiAliveSignal(seq));
        }

        @JavascriptInterface
        public void setUiActivityActive(boolean active) {
            freezeHandler.post(() -> {
                jsInteractiveActive = active;
                if (active) {
                    scheduleActiveUiHeartbeatIfNeeded();
                } else {
                    freezeHandler.removeCallbacks(activeUiHeartbeatRunnable);
                }
            });
        }

        @JavascriptInterface
        public void setGameModalActive(boolean active) {
            jsGameModalActive = active;
        }

        @JavascriptInterface
        public boolean consumeClearTransientOverlaysFlag() {
            return AmbientDiagnosticsLog.consumeClearTransientOverlaysFlag(MainActivity.this);
        }

        @JavascriptInterface
        public void setTextInputPassthrough(boolean active) {
            jsTextInputPassthrough = active;
            if (active) {
                motionHandler.post(() -> clearActiveMotionDpad(true));
            }
        }
    }

    private boolean canMonitorForegroundFreeze() {
        return reactReady
            && !jsFallbackActive
            && !bridgeInitFailed
            && !activityStopped
            && !activityPaused
            && windowHasFocus
            && nativeFallbackView == null
            && splashOverlay == null
            && !isFinishing()
            && !isDestroyed();
    }

    private void disarmForegroundFreezeWatchdog(String reason) {
        freezeHandler.removeCallbacks(freezeWatchdogTimeoutRunnable);
        freezeHandler.removeCallbacks(activeUiHeartbeatRunnable);
        freezeProbeInFlight = false;
        freezeProbeArmedAtMs = 0L;
    }

    private void scheduleActiveUiHeartbeatIfNeeded() {
        freezeHandler.removeCallbacks(activeUiHeartbeatRunnable);
        if (jsInteractiveActive && canMonitorForegroundFreeze() && !freezeProbeInFlight) {
            freezeHandler.postDelayed(activeUiHeartbeatRunnable, ACTIVE_UI_PROBE_INTERVAL_MS);
        }
    }

    private void onFrontendUiAliveSignal(long seq) {
        freezeHandler.removeCallbacks(freezeWatchdogTimeoutRunnable);
        freezeProbeInFlight = false;
        freezeProbeArmedAtMs = 0L;
        scheduleActiveUiHeartbeatIfNeeded();
    }

    private void triggerForegroundFreezeProbe(String trigger) {
        if (!canMonitorForegroundFreeze()) {
            disarmForegroundFreezeWatchdog("inactive");
            return;
        }
        if (freezeProbeInFlight) {
            return;
        }
        final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) {
            return;
        }
        freezeProbeInFlight = true;
        freezeProbeArmedAtMs = SystemClock.uptimeMillis();
        lastFreezeProbeTrigger = trigger != null ? trigger : "input";
        final long seq = ++freezeProbeSeq;
        freezeHandler.removeCallbacks(activeUiHeartbeatRunnable);
        freezeHandler.removeCallbacks(freezeWatchdogTimeoutRunnable);
        freezeHandler.postDelayed(freezeWatchdogTimeoutRunnable, FREEZE_WATCHDOG_MS);

        wv.post(() -> {
            try {
                wv.evaluateJavascript(
                    "(function(s){try{requestAnimationFrame(function(){if(window.AmbientHomeGuard&&window.AmbientHomeGuard.notifyUiAlive){window.AmbientHomeGuard.notifyUiAlive(s);}});}catch(e){}})("
                        + seq
                        + ");",
                    null
                );
            } catch (Throwable ex) {
                Log.w(LOG_TAG, "Foreground freeze rAF probe dispatch failed", ex);
            }
        });
    }

    private void onWebViewReadySignal(String source) {
        Log.i(LOG_TAG, "WebView ready signal received (" + source + ")");
        reactMounted = true;
        pageReady = true;
        reactReady = true;
        jsFallbackActive = false;
        jsTextInputPassthrough = false;
        jsInteractiveActive = false;
        runOnUiThread(() -> {
            bootHandler.removeCallbacks(bootWatchdogRunnable);
            cancelSplashFailsafe();
            disarmForegroundFreezeWatchdog("webview_ready");
            hideNativeHomeFallback();
            revealWebViewAndDismissSplash(true);
            flushPendingEnterAmbientModeToJs();
        });
    }

    private void markPendingEnterAmbient() {
        pendingEnterAmbientMode = true;
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            prefs.edit()
                .putLong(KEY_PENDING_ENTER_AMBIENT_UNTIL_MS, System.currentTimeMillis() + PENDING_ENTER_AMBIENT_TTL_MS)
                .apply();
        } catch (Throwable ignored) {
            // In-memory flag remains set
        }
    }

    private boolean hasPendingEnterAmbient() {
        if (pendingEnterAmbientMode) {
            return true;
        }
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            long untilMs = prefs.getLong(KEY_PENDING_ENTER_AMBIENT_UNTIL_MS, 0L);
            if (untilMs > System.currentTimeMillis()) {
                pendingEnterAmbientMode = true;
                return true;
            }
            if (untilMs > 0L) {
                prefs.edit().remove(KEY_PENDING_ENTER_AMBIENT_UNTIL_MS).apply();
            }
        } catch (Throwable ignored) {
            // Ignore prefs error
        }
        return false;
    }

    private void clearPendingEnterAmbient() {
        pendingEnterAmbientMode = false;
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            prefs.edit().remove(KEY_PENDING_ENTER_AMBIENT_UNTIL_MS).apply();
        } catch (Throwable ignored) {
            // Ignore prefs error
        }
    }

    private void scheduleDismissDreamAfterPaint() {
        if (!AmbientDreamService.isRunning()) {
            return;
        }
        bootHandler.postDelayed(() -> AmbientDreamService.dismissActiveDream(true), DREAM_DISMISS_AFTER_JS_DELAY_MS);
    }

    private void requestWakeFromDreamIfNeeded() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(true);
                setTurnScreenOn(true);
            } else if (getWindow() != null) {
                @SuppressWarnings("deprecation")
                int flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
                getWindow().addFlags(flags);
            }
            if (getWindow() != null) {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            if (!AmbientDreamService.isRunning()) {
                HomeButtonAccessibilityService.wakeScreenForDreamExit(this);
            }
        } catch (Throwable ignored) {
            // Best-effort dream dismissal across Android TV builds
        }
    }

    private void consumeEnterAmbientExtra(Intent intent) {
        if (intent != null && intent.getBooleanExtra(EXTRA_ENTER_AMBIENT_MODE, false)) {
            intent.removeExtra(EXTRA_ENTER_AMBIENT_MODE);
            markPendingEnterAmbient();
            AmbientDiagnosticsLog.logNative(
                this,
                "info",
                "native",
                "dream_intent_received",
                "evicted=" + rendererEvictedInBackground + " reactReady=" + reactReady + " dreamRunning=" + AmbientDreamService.isRunning(),
                true
            );
            requestWakeFromDreamIfNeeded();
        }
    }

    private void flushPendingEnterAmbientModeToJs() {
        if (!hasPendingEnterAmbient() || !reactReady || rendererEvictedInBackground || nativeFallbackView != null) {
            return;
        }
        final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) {
            return;
        }
        if (webViewHost != null) {
            webViewHost.setAlpha(1f);
        }
        if (isNativeUiMounted() && splashOverlay != null) {
            revealWebViewAndDismissSplash(false, true);
        }
        clearPendingEnterAmbient();
        final boolean dreamRunning = AmbientDreamService.isRunning();
        final float webAlpha = webViewHost != null ? webViewHost.getAlpha() : -1f;
        AmbientDiagnosticsLog.logNative(
            this,
            "info",
            "native",
            "dream_handoff_js",
            "dreamRunning=" + dreamRunning
                + " hasFocus=" + windowHasFocus
                + " splash=" + (splashOverlay != null)
                + " webAlpha=" + webAlpha,
            true
        );
        wv.post(() -> {
            try {
                wv.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('tv-app-foreground'));window.dispatchEvent(new CustomEvent('tv-enter-ambient'));",
                    null
                );
            } catch (Throwable ignored) {
                // Best-effort Ambient Mode handoff
            }
        });
        if (dreamRunning) {
            scheduleDismissDreamAfterPaint();
        } else if (!windowHasFocus) {
            HomeButtonAccessibilityService.requestExitStockDream(this);
        }
    }

    private void showBootTimeoutSafeHome() {
        String appUrl = getBridge() != null ? getBridge().getAppUrl() : "https://localhost";
        String detail = "WebView did not fire a ready event within 5.5 seconds.\nSource: " + appUrl;
        if (lastWebViewError != null && !lastWebViewError.trim().isEmpty()) {
            detail += "\nDetails: " + lastWebViewError.trim();
        }
        Log.e(LOG_TAG, "5.5s boot watchdog triggered Safe Home: " + detail.replace("\n", " | "));
        AmbientDiagnosticsLog.logNative(
            this,
            "error",
            "native",
            "boot_watchdog",
            "availMemMb=" + AmbientDiagnosticsLog.getAvailMemMb(this)
                + " error=" + AmbientDiagnosticsLog.sanitizeText(lastWebViewError, 140),
            true
        );
        dismissNativeSplash(true);
        AmbientDreamService.dismissActiveDream(true);
        showNativeHomeFallback("WebView failed to load", detail);
    }

    private boolean isOkKeyCode(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_DPAD_CENTER
            || keyCode == KeyEvent.KEYCODE_ENTER
            || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER;
    }

    private boolean isHomeKeyCode(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_HOME;
    }

    private boolean isSettingsKeyCode(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_MENU
            || keyCode == KeyEvent.KEYCODE_TV_CONTENTS_MENU
            || keyCode == KeyEvent.KEYCODE_TV_MEDIA_CONTEXT_MENU
            || keyCode == KeyEvent.KEYCODE_BOOKMARK;
    }

    private String mapDpadDirection(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP:
                return "up";
            case KeyEvent.KEYCODE_DPAD_DOWN:
                return "down";
            case KeyEvent.KEYCODE_DPAD_LEFT:
                return "left";
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                return "right";
            default:
                return null;
        }
    }

    private boolean isGamepadMotionEvent(MotionEvent event) {
        int source = event.getSource();
        return (source & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK
            || (source & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
            || (source & InputDevice.SOURCE_DPAD) == InputDevice.SOURCE_DPAD;
    }

    private String resolveMotionDirection(MotionEvent event) {
        // 1. Check D-pad hat switch (used by DualShock 4 on many Android TV kernels)
        //    only when no hardware KEYCODE_DPAD_* key is actively held or just released.
        long nowUptime = SystemClock.uptimeMillis();
        if (nativeDpadKeyHeldDir == null && nowUptime - lastDpadKeyUpMs >= DPAD_HAT_AFTER_KEY_COOLDOWN_MS) {
            float hx = event.getAxisValue(MotionEvent.AXIS_HAT_X);
            float hy = event.getAxisValue(MotionEvent.AXIS_HAT_Y);
            float absHx = Math.abs(hx);
            float absHy = Math.abs(hy);
            if (absHx >= JOYSTICK_PRESS_THRESHOLD || absHy >= JOYSTICK_PRESS_THRESHOLD) {
                if (absHx >= absHy) {
                    return hx < 0f ? "left" : "right";
                }
                return hy < 0f ? "up" : "down";
            }
        }

        // 2. Check left analog stick (AXIS_X / AXIS_Y) with deadzone + hysteresis.
        String leftDir = resolveStickAxisDirection(
            event.getAxisValue(MotionEvent.AXIS_X),
            event.getAxisValue(MotionEvent.AXIS_Y)
        );
        if (leftDir != null) {
            return leftDir;
        }

        // 3. Check right analog stick (AXIS_Z / AXIS_RZ on Android DualShock 4).
        return resolveStickAxisDirection(
            event.getAxisValue(MotionEvent.AXIS_Z),
            event.getAxisValue(MotionEvent.AXIS_RZ)
        );
    }

    private String resolveStickAxisDirection(float ax, float ay) {
        float absX = Math.abs(ax);
        float absY = Math.abs(ay);

        if ("left".equals(activeMotionDir) && ax <= -JOYSTICK_RELEASE_THRESHOLD) {
            if (absY >= JOYSTICK_PRESS_THRESHOLD && absY > absX + JOYSTICK_AXIS_SWITCH_HYSTERESIS) {
                return ay < 0f ? "up" : "down";
            }
            return "left";
        }
        if ("right".equals(activeMotionDir) && ax >= JOYSTICK_RELEASE_THRESHOLD) {
            if (absY >= JOYSTICK_PRESS_THRESHOLD && absY > absX + JOYSTICK_AXIS_SWITCH_HYSTERESIS) {
                return ay < 0f ? "up" : "down";
            }
            return "right";
        }
        if ("up".equals(activeMotionDir) && ay <= -JOYSTICK_RELEASE_THRESHOLD) {
            if (absX >= JOYSTICK_PRESS_THRESHOLD && absX > absY + JOYSTICK_AXIS_SWITCH_HYSTERESIS) {
                return ax < 0f ? "left" : "right";
            }
            return "up";
        }
        if ("down".equals(activeMotionDir) && ay >= JOYSTICK_RELEASE_THRESHOLD) {
            if (absX >= JOYSTICK_PRESS_THRESHOLD && absX > absY + JOYSTICK_AXIS_SWITCH_HYSTERESIS) {
                return ax < 0f ? "left" : "right";
            }
            return "down";
        }

        if (absX < JOYSTICK_PRESS_THRESHOLD && absY < JOYSTICK_PRESS_THRESHOLD) {
            return null;
        }
        if (absX >= absY) {
            return ax < 0f ? "left" : "right";
        }
        return ay < 0f ? "up" : "down";
    }

    private void dispatchGamepadDpadEvent(String dir, boolean isRepeat) {
        final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) return;
        final long seq = ++nativeDpadSeq;
        final String js = "window.dispatchEvent(new CustomEvent('tv-hardware-dpad',{detail:{dir:'"
            + dir
            + "',repeat:"
            + (isRepeat ? "true" : "false")
            + ",seq:"
            + seq
            + "}}));";
        wv.evaluateJavascript(js, null);
    }

    private void dispatchGamepadDpadUpEvent(String dir) {
        final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv == null) return;
        final String upJs = "window.dispatchEvent(new CustomEvent('tv-hardware-dpad-up',{detail:{dir:'"
            + dir
            + "'}}));";
        wv.evaluateJavascript(upJs, null);
    }

    private void clearActiveMotionDpad(boolean emitUp) {
        motionHandler.removeCallbacks(motionDpadRepeatRunnable);
        if (activeMotionDir != null) {
            String prev = activeMotionDir;
            activeMotionDir = null;
            if (emitUp && reactReady && !jsFallbackActive) {
                dispatchGamepadDpadUpEvent(prev);
            }
        }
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

    private void applySolidWindowBackground() {
        try {
            if (getWindow() != null) {
                getWindow().setBackgroundDrawable(new ColorDrawable(LAUNCHER_BG_COLOR));
                View decor = getWindow().getDecorView();
                if (decor != null) {
                    decor.setBackgroundColor(LAUNCHER_BG_COLOR);
                }
            }
            View content = findViewById(android.R.id.content);
            if (content != null) {
                content.setBackgroundColor(LAUNCHER_BG_COLOR);
            }
        } catch (Throwable ignored) {
            // Best-effort background enforcement
        }
    }

    private void hideActionBars() {
        try {
            if (getSupportActionBar() != null) {
                getSupportActionBar().hide();
            }
        } catch (Throwable ignored) {
            // Support ActionBar already absent
        }
        try {
            ActionBar platformBar = getActionBar();
            if (platformBar != null) {
                platformBar.hide();
            }
        } catch (Throwable ignored) {
            // Platform ActionBar already absent
        }
    }

    private void applyImmersiveFullscreenMode() {
        hideActionBars();
        try {
            Window window = getWindow();
            if (window == null) return;

            window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            window.addFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
            WindowCompat.setDecorFitsSystemWindows(window, false);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = window.getAttributes();
                lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                window.setAttributes(lp);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                WindowInsetsController controller = window.getInsetsController();
                if (controller != null) {
                    controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                }
            } else {
                View decorView = window.getDecorView();
                if (decorView != null) {
                    @SuppressWarnings("deprecation")
                    int flags = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN;
                    decorView.setSystemUiVisibility(flags);
                }
            }
        } catch (Throwable ignored) {
            // Best-effort fullscreen flags across Android TV builds
        }
    }

    private void scheduleBootWatchdog() {
        bootHandler.removeCallbacks(bootWatchdogRunnable);
        if (!reactReady && !reactMounted && !jsFallbackActive) {
            bootHandler.postDelayed(bootWatchdogRunnable, NATIVE_BOOT_WATCHDOG_MS);
            scheduleSplashFailsafe(NATIVE_BOOT_WATCHDOG_MS + 350L, "cold_boot");
        }
    }

    private void scheduleSplashFailsafe(long timeoutMs, String reason) {
        bootHandler.removeCallbacks(splashFailsafeRunnable);
        if (splashOverlay == null || nativeFallbackView != null || isFinishing() || isDestroyed()) {
            return;
        }
        lastSplashFailsafeReason = reason;
        bootHandler.postDelayed(splashFailsafeRunnable, timeoutMs);
    }

    private void cancelSplashFailsafe() {
        bootHandler.removeCallbacks(splashFailsafeRunnable);
    }

    private boolean isNativeUiMounted() {
        return reactMounted || reactReady;
    }

    private void ensureWebViewFocus() {
        if (nativeFallbackView != null || splashOverlay != null) {
            return;
        }
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final WebView wv = getBridge().getWebView();
        wv.setFocusable(true);
        wv.setFocusableInTouchMode(true);
        hideNativeMousePointer(wv);
        if (rootHost != null) {
            hideNativeMousePointer(rootHost);
        }
        if (!wv.hasFocus()) {
            wv.requestFocus();
        }
    }

    private void hideNativeMousePointer(View view) {
        if (view == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            return;
        }
        try {
            view.setPointerIcon(PointerIcon.getSystemIcon(this, PointerIcon.TYPE_NULL));
        } catch (Throwable ignored) {
            // Best-effort cursor hiding on Android TV
        }
    }

    private boolean isIgnoredTrackpadOrMouseEvent(MotionEvent event) {
        if (event == null) return false;
        int source = event.getSource();
        if ((source & InputDevice.SOURCE_TOUCHSCREEN) == InputDevice.SOURCE_TOUCHSCREEN) {
            return false;
        }
        if ((source & InputDevice.SOURCE_TOUCHPAD) == InputDevice.SOURCE_TOUCHPAD
            || (source & InputDevice.SOURCE_MOUSE) == InputDevice.SOURCE_MOUSE
            || (source & InputDevice.SOURCE_MOUSE_RELATIVE) == InputDevice.SOURCE_MOUSE_RELATIVE) {
            return true;
        }
        if (event.getPointerCount() > 0 && event.getToolType(0) == MotionEvent.TOOL_TYPE_MOUSE) {
            return true;
        }
        return false;
    }

    private void revealWebViewAndDismissSplash(boolean notifyVisibleEvent) {
        revealWebViewAndDismissSplash(notifyVisibleEvent, false);
    }

    private void revealWebViewAndDismissSplash(boolean notifyVisibleEvent, boolean immediate) {
        if (webViewHost != null) {
            webViewHost.setAlpha(1f);
        }
        dismissNativeSplash(immediate);
        ensureWebViewFocus();
        if (!activityPaused && windowHasFocus) {
            HomeButtonAccessibilityService.notifyMainActivityWindowFocus(activityToken, true);
        }
        if (getBridge() != null && getBridge().getWebView() != null) {
            final WebView wv = getBridge().getWebView();
            wv.post(() -> {
                ensureWebViewFocus();
                if (notifyVisibleEvent) {
                    wv.evaluateJavascript(
                        "document.documentElement.classList.remove('tv-launching');window.dispatchEvent(new CustomEvent('tv-webview-visible'));",
                        null
                    );
                }
            });
        }
    }

    private void dispatchLifecycleEventToJs(String eventName) {
        if (!reactReady || rendererEvictedInBackground || eventName == null) {
            return;
        }
        try {
            final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
            if (wv == null) return;
            wv.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('" + eventName + "'));",
                null
            );
        } catch (Throwable ignored) {
            // Best-effort lifecycle notification to JS
        }
    }

    private void pauseWebViewIfActive() {
        if (webViewPaused || rendererEvictedInBackground) {
            return;
        }
        try {
            final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
            if (wv == null) return;
            webViewPaused = true;
            wv.onPause();
            wv.pauseTimers();
        } catch (Throwable ignored) {
            webViewPaused = false;
        }
    }

    private void resumeWebViewIfPaused() {
        if (rendererEvictedInBackground) {
            return;
        }
        try {
            final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
            if (wv == null) return;
            webViewPaused = false;
            wv.onResume();
            wv.resumeTimers();
        } catch (Throwable ignored) {
            // Best-effort WebView resume
        }
    }

    private void showInstantNativeReturningCover() {
        if (nativeFallbackView != null || rootHost == null || isFinishing() || isDestroyed()) {
            return;
        }
        applySolidWindowBackground();
        if (splashOverlay != null) {
            splashOverlay.animate().cancel();
            splashOverlay.setAlpha(1f);
            splashOverlay.setVisibility(View.VISIBLE);
            splashOverlay.bringToFront();
            return;
        }
        try {
            View cover = LayoutInflater.from(this).inflate(
                R.layout.native_tv_splash,
                rootHost,
                false
            );
            cover.setAlpha(1f);
            rootHost.addView(cover, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));
            splashOverlay = cover;
            if (webViewHost != null) {
                webViewHost.setAlpha(0f);
            }
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Unable to inflate instant native return cover", ex);
        }
    }

    private void dismissNativeSplash() {
        dismissNativeSplash(false);
    }

    private void dismissNativeSplash(boolean immediate) {
        cancelSplashFailsafe();
        final View overlay = splashOverlay;
        if (overlay == null) return;
        splashOverlay = null;
        if (immediate) {
            try {
                overlay.animate().cancel();
            } catch (Throwable ignored) {
                // Ignore cancel errors
            }
            if (rootHost != null) {
                rootHost.removeView(overlay);
            }
            ensureWebViewFocus();
            return;
        }
        try {
            overlay.setClickable(false);
            overlay.setFocusable(false);
            overlay.animate()
                .alpha(0f)
                .setDuration(180L)
                .withEndAction(() -> {
                    if (rootHost != null) {
                        rootHost.removeView(overlay);
                    }
                    ensureWebViewFocus();
                })
                .start();
        } catch (Throwable ignored) {
            if (rootHost != null) {
                rootHost.removeView(overlay);
            }
            ensureWebViewFocus();
        }
    }

    private StateListDrawable createFallbackButtonBackground() {
        GradientDrawable focused = new GradientDrawable();
        focused.setColor(0xFF232C3F);
        focused.setCornerRadius(dp(14));
        focused.setStroke(dp(2), Color.WHITE);

        GradientDrawable normal = new GradientDrawable();
        normal.setColor(0xFF141923);
        normal.setCornerRadius(dp(14));
        normal.setStroke(dp(1), 0x33FFFFFF);

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[] { android.R.attr.state_focused }, focused);
        states.addState(new int[] { android.R.attr.state_pressed }, focused);
        states.addState(new int[] { android.R.attr.state_selected }, focused);
        states.addState(new int[] {}, normal);
        return states;
    }

    private Button buildFallbackButton(String label, Runnable onClick) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        btn.setFocusable(true);
        btn.setFocusableInTouchMode(true);
        btn.setBackground(createFallbackButtonBackground());
        btn.setPadding(dp(24), dp(14), dp(24), dp(14));
        btn.setOnClickListener(v -> onClick.run());
        return btn;
    }

    private void showNativeHomeFallback(String headline, String reason) {
        if (isFinishing() || isDestroyed()) return;
        disarmForegroundFreezeWatchdog("safe_home");
        applySolidWindowBackground();
        dismissNativeSplash();

        ViewGroup host = rootHost != null ? rootHost : findViewById(android.R.id.content);
        if (host == null) return;

        if (nativeFallbackView != null) {
            if (fallbackTitleView != null && headline != null) {
                fallbackTitleView.setText(headline);
            }
            if (fallbackSubtitleView != null && reason != null) {
                fallbackSubtitleView.setText(reason);
            }
            if (primaryFallbackBtn != null) {
                primaryFallbackBtn.requestFocus();
            }
            return;
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(LAUNCHER_BG_COLOR);
        root.setPadding(dp(48), dp(40), dp(48), dp(40));
        root.setLayoutParams(new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(0xFF0E121B);
        cardBg.setCornerRadius(dp(24));
        cardBg.setStroke(dp(1), 0x26FFFFFF);
        card.setBackground(cardBg);
        card.setPadding(dp(36), dp(32), dp(36), dp(32));
        LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(
            dp(580),
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        root.addView(card, cardParams);

        TextView badge = new TextView(this);
        badge.setText("Ambient TV Launcher · Safe Home");
        badge.setTextColor(0xFFFCA5A5);
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        badge.setGravity(Gravity.CENTER);
        card.addView(badge);

        TextView title = new TextView(this);
        title.setText(headline != null ? headline : "WebView failed to load");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleParams.topMargin = dp(8);
        card.addView(title, titleParams);

        TextView subtitle = new TextView(this);
        subtitle.setText(reason);
        subtitle.setTextColor(0xCCF8FAFC);
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        subtitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        subParams.topMargin = dp(12);
        subParams.bottomMargin = dp(24);
        card.addView(subtitle, subParams);

        LinearLayout.LayoutParams btnParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        btnParams.topMargin = dp(10);

        Button retryBtn = buildFallbackButton("Retry Home Screen", this::retryLauncherLoad);
        Button settingsBtn = buildFallbackButton("Open Android TV Settings", this::launchTvSystemSettingsSafe);
        Button homeBtn = buildFallbackButton("Switch Default Home App", this::launchHomeChooserSafe);

        card.addView(retryBtn, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        card.addView(settingsBtn, btnParams);
        card.addView(homeBtn, new LinearLayout.LayoutParams(btnParams));

        host.addView(root);
        nativeFallbackView = root;
        fallbackTitleView = title;
        fallbackSubtitleView = subtitle;
        primaryFallbackBtn = retryBtn;
        retryBtn.requestFocus();
    }

    private void hideNativeHomeFallback() {
        if (nativeFallbackView == null) return;
        try {
            ViewGroup parent = (ViewGroup) nativeFallbackView.getParent();
            if (parent != null) {
                parent.removeView(nativeFallbackView);
            }
        } catch (Throwable ignored) {
            // Ignore detachment errors
        }
        nativeFallbackView = null;
        fallbackTitleView = null;
        fallbackSubtitleView = null;
        primaryFallbackBtn = null;
    }

    private void retryLauncherLoad() {
        Log.i(LOG_TAG, "Retrying launcher WebView load...");
        reactReady = false;
        reactMounted = false;
        pageReady = false;
        jsFallbackActive = false;
        jsTextInputPassthrough = false;
        lastDpadHoldDispatchMs = 0L;
        lastWebViewError = null;
        hideNativeHomeFallback();
        if (!bridgeInitFailed && getBridge() != null && getBridge().getWebView() != null) {
            try {
                resumeWebViewIfPaused();
                if (webViewHost != null) {
                    webViewHost.setAlpha(0f);
                }
                scheduleBootWatchdog();
                getBridge().reload();
                return;
            } catch (Throwable ex) {
                Log.e(LOG_TAG, "WebView reload failed", ex);
                lastWebViewError = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            }
        }
        try {
            recreate();
        } catch (Throwable ex) {
            Log.e(LOG_TAG, "Activity recreate failed", ex);
            showNativeHomeFallback("WebView failed to load", "Unable to reload WebView right now. Try Android TV Settings or switch Home apps.");
        }
    }

    private void launchTvSystemSettingsSafe() {
        PackageManager pm = getPackageManager();
        Intent[] candidates = new Intent[] {
            new Intent(Settings.ACTION_SETTINGS).setPackage("com.android.tv.settings"),
            new Intent(Settings.ACTION_SETTINGS),
        };
        for (Intent intent : candidates) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(pm) != null) {
                    startActivity(intent);
                    return;
                }
            } catch (Throwable ignored) {
                // Try fallback
            }
        }
    }

    private void launchHomeChooserSafe() {
        PackageManager pm = getPackageManager();
        java.util.List<Intent> candidates = new java.util.ArrayList<>();
        candidates.add(new Intent(Settings.ACTION_HOME_SETTINGS));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            candidates.add(new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS));
        }
        candidates.add(new Intent(Settings.ACTION_SETTINGS).setPackage("com.android.tv.settings"));
        candidates.add(new Intent(Settings.ACTION_SETTINGS));
        for (Intent intent : candidates) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(pm) != null) {
                    startActivity(intent);
                    return;
                }
            } catch (Throwable ignored) {
                // Try fallback
            }
        }
    }

    private void buildSplashAndWebViewHost() {
        rootHost = new FrameLayout(this);
        rootHost.setBackgroundColor(LAUNCHER_BG_COLOR);
        rootHost.setFocusable(false);
        rootHost.setFocusableInTouchMode(false);
        rootHost.setDescendantFocusability(ViewGroup.FOCUS_AFTER_DESCENDANTS);
        rootHost.setLayoutParams(new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        webViewHost = new FrameLayout(this);
        webViewHost.setBackgroundColor(LAUNCHER_BG_COLOR);
        webViewHost.setAlpha(0f);
        webViewHost.setFocusable(false);
        webViewHost.setFocusableInTouchMode(false);
        webViewHost.setDescendantFocusability(ViewGroup.FOCUS_AFTER_DESCENDANTS);
        rootHost.addView(webViewHost, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        try {
            LayoutInflater.from(this).inflate(
                com.getcapacitor.android.R.layout.capacitor_bridge_layout_main,
                webViewHost,
                true
            );
            WebView wv = webViewHost.findViewById(com.getcapacitor.android.R.id.webview);
            if (wv != null) {
                wv.setBackgroundColor(LAUNCHER_BG_COLOR);
                wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
                }
                wv.setFocusable(true);
                wv.setFocusableInTouchMode(true);
                // Attach JS bridge interface BEFORE Bridge.loadWebView() calls webView.loadUrl()
                wv.addJavascriptInterface(new AmbientHomeGuard(), "AmbientHomeGuard");
                Log.i(LOG_TAG, "Attached AmbientHomeGuard interface before Bridge load.");
            } else {
                bridgeInitFailed = true;
                lastWebViewError = "Capacitor WebView element (R.id.webview) missing after layout inflate.";
                Log.e(LOG_TAG, lastWebViewError);
            }
        } catch (Throwable ex) {
            bridgeInitFailed = true;
            lastWebViewError = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            Log.e(LOG_TAG, "Failed to inflate capacitor_bridge_layout_main", ex);
        }

        splashOverlay = LayoutInflater.from(this).inflate(
            R.layout.native_tv_splash,
            rootHost,
            false
        );
        rootHost.addView(splashOverlay, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        super.setContentView(rootHost);
        applySolidWindowBackground();
    }

    @Override
    public void setContentView(int layoutResID) {
        if (interceptingBridgeContentView && layoutResID == com.getcapacitor.android.R.layout.capacitor_bridge_layout_main) {
            buildSplashAndWebViewHost();
            return;
        }
        super.setContentView(layoutResID);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        setTheme(R.style.AppTheme_NoActionBar);
        try {
            supportRequestWindowFeature(Window.FEATURE_NO_TITLE);
        } catch (Throwable ignored) {
            // Theme already sets windowNoTitle
        }
        applySolidWindowBackground();
        try {
            if (getWindow() != null) {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
            }
        } catch (Throwable ignored) {
            // Pre-super fullscreen flags best-effort
        }
        registerPlugin(TvSystemSettingsPlugin.class);
        registerPlugin(TvAppsPlugin.class);

        interceptingBridgeContentView = true;
        try {
            super.onCreate(savedInstanceState);
        } catch (Throwable ex) {
            bridgeInitFailed = true;
            lastWebViewError = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            Log.e(LOG_TAG, "BridgeActivity.onCreate failed", ex);
        } finally {
            interceptingBridgeContentView = false;
        }

        if (rootHost == null) {
            buildSplashAndWebViewHost();
        }
        consumeEnterAmbientExtra(getIntent());
        if (hasPendingEnterAmbient()) {
            requestWakeFromDreamIfNeeded();
        }
        applyImmersiveFullscreenMode();
        applyKeepScreenOnPreference();
        registerSmartCleanupScreenOffReceiver();
        SmartCleanupManager.rescheduleIfEnabled(getApplicationContext());

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (SystemClock.uptimeMillis() < suppressBackUntilUptimeMs) {
                    return;
                }
                if (nativeFallbackView != null || splashOverlay != null) {
                    return;
                }
                triggerForegroundFreezeProbe("hardware_back");
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().post(() ->
                        getBridge().getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('tv-hardware-back'));",
                            null
                        )
                    );
                }
            }
        });

        if (bridgeInitFailed || getBridge() == null || getBridge().getWebView() == null) {
            String detail = lastWebViewError != null
                ? lastWebViewError
                : "WebView bridge did not initialize cleanly on this TV.";
            Log.e(LOG_TAG, "Entering Safe Home directly from onCreate: " + detail);
            showNativeHomeFallback("WebView failed to load", detail);
            return;
        }

        final WebView wv = getBridge().getWebView();
        SmartCleanupManager.setActiveWebView(wv);
        final boolean isDebuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(isDebuggable);
        wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
        }
        Log.i(LOG_TAG, "Bridge ready in onCreate. appUrl=" + getBridge().getAppUrl());
        AmbientDiagnosticsLog.logNative(
            this,
            "info",
            "native",
            "native_boot",
            "sdk=" + Build.VERSION.SDK_INT
                + " availMemMb=" + AmbientDiagnosticsLog.getAvailMemMb(this)
                + " lowMem=" + AmbientDiagnosticsLog.isLowMemory(this)
                + " pendingAmbient=" + hasPendingEnterAmbient(),
            false
        );

        // Subclass BridgeWebChromeClient while still in CREATED state to forward console logs to Logcat
        wv.setWebChromeClient(new AmbientWebChromeClient(getBridge()));

        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageStarted(WebView view) {
                Log.i(LOG_TAG, "WebView onPageStarted: " + view.getUrl());
                jsTextInputPassthrough = false;
                jsInteractiveActive = false;
                lastDpadHoldDispatchMs = 0L;
                disarmForegroundFreezeWatchdog("page_started");
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                Log.i(LOG_TAG, "WebView onPageCommitVisible: " + url);
                pageReady = true;
                if (isNativeUiMounted() && !rendererEvictedInBackground && !recreatePostedAfterEviction && splashOverlay != null) {
                    runOnUiThread(() -> revealWebViewAndDismissSplash(false, true));
                }
            }

            @Override
            public void onPageLoaded(WebView view) {
                Log.i(LOG_TAG, "WebView onPageLoaded: " + view.getUrl());
                pageReady = true;
                if (!isNativeUiMounted() && !jsFallbackActive && view != null) {
                    resumeWebViewIfPaused();
                    view.evaluateJavascript(
                        "Boolean(window.__AMBIENT_TV_MOUNTED__)",
                        value -> {
                            if ("true".equals(value) && !isNativeUiMounted()) {
                                onWebViewReadySignal("onPageLoaded-probe");
                            }
                        }
                    );
                }
            }

            @Override
            public void onReceivedError(WebView view) {
                if (reactReady) {
                    long now = SystemClock.uptimeMillis();
                    if (now - lastPostReadySubresourceErrorLogMs >= 5000L) {
                        lastPostReadySubresourceErrorLogMs = now;
                        Log.w(LOG_TAG, "WebView subresource onReceivedError: " + (view != null ? view.getUrl() : "null"));
                        AmbientDiagnosticsLog.logNative(
                            MainActivity.this,
                            "info",
                            "native",
                            "webview_error",
                            "type=resource_error postReady=true",
                            false
                        );
                    }
                    return;
                }
                Log.e(LOG_TAG, "WebView onReceivedError: " + (view != null ? view.getUrl() : "null"));
                if (lastWebViewError == null) {
                    lastWebViewError = "WebView reported a resource loading error.";
                }
                AmbientDiagnosticsLog.logNative(
                    MainActivity.this,
                    "warn",
                    "native",
                    "webview_error",
                    "type=resource_error",
                    false
                );
            }

            @Override
            public void onReceivedHttpError(WebView view) {
                if (reactReady) {
                    long now = SystemClock.uptimeMillis();
                    if (now - lastPostReadySubresourceErrorLogMs >= 5000L) {
                        lastPostReadySubresourceErrorLogMs = now;
                        Log.w(LOG_TAG, "WebView subresource onReceivedHttpError: " + (view != null ? view.getUrl() : "null"));
                        AmbientDiagnosticsLog.logNative(
                            MainActivity.this,
                            "info",
                            "native",
                            "webview_error",
                            "type=http_error postReady=true",
                            false
                        );
                    }
                    return;
                }
                Log.e(LOG_TAG, "WebView onReceivedHttpError: " + (view != null ? view.getUrl() : "null"));
                if (lastWebViewError == null) {
                    lastWebViewError = "WebView reported an HTTP loading error.";
                }
                AmbientDiagnosticsLog.logNative(
                    MainActivity.this,
                    "warn",
                    "native",
                    "webview_error",
                    "type=http_error",
                    false
                );
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                boolean didCrash = detail != null && detail.didCrash();
                disarmForegroundFreezeWatchdog("render_process_gone");
                long availMemMb = AmbientDiagnosticsLog.getAvailMemMb(MainActivity.this);
                boolean lowMem = AmbientDiagnosticsLog.isLowMemory(MainActivity.this);
                Log.w(LOG_TAG, "WebView render process gone (didCrash=" + didCrash + ", stopped=" + activityStopped + ").");
                if (activityStopped || !didCrash) {
                    rendererEvictedInBackground = true;
                    String action = (!activityStopped && !isFinishing() && !isDestroyed()) ? "recreate" : "bg_evict";
                    AmbientDiagnosticsLog.logNative(
                        MainActivity.this,
                        didCrash ? "error" : "warn",
                        "native",
                        "render_process_gone",
                        "didCrash=" + didCrash
                            + " stopped=" + activityStopped
                            + " action=" + action
                            + " availMemMb=" + availMemMb
                            + " lowMem=" + lowMem,
                        true
                    );
                    if (!activityStopped && !isFinishing() && !isDestroyed()) {
                        runOnUiThread(() -> {
                            rendererEvictedInBackground = false;
                            try {
                                recreate();
                            } catch (Throwable ex) {
                                Log.e(LOG_TAG, "Recreate after renderer eviction failed", ex);
                                lastWebViewError = "WebView renderer closed.";
                                showNativeHomeFallback(
                                    "WebView failed to load",
                                    "The WebView renderer closed unexpectedly. Safe Home kept your launcher running."
                                );
                            }
                        });
                    }
                    return true;
                }
                AmbientDiagnosticsLog.logNative(
                    MainActivity.this,
                    "error",
                    "native",
                    "render_process_gone",
                    "didCrash=true stopped=false action=safe_home availMemMb=" + availMemMb + " lowMem=" + lowMem,
                    true
                );
                lastWebViewError = "WebView renderer process closed unexpectedly.";
                runOnUiThread(() -> showNativeHomeFallback(
                    "WebView failed to load",
                    "The WebView renderer closed unexpectedly. Safe Home kept your launcher running."
                ));
                return true;
            }
        });

        scheduleBootWatchdog();
    }

    private void applyKeepScreenOnPreference() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            boolean keepOn = prefs.getBoolean(KEY_PREVENT_STOCK_AMBIENT, true);
            boolean interactive = true;
            try {
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                if (pm != null) {
                    interactive = pm.isInteractive();
                }
            } catch (Throwable ignored) {
                // Default to interactive if PowerManager query fails
            }
            Window window = getWindow();
            if (window != null) {
                if (keepOn && interactive) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            }
        } catch (Throwable ignored) {
            // Keep screen on preference fallback
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        activityStopped = false;
        cacheClearedWhileStopped = false;
        if (!rendererEvictedInBackground) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try {
                    final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                    if (wv != null) {
                        wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
                    }
                } catch (Throwable ignored) {
                    // Best-effort priority restore
                }
            }
            resumeWebViewIfPaused();
            if (isNativeUiMounted() && !recreatePostedAfterEviction && splashOverlay != null) {
                revealWebViewAndDismissSplash(false, true);
            } else if (!isNativeUiMounted() && splashOverlay != null) {
                scheduleSplashFailsafe(
                    hasPausedOnce ? WARM_RESUME_SPLASH_FAILSAFE_MS : NATIVE_BOOT_WATCHDOG_MS,
                    hasPausedOnce ? "onStart_warm" : "onStart_cold"
                );
                if (!hasPausedOnce) {
                    scheduleBootWatchdog();
                }
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        activityStopped = false;
        activityPaused = false;
        cacheClearedWhileStopped = false;
        SmartCleanupManager.setLauncherForeground(true);
        HomeButtonAccessibilityService.notifyMainActivityForeground(activityToken, true);
        if (rendererEvictedInBackground) {
            // Keep rendererEvictedInBackground=true until deferredEvictionRecreateRunnable actually runs
            // so an interrupted resume->stop cycle never strands the user behind an opaque splash.
            Log.i(LOG_TAG, "Showing instant native cover while recreating WebView after eviction.");
            showInstantNativeReturningCover();
            scheduleSplashFailsafe(NATIVE_BOOT_WATCHDOG_MS, "eviction_recreate");
            if (!recreatePostedAfterEviction) {
                recreatePostedAfterEviction = true;
                if (rootHost != null) {
                    rootHost.post(deferredEvictionRecreateRunnable);
                } else {
                    deferredEvictionRecreateRunnable.run();
                }
            }
            return;
        }
        // Always resume WebView & JS timers immediately on the main thread before any JS interaction.
        resumeWebViewIfPaused();
        dispatchLifecycleEventToJs("tv-app-foreground");
        if (isNativeUiMounted() && !recreatePostedAfterEviction && splashOverlay != null) {
            revealWebViewAndDismissSplash(false, true);
        } else if (!isNativeUiMounted() && splashOverlay != null) {
            if (hasPausedOnce || pageReady) {
                scheduleSplashFailsafe(WARM_RESUME_SPLASH_FAILSAFE_MS, "onResume_warm");
            } else {
                scheduleBootWatchdog();
            }
        }
        if (windowHasFocus) {
            HomeButtonAccessibilityService.notifyMainActivityWindowFocus(activityToken, true);
        }
        applyImmersiveFullscreenMode();
        ensureWebViewFocus();
        if (rootHost != null) {
            rootHost.post(this::ensureWebViewFocus);
        }
        applyKeepScreenOnPreference();
        flushPendingEnterAmbientModeToJs();
        if (AmbientDreamService.isRunning() && isNativeUiMounted() && !hasPendingEnterAmbient()) {
            scheduleDismissDreamAfterPaint();
        }
        scheduleActiveUiHeartbeatIfNeeded();
    }

    @Override
    public void onPause() {
        activityPaused = true;
        SmartCleanupManager.setLauncherForeground(false);
        HomeButtonAccessibilityService.notifyMainActivityForeground(activityToken, false);
        disarmForegroundFreezeWatchdog("onPause");
        okHandler.removeCallbacks(okLongPressRunnable);
        motionHandler.removeCallbacks(motionDpadRepeatRunnable);
        nativeDpadKeyHeldDir = null;
        clearActiveMotionDpad(false);
        lastDpadHoldDispatchMs = 0L;
        super.onPause();
    }

    @Override
    public void onStop() {
        activityStopped = true;
        activityPaused = true;
        SmartCleanupManager.setLauncherForeground(false);
        hasPausedOnce = true;
        if (rootHost != null) {
            rootHost.removeCallbacks(deferredEvictionRecreateRunnable);
        }
        recreatePostedAfterEviction = false;
        nativeDpadKeyHeldDir = null;
        clearActiveMotionDpad(false);
        okHandler.removeCallbacks(okLongPressRunnable);
        bootHandler.removeCallbacks(bootWatchdogRunnable);
        cancelSplashFailsafe();
        disarmForegroundFreezeWatchdog("onStop");
        dispatchLifecycleEventToJs("tv-app-background");
        pauseWebViewIfActive();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1 && !hasPendingEnterAmbient()) {
            try {
                setTurnScreenOn(false);
                setShowWhenLocked(false);
            } catch (Throwable ignored) {
                // Ignore
            }
        }
        super.onStop();
        try {
            final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
            if (wv != null && !rendererEvictedInBackground) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_WAIVED, true);
                }
            }
        } catch (Throwable ignored) {
            // Best-effort renderer priority update when backgrounded
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            long nowMs = SystemClock.uptimeMillis();
            if (nowMs - lastMemoryTrimLogAtMs >= 5000L || level != lastMemoryTrimLevelLogged) {
                lastMemoryTrimLogAtMs = nowMs;
                lastMemoryTrimLevelLogged = level;
                boolean critical = level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL
                    || level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE;
                String sev = (critical || level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) ? "warn" : "info";
                AmbientDiagnosticsLog.logNative(
                    this,
                    sev,
                    "native",
                    "memory_trim",
                    "level=" + level
                        + " availMemMb=" + AmbientDiagnosticsLog.getAvailMemMb(this)
                        + " lowMem=" + AmbientDiagnosticsLog.isLowMemory(this),
                    critical
                );
            }
        }
        // Avoid synchronous clearCache(false) on background trim to prevent CPU/fault spikes while other apps launch.
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        windowHasFocus = hasFocus;
        if (hasFocus) {
            if (!rendererEvictedInBackground && !activityStopped) {
                resumeWebViewIfPaused();
            }
            if (!activityPaused) {
                HomeButtonAccessibilityService.notifyMainActivityForeground(activityToken, true);
                HomeButtonAccessibilityService.notifyMainActivityWindowFocus(activityToken, true);
            }
            if (isNativeUiMounted() && !rendererEvictedInBackground && !recreatePostedAfterEviction && splashOverlay != null) {
                revealWebViewAndDismissSplash(false, true);
            }
            if (!rendererEvictedInBackground && !activityStopped) {
                dispatchLifecycleEventToJs("tv-app-foreground");
                flushPendingEnterAmbientModeToJs();
            }
            applyImmersiveFullscreenMode();
            applyKeepScreenOnPreference();
            ensureWebViewFocus();
            scheduleActiveUiHeartbeatIfNeeded();
        } else {
            nativeDpadKeyHeldDir = null;
            clearActiveMotionDpad(true);
            HomeButtonAccessibilityService.notifyMainActivityWindowFocus(activityToken, false);
            disarmForegroundFreezeWatchdog("focus_lost");
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyImmersiveFullscreenMode();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        try {
            super.onNewIntent(intent);
        } catch (Throwable ignored) {
            // Keep Home alive on re-entry
        }
        if (intent != null) {
            setIntent(intent);
        }
        boolean enterAmbient = intent != null && intent.getBooleanExtra(EXTRA_ENTER_AMBIENT_MODE, false);
        consumeEnterAmbientExtra(intent);
        boolean wakeRecovery = intent != null && intent.getBooleanExtra("ambient_wake_recover", false);
        if (!rendererEvictedInBackground) {
            resumeWebViewIfPaused();
        }
        applyImmersiveFullscreenMode();
        applyKeepScreenOnPreference();
        if (isNativeUiMounted() && !rendererEvictedInBackground && !recreatePostedAfterEviction && splashOverlay != null) {
            revealWebViewAndDismissSplash(false, true);
        } else if (!isNativeUiMounted() && !rendererEvictedInBackground && splashOverlay != null) {
            scheduleSplashFailsafe(
                hasPausedOnce || pageReady ? WARM_RESUME_SPLASH_FAILSAFE_MS : NATIVE_BOOT_WATCHDOG_MS,
                "onNewIntent"
            );
        }
        if (nativeFallbackView != null && primaryFallbackBtn != null) {
            primaryFallbackBtn.requestFocus();
        } else {
            ensureWebViewFocus();
            if (rootHost != null) {
                rootHost.post(this::ensureWebViewFocus);
            }
            if (enterAmbient) {
                dispatchLifecycleEventToJs("tv-app-foreground");
                flushPendingEnterAmbientModeToJs();
            } else {
                boolean isHomeIntent = intent == null
                    || intent.hasCategory(Intent.CATEGORY_HOME)
                    || intent.hasCategory("android.intent.category.LEANBACK_HOME")
                    || Intent.ACTION_MAIN.equals(intent.getAction());
                if (isHomeIntent && !wakeRecovery && splashOverlay == null && getBridge() != null && getBridge().getWebView() != null) {
                    final WebView wv = getBridge().getWebView();
                    wv.post(() ->
                        wv.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('tv-hardware-home'));",
                            null
                        )
                    );
                }
            }
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (nativeFallbackView != null) {
            return super.dispatchKeyEvent(event);
        }
        if (splashOverlay != null) {
            return true;
        }
        final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv != null && !wv.hasFocus()) {
            wv.requestFocus();
        }
        if (isHomeKeyCode(event.getKeyCode())) {
            int action = event.getAction();
            if (action == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0 && wv != null) {
                Log.d(LOG_TAG, "Hardware Home key pressed (keyCode=" + event.getKeyCode() + "); returning to Home.");
                triggerForegroundFreezeProbe("home_key");
                wv.post(() ->
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('tv-hardware-home'));",
                        null
                    )
                );
            }
            return true;
        }
        if (isSettingsKeyCode(event.getKeyCode())) {
            int action = event.getAction();
            if (action == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0 && wv != null) {
                Log.d(LOG_TAG, "Hardware Settings key pressed (keyCode=" + event.getKeyCode() + "); opening Launcher Settings.");
                triggerForegroundFreezeProbe("settings_key");
                wv.post(() ->
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('tv-hardware-settings'));",
                        null
                    )
                );
            }
            return true;
        }
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (SystemClock.uptimeMillis() < suppressBackUntilUptimeMs) {
                return true;
            }
            int action = event.getAction();
            if (jsGameModalActive && reactReady && !jsFallbackActive && !jsTextInputPassthrough && wv != null) {
                if (action == KeyEvent.ACTION_DOWN) {
                    if (event.getRepeatCount() == 0) {
                        triggerForegroundFreezeProbe("game_back_key");
                        wv.evaluateJavascript(
                            "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true}));",
                            null
                        );
                    }
                    return true;
                }
                if (action == KeyEvent.ACTION_UP) {
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new KeyboardEvent('keyup',{key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true}));",
                        null
                    );
                    return true;
                }
                return true;
            }
        }
        if (isOkKeyCode(event.getKeyCode())) {
            int action = event.getAction();
            if (jsGameModalActive && reactReady && !jsFallbackActive && !jsTextInputPassthrough && wv != null) {
                if (action == KeyEvent.ACTION_DOWN) {
                    if (event.getRepeatCount() == 0) {
                        triggerForegroundFreezeProbe("game_ok_key");
                        wv.evaluateJavascript(
                            "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));",
                            null
                        );
                    }
                    return true;
                }
                if (action == KeyEvent.ACTION_UP) {
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true}));",
                        null
                    );
                    return true;
                }
                return true;
            }
            if (action == KeyEvent.ACTION_DOWN) {
                if (event.getRepeatCount() == 0) {
                    if (!jsTextInputPassthrough) {
                        triggerForegroundFreezeProbe("ok_key");
                    }
                    okHandler.removeCallbacks(okLongPressRunnable);
                    okLongPressTriggered = false;
                    okHandler.postDelayed(okLongPressRunnable, OK_LONG_PRESS_MS);
                } else if (okLongPressTriggered) {
                    return true;
                }
            } else if (action == KeyEvent.ACTION_UP) {
                okHandler.removeCallbacks(okLongPressRunnable);
                if (okLongPressTriggered) {
                    okLongPressTriggered = false;
                    if (wv != null) {
                        wv.post(() ->
                            wv.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('tv-hardware-ok-longpress-end'));",
                                null
                            )
                        );
                    }
                    return true;
                }
            }
        }
        final String dpadDir = mapDpadDirection(event.getKeyCode());
        if (dpadDir != null && reactReady && !jsFallbackActive && !jsTextInputPassthrough && wv != null) {
            int action = event.getAction();
            if (action == KeyEvent.ACTION_DOWN) {
                boolean isRepeat = event.getRepeatCount() > 0;
                long nowMs = SystemClock.uptimeMillis();
                if (!isRepeat) {
                    if (dpadDir.equals(lastDpadKeyDownDir) && nowMs - lastDpadKeyDownMs < DPAD_BOUNCE_SUPPRESS_MS) {
                        nativeDpadKeyHeldDir = dpadDir;
                        return true;
                    }
                    // Cancel any overlapping AXIS_HAT motion repeat started moments before this key event
                    if (dpadDir.equals(activeMotionDir)) {
                        clearActiveMotionDpad(false);
                        lastDpadKeyDownMs = nowMs;
                        lastDpadKeyDownDir = dpadDir;
                        lastDpadHoldDispatchMs = nowMs;
                        nativeDpadKeyHeldDir = dpadDir;
                        return true;
                    }
                    clearActiveMotionDpad(false);
                    lastDpadKeyDownMs = nowMs;
                    lastDpadKeyDownDir = dpadDir;
                    lastDpadHoldDispatchMs = nowMs;
                    triggerForegroundFreezeProbe("dpad_" + dpadDir);
                } else if (nowMs - lastDpadHoldDispatchMs < DPAD_REPEAT_INTERVAL_MS) {
                    return true;
                } else {
                    lastDpadHoldDispatchMs = nowMs;
                }
                nativeDpadKeyHeldDir = dpadDir;
                final long seq = ++nativeDpadSeq;
                final String js = "window.dispatchEvent(new CustomEvent('tv-hardware-dpad',{detail:{dir:'"
                    + dpadDir
                    + "',repeat:"
                    + (isRepeat ? "true" : "false")
                    + ",seq:"
                    + seq
                    + "}}));";
                wv.evaluateJavascript(js, null);
                return true;
            }
            if (action == KeyEvent.ACTION_UP) {
                if (dpadDir.equals(nativeDpadKeyHeldDir)) {
                    nativeDpadKeyHeldDir = null;
                }
                lastDpadKeyUpMs = SystemClock.uptimeMillis();
                lastDpadHoldDispatchMs = 0L;
                final String upJs = "window.dispatchEvent(new CustomEvent('tv-hardware-dpad-up',{detail:{dir:'"
                    + dpadDir
                    + "'}}));";
                wv.evaluateJavascript(upJs, null);
                return true;
            }
            return true;
        }

        boolean hadFocus = wv != null && wv.hasFocus();
        boolean handled = super.dispatchKeyEvent(event);
        if (!handled && wv != null && !hadFocus) {
            wv.requestFocus();
            handled = wv.dispatchKeyEvent(event);
        }
        return handled;
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        if (isIgnoredTrackpadOrMouseEvent(event)) {
            return true;
        }
        return super.dispatchTouchEvent(event);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent event) {
        if (isIgnoredTrackpadOrMouseEvent(event)) {
            return true;
        }
        if (event == null || !isGamepadMotionEvent(event)) {
            return super.dispatchGenericMotionEvent(event);
        }
        if (nativeFallbackView != null
            || splashOverlay != null
            || !reactReady
            || jsFallbackActive
            || jsTextInputPassthrough) {
            clearActiveMotionDpad(true);
            return super.dispatchGenericMotionEvent(event);
        }
        final int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_CANCEL) {
            clearActiveMotionDpad(true);
            return super.dispatchGenericMotionEvent(event);
        }
        if (action != MotionEvent.ACTION_MOVE) {
            return super.dispatchGenericMotionEvent(event);
        }

        final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv != null && !wv.hasFocus()) {
            wv.requestFocus();
        }

        final String nextDir = resolveMotionDirection(event);
        final boolean hadActive = activeMotionDir != null;

        if (nextDir == null) {
            if (hadActive) {
                clearActiveMotionDpad(true);
                return true;
            }
            return super.dispatchGenericMotionEvent(event);
        }

        if (!nextDir.equals(activeMotionDir)) {
            if (hadActive) {
                dispatchGamepadDpadUpEvent(activeMotionDir);
            }
            activeMotionDir = nextDir;
            triggerForegroundFreezeProbe("gamepad_" + nextDir);
            dispatchGamepadDpadEvent(nextDir, false);
            motionHandler.removeCallbacks(motionDpadRepeatRunnable);
            motionHandler.postDelayed(motionDpadRepeatRunnable, DPAD_INITIAL_REPEAT_MS);
        }
        return true;
    }

    private void registerSmartCleanupScreenOffReceiver() {
        if (screenOffReceiverRegistered) return;
        try {
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_SCREEN_OFF);
            filter.addAction(Intent.ACTION_SCREEN_ON);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(smartCleanupScreenOffReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(smartCleanupScreenOffReceiver, filter);
            }
            screenOffReceiverRegistered = true;
        } catch (Throwable ex) {
            Log.w(LOG_TAG, "Unable to register ACTION_SCREEN_OFF Smart Cleanup receiver", ex);
        }
    }

    private void unregisterSmartCleanupScreenOffReceiver() {
        if (!screenOffReceiverRegistered) return;
        screenOffReceiverRegistered = false;
        try {
            unregisterReceiver(smartCleanupScreenOffReceiver);
        } catch (Throwable ignored) {
            // Receiver may already be unregistered
        }
    }

    @Override
    public void onDestroy() {
        SmartCleanupManager.setLauncherForeground(false);
        SmartCleanupManager.setActiveWebView(null);
        unregisterSmartCleanupScreenOffReceiver();
        HomeButtonAccessibilityService.notifyMainActivityForeground(activityToken, false);
        disarmForegroundFreezeWatchdog("onDestroy");
        if (rootHost != null) {
            rootHost.removeCallbacks(deferredEvictionRecreateRunnable);
        }
        recreatePostedAfterEviction = false;
        nativeDpadKeyHeldDir = null;
        clearActiveMotionDpad(false);
        okHandler.removeCallbacks(okLongPressRunnable);
        bootHandler.removeCallbacks(bootWatchdogRunnable);
        motionHandler.removeCallbacks(motionDpadRepeatRunnable);
        super.onDestroy();
    }
}
