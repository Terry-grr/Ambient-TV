package com.ambient.tvlauncher;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

public class BootLauncherReceiver extends BroadcastReceiver {
    private static final String LOG_TAG = "AmbientBootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) {
            return;
        }
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
            && !"android.intent.action.QUICKBOOT_POWERON".equals(action)
            && !"com.htc.intent.action.QUICKBOOT_POWERON".equals(action)
            && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }
        Log.i(LOG_TAG, "Received system broadcast: " + action);
        HomeButtonAccessibilityService.handleSystemBootBroadcast(context.getApplicationContext(), action);
        SmartCleanupManager.rescheduleIfEnabled(context.getApplicationContext());
    }
}
