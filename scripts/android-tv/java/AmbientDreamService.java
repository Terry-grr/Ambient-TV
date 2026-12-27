package com.ambient.tvlauncher;

import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.service.dreams.DreamService;
import android.text.format.DateFormat;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.Date;

public class AmbientDreamService extends DreamService {
    private static final String LOG_TAG = "AmbientDream";
    // Constrained Android 11 TVs routinely take 5–8s to cold boot after background WebView eviction.
    private static final long HANDOFF_FAILSAFE_MS = 9000L;
    private static final long FAILED_LAUNCH_WAKE_MS = 120L;
    private static final long CLOCK_REFRESH_MS = 15000L;

    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static volatile AmbientDreamService activeDream = null;
    private static volatile boolean dreaming = false;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView clockView = null;
    private boolean handoffDismissed = false;

    private final Runnable failsafeWakeRunnable = () -> {
        Log.w(LOG_TAG, "AmbientDreamService handoff failsafe reached -> waking dream.");
        AmbientDiagnosticsLog.logNative(
            this,
            "warn",
            "native",
            "dream_handoff_timeout",
            "failsafeMs=" + HANDOFF_FAILSAFE_MS,
            true
        );
        finishOrWake(true);
    };

    private final Runnable clockRefreshRunnable = new Runnable() {
        @Override
        public void run() {
            updateClockText();
            if (dreaming && !handoffDismissed) {
                handler.postDelayed(this, CLOCK_REFRESH_MS);
            }
        }
    };

    public static boolean isRunning() {
        return dreaming && activeDream != null;
    }

    public static void dismissActiveDream(boolean wake) {
        final Runnable task = () -> {
            AmbientDreamService dream = activeDream;
            if (dream != null) {
                dream.finishOrWake(wake);
            }
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            task.run();
        } else {
            MAIN_HANDLER.post(task);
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

    private void updateClockText() {
        if (clockView == null) {
            return;
        }
        try {
            String timeText = DateFormat.getTimeFormat(this).format(new Date());
            clockView.setText(timeText);
        } catch (Throwable ignored) {
            // Keep existing clock text
        }
    }

    private View buildHandoffView() {
        FrameLayout root = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[] { 0xFF0F172A, 0xFF1E293B, 0xFF0B1120 }
        );
        root.setBackground(bg);

        LinearLayout center = new LinearLayout(this);
        center.setOrientation(LinearLayout.VERTICAL);
        center.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = dp(24);
        center.setPadding(pad, pad, pad, pad);

        try {
            RetroTvSplashLogoView logoView = new RetroTvSplashLogoView(this);
            int logoSize = dp(136);
            center.addView(logoView, new LinearLayout.LayoutParams(logoSize, logoSize));
        } catch (Throwable ignored) {
            // Fallback cleanly to clock + label only
        }

        TextView time = new TextView(this);
        time.setTextColor(0xF5F8FAFC);
        time.setTextSize(TypedValue.COMPLEX_UNIT_SP, 44);
        time.setTypeface(Typeface.create("sans-serif-light", Typeface.NORMAL));
        time.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams timeParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        timeParams.topMargin = dp(16);
        center.addView(time, timeParams);
        clockView = time;
        updateClockText();

        TextView subtitle = new TextView(this);
        subtitle.setText("Starting Ambient TV Mode...");
        subtitle.setTextColor(0xCCF8FAFC);
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        subtitle.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        subParams.topMargin = dp(8);
        center.addView(subtitle, subParams);

        FrameLayout.LayoutParams centerParams = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        );
        centerParams.gravity = Gravity.CENTER;
        root.addView(center, centerParams);
        return root;
    }

    private void finishOrWake(boolean wake) {
        if (handoffDismissed) {
            return;
        }
        handoffDismissed = true;
        dreaming = false;
        handler.removeCallbacks(failsafeWakeRunnable);
        handler.removeCallbacks(clockRefreshRunnable);
        if (activeDream == this) {
            activeDream = null;
        }
        if (wake) {
            try {
                wakeUp();
                return;
            } catch (Throwable ex) {
                Log.w(LOG_TAG, "wakeUp() failed on AmbientDreamService, falling back to finish()", ex);
            }
        }
        try {
            finish();
        } catch (Throwable ignored) {
            // Dream already stopped
        }
    }

    @Override
    public void onAttachedToWindow() {
        super.onAttachedToWindow();
        activeDream = this;
        dreaming = true;
        handoffDismissed = false;
        setInteractive(false);
        setFullscreen(true);
        setScreenBright(true);
        setContentView(buildHandoffView());
        AmbientDiagnosticsLog.logNative(
            this,
            "info",
            "native",
            "dream_service_attached",
            "availMemMb=" + AmbientDiagnosticsLog.getAvailMemMb(this),
            true
        );
    }

    @Override
    public void onDreamingStarted() {
        super.onDreamingStarted();
        activeDream = this;
        dreaming = true;
        handoffDismissed = false;
        updateClockText();
        handler.removeCallbacks(clockRefreshRunnable);
        handler.postDelayed(clockRefreshRunnable, CLOCK_REFRESH_MS);

        HomeButtonAccessibilityService.markDreamDivertedNow();
        boolean launched = HomeButtonAccessibilityService.startAmbientModeFromDream(this);
        Log.i(LOG_TAG, "AmbientDreamService started -> handoff to Ambient TV Mode (launched=" + launched + ").");
        AmbientDiagnosticsLog.logNative(
            this,
            launched ? "info" : "warn",
            "native",
            "dream_service_divert",
            "launched=" + launched + " viaA11y=" + HomeButtonAccessibilityService.isAccessibilityServiceActive(this),
            true
        );

        handler.removeCallbacks(failsafeWakeRunnable);
        if (launched) {
            handler.postDelayed(failsafeWakeRunnable, HANDOFF_FAILSAFE_MS);
        } else {
            handler.postDelayed(() -> finishOrWake(true), FAILED_LAUNCH_WAKE_MS);
        }
    }

    @Override
    public void onDreamingStopped() {
        AmbientDiagnosticsLog.logNative(
            this,
            "info",
            "native",
            "dream_service_stopped",
            "dismissed=" + handoffDismissed,
            true
        );
        dreaming = false;
        if (activeDream == this) {
            activeDream = null;
        }
        handler.removeCallbacks(failsafeWakeRunnable);
        handler.removeCallbacks(clockRefreshRunnable);
        super.onDreamingStopped();
    }

    @Override
    public void onDetachedFromWindow() {
        dreaming = false;
        if (activeDream == this) {
            activeDream = null;
        }
        handler.removeCallbacks(failsafeWakeRunnable);
        handler.removeCallbacks(clockRefreshRunnable);
        clockView = null;
        super.onDetachedFromWindow();
    }
}
