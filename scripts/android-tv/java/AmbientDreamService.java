package com.ambient.tvlauncher;

import android.os.Handler;
import android.os.Looper;
import android.service.dreams.DreamService;
import android.util.Log;
import android.view.View;

public class AmbientDreamService extends DreamService {
    private static final String LOG_TAG = "AmbientDream";
    private static final long FINISH_DELAY_MS = 250L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable finishRunnable = () -> {
        try {
            finish();
        } catch (Throwable ignored) {
            // Dream already stopped
        }
    };

    @Override
    public void onAttachedToWindow() {
        super.onAttachedToWindow();
        setInteractive(false);
        setFullscreen(true);
        setScreenBright(true);
        View darkView = new View(this);
        darkView.setBackgroundColor(0xFF050608);
        setContentView(darkView);
    }

    @Override
    public void onDreamingStarted() {
        super.onDreamingStarted();
        HomeButtonAccessibilityService.markDreamDivertedNow();
        boolean launched = HomeButtonAccessibilityService.startAmbientModeFromDream(this);
        Log.i(LOG_TAG, "AmbientDreamService started -> handoff to Ambient TV Mode (launched=" + launched + ").");
        AmbientDiagnosticsLog.logNative(
            this,
            launched ? "info" : "warn",
            "native",
            "dream_service_divert",
            "launched=" + launched,
            false
        );
        handler.removeCallbacks(finishRunnable);
        handler.postDelayed(finishRunnable, FINISH_DELAY_MS);
    }

    @Override
    public void onDreamingStopped() {
        handler.removeCallbacks(finishRunnable);
        super.onDreamingStopped();
    }

    @Override
    public void onDetachedFromWindow() {
        handler.removeCallbacks(finishRunnable);
        super.onDetachedFromWindow();
    }
}
