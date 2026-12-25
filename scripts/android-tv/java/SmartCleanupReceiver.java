package com.ambient.tvlauncher;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/**
 * Non-exported receiver triggered by AlarmManager.setAndAllowWhileIdle for nightly Smart Cleanup.
 */
public class SmartCleanupReceiver extends BroadcastReceiver {
    private static final String LOG_TAG = "AmbientSmartCleanupRx";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }
        if (!SmartCleanupManager.ACTION_NIGHTLY_CLEANUP.equals(intent.getAction())) {
            return;
        }
        Context appCtx = context.getApplicationContext();
        Log.i(LOG_TAG, "Received nightly Smart Cleanup alarm");

        // Reschedule tomorrow's run immediately if still enabled.
        SmartCleanupManager.rescheduleIfEnabled(appCtx);

        final PendingResult pending = goAsync();
        SmartCleanupManager.runCleanup(appCtx, "nightly", result -> {
            try {
                pending.finish();
            } catch (Throwable ignored) {
                // Receiver already finished
            }
        });
    }
}
