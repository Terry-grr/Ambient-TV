package com.ambient.tvlauncher;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

public class HomeButtonAccessibilityService extends AccessibilityService {
    private static final String LOG_TAG = "AmbientHomeA11y";
    private static final String PREFS_NAME = "ambient_tv_prefs";
    public static final String KEY_HOME_INTERCEPT_ENABLED = "home_intercept_enabled";

    private static final long DOUBLE_PRESS_WINDOW_MS = 750L;
    private static final long FALLBACK_DOUBLE_PRESS_WINDOW_MS = 1350L;
    private static final long FOREGROUND_GRACE_MS = 950L;
    private static final long REDIRECT_DEBOUNCE_MS = 280L;
    private static final long STOCK_BYPASS_CLEAR_GRACE_MS = 1500L;
    private static final long LAUNCHER_CACHE_TTL_MS = 30000L;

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

    private static volatile boolean serviceConnected = false;
    private static volatile boolean mainActivityInForeground = false;
    private static volatile long lastMainActivityForegroundAtMs = 0L;

    private volatile boolean stockBypassActive = false;
    private volatile long stockBypassActivatedAtMs = 0L;
    private volatile long lastForegroundHomeKeyAtMs = 0L;
    private volatile long lastHomeRedirectAtMs = 0L;
    private volatile boolean lastRedirectWasFromAmbientForeground = false;
    private boolean consumedLastHomeDown = false;

    private Set<String> cachedStockLaunchers = new HashSet<>();
    private long lastLauncherCacheRefreshAtMs = 0L;

    public static void notifyMainActivityForeground(boolean inForeground) {
        mainActivityInForeground = inForeground;
        lastMainActivityForegroundAtMs = SystemClock.uptimeMillis();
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

    private Set<String> getStockLauncherPackages() {
        long now = SystemClock.uptimeMillis();
        if (!cachedStockLaunchers.isEmpty() && (now - lastLauncherCacheRefreshAtMs) < LAUNCHER_CACHE_TTL_MS) {
            return cachedStockLaunchers;
        }
        Set<String> found = new HashSet<>();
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
        lastLauncherCacheRefreshAtMs = now;
        return cachedStockLaunchers;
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

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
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
        Log.i(LOG_TAG, "HomeButtonAccessibilityService connected.");
    }

    @Override
    protected boolean onKeyEvent(KeyEvent event) {
        if (event == null || event.getKeyCode() != KeyEvent.KEYCODE_HOME) {
            return super.onKeyEvent(event);
        }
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
        if (pkg.equals(getPackageName())) {
            if (stockBypassActive && (now - stockBypassActivatedAtMs) > STOCK_BYPASS_CLEAR_GRACE_MS) {
                stockBypassActive = false;
            }
            return;
        }

        Set<String> stockLaunchers = getStockLauncherPackages();
        if (!stockLaunchers.contains(pkg)) {
            if (stockBypassActive
                && (now - stockBypassActivatedAtMs) > STOCK_BYPASS_CLEAR_GRACE_MS
                && !IGNORED_SYSTEM_PACKAGES.contains(pkg)
                && !pkg.contains("inputmethod")) {
                stockBypassActive = false;
            }
            return;
        }

        if (stockBypassActive) {
            return;
        }

        if ((now - lastHomeRedirectAtMs) < REDIRECT_DEBOUNCE_MS) {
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
        Log.d(LOG_TAG, "Redirecting stock launcher foreground (" + pkg + ") -> Ambient TV.");
        launchAmbientLauncher();
    }

    @Override
    public void onInterrupt() {
        Log.d(LOG_TAG, "HomeButtonAccessibilityService interrupted.");
    }

    @Override
    public boolean onUnbind(Intent intent) {
        serviceConnected = false;
        stockBypassActive = false;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        serviceConnected = false;
        stockBypassActive = false;
        super.onDestroy();
    }
}
