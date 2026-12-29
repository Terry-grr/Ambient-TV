package com.ambient.tvlauncher;

import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapRegionDecoder;
import android.graphics.Rect;
import android.media.tv.TvContract;
import android.media.tv.TvInputInfo;
import android.media.tv.TvInputManager;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.Uri;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "TvSystemSettings",
    permissions = {
        @Permission(
            strings = { "android.permission.BLUETOOTH_CONNECT" },
            alias = "bluetooth"
        ),
        @Permission(
            strings = { "android.permission.ACCESS_FINE_LOCATION" },
            alias = "wifiLocation"
        )
    }
)
public class TvSystemSettingsPlugin extends Plugin {
    private static final String PREFS_NAME = "ambient_tv_prefs";
    private static final String KEY_PREVENT_STOCK_AMBIENT = "prevent_stock_ambient_mode";

    private final ExecutorService qrClientExecutor = Executors.newFixedThreadPool(8, runnable -> {
        Thread worker = new Thread(runnable, "TvQrHttpWorker");
        worker.setDaemon(true);
        return worker;
    });
    private final ExecutorService sharpnessExecutor = Executors.newFixedThreadPool(2, runnable -> {
        Thread worker = new Thread(runnable, "TvSharpnessWorker");
        worker.setDaemon(true);
        return worker;
    });
    private final Map<String, String> qrAssetTemplateCache = new ConcurrentHashMap<>();

    private boolean hasBluetoothConnectPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        return ContextCompat.checkSelfPermission(
            getContext(),
            "android.permission.BLUETOOTH_CONNECT"
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasFineLocationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        return ContextCompat.checkSelfPermission(
            getContext(),
            "android.permission.ACCESS_FINE_LOCATION"
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private BluetoothAdapter resolveBluetoothAdapter() {
        BluetoothManager btManager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        if (btManager != null && btManager.getAdapter() != null) {
            return btManager.getAdapter();
        }
        return BluetoothAdapter.getDefaultAdapter();
    }

    private String launchSettingsAction(String action) {
        PackageManager pm = getContext().getPackageManager();

        Intent tvActionIntent = new Intent(action);
        tvActionIntent.setPackage("com.android.tv.settings");
        tvActionIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            if (tvActionIntent.resolveActivity(pm) != null) {
                getContext().startActivity(tvActionIntent);
                return "com.android.tv.settings";
            }
        } catch (Throwable ignored) {
            // Fall through to generic action
        }

        Intent genericIntent = new Intent(action);
        genericIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            if (genericIntent.resolveActivity(pm) != null) {
                getContext().startActivity(genericIntent);
                return action;
            }
        } catch (Throwable ignored) {
            // Fall through to general Settings
        }

        if (Settings.ACTION_SETTINGS.equals(action)) {
            Intent tvPackageIntent = pm.getLaunchIntentForPackage("com.android.tv.settings");
            if (tvPackageIntent != null) {
                tvPackageIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(tvPackageIntent);
                return "com.android.tv.settings";
            }
        }

        Intent fallbackIntent = new Intent(Settings.ACTION_SETTINGS);
        fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(fallbackIntent);
        return "android.settings.SETTINGS";
    }

    private String launchTopLevelSystemSettings() {
        PackageManager pm = getContext().getPackageManager();
        int topLevelFlags = Intent.FLAG_ACTIVITY_NEW_TASK
            | Intent.FLAG_ACTIVITY_CLEAR_TASK
            | Intent.FLAG_ACTIVITY_CLEAR_TOP
            | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED;

        // 1. Explicit Android TV / Google TV root settings activity
        String[][] tvRoots = new String[][] {
            new String[] { "com.android.tv.settings", "com.android.tv.settings.MainSettings" },
            new String[] { "com.android.settings", "com.android.settings.Settings" },
        };
        for (String[] root : tvRoots) {
            try {
                Intent rootIntent = new Intent(Intent.ACTION_MAIN);
                rootIntent.setComponent(new ComponentName(root[0], root[1]));
                rootIntent.addFlags(topLevelFlags);
                if (rootIntent.resolveActivity(pm) != null) {
                    getContext().startActivity(rootIntent);
                    return root[0];
                }
            } catch (Throwable ignored) {
                // Try next root activity
            }
        }

        // 2. Package Leanback/standard launch intent for Android TV Settings
        String[] settingsPackages = new String[] { "com.android.tv.settings", "com.android.settings" };
        for (String pkg : settingsPackages) {
            try {
                Intent pkgIntent = pm.getLeanbackLaunchIntentForPackage(pkg);
                if (pkgIntent == null) {
                    pkgIntent = pm.getLaunchIntentForPackage(pkg);
                }
                if (pkgIntent != null) {
                    pkgIntent.addFlags(topLevelFlags);
                    getContext().startActivity(pkgIntent);
                    return pkg;
                }
            } catch (Throwable ignored) {
                // Try next package
            }
        }

        // 3. Settings.ACTION_SETTINGS scoped to com.android.tv.settings, then generic
        try {
            Intent tvActionIntent = new Intent(Settings.ACTION_SETTINGS);
            tvActionIntent.setPackage("com.android.tv.settings");
            tvActionIntent.addFlags(topLevelFlags);
            if (tvActionIntent.resolveActivity(pm) != null) {
                getContext().startActivity(tvActionIntent);
                return "com.android.tv.settings";
            }
        } catch (Throwable ignored) {
            // Fall through to generic Settings
        }

        Intent fallbackIntent = new Intent(Settings.ACTION_SETTINGS);
        fallbackIntent.addFlags(topLevelFlags);
        getContext().startActivity(fallbackIntent);
        return "android.settings.SETTINGS";
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        final boolean keepOn = Boolean.TRUE.equals(call.getBoolean("keepOn", true));
        try {
            Context ctx = getContext();
            if (ctx != null) {
                SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putBoolean(KEY_PREVENT_STOCK_AMBIENT, keepOn).apply();
            }
        } catch (Throwable ignored) {
            // Best-effort SharedPreferences persistence
        }
        final Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                try {
                    Window window = activity.getWindow();
                    if (window != null) {
                        if (keepOn) {
                            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        } else {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        }
                    }
                } catch (Throwable ignored) {
                    // Best-effort flag update
                }
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void openSystemSettings(PluginCall call) {
        try {
            String target = launchTopLevelSystemSettings();
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to open system settings", ex);
        }
    }

    @PluginMethod
    public void openRebootOrPowerDialog(PluginCall call) {
        try {
            HomeButtonAccessibilityService.notifySystemDialogOpened("power_dialog");
            if (HomeButtonAccessibilityService.openPowerDialog()) {
                JSObject result = new JSObject();
                result.put("opened", true);
                result.put("method", "power-dialog");
                call.resolve(result);
                return;
            }
            String target = launchTopLevelSystemSettings();
            JSObject result = new JSObject();
            result.put("opened", true);
            result.put("method", "settings");
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            JSObject result = new JSObject();
            result.put("opened", false);
            result.put("method", "none");
            call.resolve(result);
        }
    }

    @PluginMethod
    public void openBluetoothSettings(PluginCall call) {
        try {
            HomeButtonAccessibilityService.notifySystemDialogOpened("open_bluetooth_settings");
            String target = launchSettingsAction(Settings.ACTION_BLUETOOTH_SETTINGS);
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to open Bluetooth settings", ex);
        }
    }

    @PluginMethod
    public void openWifiSettings(PluginCall call) {
        try {
            String target = launchSettingsAction(Settings.ACTION_WIFI_SETTINGS);
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to open Wi-Fi settings", ex);
        }
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            String target = launchTopLevelSystemSettings();
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to open TV settings", ex);
        }
    }

    @PluginMethod
    public void openScreensaverSettings(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        Intent[] actionCandidates = new Intent[] {
            new Intent(Settings.ACTION_DREAM_SETTINGS).setPackage("com.android.tv.settings"),
            new Intent(Settings.ACTION_DREAM_SETTINGS),
        };
        for (Intent intent : actionCandidates) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(pm) != null) {
                    getContext().startActivity(intent);
                    JSObject result = new JSObject();
                    result.put("target", "android.settings.DREAM_SETTINGS");
                    call.resolve(result);
                    return;
                }
            } catch (Throwable ignored) {
                // Try next Dream/ScreenSaver target
            }
        }

        String[][] knownDreamActivities = new String[][] {
            new String[] { "com.android.tv.settings", "com.android.tv.settings.system.DreamSettingsActivity" },
            new String[] { "com.android.tv.settings", "com.android.tv.settings.device.display.daydream.DaydreamActivity" },
            new String[] { "com.android.settings", "com.android.settings.Settings$DreamSettingsActivity" },
        };
        for (String[] pair : knownDreamActivities) {
            try {
                Intent intent = new Intent();
                intent.setComponent(new ComponentName(pair[0], pair[1]));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(pm) != null) {
                    getContext().startActivity(intent);
                    JSObject result = new JSObject();
                    result.put("target", pair[1]);
                    call.resolve(result);
                    return;
                }
            } catch (Throwable ignored) {
                // Try next known activity
            }
        }

        try {
            String target = launchSettingsAction(Settings.ACTION_DISPLAY_SETTINGS);
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to open Screen Saver settings", ex);
        }
    }

    private JSObject buildHomeInterceptStatusPayload() {
        Context ctx = getContext();
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("enabled", HomeButtonAccessibilityService.isInterceptEnabled(ctx));
        result.put("accessibilityServiceEnabled", HomeButtonAccessibilityService.isAccessibilityServiceActive(ctx));
        result.put("wakeCoverEnabled", HomeButtonAccessibilityService.isWakeCoverEnabled(ctx));
        result.put("overlayPermissionGranted", HomeButtonAccessibilityService.canDrawWakeOverlay(ctx));
        String stockPkg = HomeButtonAccessibilityService.resolvePrimaryStockLauncherPackage(ctx);
        if (stockPkg != null && !stockPkg.isEmpty()) {
            result.put("stockLauncherPackage", stockPkg);
        } else {
            result.put("stockLauncherPackage", JSONObject.NULL);
        }
        return result;
    }

    @PluginMethod
    public void getHomeInterceptStatus(PluginCall call) {
        try {
            call.resolve(buildHomeInterceptStatusPayload());
        } catch (Exception ex) {
            call.reject("Unable to read Home button intercept status", ex);
        }
    }

    @PluginMethod
    public void setHomeInterceptEnabled(PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        try {
            Context ctx = getContext();
            HomeButtonAccessibilityService.setInterceptEnabled(ctx, enabled);
            AmbientDiagnosticsLog.logNative(
                ctx,
                "info",
                "ui",
                "home_intercept_toggle",
                "enabled=" + enabled
                    + " a11yActive=" + HomeButtonAccessibilityService.isAccessibilityServiceActive(ctx),
                false
            );
            call.resolve(buildHomeInterceptStatusPayload());
        } catch (Exception ex) {
            call.reject("Unable to update Home button intercept setting", ex);
        }
    }

    @PluginMethod
    public void setWakeCoverEnabled(PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        try {
            Context ctx = getContext();
            HomeButtonAccessibilityService.setWakeCoverEnabled(ctx, enabled);
            AmbientDiagnosticsLog.logNative(
                ctx,
                "info",
                "ui",
                "wake_cover_toggle",
                "enabled=" + enabled
                    + " overlayGranted=" + HomeButtonAccessibilityService.canDrawWakeOverlay(ctx),
                false
            );
            call.resolve(buildHomeInterceptStatusPayload());
        } catch (Exception ex) {
            call.reject("Unable to update Wake Cover setting", ex);
        }
    }

    @PluginMethod
    public void openOverlayPermissionSettings(PluginCall call) {
        Context ctx = getContext();
        PackageManager pm = ctx.getPackageManager();
        String pkg = ctx.getPackageName();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Intent[] overlayCandidates = new Intent[] {
                new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + pkg)),
                new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
                new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + pkg)),
            };
            for (Intent candidate : overlayCandidates) {
                try {
                    candidate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (candidate.resolveActivity(pm) != null) {
                        ctx.startActivity(candidate);
                        JSObject result = new JSObject();
                        result.put("target", candidate.getAction() != null ? candidate.getAction() : "overlay_settings");
                        call.resolve(result);
                        return;
                    }
                } catch (Throwable ignored) {
                    // Try next overlay settings fallback
                }
            }
        }

        try {
            String target = launchTopLevelSystemSettings();
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to open Display over other apps settings", ex);
        }
    }

    @PluginMethod
    public void requestWifiPermission(PluginCall call) {
        if (hasFineLocationPermission()) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("wifiLocation", call, "wifiLocationPermsCallback");
    }

    @PermissionCallback
    private void wifiLocationPermsCallback(PluginCall call) {
        boolean granted = hasFineLocationPermission() ||
            getPermissionState("wifiLocation") == PermissionState.GRANTED;
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    private String cleanSsid(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.length() >= 2 && s.charAt(0) == '"' && s.charAt(s.length() - 1) == '"') {
            s = s.substring(1, s.length() - 1).trim();
        }
        if (s.isEmpty() || "<unknown ssid>".equalsIgnoreCase(s) || "0x".equalsIgnoreCase(s)) {
            return "";
        }
        return s;
    }

    private String mapRssiSignalLabel(int rssiDbm) {
        if (rssiDbm >= -55) return "Excellent";
        if (rssiDbm >= -67) return "Good";
        if (rssiDbm >= -78) return "Fair";
        return "Weak";
    }

    @PluginMethod
    public void getWifiStatus(PluginCall call) {
        try {
            WifiManager wifiManager = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            ConnectivityManager connManager = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            boolean hasLocation = hasFineLocationPermission();

            boolean wifiEnabled = false;
            if (wifiManager != null) {
                try {
                    wifiEnabled = wifiManager.isWifiEnabled();
                } catch (Throwable ignored) {
                    wifiEnabled = false;
                }
            }

            boolean connectedToWifi = false;
            WifiInfo activeWifiInfo = null;

            if (connManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    try {
                        Network activeNetwork = connManager.getActiveNetwork();
                        if (activeNetwork != null) {
                            NetworkCapabilities caps = connManager.getNetworkCapabilities(activeNetwork);
                            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                                connectedToWifi = true;
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                    Object tInfo = caps.getTransportInfo();
                                    if (tInfo instanceof WifiInfo) {
                                        activeWifiInfo = (WifiInfo) tInfo;
                                    }
                                }
                            }
                        }
                    } catch (Throwable ignored) {
                        // Fall back to WifiManager below
                    }
                } else {
                    try {
                        @SuppressWarnings("deprecation")
                        NetworkInfo netInfo = connManager.getActiveNetworkInfo();
                        if (netInfo != null && netInfo.isConnected() && netInfo.getType() == ConnectivityManager.TYPE_WIFI) {
                            connectedToWifi = true;
                        }
                    } catch (Throwable ignored) {
                        // Ignore legacy network check errors
                    }
                }
            }

            if (activeWifiInfo == null && wifiManager != null) {
                try {
                    @SuppressWarnings("deprecation")
                    WifiInfo legacyInfo = wifiManager.getConnectionInfo();
                    activeWifiInfo = legacyInfo;
                } catch (Throwable ignored) {
                    activeWifiInfo = null;
                }
            }

            String connectedSsid = activeWifiInfo != null ? cleanSsid(activeWifiInfo.getSSID()) : "";
            if (!connectedToWifi && activeWifiInfo != null && activeWifiInfo.getNetworkId() != -1 && !connectedSsid.isEmpty()) {
                connectedToWifi = true;
            }

            JSObject connectedObj = null;
            JSObject strongestObj = null;
            boolean permissionRequired = false;

            if (connectedToWifi) {
                if (connectedSsid.isEmpty() && !hasLocation) {
                    permissionRequired = true;
                }
                int rssi = activeWifiInfo != null ? activeWifiInfo.getRssi() : -60;
                if (rssi < -120 || rssi > 0) rssi = -60;
                connectedObj = new JSObject();
                connectedObj.put("ssid", !connectedSsid.isEmpty() ? connectedSsid : "Connected Wi-Fi");
                connectedObj.put("signalLabel", mapRssiSignalLabel(rssi));
                connectedObj.put("rssiDbm", rssi);
                connectedObj.put("secured", true);
                connectedObj.put("securityType", "WPA");
                if (activeWifiInfo != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && activeWifiInfo.getFrequency() > 0) {
                        connectedObj.put("frequencyMhz", activeWifiInfo.getFrequency());
                    }
                    if (activeWifiInfo.getLinkSpeed() > 0) {
                        connectedObj.put("linkSpeedMbps", activeWifiInfo.getLinkSpeed());
                    }
                }
                InetAddress lanIp = resolveLocalLanIpv4();
                if (lanIp != null && lanIp.getHostAddress() != null) {
                    connectedObj.put("ipAddress", lanIp.getHostAddress());
                }
            } else if (wifiEnabled && wifiManager != null) {
                if (!hasLocation) {
                    permissionRequired = true;
                } else {
                    try {
                        List<ScanResult> scans = wifiManager.getScanResults();
                        ScanResult best = null;
                        if (scans != null) {
                            for (ScanResult sr : scans) {
                                if (sr == null) continue;
                                String srSsid = cleanSsid(sr.SSID);
                                if (srSsid.isEmpty()) continue;
                                if (best == null || sr.level > best.level) {
                                    best = sr;
                                }
                            }
                        }
                        if (best != null) {
                            String caps = best.capabilities != null ? best.capabilities.toUpperCase(Locale.US) : "";
                            String secType = "nopass";
                            if (caps.contains("WPA") || caps.contains("SAE") || caps.contains("PSK") || caps.contains("EAP")) {
                                secType = "WPA";
                            } else if (caps.contains("WEP")) {
                                secType = "WEP";
                            }
                            strongestObj = new JSObject();
                            strongestObj.put("ssid", cleanSsid(best.SSID));
                            strongestObj.put("signalLabel", mapRssiSignalLabel(best.level));
                            strongestObj.put("rssiDbm", best.level);
                            strongestObj.put("secured", !"nopass".equals(secType));
                            strongestObj.put("securityType", secType);
                            if (best.frequency > 0) {
                                strongestObj.put("frequencyMhz", best.frequency);
                            }
                        }
                    } catch (SecurityException ignored) {
                        permissionRequired = true;
                    } catch (Throwable ignored) {
                        // Ignore scan query issues
                    }
                }
            }

            JSObject res = new JSObject();
            res.put("supported", wifiManager != null);
            res.put("wifiEnabled", wifiEnabled);
            res.put("connected", connectedToWifi);
            res.put("permissionRequired", permissionRequired);
            res.put("network", connectedObj != null ? connectedObj : JSONObject.NULL);
            res.put("strongestAvailable", strongestObj != null ? strongestObj : JSONObject.NULL);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to read Wi-Fi status", ex);
        }
    }

    @PluginMethod
    public void requestBluetoothPermission(PluginCall call) {
        if (hasBluetoothConnectPermission()) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("bluetooth", call, "bluetoothPermsCallback");
    }

    @PermissionCallback
    private void bluetoothPermsCallback(PluginCall call) {
        boolean granted = hasBluetoothConnectPermission() ||
            getPermissionState("bluetooth") == PermissionState.GRANTED;
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    @PluginMethod
    public void getBluetoothDevices(PluginCall call) {
        try {
            BluetoothAdapter adapter = resolveBluetoothAdapter();
            if (adapter == null) {
                JSObject res = new JSObject();
                res.put("enabled", false);
                res.put("permissionRequired", false);
                res.put("devices", new JSArray());
                call.resolve(res);
                return;
            }

            if (!hasBluetoothConnectPermission()) {
                JSObject res = new JSObject();
                res.put("enabled", false);
                res.put("permissionRequired", true);
                res.put("devices", new JSArray());
                call.resolve(res);
                return;
            }

            boolean enabled = false;
            try {
                enabled = adapter.isEnabled();
            } catch (SecurityException ignored) {
                enabled = false;
            }

            Set<String> gattConnectedAddresses = new HashSet<>();
            try {
                BluetoothManager btManager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
                if (btManager != null) {
                    List<BluetoothDevice> gattDevs = btManager.getConnectedDevices(BluetoothProfile.GATT);
                    if (gattDevs != null) {
                        for (BluetoothDevice d : gattDevs) {
                            if (d.getAddress() != null) gattConnectedAddresses.add(d.getAddress());
                        }
                    }
                    List<BluetoothDevice> gattServerDevs = btManager.getConnectedDevices(BluetoothProfile.GATT_SERVER);
                    if (gattServerDevs != null) {
                        for (BluetoothDevice d : gattServerDevs) {
                            if (d.getAddress() != null) gattConnectedAddresses.add(d.getAddress());
                        }
                    }
                }
            } catch (Throwable ignored) {
                // Ignore profile check failures on restricted OEM builds
            }

            List<JSObject> items = new ArrayList<>();
            Set<BluetoothDevice> bonded = null;
            try {
                bonded = adapter.getBondedDevices();
            } catch (SecurityException ignored) {
                bonded = null;
            }

            if (bonded != null) {
                for (BluetoothDevice device : bonded) {
                    if (device == null) continue;
                    String addr = device.getAddress() != null ? device.getAddress() : "";
                    String name = null;
                    try {
                        name = device.getName();
                    } catch (SecurityException ignored) {
                        name = null;
                    }
                    if (name == null || name.trim().isEmpty()) {
                        name = !addr.isEmpty() ? addr : "Bluetooth Device";
                    }

                    String devType = "peripheral";
                    try {
                        BluetoothClass btClass = device.getBluetoothClass();
                        if (btClass != null) {
                            int major = btClass.getMajorDeviceClass();
                            if (major == BluetoothClass.Device.Major.AUDIO_VIDEO) {
                                devType = "audio";
                            } else if (major == BluetoothClass.Device.Major.PERIPHERAL) {
                                String lower = name.toLowerCase();
                                if (lower.contains("remote") || lower.contains("rc")) {
                                    devType = "remote";
                                } else if (lower.contains("controller") || lower.contains("gamepad") || lower.contains("dualsense") || lower.contains("xbox")) {
                                    devType = "gamepad";
                                }
                            }
                        }
                    } catch (Throwable ignored) {
                        // Keep default peripheral type
                    }

                    boolean isConnected = gattConnectedAddresses.contains(addr);
                    if (!isConnected) {
                        try {
                            Method m = device.getClass().getMethod("isConnected");
                            Object val = m.invoke(device);
                            if (val instanceof Boolean) {
                                isConnected = (Boolean) val;
                            }
                        } catch (Throwable ignored) {
                            // Hidden method blocked on some builds
                        }
                    }

                    int battery = -1;
                    try {
                        Method bm = device.getClass().getMethod("getBatteryLevel");
                        Object bVal = bm.invoke(device);
                        if (bVal instanceof Integer) {
                            int pct = (Integer) bVal;
                            if (pct >= 0 && pct <= 100) {
                                battery = pct;
                            }
                        }
                    } catch (Throwable ignored) {
                        // Battery level unavailable
                    }

                    JSObject entry = new JSObject();
                    entry.put("id", !addr.isEmpty() ? addr : name);
                    entry.put("name", name.trim());
                    entry.put("address", addr);
                    entry.put("type", devType);
                    entry.put("connected", isConnected);
                    if (battery >= 0) {
                        entry.put("battery", battery);
                    }
                    items.add(entry);
                }
            }

            Collections.sort(items, new Comparator<JSObject>() {
                @Override
                public int compare(JSObject a, JSObject b) {
                    boolean ca = a.optBoolean("connected", false);
                    boolean cb = b.optBoolean("connected", false);
                    if (ca != cb) return ca ? -1 : 1;
                    return a.optString("name", "").compareToIgnoreCase(b.optString("name", ""));
                }
            });

            JSArray jsonDevices = new JSArray();
            for (JSObject item : items) {
                jsonDevices.put(item);
            }

            JSObject res = new JSObject();
            res.put("enabled", enabled);
            res.put("permissionRequired", false);
            res.put("devices", jsonDevices);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to read Bluetooth devices", ex);
        }
    }

    @PluginMethod
    public void toggleBluetooth(PluginCall call) {
        boolean targetEnable = call.getBoolean("enable", true);
        BluetoothAdapter adapter = resolveBluetoothAdapter();
        if (adapter == null) {
            JSObject res = new JSObject();
            res.put("changed", false);
            res.put("openedSettings", false);
            res.put("enabled", false);
            call.resolve(res);
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU && hasBluetoothConnectPermission()) {
            try {
                @SuppressWarnings("deprecation")
                boolean ok = targetEnable ? adapter.enable() : adapter.disable();
                if (ok) {
                    JSObject res = new JSObject();
                    res.put("changed", true);
                    res.put("openedSettings", false);
                    res.put("enabled", targetEnable);
                    call.resolve(res);
                    return;
                }
            } catch (Throwable ignored) {
                // Fall back to opening TV Bluetooth settings
            }
        }

        try {
            HomeButtonAccessibilityService.notifySystemDialogOpened("toggle_bluetooth_settings");
            launchSettingsAction(Settings.ACTION_BLUETOOTH_SETTINGS);
            JSObject res = new JSObject();
            res.put("changed", false);
            res.put("openedSettings", true);
            res.put("enabled", adapter.isEnabled());
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to open Bluetooth settings", ex);
        }
    }

    private String mapTvInputType(int type) {
        switch (type) {
            case TvInputInfo.TYPE_HDMI:
                return "hdmi";
            case TvInputInfo.TYPE_TUNER:
                return "tuner";
            case TvInputInfo.TYPE_COMPOSITE:
                return "composite";
            case TvInputInfo.TYPE_COMPONENT:
                return "component";
            case TvInputInfo.TYPE_DISPLAY_PORT:
                return "displayport";
            default:
                return "other";
        }
    }

    private String defaultTvInputLabel(int type) {
        switch (type) {
            case TvInputInfo.TYPE_HDMI:
                return "HDMI";
            case TvInputInfo.TYPE_TUNER:
                return "Live TV";
            case TvInputInfo.TYPE_COMPOSITE:
                return "Composite (AV)";
            case TvInputInfo.TYPE_COMPONENT:
                return "Component";
            case TvInputInfo.TYPE_DISPLAY_PORT:
                return "DisplayPort";
            case TvInputInfo.TYPE_DVI:
                return "DVI";
            case TvInputInfo.TYPE_VGA:
                return "VGA";
            case TvInputInfo.TYPE_SCART:
                return "SCART";
            default:
                return "TV Input";
        }
    }

    @PluginMethod
    public void getTvInputs(PluginCall call) {
        try {
            TvInputManager tvManager = (TvInputManager) getContext().getSystemService(Context.TV_INPUT_SERVICE);
            if (tvManager == null) {
                JSObject res = new JSObject();
                res.put("supported", false);
                res.put("inputs", new JSArray());
                call.resolve(res);
                return;
            }

            List<TvInputInfo> rawList = tvManager.getTvInputList();
            List<JSObject> items = new ArrayList<>();
            if (rawList != null) {
                for (TvInputInfo info : rawList) {
                    if (info == null) continue;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        try {
                            if (info.isHidden(getContext())) continue;
                        } catch (Throwable ignored) {
                            // Keep visible if hidden check fails
                        }
                    }

                    String id = info.getId();
                    if (id == null || id.trim().isEmpty()) continue;

                    String baseLabel = "";
                    try {
                        CharSequence cs = info.loadLabel(getContext());
                        if (cs != null) baseLabel = cs.toString().trim();
                    } catch (Throwable ignored) {
                        baseLabel = "";
                    }

                    String customLabel = "";
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        try {
                            CharSequence cs = info.loadCustomLabel(getContext());
                            if (cs != null) customLabel = cs.toString().trim();
                        } catch (Throwable ignored) {
                            customLabel = "";
                        }
                    }

                    String name = !customLabel.isEmpty()
                        ? customLabel
                        : (!baseLabel.isEmpty() ? baseLabel : defaultTvInputLabel(info.getType()));

                    String cecName = "";
                    try {
                        Method hdmiMethod = info.getClass().getMethod("getHdmiDeviceInfo");
                        Object hdmiInfo = hdmiMethod.invoke(info);
                        if (hdmiInfo != null) {
                            Method displayNameMethod = hdmiInfo.getClass().getMethod("getDisplayName");
                            Object displayNameObj = displayNameMethod.invoke(hdmiInfo);
                            if (displayNameObj != null) {
                                cecName = displayNameObj.toString().trim();
                            }
                        }
                    } catch (Throwable ignored) {
                        cecName = "";
                    }

                    int stateCode = TvInputManager.INPUT_STATE_DISCONNECTED;
                    try {
                        stateCode = tvManager.getInputState(id);
                    } catch (Throwable ignored) {
                        stateCode = TvInputManager.INPUT_STATE_DISCONNECTED;
                    }

                    String stateStr = "disconnected";
                    String stateLabel = "No signal";
                    if (stateCode == TvInputManager.INPUT_STATE_CONNECTED) {
                        stateStr = "connected";
                        stateLabel = "Connected";
                    } else if (stateCode == TvInputManager.INPUT_STATE_CONNECTED_STANDBY) {
                        stateStr = "standby";
                        stateLabel = "Standby";
                    }

                    String detail = stateLabel;
                    if (!cecName.isEmpty() && !cecName.equalsIgnoreCase(name)) {
                        detail = cecName + " · " + stateLabel;
                    } else if (!customLabel.isEmpty() && !baseLabel.isEmpty() && !customLabel.equalsIgnoreCase(baseLabel)) {
                        detail = baseLabel + " · " + stateLabel;
                    } else if (!info.isPassthroughInput() && info.getType() == TvInputInfo.TYPE_TUNER) {
                        detail = "Channels";
                    }

                    String pkgName = "";
                    if (info.getServiceInfo() != null && info.getServiceInfo().packageName != null) {
                        pkgName = info.getServiceInfo().packageName;
                    }

                    JSObject entry = new JSObject();
                    entry.put("id", id);
                    entry.put("name", name);
                    entry.put("detail", detail);
                    entry.put("type", mapTvInputType(info.getType()));
                    entry.put("state", stateStr);
                    entry.put("isPassthrough", info.isPassthroughInput());
                    entry.put("packageName", pkgName);
                    items.add(entry);
                }
            }

            Collections.sort(items, new Comparator<JSObject>() {
                @Override
                public int compare(JSObject a, JSObject b) {
                    boolean pa = a.optBoolean("isPassthrough", false);
                    boolean pb = b.optBoolean("isPassthrough", false);
                    if (pa != pb) return pa ? -1 : 1;
                    boolean ca = "connected".equals(a.optString("state"));
                    boolean cb = "connected".equals(b.optString("state"));
                    if (ca != cb) return ca ? -1 : 1;
                    return a.optString("name", "").compareToIgnoreCase(b.optString("name", ""));
                }
            });

            JSArray arr = new JSArray();
            for (JSObject item : items) {
                arr.put(item);
            }

            JSObject res = new JSObject();
            res.put("supported", true);
            res.put("inputs", arr);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to read TV inputs", ex);
        }
    }

    @PluginMethod
    public void switchTvInput(PluginCall call) {
        String inputId = call.getString("inputId", "");
        if (inputId == null || inputId.trim().isEmpty()) {
            call.reject("inputId is required");
            return;
        }

        PackageManager pm = getContext().getPackageManager();
        TvInputManager tvManager = (TvInputManager) getContext().getSystemService(Context.TV_INPUT_SERVICE);
        TvInputInfo matched = null;
        if (tvManager != null && tvManager.getTvInputList() != null) {
            for (TvInputInfo info : tvManager.getTvInputList()) {
                if (info != null && inputId.equals(info.getId())) {
                    matched = info;
                    break;
                }
            }
        }

        // 1. Direct passthrough input switch (HDMI, Composite, Component, VGA, DisplayPort)
        if (matched == null || matched.isPassthroughInput()) {
            try {
                Uri passthroughUri = TvContract.buildChannelUriForPassthroughInput(inputId);
                Intent viewIntent = new Intent(Intent.ACTION_VIEW, passthroughUri);
                viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (viewIntent.resolveActivity(pm) != null) {
                    getContext().startActivity(viewIntent);
                    JSObject res = new JSObject();
                    res.put("switched", true);
                    res.put("method", "passthrough-uri");
                    call.resolve(res);
                    return;
                }
            } catch (Throwable ignored) {
                // Try explicit TV player / channels fallback
            }
        }

        // 2. Live Channels / Tuner input via TvContract.Channels.CONTENT_URI
        if (matched != null && matched.getType() == TvInputInfo.TYPE_TUNER) {
            try {
                Intent liveIntent = new Intent(Intent.ACTION_VIEW, TvContract.Channels.CONTENT_URI);
                liveIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (liveIntent.resolveActivity(pm) != null) {
                    getContext().startActivity(liveIntent);
                    JSObject res = new JSObject();
                    res.put("switched", true);
                    res.put("method", "channels-uri");
                    call.resolve(res);
                    return;
                }
            } catch (Throwable ignored) {
                // Try service setup or package launch
            }
        }

        // 3. Input service setup intent or hosting package Leanback launch
        if (matched != null) {
            try {
                Intent setupIntent = matched.createSetupIntent();
                if (setupIntent != null) {
                    setupIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (setupIntent.resolveActivity(pm) != null) {
                        getContext().startActivity(setupIntent);
                        JSObject res = new JSObject();
                        res.put("switched", true);
                        res.put("method", "setup-intent");
                        call.resolve(res);
                        return;
                    }
                }
            } catch (Throwable ignored) {
                // Fall back to package launch
            }

            if (matched.getServiceInfo() != null && matched.getServiceInfo().packageName != null) {
                String pkg = matched.getServiceInfo().packageName;
                if (!pkg.equals("com.android.tv.inputs") && !pkg.equals(getContext().getPackageName())) {
                    Intent pkgIntent = pm.getLeanbackLaunchIntentForPackage(pkg);
                    if (pkgIntent == null) {
                        pkgIntent = pm.getLaunchIntentForPackage(pkg);
                    }
                    if (pkgIntent != null) {
                        pkgIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        try {
                            getContext().startActivity(pkgIntent);
                            JSObject res = new JSObject();
                            res.put("switched", true);
                            res.put("method", "package-launch");
                            call.resolve(res);
                            return;
                        } catch (Throwable ignored) {
                            // Fall through
                        }
                    }
                }
            }
        }

        JSObject res = new JSObject();
        res.put("switched", false);
        res.put("method", "unavailable");
        call.resolve(res);
    }

    @PluginMethod
    public void openTvInputSettings(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        String[][] knownActivities = new String[][] {
            new String[] { "com.android.tv.settings", "com.android.tv.settings.inputs.InputsActivity" },
            new String[] { "com.android.tv.settings", "com.android.tv.settings.device.inputs.InputsActivity" },
        };
        for (String[] pair : knownActivities) {
            try {
                Intent intent = new Intent();
                intent.setComponent(new ComponentName(pair[0], pair[1]));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(pm) != null) {
                    getContext().startActivity(intent);
                    JSObject res = new JSObject();
                    res.put("target", pair[1]);
                    call.resolve(res);
                    return;
                }
            } catch (Throwable ignored) {
                // Try next known activity
            }
        }

        try {
            String target = launchSettingsAction(Settings.ACTION_DISPLAY_SETTINGS);
            JSObject res = new JSObject();
            res.put("target", target);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to open TV input settings", ex);
        }
    }

    @PluginMethod
    public void showSoftInput(PluginCall call) {
        if (getBridge() == null || getBridge().getWebView() == null) {
            call.resolve();
            return;
        }
        final View webView = getBridge().getWebView();
        webView.post(() -> {
            try {
                if (!webView.hasFocus()) {
                    webView.setFocusableInTouchMode(true);
                    webView.requestFocus();
                }

                InputMethodManager imm = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) {
                    imm.showSoftInput(webView, InputMethodManager.SHOW_FORCED);
                    webView.postDelayed(() -> {
                        try {
                            if (!webView.hasFocus()) {
                                webView.requestFocus();
                            }
                            imm.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT);
                        } catch (Throwable ignored) {
                            // Ignore delayed OEM IME quirks
                        }
                    }, 80L);
                }
            } catch (Throwable ignored) {
                // Ignore OEM IME quirks
            }
            call.resolve();
        });
    }

    private final Object qrLock = new Object();
    private ServerSocket qrServerSocket = null;
    private Thread qrServerThread = null;
    private WifiManager.WifiLock qrWifiLock = null;
    private final AtomicInteger qrUploadCount = new AtomicInteger(0);
    private final AtomicLong qrUploadSeq = new AtomicLong(0L);
    private final SecureRandom qrSecureRandom = new SecureRandom();
    private final Object qrManageStateLock = new Object();
    private String qrManageStateJson = "{}";
    private long qrManageAckSeq = 0L;
    private final AtomicLong qrManageNextBatchSeq = new AtomicLong(0L);
    private static final long QR_MANAGE_IDLE_TIMEOUT_MS = 30L * 60L * 1000L;
    private static final long QR_MANAGE_MAX_LIFETIME_MS = 2L * 60L * 60L * 1000L;
    private static final String QR_MANAGE_PAIR_COOKIE_NAME = "ambient_qr_pair";
    private volatile boolean qrManageBackgroundMode = false;
    private volatile String qrManageActiveToken = null;
    private volatile byte[] qrManagePairedHash = null;
    private volatile long qrManageSessionStartedAt = 0L;
    private volatile long qrManageLastActivityAt = 0L;

    @Override
    public void load() {
        super.load();
        if (getBridge() != null && getBridge().getWebView() != null) {
            SmartCleanupManager.setActiveWebView(getBridge().getWebView());
        }
        SmartCleanupManager.setResultListener(result -> {
            try {
                notifyListeners("smartCleanupCompleted", JSObject.fromJSONObject(result));
            } catch (Throwable ignored) {
                // Ignore listener conversion errors
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        SmartCleanupManager.setResultListener(null);
        stopQrPasteInternal();
        qrClientExecutor.shutdownNow();
        sharpnessExecutor.shutdownNow();
        cleanupStaleQrUploads(0L);
        cleanupQrManageThumbs();
        super.handleOnDestroy();
    }

    private void submitQrClientTask(Socket client, Runnable task) {
        try {
            qrClientExecutor.execute(task);
        } catch (Throwable rejected) {
            try {
                writeHttpResponse(client.getOutputStream(), 503, "Service Unavailable", "text/plain; charset=utf-8", "Busy");
            } catch (Throwable ignored) {
                // Ignore
            }
            try {
                client.close();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    private void acquireQrWifiLock() {
        try {
            WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null) return;
            synchronized (qrLock) {
                if (qrWifiLock == null) {
                    qrWifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "AmbientTV:QrLocalServer");
                    qrWifiLock.setReferenceCounted(false);
                }
                if (!qrWifiLock.isHeld()) {
                    qrWifiLock.acquire();
                }
            }
        } catch (Throwable ignored) {
            // Ignore WifiLock errors on restricted devices
        }
    }

    private void releaseQrWifiLock() {
        try {
            synchronized (qrLock) {
                if (qrWifiLock != null && qrWifiLock.isHeld()) {
                    qrWifiLock.release();
                }
            }
        } catch (Throwable ignored) {
            // Ignore WifiLock release errors
        }
    }

    private void stopQrPasteInternal() {
        ServerSocket toClose;
        Thread threadToStop;
        synchronized (qrLock) {
            toClose = qrServerSocket;
            threadToStop = qrServerThread;
            qrServerSocket = null;
            qrServerThread = null;
            qrUploadCount.set(0);
        }
        releaseQrWifiLock();
        synchronized (qrManageStateLock) {
            qrManageStateJson = "{}";
            qrManageAckSeq = 0L;
            qrManageBackgroundMode = false;
            qrManageActiveToken = null;
            qrManagePairedHash = null;
            qrManageSessionStartedAt = 0L;
            qrManageLastActivityAt = 0L;
            qrManageStateLock.notifyAll();
        }
        cleanupQrManageThumbs();
        if (toClose != null) {
            try {
                toClose.close();
            } catch (Throwable ignored) {
                // Ignore close failure
            }
        }
        if (threadToStop != null) {
            threadToStop.interrupt();
        }
    }

    private String generateQrToken() {
        byte[] bytes = new byte[24];
        qrSecureRandom.nextBytes(bytes);
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private boolean isPrivateLanIpv4(InetAddress addr) {
        return addr instanceof Inet4Address
            && !addr.isLoopbackAddress()
            && !addr.isLinkLocalAddress()
            && !addr.isMulticastAddress()
            && addr.isSiteLocalAddress();
    }

    private boolean isMatchingSessionPath(String actualPath, String expectedPath) {
        if (actualPath == null || expectedPath == null) return false;
        return MessageDigest.isEqual(
            actualPath.getBytes(StandardCharsets.UTF_8),
            expectedPath.getBytes(StandardCharsets.UTF_8)
        );
    }

    private InetAddress pickLanIpv4FromLinkProperties(LinkProperties lp) {
        if (lp == null) return null;
        for (LinkAddress la : lp.getLinkAddresses()) {
            if (la == null) continue;
            InetAddress addr = la.getAddress();
            if (isPrivateLanIpv4(addr)) {
                return addr;
            }
        }
        return null;
    }

    private InetAddress resolveLocalLanIpv4() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network active = cm.getActiveNetwork();
                if (active != null) {
                    NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                    if (caps != null
                        && !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
                        && (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                            || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) {
                        InetAddress activeAddr = pickLanIpv4FromLinkProperties(cm.getLinkProperties(active));
                        if (activeAddr != null) return activeAddr;
                    }
                }
                Network[] allNetworks = cm.getAllNetworks();
                if (allNetworks != null) {
                    InetAddress wifiCandidate = null;
                    for (Network net : allNetworks) {
                        if (net == null) continue;
                        NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                        if (caps == null || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue;
                        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
                            InetAddress ethAddr = pickLanIpv4FromLinkProperties(cm.getLinkProperties(net));
                            if (ethAddr != null) return ethAddr;
                        } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && wifiCandidate == null) {
                            wifiCandidate = pickLanIpv4FromLinkProperties(cm.getLinkProperties(net));
                        }
                    }
                    if (wifiCandidate != null) return wifiCandidate;
                }
            }
        } catch (Throwable ignored) {
            // Fall back to interface enumeration
        }

        InetAddress preferredLan = null;
        InetAddress fallback = null;
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            if (interfaces != null) {
                while (interfaces.hasMoreElements()) {
                    NetworkInterface nif = interfaces.nextElement();
                    if (nif == null || !nif.isUp() || nif.isLoopback() || nif.isVirtual()) continue;
                    String nifName = nif.getName() != null ? nif.getName().toLowerCase(Locale.US) : "";
                    if (nifName.startsWith("tun") || nifName.startsWith("tap") || nifName.startsWith("ppp")
                        || nifName.startsWith("wg") || nifName.startsWith("p2p") || nifName.startsWith("rmnet")
                        || nifName.startsWith("ccmni") || nifName.startsWith("dummy") || nifName.startsWith("docker")
                        || nifName.startsWith("veth") || nifName.startsWith("sit")) {
                        continue;
                    }
                    boolean isLanName = nifName.startsWith("wlan") || nifName.startsWith("eth")
                        || nifName.startsWith("en") || nifName.startsWith("wl");
                    Enumeration<InetAddress> addrs = nif.getInetAddresses();
                    while (addrs.hasMoreElements()) {
                        InetAddress addr = addrs.nextElement();
                        if (!isPrivateLanIpv4(addr)) continue;
                        if (isLanName) {
                            return addr;
                        }
                        if (fallback == null) {
                            fallback = addr;
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            // Try WifiManager fallback below
        }
        if (preferredLan != null) return preferredLan;
        if (fallback != null) return fallback;

        try {
            WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null && wm.getConnectionInfo() != null) {
                int ipInt = wm.getConnectionInfo().getIpAddress();
                if (ipInt != 0) {
                    byte[] ipBytes = new byte[] {
                        (byte) (ipInt & 0xff),
                        (byte) ((ipInt >> 8) & 0xff),
                        (byte) ((ipInt >> 16) & 0xff),
                        (byte) ((ipInt >> 24) & 0xff)
                    };
                    InetAddress wifiIp = InetAddress.getByAddress(ipBytes);
                    if (isPrivateLanIpv4(wifiIp)) {
                        return wifiIp;
                    }
                }
            }
        } catch (Throwable ignored) {
            // Ignore
        }
        return null;
    }

    private static String escapeHtmlText(String input) {
        if (input == null) return "";
        StringBuilder out = new StringBuilder(input.length() + 16);
        for (int i = 0; i < input.length(); i++) {
            char c = input.charAt(i);
            switch (c) {
                case '&': out.append("&amp;"); break;
                case '<': out.append("&lt;"); break;
                case '>': out.append("&gt;"); break;
                case '"': out.append("&quot;"); break;
                case '\'': out.append("&#39;"); break;
                default:
                    if (c >= 32 && c != 127) out.append(c);
                    break;
            }
        }
        return out.toString();
    }

    private static String sanitizeUploadMetaText(String raw, int maxLen) {
        if (raw == null || raw.trim().isEmpty()) return "";
        StringBuilder clean = new StringBuilder();
        boolean prevSpace = true;
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (c == 9 || c == 10 || c == 13 || c == ' ') {
                if (!prevSpace) {
                    clean.append(' ');
                    prevSpace = true;
                }
            } else if (c >= 32 && c != 127) {
                clean.append(c);
                prevSpace = false;
            }
            if (clean.length() >= maxLen) break;
        }
        String out = clean.toString().trim();
        if (out.length() > maxLen) {
            out = out.substring(0, maxLen).trim();
        }
        return out;
    }

    private String readQrAssetTemplate(String fileName) {
        String cached = qrAssetTemplateCache.get(fileName);
        if (cached != null) {
            return cached;
        }
        try (InputStream is = getContext().getAssets().open("qr/" + fileName)) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            String loaded = new String(bos.toByteArray(), StandardCharsets.UTF_8);
            qrAssetTemplateCache.put(fileName, loaded);
            return loaded;
        } catch (Throwable ex) {
            return "<!doctype html><html><body style=\"background:#07080A;color:#F8FAFC;font-family:sans-serif;padding:20px;\">Companion template unavailable.</body></html>";
        }
    }

    private static final class ParsedHttpHead {
        final String method;
        final String path;
        final Map<String, String> headers;

        ParsedHttpHead(String method, String path, Map<String, String> headers) {
            this.method = method;
            this.path = path;
            this.headers = headers;
        }
    }

    private ParsedHttpHead readHttpRequestHead(InputStream rawIn, OutputStream out) throws Exception {
        ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
        int b;
        int headerLimit = 8192;
        boolean headersEnded = false;
        while (headerBuf.size() < headerLimit && (b = rawIn.read()) != -1) {
            headerBuf.write(b);
            int sz = headerBuf.size();
            byte[] arr = headerBuf.toByteArray();
            if (sz >= 4 && arr[sz - 4] == '\r' && arr[sz - 3] == '\n' && arr[sz - 2] == '\r' && arr[sz - 1] == '\n') {
                headersEnded = true;
                break;
            }
        }
        if (!headersEnded) {
            writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Malformed request");
            return null;
        }

        String headerText = new String(headerBuf.toByteArray(), StandardCharsets.ISO_8859_1);
        String[] lines = headerText.split("\\r\\n");
        if (lines.length == 0) {
            writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request");
            return null;
        }
        String[] reqParts = lines[0].split(" ");
        if (reqParts.length < 2) {
            writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request line");
            return null;
        }
        String method = reqParts[0].toUpperCase(Locale.US);
        String rawPath = reqParts[1];
        int qIdx = rawPath.indexOf('?');
        String path = qIdx >= 0 ? rawPath.substring(0, qIdx) : rawPath;

        Map<String, String> headers = new HashMap<>();
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            if (colon <= 0) continue;
            String hName = lines[i].substring(0, colon).trim().toLowerCase(Locale.US);
            String hVal = lines[i].substring(colon + 1).trim();
            headers.put(hName, hVal);
        }
        return new ParsedHttpHead(method, path, headers);
    }

    private boolean isExpectedSocketActive(ServerSocket expectedSocket) {
        synchronized (qrLock) {
            return qrServerSocket == expectedSocket;
        }
    }

    private void send100ContinueIfRequested(Map<String, String> headers, OutputStream out) throws Exception {
        String expectHeader = headers.get("expect");
        if (expectHeader != null && "100-continue".equalsIgnoreCase(expectHeader)) {
            out.write("HTTP/1.1 100 Continue\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            out.flush();
        }
    }

    private int parseIntHeader(Map<String, String> headers, String key) {
        String val = headers.get(key);
        if (val == null || val.isEmpty()) return 0;
        try {
            return Integer.parseInt(val);
        } catch (NumberFormatException ignored) {
            return -1;
        }
    }

    private String buildQrMobilePageHtml(String label, String token, boolean includeBackdropMeta) {
        String safeLabel = escapeHtmlText(label);
        String safePath = "/p/" + escapeHtmlText(token);
        String extraFieldsHtml = includeBackdropMeta
            ? "<div class=\"fields\">"
              + "<input id=\"mt\" class=\"field\" type=\"text\" maxlength=\"80\" placeholder=\"Title (optional)\" aria-label=\"Title\">"
              + "<input id=\"ma\" class=\"field\" type=\"text\" maxlength=\"64\" placeholder=\"Author (optional)\" aria-label=\"Author\">"
              + "<input id=\"mb\" class=\"field\" type=\"text\" maxlength=\"48\" placeholder=\"Album (optional, e.g. Autumn)\" aria-label=\"Album\">"
              + "</div>"
            : "";
        return readQrAssetTemplate("qr-paste.html")
            .replace("{{SAFE_LABEL}}", safeLabel)
            .replace("{{SAFE_PATH}}", safePath)
            .replace("{{EXTRA_FIELDS_HTML}}", extraFieldsHtml);
    }

    private void writeHttpResponse(OutputStream out, int code, String statusText, String contentType, String body) throws Exception {
        writeHttpResponse(out, code, statusText, contentType, body, null);
    }

    private void writeHttpResponse(OutputStream out, int code, String statusText, String contentType, String body, String extraHeader) throws Exception {
        byte[] bodyBytes = body.getBytes(StandardCharsets.UTF_8);
        writeHttpBytesResponse(out, code, statusText, contentType, bodyBytes, extraHeader);
    }

    private void writeHttpBytesResponse(OutputStream out, int code, String statusText, String contentType, byte[] bodyBytes) throws Exception {
        writeHttpBytesResponse(out, code, statusText, contentType, bodyBytes, null);
    }

    private void writeHttpBytesResponse(OutputStream out, int code, String statusText, String contentType, byte[] bodyBytes, String extraHeader) throws Exception {
        String extra = (extraHeader != null && !extraHeader.isEmpty()) ? (extraHeader + "\r\n") : "";
        String headers = "HTTP/1.1 " + code + " " + statusText + "\r\n"
            + "Content-Type: " + contentType + "\r\n"
            + "Content-Length: " + bodyBytes.length + "\r\n"
            + "Cache-Control: no-store\r\n"
            + "X-Content-Type-Options: nosniff\r\n"
            + "X-Frame-Options: DENY\r\n"
            + "Referrer-Policy: no-referrer\r\n"
            + extra
            + "Connection: close\r\n\r\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        out.write(bodyBytes);
        out.flush();
    }

    private void handleQrSocketClient(Socket client, ServerSocket expectedSocket, String expectedToken, String label, boolean includeBackdropMeta) {
        try {
            client.setSoTimeout(30000);
            InputStream rawIn = new BufferedInputStream(client.getInputStream());
            OutputStream out = client.getOutputStream();

            ParsedHttpHead head = readHttpRequestHead(rawIn, out);
            if (head == null) return;

            String expectedPath = "/p/" + expectedToken;
            if (!isMatchingSessionPath(head.path, expectedPath)) {
                writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "Invalid or expired QR session.");
                return;
            }

            if ("GET".equals(head.method)) {
                if (!isExpectedSocketActive(expectedSocket)) {
                    writeHttpResponse(out, 410, "Gone", "text/plain; charset=utf-8", "TV QR dialog was closed.");
                    return;
                }
                writeHttpResponse(out, 200, "OK", "text/html; charset=utf-8", buildQrMobilePageHtml(label, expectedToken, includeBackdropMeta));
                return;
            }

            if (!"POST".equals(head.method)) {
                writeHttpResponse(out, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method not allowed");
                return;
            }

            int contentLength = parseIntHeader(head.headers, "content-length");
            String contentType = head.headers.containsKey("content-type")
                ? head.headers.get("content-type").toLowerCase(Locale.US)
                : "";
            send100ContinueIfRequested(head.headers, out);

            if (contentLength <= 0 || contentLength > 8192) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Invalid payload size.\"}");
                return;
            }

            byte[] bodyBytes = new byte[contentLength];
            int readTotal = 0;
            while (readTotal < contentLength) {
                int r = rawIn.read(bodyBytes, readTotal, contentLength - readTotal);
                if (r == -1) break;
                readTotal += r;
            }
            String bodyStr = new String(bodyBytes, 0, readTotal, StandardCharsets.UTF_8);

            String submittedUrl = "";
            String submittedTitle = "";
            String submittedAuthor = "";
            String submittedAlbum = "";
            if (contentType.contains("application/json")) {
                try {
                    JSONObject obj = new JSONObject(bodyStr);
                    submittedUrl = obj.optString("url", "");
                    if (includeBackdropMeta) {
                        submittedTitle = obj.optString("title", "");
                        submittedAuthor = obj.optString("author", "");
                        submittedAlbum = obj.optString("album", "");
                    }
                } catch (Throwable ignored) {
                    submittedUrl = "";
                }
            } else {
                for (String pair : bodyStr.split("&")) {
                    int eq = pair.indexOf('=');
                    if (eq <= 0) continue;
                    String k = pair.substring(0, eq);
                    String v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                    if ("url".equals(k)) {
                        submittedUrl = v;
                    } else if (includeBackdropMeta && "title".equals(k)) {
                        submittedTitle = v;
                    } else if (includeBackdropMeta && "author".equals(k)) {
                        submittedAuthor = v;
                    } else if (includeBackdropMeta && "album".equals(k)) {
                        submittedAlbum = v;
                    }
                }
            }

            submittedUrl = submittedUrl != null ? submittedUrl.trim() : "";
            boolean validScheme = submittedUrl.toLowerCase(Locale.US).startsWith("https://")
                || submittedUrl.toLowerCase(Locale.US).startsWith("http://");
            boolean hasControl = false;
            for (int i = 0; i < submittedUrl.length(); i++) {
                if (submittedUrl.charAt(i) < 32 || submittedUrl.charAt(i) == 127) {
                    hasControl = true;
                    break;
                }
            }

            if (!validScheme || hasControl || submittedUrl.length() > 2048 || submittedUrl.contains(" ")) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Enter a valid http:// or https:// URL without spaces.\"}");
                return;
            }

            if (!isExpectedSocketActive(expectedSocket)) {
                writeHttpResponse(out, 410, "Gone", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"TV QR dialog was closed.\"}");
                return;
            }

            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", "{\"ok\":true}");

            final String finalUrl = submittedUrl;
            JSObject eventData = new JSObject();
            eventData.put("token", expectedToken);
            eventData.put("url", finalUrl);
            if (includeBackdropMeta) {
                eventData.put("title", sanitizeUploadMetaText(submittedTitle, 80));
                eventData.put("author", sanitizeUploadMetaText(submittedAuthor, 64));
                eventData.put("album", sanitizeUploadMetaText(submittedAlbum, 48));
            }
            notifyListeners("qrPasteReceived", eventData);
        } catch (Throwable ignored) {
            // Client timed out or disconnected
        } finally {
            try {
                client.close();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    @PluginMethod
    public void startQrPasteSession(PluginCall call) {
        stopQrPasteInternal();

        String rawLabel = call.getString("fieldLabel", "URL");
        final String cleanLabel = (rawLabel == null || rawLabel.trim().isEmpty())
            ? "URL"
            : rawLabel.trim().substring(0, Math.min(rawLabel.trim().length(), 48));
        final boolean includeBackdropMeta = Boolean.TRUE.equals(call.getBoolean("includeBackdropMeta", false));

        InetAddress lanAddr = resolveLocalLanIpv4();
        if (lanAddr == null) {
            call.reject("No active Wi-Fi or Ethernet IPv4 address found.");
            return;
        }

        try {
            final ServerSocket server = new ServerSocket(0, 32, lanAddr);
            server.setReuseAddress(true);
            server.setSoTimeout(1500);
            final String token = generateQrToken();
            final int port = server.getLocalPort();
            final String hostIp = lanAddr.getHostAddress();
            final String sessionUrl = "http://" + hostIp + ":" + port + "/p/" + token;

            Thread worker = new Thread(() -> {
                while (!Thread.currentThread().isInterrupted() && !server.isClosed()) {
                    try {
                        final Socket client = server.accept();
                        submitQrClientTask(client, () -> handleQrSocketClient(client, server, token, cleanLabel, includeBackdropMeta));
                    } catch (SocketTimeoutException ignored) {
                        // Loop check
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "TvQrPasteServer");
            worker.setDaemon(true);

            synchronized (qrLock) {
                qrServerSocket = server;
                qrServerThread = worker;
            }
            acquireQrWifiLock();
            worker.start();

            JSObject res = new JSObject();
            res.put("url", sessionUrl);
            res.put("token", token);
            res.put("ip", hostIp);
            res.put("port", port);
            call.resolve(res);
        } catch (Exception ex) {
            stopQrPasteInternal();
            call.reject("Unable to start local QR paste server", ex);
        }
    }

    @PluginMethod
    public void stopQrPasteSession(PluginCall call) {
        stopQrPasteInternal();
        call.resolve();
    }

    private File getQrUploadsDir() {
        File dir = new File(getContext().getCacheDir(), "qr_uploads");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private void cleanupStaleQrUploads(long maxAgeMs) {
        try {
            File dir = new File(getContext().getCacheDir(), "qr_uploads");
            if (!dir.exists() || !dir.isDirectory()) return;
            File[] files = dir.listFiles();
            if (files == null) return;
            long now = System.currentTimeMillis();
            for (File f : files) {
                if (f != null && f.isFile() && (maxAgeMs <= 0L || (now - f.lastModified()) > maxAgeMs)) {
                    f.delete();
                }
            }
        } catch (Throwable ignored) {
            // Ignore cleanup issues
        }
    }

    private String resolveSafeImageMime(String contentType, byte[] data, int len) {
        if (data == null || len < 4) return null;
        int b0 = data[0] & 0xff;
        int b1 = data[1] & 0xff;
        int b2 = data[2] & 0xff;
        int b3 = data[3] & 0xff;

        if (b0 == 0xFF && b1 == 0xD8 && b2 == 0xFF) return "image/jpeg";
        if (b0 == 0x89 && b1 == 0x50 && b2 == 0x4E && b3 == 0x47) return "image/png";
        if (b0 == 0x47 && b1 == 0x49 && b2 == 0x46 && b3 == 0x38) return "image/gif";
        if (b0 == 0x42 && b1 == 0x4D) return "image/bmp";
        if (len >= 12 && b0 == 0x52 && b1 == 0x49 && b2 == 0x46 && b3 == 0x46
            && (data[8] & 0xff) == 0x57 && (data[9] & 0xff) == 0x45 && (data[10] & 0xff) == 0x42 && (data[11] & 0xff) == 0x50) {
            return "image/webp";
        }
        if (len >= 12 && (data[4] & 0xff) == 0x66 && (data[5] & 0xff) == 0x74 && (data[6] & 0xff) == 0x79 && (data[7] & 0xff) == 0x70) {
            String brand = new String(data, 8, 4, StandardCharsets.US_ASCII).toLowerCase(Locale.US);
            if ("avif".equals(brand) || "avis".equals(brand)) return "image/avif";
            if ("heic".equals(brand) || "heix".equals(brand) || "hevc".equals(brand)
                || "mif1".equals(brand) || "msf1".equals(brand) || "heif".equals(brand)) {
                return "image/heic";
            }
            if (contentType != null && contentType.startsWith("image/")) {
                return contentType;
            }
        }
        return null;
    }

    private String extensionForMime(String mime) {
        if ("image/png".equals(mime)) return "png";
        if ("image/webp".equals(mime)) return "webp";
        if ("image/gif".equals(mime)) return "gif";
        if ("image/bmp".equals(mime)) return "bmp";
        if ("image/avif".equals(mime)) return "avif";
        if ("image/heic".equals(mime) || "image/heif".equals(mime)) return "heic";
        return "jpg";
    }

    private String sanitizeUploadDisplayName(String rawHeader, String fallbackExt) {
        String name = "";
        if (rawHeader != null && !rawHeader.trim().isEmpty()) {
            try {
                name = URLDecoder.decode(rawHeader.trim(), "UTF-8");
            } catch (Throwable ignored) {
                name = rawHeader.trim();
            }
        }
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (slash >= 0) {
            name = name.substring(slash + 1);
        }
        StringBuilder clean = new StringBuilder();
        for (int i = 0; i < name.length() && clean.length() < 80; i++) {
            char c = name.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                || c == '.' || c == '_' || c == '-' || c == ' ') {
                clean.append(c);
            } else if (c >= 32) {
                clean.append('_');
            }
        }
        String result = clean.toString().trim();
        if (result.isEmpty() || ".".equals(result) || "..".equals(result)) {
            return "Phone Photo." + fallbackExt;
        }
        return result;
    }

    private String decodeHeaderMeta(String rawHeader, int maxLen) {
        if (rawHeader == null || rawHeader.trim().isEmpty()) return "";
        String decoded = rawHeader.trim();
        try {
            decoded = URLDecoder.decode(decoded, "UTF-8");
        } catch (Throwable ignored) {
            // Fall back to raw trimmed header
        }
        return sanitizeUploadMetaText(decoded, maxLen);
    }

    private String buildQrPhotoUploadPageHtml(String token, String defaultAlbum) {
        String safePath = "/upload/" + escapeHtmlText(token);
        String safeDefaultAlbum = escapeHtmlText(defaultAlbum);
        return readQrAssetTemplate("qr-photo-upload.html")
            .replace("{{SAFE_PATH}}", safePath)
            .replace("{{SAFE_DEFAULT_ALBUM}}", safeDefaultAlbum);
    }

    private String readAsciiLineFromStream(InputStream in, int maxLen) throws Exception {
        ByteArrayOutputStream lineBuf = new ByteArrayOutputStream();
        int prev = -1;
        int c;
        while (lineBuf.size() < maxLen && (c = in.read()) != -1) {
            if (prev == '\r' && c == '\n') {
                byte[] arr = lineBuf.toByteArray();
                return new String(arr, 0, Math.max(0, arr.length - 1), StandardCharsets.US_ASCII);
            }
            lineBuf.write(c);
            prev = c;
        }
        return null;
    }

    private void handleQrPhotoSocketClient(Socket client, ServerSocket expectedSocket, String expectedToken, String defaultAlbum) {
        File tempPartFile = null;
        File finalOutFile = null;
        try {
            client.setSoTimeout(120000);
            InputStream rawIn = new BufferedInputStream(client.getInputStream(), 32768);
            OutputStream out = client.getOutputStream();

            ParsedHttpHead head = readHttpRequestHead(rawIn, out);
            if (head == null) return;

            String expectedPath = "/upload/" + expectedToken;
            if (!isMatchingSessionPath(head.path, expectedPath)) {
                writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "Invalid or expired QR upload session.");
                return;
            }

            if ("GET".equals(head.method)) {
                if (!isExpectedSocketActive(expectedSocket)) {
                    writeHttpResponse(out, 410, "Gone", "text/plain; charset=utf-8", "TV QR dialog was closed.");
                    return;
                }
                writeHttpResponse(out, 200, "OK", "text/html; charset=utf-8", buildQrPhotoUploadPageHtml(expectedToken, defaultAlbum));
                return;
            }

            if (!"POST".equals(head.method)) {
                writeHttpResponse(out, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method not allowed");
                return;
            }

            if (qrUploadCount.get() >= 200) {
                writeHttpResponse(out, 429, "Too Many Requests", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Session upload limit (200 photos) reached. Reopen QR dialog to add more.\"}");
                return;
            }

            long contentLength = -1;
            String rawLen = head.headers.get("content-length");
            if (rawLen != null) {
                try {
                    contentLength = Long.parseLong(rawLen);
                } catch (NumberFormatException ignored) {
                    contentLength = -2;
                }
            }
            String transferEncoding = head.headers.containsKey("transfer-encoding")
                ? head.headers.get("transfer-encoding").toLowerCase(Locale.US)
                : "";
            String contentType = head.headers.containsKey("content-type")
                ? head.headers.get("content-type").toLowerCase(Locale.US)
                : "";
            String fileNameHeader = head.headers.getOrDefault("x-file-name", "");
            String photoTitleHeader = head.headers.getOrDefault("x-photo-title", "");
            String photoAuthorHeader = head.headers.getOrDefault("x-photo-author", "");
            boolean hasAlbumHeader = head.headers.containsKey("x-photo-album");
            String photoAlbumHeader = head.headers.getOrDefault("x-photo-album", "");
            String photoDescriptionHeader = head.headers.getOrDefault("x-photo-description", "");
            String photoLocationHeader = head.headers.getOrDefault("x-photo-location", "");
            String photoCoordsHeader = head.headers.getOrDefault("x-photo-coords", "");

            send100ContinueIfRequested(head.headers, out);

            boolean isChunked = transferEncoding.contains("chunked");
            long maxBytes = 50L * 1024L * 1024L;
            if (!isChunked && (contentLength <= 0 || contentLength > maxBytes)) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Each photo must be under 50 MB.\"}");
                return;
            }

            File dir = getQrUploadsDir();
            String dirCanonical = dir.getCanonicalPath();
            long seq = qrUploadSeq.incrementAndGet();
            tempPartFile = new File(dir, "qr_part_" + System.currentTimeMillis() + "_" + seq + ".tmp");
            if (!tempPartFile.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Invalid destination path.\"}");
                return;
            }

            byte[] headBuf = new byte[64];
            int headLen = 0;
            long totalWritten = 0L;
            byte[] ioBuf = new byte[32768];
            boolean bodyTooLarge = false;
            boolean incompleteBody = false;

            try (FileOutputStream fos = new FileOutputStream(tempPartFile)) {
                if (isChunked) {
                    while (true) {
                        String sizeLine = readAsciiLineFromStream(rawIn, 128);
                        if (sizeLine == null) {
                            incompleteBody = true;
                            break;
                        }
                        int semi = sizeLine.indexOf(';');
                        String hexPart = (semi >= 0 ? sizeLine.substring(0, semi) : sizeLine).trim();
                        if (hexPart.isEmpty()) {
                            incompleteBody = true;
                            break;
                        }
                        long chunkLen;
                        try {
                            chunkLen = Long.parseLong(hexPart, 16);
                        } catch (NumberFormatException ex) {
                            incompleteBody = true;
                            break;
                        }
                        if (chunkLen < 0) {
                            incompleteBody = true;
                            break;
                        }
                        if (chunkLen == 0L) {
                            // Consume optional trailer lines until empty line
                            String trailer;
                            while ((trailer = readAsciiLineFromStream(rawIn, 512)) != null && !trailer.isEmpty()) {
                                // Drain trailers
                            }
                            break;
                        }
                        if (totalWritten + chunkLen > maxBytes) {
                            bodyTooLarge = true;
                            break;
                        }
                        long remainingChunk = chunkLen;
                        while (remainingChunk > 0) {
                            int toRead = (int) Math.min(ioBuf.length, remainingChunk);
                            int r = rawIn.read(ioBuf, 0, toRead);
                            if (r == -1) {
                                incompleteBody = true;
                                break;
                            }
                            if (headLen < headBuf.length) {
                                int copyHead = Math.min(r, headBuf.length - headLen);
                                System.arraycopy(ioBuf, 0, headBuf, headLen, copyHead);
                                headLen += copyHead;
                            }
                            fos.write(ioBuf, 0, r);
                            totalWritten += r;
                            remainingChunk -= r;
                        }
                        if (incompleteBody) break;
                        // Trailing CRLF after chunk data
                        int c1 = rawIn.read();
                        int c2 = rawIn.read();
                        if (c1 != '\r' || c2 != '\n') {
                            incompleteBody = true;
                            break;
                        }
                    }
                } else {
                    long remaining = contentLength;
                    while (remaining > 0) {
                        int toRead = (int) Math.min(ioBuf.length, remaining);
                        int r = rawIn.read(ioBuf, 0, toRead);
                        if (r == -1) {
                            incompleteBody = true;
                            break;
                        }
                        if (headLen < headBuf.length) {
                            int copyHead = Math.min(r, headBuf.length - headLen);
                            System.arraycopy(ioBuf, 0, headBuf, headLen, copyHead);
                            headLen += copyHead;
                        }
                        fos.write(ioBuf, 0, r);
                        totalWritten += r;
                        remaining -= r;
                    }
                }
                fos.flush();
            }

            if (bodyTooLarge || totalWritten > maxBytes) {
                tempPartFile.delete();
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Each photo must be under 50 MB.\"}");
                return;
            }
            if (incompleteBody || totalWritten <= 0 || (!isChunked && totalWritten != contentLength)) {
                tempPartFile.delete();
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Incomplete image upload.\"}");
                return;
            }

            String safeMime = resolveSafeImageMime(contentType, headBuf, headLen);
            if (safeMime == null) {
                tempPartFile.delete();
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Unsupported image format.\"}");
                return;
            }

            int slot = qrUploadCount.incrementAndGet();
            if (slot > 200) {
                tempPartFile.delete();
                writeHttpResponse(out, 429, "Too Many Requests", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Session upload limit (200 photos) reached. Reopen QR dialog to add more.\"}");
                return;
            }

            String ext = extensionForMime(safeMime);
            String displayName = sanitizeUploadDisplayName(fileNameHeader, ext);
            String cleanTitle = decodeHeaderMeta(photoTitleHeader, 80);
            String cleanAuthor = decodeHeaderMeta(photoAuthorHeader, 64);
            String cleanAlbum = hasAlbumHeader ? decodeHeaderMeta(photoAlbumHeader, 48) : defaultAlbum;
            String cleanDescription = decodeHeaderMeta(photoDescriptionHeader, 320);
            String cleanLocation = decodeHeaderMeta(photoLocationHeader, 100);
            String cleanCoords = decodeHeaderMeta(photoCoordsHeader, 64);
            finalOutFile = new File(dir, "qr_" + System.currentTimeMillis() + "_" + seq + "." + ext);
            if (!finalOutFile.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                tempPartFile.delete();
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Invalid destination path.\"}");
                return;
            }

            if (!tempPartFile.renameTo(finalOutFile)) {
                try (FileInputStream fis = new FileInputStream(tempPartFile);
                     FileOutputStream fos2 = new FileOutputStream(finalOutFile)) {
                    int nr;
                    while ((nr = fis.read(ioBuf)) != -1) {
                        fos2.write(ioBuf, 0, nr);
                    }
                    fos2.flush();
                }
                tempPartFile.delete();
            }
            tempPartFile = null;

            if (!isExpectedSocketActive(expectedSocket)) {
                finalOutFile.delete();
                writeHttpResponse(out, 410, "Gone", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"TV QR dialog was closed.\"}");
                return;
            }

            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", "{\"ok\":true}");

            JSObject eventData = new JSObject();
            eventData.put("token", expectedToken);
            eventData.put("filePath", finalOutFile.getAbsolutePath());
            eventData.put("fileName", displayName);
            eventData.put("mimeType", safeMime);
            eventData.put("title", cleanTitle);
            eventData.put("author", cleanAuthor);
            eventData.put("album", cleanAlbum);
            eventData.put("description", cleanDescription);
            eventData.put("locationLabel", cleanLocation);
            eventData.put("coords", cleanCoords);
            notifyListeners("qrPhotoUploaded", eventData);
        } catch (Throwable ignored) {
            if (tempPartFile != null && tempPartFile.exists()) {
                tempPartFile.delete();
            }
            if (finalOutFile != null && finalOutFile.exists()) {
                finalOutFile.delete();
            }
        } finally {
            try {
                client.close();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    @PluginMethod
    public void startQrPhotoUploadSession(PluginCall call) {
        stopQrPasteInternal();
        cleanupStaleQrUploads(15L * 60L * 1000L);

        final String cleanDefaultAlbum = sanitizeUploadMetaText(call.getString("defaultAlbum", ""), 48);

        InetAddress lanAddr = resolveLocalLanIpv4();
        if (lanAddr == null) {
            call.reject("No active Wi-Fi or Ethernet IPv4 address found.");
            return;
        }

        try {
            final ServerSocket server = new ServerSocket(0, 32, lanAddr);
            server.setReuseAddress(true);
            server.setSoTimeout(1500);
            final String token = generateQrToken();
            final int port = server.getLocalPort();
            final String hostIp = lanAddr.getHostAddress();
            final String sessionUrl = "http://" + hostIp + ":" + port + "/upload/" + token;

            Thread worker = new Thread(() -> {
                while (!Thread.currentThread().isInterrupted() && !server.isClosed()) {
                    try {
                        final Socket client = server.accept();
                        submitQrClientTask(client, () -> handleQrPhotoSocketClient(client, server, token, cleanDefaultAlbum));
                    } catch (SocketTimeoutException ignored) {
                        // Loop check
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "TvQrPhotoUploadServer");
            worker.setDaemon(true);

            synchronized (qrLock) {
                qrServerSocket = server;
                qrServerThread = worker;
                qrUploadCount.set(0);
            }
            acquireQrWifiLock();
            worker.start();

            JSObject res = new JSObject();
            res.put("url", sessionUrl);
            res.put("token", token);
            res.put("ip", hostIp);
            res.put("port", port);
            call.resolve(res);
        } catch (Exception ex) {
            stopQrPasteInternal();
            call.reject("Unable to start local QR photo upload server", ex);
        }
    }

    @PluginMethod
    public void stopQrPhotoUploadSession(PluginCall call) {
        stopQrPasteInternal();
        call.resolve();
    }

    @PluginMethod
    public void consumeQrUploadedFile(PluginCall call) {
        String rawPath = call.getString("filePath", "");
        if (rawPath != null && !rawPath.trim().isEmpty()) {
            try {
                File dir = getQrUploadsDir();
                String dirCanonical = dir.getCanonicalPath();
                File target = new File(rawPath);
                if (target.exists() && target.isFile() && target.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                    target.delete();
                }
            } catch (Throwable ignored) {
                // Ignore delete errors
            }
        }
        call.resolve();
    }

    private String sanitizeWeatherTagCode(String raw) {
        if (raw == null) return null;
        String clean = raw.trim().toLowerCase(Locale.US);
        if ("none".equals(clean) || "clear".equals(clean) || "cloudy".equals(clean)
            || "rainy".equals(clean) || "stormy".equals(clean)
            || "snowy".equals(clean) || "foggy".equals(clean)) {
            return clean;
        }
        return null;
    }

    private boolean isSafeRemoteHttpUrl(String rawUrl) {
        if (rawUrl == null) return false;
        String trimmed = rawUrl.trim();
        String lower = trimmed.toLowerCase(Locale.US);
        if (!(lower.startsWith("https://") || lower.startsWith("http://"))) return false;
        if (trimmed.length() < 10 || trimmed.length() > 2048 || trimmed.contains(" ")) return false;
        for (int i = 0; i < trimmed.length(); i++) {
            char c = trimmed.charAt(i);
            if (c < 32 || c == 127) return false;
        }
        return true;
    }

    private String sanitizeSearchSourceName(String raw) {
        if (raw == null) return null;
        String clean = raw.trim();
        if ("Wikimedia Commons".equals(clean)
            || "Openverse".equals(clean)
            || "Poly Haven".equals(clean)
            || "NASA Archive".equals(clean)
            || "Cleveland Museum".equals(clean)
            || "Art Institute of Chicago".equals(clean)) {
            return clean;
        }
        return null;
    }

    private static final Pattern QR_HARD_EXPLICIT_PATTERN = Pattern.compile(
        "(?i)\\b({{SF_HARD_JAVA}})\\b"
    );

    private static final Pattern QR_NUDITY_PATTERN = Pattern.compile(
        "(?i)\\b({{SF_NUDE_JAVA}})\\b"
    );

    private static final Pattern QR_PHOTO_MARKER_PATTERN = Pattern.compile(
        "(?i)\\b({{SF_PHOTO_JAVA}})\\b"
    );

    private static final Pattern QR_CLASSICAL_ART_PATTERN = Pattern.compile(
        "(?i)\\b({{SF_ART_JAVA}})\\b"
    );

    private static final Pattern QR_PHOTO_QUERY_INTENT_PATTERN = Pattern.compile(
        "(?i)\\b({{SF_PHOTO_INTENT_JAVA}})\\b"
    );

    private String normalizeSafetyTokens(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        String decoded = raw.replaceAll("<[^>]+>", " ");
        try {
            if (decoded.indexOf('%') >= 0) {
                decoded = URLDecoder.decode(decoded.replace("+", "%2B"), "UTF-8");
            }
        } catch (Throwable ignored) {
            // Ignore malformed URL escapes
        }
        String folded = java.text.Normalizer.normalize(decoded.toLowerCase(Locale.US), java.text.Normalizer.Form.NFKD)
            .replaceAll("[\\u0300-\\u036f]", "");
        return folded.replaceAll("[_/.|,;:()\\[\\]{}#?&=+'\"!-]+", " ").replaceAll("\\s+", " ").trim();
    }

    private boolean isUnsafeQrQuery(String rawQuery) {
        String norm = normalizeSafetyTokens(rawQuery);
        if (norm.isEmpty()) return false;
        if (QR_HARD_EXPLICIT_PATTERN.matcher(norm).find()) return true;
        if (QR_NUDITY_PATTERN.matcher(norm).find()) {
            return !(QR_CLASSICAL_ART_PATTERN.matcher(norm).find()
                && !QR_PHOTO_QUERY_INTENT_PATTERN.matcher(norm).find());
        }
        return false;
    }

    private boolean isUnsafeQrCandidate(String title, String url, String sourceUrl, String creator) {
        String combined = normalizeSafetyTokens((title != null ? title : "") + " " + (url != null ? url : "") + " " + (sourceUrl != null ? sourceUrl : "") + " " + (creator != null ? creator : ""));
        if (combined.isEmpty()) return false;
        if (QR_HARD_EXPLICIT_PATTERN.matcher(combined).find()) return true;
        if (!QR_NUDITY_PATTERN.matcher(combined).find()) return false;
        if (QR_PHOTO_MARKER_PATTERN.matcher(combined).find()) return true;
        return !QR_CLASSICAL_ART_PATTERN.matcher(combined).find();
    }

    private String buildDefaultSourcesJsArray(JSArray rawSources) {
        String[] all = new String[] {
            "Wikimedia Commons",
            "Openverse",
            "Poly Haven",
            "NASA Archive",
            "Cleveland Museum",
            "Art Institute of Chicago"
        };
        if (rawSources == null || rawSources.length() == 0) {
            StringBuilder sb = new StringBuilder("[");
            for (int i = 0; i < all.length; i++) {
                if (i > 0) sb.append(',');
                sb.append('"').append(all[i]).append('"');
            }
            sb.append(']');
            return sb.toString();
        }
        List<String> valid = new ArrayList<>();
        for (int i = 0; i < rawSources.length(); i++) {
            String s = sanitizeSearchSourceName(rawSources.optString(i, ""));
            if (s != null && !valid.contains(s)) {
                valid.add(s);
            }
        }
        if (valid.isEmpty()) {
            return buildDefaultSourcesJsArray(null);
        }
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < valid.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append('"').append(valid.get(i)).append('"');
        }
        sb.append(']');
        return sb.toString();
    }

    private String buildQrImageSearchHtml(String token, String defaultAlbum, String defaultQuery, String defaultSourcesJs) {
        String safePath = "/s/" + escapeHtmlText(token);
        String safeAlbum = escapeHtmlText(defaultAlbum != null ? defaultAlbum : "");
        String safeQuery = escapeHtmlText(defaultQuery != null ? defaultQuery : "");
        String safeSourcesJs = (defaultSourcesJs != null && !defaultSourcesJs.isEmpty())
            ? defaultSourcesJs
            : "['Wikimedia Commons','Openverse','Poly Haven','NASA Archive','Cleveland Museum','Art Institute of Chicago']";
        return readQrAssetTemplate("qr-image-search.html")
            .replace("{{SAFE_PATH}}", safePath)
            .replace("{{SAFE_ALBUM}}", safeAlbum)
            .replace("{{SAFE_QUERY}}", safeQuery)
            .replace("{{SAFE_SOURCES_JS}}", safeSourcesJs);
    }

    private void handleQrImageSearchClient(Socket client, ServerSocket expectedSocket, String expectedToken, String defaultAlbum, String defaultQuery, String defaultSourcesJs) {
        try {
            client.setSoTimeout(30000);
            InputStream rawIn = new BufferedInputStream(client.getInputStream());
            OutputStream out = client.getOutputStream();

            ParsedHttpHead head = readHttpRequestHead(rawIn, out);
            if (head == null) return;

            String expectedPath = "/s/" + expectedToken;
            if (!isMatchingSessionPath(head.path, expectedPath)) {
                writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "Invalid or expired QR search session.");
                return;
            }

            if ("GET".equals(head.method)) {
                if (!isExpectedSocketActive(expectedSocket)) {
                    writeHttpResponse(out, 410, "Gone", "text/plain; charset=utf-8", "TV QR dialog was closed.");
                    return;
                }
                writeHttpResponse(out, 200, "OK", "text/html; charset=utf-8", buildQrImageSearchHtml(expectedToken, defaultAlbum, defaultQuery, defaultSourcesJs));
                return;
            }

            if (!"POST".equals(head.method)) {
                writeHttpResponse(out, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method not allowed");
                return;
            }

            int contentLength = parseIntHeader(head.headers, "content-length");
            send100ContinueIfRequested(head.headers, out);

            if (contentLength <= 0 || contentLength > 262144) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Invalid payload size.\"}");
                return;
            }

            byte[] bodyBytes = new byte[contentLength];
            int readTotal = 0;
            while (readTotal < contentLength) {
                int r = rawIn.read(bodyBytes, readTotal, contentLength - readTotal);
                if (r == -1) break;
                readTotal += r;
            }
            String bodyStr = new String(bodyBytes, 0, readTotal, StandardCharsets.UTF_8);

            JSONObject obj = new JSONObject(bodyStr);
            String mode = obj.optString("mode", "query");
            String album = sanitizeUploadMetaText(obj.optString("album", defaultAlbum), 48);

            JSArray cleanWeatherTags = new JSArray();
            JSONArray rawTags = obj.optJSONArray("weatherTags");
            if (rawTags != null) {
                for (int i = 0; i < rawTags.length(); i++) {
                    String wt = sanitizeWeatherTagCode(rawTags.optString(i, ""));
                    if (wt != null) {
                        cleanWeatherTags.put(wt);
                    }
                }
            }
            if (cleanWeatherTags.length() == 0) {
                cleanWeatherTags.put("none");
            }

            JSObject eventData = new JSObject();
            eventData.put("token", expectedToken);
            eventData.put("album", album);
            eventData.put("weatherTags", cleanWeatherTags);

            if ("batch".equals(mode)) {
                JSONArray rawItems = obj.optJSONArray("items");
                if (rawItems == null || rawItems.length() == 0) {
                    writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Select at least one valid image.\"}");
                    return;
                }
                JSArray cleanItems = new JSArray();
                int limit = Math.min(rawItems.length(), 96);
                for (int i = 0; i < limit; i++) {
                    JSONObject item = rawItems.optJSONObject(i);
                    if (item == null) continue;
                    String url = item.optString("url", "").trim();
                    if (!isSafeRemoteHttpUrl(url)) continue;
                    String urlLower = url.toLowerCase(Locale.US);
                    if (urlLower.contains("cdn.polyhaven.com/asset_img/primary/") || urlLower.contains("cdn.polyhaven.com/asset_img/thumbs/")) continue;
                    String srcUrl = item.optString("sourceUrl", "").trim();
                    if (!isSafeRemoteHttpUrl(srcUrl)) srcUrl = url;
                    String title = sanitizeUploadMetaText(item.optString("title", "Custom Backdrop"), 80);
                    String creator = sanitizeUploadMetaText(item.optString("creator", "Web Image"), 64);
                    String lic = sanitizeUploadMetaText(item.optString("licenseLabel", ""), 24);
                    if (isUnsafeQrCandidate(title, url, srcUrl, creator)) continue;
                    JSObject cleanObj = new JSObject();
                    cleanObj.put("url", url);
                    cleanObj.put("sourceUrl", srcUrl);
                    cleanObj.put("title", title.isEmpty() ? "Custom Backdrop" : title);
                    cleanObj.put("creator", creator.isEmpty() ? "Web Image" : creator);
                    if (!lic.isEmpty()) cleanObj.put("licenseLabel", lic);
                    cleanItems.put(cleanObj);
                }
                if (cleanItems.length() == 0) {
                    writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"No valid landscape images found.\"}");
                    return;
                }
                eventData.put("mode", "batch");
                eventData.put("items", cleanItems);
            } else {
                String cleanQuery = sanitizeUploadMetaText(obj.optString("query", ""), 100);
                if (cleanQuery.isEmpty()) {
                    writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Enter search keywords.\"}");
                    return;
                }
                if (isUnsafeQrQuery(cleanQuery)) {
                    writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"No landscape HD matches (1280×720+ at 16:9) found. Try broader keywords.\"}");
                    return;
                }
                eventData.put("mode", "query");
                eventData.put("query", cleanQuery);
                JSArray cleanSources = new JSArray();
                JSONArray rawSources = obj.optJSONArray("sources");
                if (rawSources != null) {
                    for (int i = 0; i < rawSources.length(); i++) {
                        String sn = sanitizeSearchSourceName(rawSources.optString(i, ""));
                        if (sn != null) {
                            cleanSources.put(sn);
                        }
                    }
                }
                if (cleanSources.length() > 0) {
                    eventData.put("sources", cleanSources);
                }
            }

            if (!isExpectedSocketActive(expectedSocket)) {
                writeHttpResponse(out, 410, "Gone", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"TV QR dialog was closed.\"}");
                return;
            }

            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", "{\"ok\":true}");
            notifyListeners("qrImageSearchReceived", eventData);
        } catch (Throwable ignored) {
            // Client timed out or disconnected
        } finally {
            try {
                client.close();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    @PluginMethod
    public void startQrImageSearchSession(PluginCall call) {
        stopQrPasteInternal();

        final String cleanDefaultAlbum = sanitizeUploadMetaText(call.getString("defaultAlbum", ""), 48);
        final String cleanDefaultQuery = sanitizeUploadMetaText(call.getString("defaultQuery", ""), 100);
        final String cleanDefaultSourcesJs = buildDefaultSourcesJsArray(call.getArray("defaultSources"));

        InetAddress lanAddr = resolveLocalLanIpv4();
        if (lanAddr == null) {
            call.reject("No active Wi-Fi or Ethernet IPv4 address found.");
            return;
        }

        try {
            final ServerSocket server = new ServerSocket(0, 32, lanAddr);
            server.setReuseAddress(true);
            server.setSoTimeout(1500);
            final String token = generateQrToken();
            final int port = server.getLocalPort();
            final String hostIp = lanAddr.getHostAddress();
            final String sessionUrl = "http://" + hostIp + ":" + port + "/s/" + token;

            Thread worker = new Thread(() -> {
                while (!Thread.currentThread().isInterrupted() && !server.isClosed()) {
                    try {
                        final Socket client = server.accept();
                        submitQrClientTask(client, () -> handleQrImageSearchClient(client, server, token, cleanDefaultAlbum, cleanDefaultQuery, cleanDefaultSourcesJs));
                    } catch (SocketTimeoutException ignored) {
                        // Loop check
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "TvQrImageSearchServer");
            worker.setDaemon(true);

            synchronized (qrLock) {
                qrServerSocket = server;
                qrServerThread = worker;
            }
            acquireQrWifiLock();
            worker.start();

            JSObject res = new JSObject();
            res.put("url", sessionUrl);
            res.put("token", token);
            res.put("ip", hostIp);
            res.put("port", port);
            call.resolve(res);
        } catch (Exception ex) {
            stopQrPasteInternal();
            call.reject("Unable to start local QR search server", ex);
        }
    }

    @PluginMethod
    public void stopQrImageSearchSession(PluginCall call) {
        stopQrPasteInternal();
        call.resolve();
    }

    private File getQrManageThumbsDir() {
        File dir = new File(getContext().getCacheDir(), "qr_manage_thumbs");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private void cleanupQrManageThumbs() {
        try {
            File dir = new File(getContext().getCacheDir(), "qr_manage_thumbs");
            if (!dir.exists() || !dir.isDirectory()) return;
            File[] files = dir.listFiles();
            if (files == null) return;
            for (File f : files) {
                if (f != null && f.isFile()) {
                    f.delete();
                }
            }
        } catch (Throwable ignored) {
            // Ignore cleanup errors
        }
    }

    private boolean isSafeQrThumbKey(String raw) {
        if (raw == null || raw.isEmpty() || raw.length() > 64) return false;
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            boolean ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
                || (c >= '0' && c <= '9') || c == '_' || c == '-';
            if (!ok) return false;
        }
        return true;
    }

    private String sanitizeManageId(String raw) {
        if (raw == null) return "";
        String t = raw.trim();
        if (t.isEmpty() || t.length() > 160) return "";
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            if (c < 32 || c == 127) return "";
        }
        return t;
    }

    private String buildQrManageLibraryHtml(String token) {
        String safeBase = "/m/" + escapeHtmlText(token);
        return readQrAssetTemplate("qr-manage-library.html")
            .replace("{{SAFE_BASE}}", safeBase);
    }

    private byte[] sha256Bytes(String value) {
        if (value == null) return null;
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return md.digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (Throwable ignored) {
            return null;
        }
    }

    private String extractCookieValue(Map<String, String> headers, String cookieName) {
        if (headers == null || cookieName == null || cookieName.isEmpty()) return null;
        String cookieHeader = headers.get("cookie");
        if (cookieHeader == null || cookieHeader.isEmpty()) return null;
        String[] parts = cookieHeader.split(";");
        for (String part : parts) {
            int eq = part.indexOf('=');
            if (eq <= 0) continue;
            String k = part.substring(0, eq).trim();
            if (cookieName.equals(k)) {
                return part.substring(eq + 1).trim();
            }
        }
        return null;
    }

    private boolean isValidQrManagePairCookie(Map<String, String> headers, byte[] expectedHash) {
        if (expectedHash == null) return false;
        String rawCookie = extractCookieValue(headers, QR_MANAGE_PAIR_COOKIE_NAME);
        if (rawCookie == null || rawCookie.isEmpty()) return false;
        byte[] actualHash = sha256Bytes(rawCookie);
        if (actualHash == null) return false;
        return MessageDigest.isEqual(actualHash, expectedHash);
    }

    private boolean isQrManageSameOriginOrCustomHeader(Map<String, String> headers) {
        if (headers == null) return false;
        String origin = headers.get("origin");
        String host = headers.get("host");
        if (origin != null && !origin.isEmpty()) {
            String normalizedOrigin = origin.trim().toLowerCase(Locale.US);
            int schemeEnd = normalizedOrigin.indexOf("://");
            if (schemeEnd >= 0) {
                normalizedOrigin = normalizedOrigin.substring(schemeEnd + 3);
            }
            int slashIdx = normalizedOrigin.indexOf('/');
            if (slashIdx >= 0) {
                normalizedOrigin = normalizedOrigin.substring(0, slashIdx);
            }
            if (host == null || host.isEmpty() || !normalizedOrigin.equals(host.trim().toLowerCase(Locale.US))) {
                return false;
            }
            return true;
        }
        String xrw = headers.get("x-requested-with");
        return xrw != null && "AmbientQR".equalsIgnoreCase(xrw.trim());
    }

    private boolean isQrManageSessionExpired(long nowMs) {
        long started = qrManageSessionStartedAt;
        long last = qrManageLastActivityAt;
        if (started <= 0L) return false;
        if (nowMs - started > QR_MANAGE_MAX_LIFETIME_MS) return true;
        return last > 0L && (nowMs - last > QR_MANAGE_IDLE_TIMEOUT_MS);
    }

    private boolean expireQrManageSessionIfNeeded(ServerSocket expectedSocket, String expectedToken) {
        if (expectedSocket == null || !isExpectedSocketActive(expectedSocket)) return false;
        String activeToken = qrManageActiveToken;
        if (activeToken == null || !activeToken.equals(expectedToken)) return false;
        if (!isQrManageSessionExpired(System.currentTimeMillis())) return false;
        stopQrPasteInternal();
        JSObject evt = new JSObject();
        evt.put("token", expectedToken);
        evt.put("reason", "timeout");
        notifyListeners("qrLibraryManageFinished", evt);
        return true;
    }

    private void handleQrManageLibraryClient(Socket client, ServerSocket expectedSocket, String expectedToken) {
        try {
            client.setSoTimeout(30000);
            InputStream rawIn = new BufferedInputStream(client.getInputStream());
            OutputStream out = client.getOutputStream();

            ParsedHttpHead head = readHttpRequestHead(rawIn, out);
            if (head == null) return;

            String prefix = "/m/" + expectedToken;
            String actualPrefix = head.path != null && head.path.length() >= prefix.length()
                ? head.path.substring(0, prefix.length())
                : "";
            if (!isMatchingSessionPath(actualPrefix, prefix)
                || (head.path.length() > prefix.length() && head.path.charAt(prefix.length()) != '/')) {
                writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "Invalid or expired QR manage session.");
                return;
            }
            String subPath = head.path.substring(prefix.length());

            if (!isExpectedSocketActive(expectedSocket)) {
                String msg = "POST".equals(head.method)
                    ? "{\"ok\":false,\"error\":\"TV session was closed.\"}"
                    : "TV QR session was closed.";
                String ct = "POST".equals(head.method) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8";
                writeHttpResponse(out, 410, "Gone", ct, msg);
                return;
            }

            if (expireQrManageSessionIfNeeded(expectedSocket, expectedToken)) {
                String msg = "POST".equals(head.method)
                    ? "{\"ok\":false,\"error\":\"Session expired on TV.\"}"
                    : "Session expired on TV. Scan a new QR code to continue.";
                String ct = "POST".equals(head.method) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8";
                writeHttpResponse(out, 410, "Gone", ct, msg);
                return;
            }

            if ("GET".equals(head.method)) {
                if (subPath.isEmpty() || "/".equals(subPath)) {
                    String setCookieHeader = null;
                    boolean newlyPaired = false;
                    synchronized (qrManageStateLock) {
                        if (qrManagePairedHash == null) {
                            String pairSecret = generateQrToken();
                            byte[] secretHash = sha256Bytes(pairSecret);
                            if (secretHash == null) {
                                writeHttpResponse(out, 500, "Internal Server Error", "text/plain; charset=utf-8", "Unable to pair device.");
                                return;
                            }
                            qrManagePairedHash = secretHash;
                            qrManageLastActivityAt = System.currentTimeMillis();
                            setCookieHeader = "Set-Cookie: " + QR_MANAGE_PAIR_COOKIE_NAME + "=" + pairSecret
                                + "; Path=" + prefix + "; HttpOnly; SameSite=Strict";
                            newlyPaired = true;
                        } else if (!isValidQrManagePairCookie(head.headers, qrManagePairedHash)) {
                            writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "This QR editing session is locked to another device. Tap New QR on the TV to connect a different phone.");
                            return;
                        } else {
                            qrManageLastActivityAt = System.currentTimeMillis();
                        }
                    }
                    if (newlyPaired) {
                        JSObject pairEvt = new JSObject();
                        pairEvt.put("token", expectedToken);
                        pairEvt.put("paired", true);
                        notifyListeners("qrLibraryManagePaired", pairEvt);
                    }
                    writeHttpResponse(out, 200, "OK", "text/html; charset=utf-8", buildQrManageLibraryHtml(expectedToken), setCookieHeader);
                    return;
                }

                byte[] expectedPairHash = qrManagePairedHash;
                if (expectedPairHash == null || !isValidQrManagePairCookie(head.headers, expectedPairHash)) {
                    writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "This QR editing session is locked to another device.");
                    return;
                }
                qrManageLastActivityAt = System.currentTimeMillis();

                if ("/state.json".equals(subPath)) {
                    String json;
                    synchronized (qrManageStateLock) {
                        json = qrManageStateJson != null ? qrManageStateJson : "{}";
                    }
                    writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", json);
                    return;
                }
                if (subPath.startsWith("/thumb/")) {
                    String rawKey = subPath.substring("/thumb/".length());
                    if (!isSafeQrThumbKey(rawKey)) {
                        writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Invalid thumbnail key.");
                        return;
                    }
                    File dir = getQrManageThumbsDir();
                    String dirCanonical = dir.getCanonicalPath();
                    File thumbFile = new File(dir, rawKey + ".jpg");
                    if (!thumbFile.exists() || !thumbFile.isFile() || !thumbFile.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                        writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Thumbnail not ready.");
                        return;
                    }
                    long fLen = thumbFile.length();
                    if (fLen <= 0 || fLen > 1048576L) {
                        writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Thumbnail unavailable.");
                        return;
                    }
                    byte[] imgBytes = new byte[(int) fLen];
                    try (FileInputStream fis = new FileInputStream(thumbFile)) {
                        int off = 0;
                        while (off < imgBytes.length) {
                            int r = fis.read(imgBytes, off, imgBytes.length - off);
                            if (r == -1) break;
                            off += r;
                        }
                        if (off != imgBytes.length) {
                            writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Thumbnail incomplete.");
                            return;
                        }
                    }
                    writeHttpBytesResponse(out, 200, "OK", "image/jpeg", imgBytes);
                    return;
                }
                writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Not found.");
                return;
            }

            if (!"POST".equals(head.method) || (!"/apply".equals(subPath) && !"/finish".equals(subPath))) {
                writeHttpResponse(out, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method not allowed");
                return;
            }

            byte[] expectedPairHash = qrManagePairedHash;
            if (expectedPairHash == null || !isValidQrManagePairCookie(head.headers, expectedPairHash)) {
                writeHttpResponse(out, 403, "Forbidden", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"This editing session is locked to another device.\"}");
                return;
            }
            if (!isQrManageSameOriginOrCustomHeader(head.headers)) {
                writeHttpResponse(out, 403, "Forbidden", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Cross-origin request blocked.\"}");
                return;
            }
            qrManageLastActivityAt = System.currentTimeMillis();

            if ("/finish".equals(subPath)) {
                writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", "{\"ok\":true}");
                stopQrPasteInternal();
                JSObject finishEvt = new JSObject();
                finishEvt.put("token", expectedToken);
                finishEvt.put("reason", "phone-finish");
                notifyListeners("qrLibraryManageFinished", finishEvt);
                return;
            }

            int contentLength = parseIntHeader(head.headers, "content-length");
            send100ContinueIfRequested(head.headers, out);

            if (contentLength <= 0 || contentLength > 524288) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"Invalid payload size.\"}");
                return;
            }

            byte[] bodyBytes = new byte[contentLength];
            int readTotal = 0;
            while (readTotal < contentLength) {
                int r = rawIn.read(bodyBytes, readTotal, contentLength - readTotal);
                if (r == -1) break;
                readTotal += r;
            }
            String bodyStr = new String(bodyBytes, 0, readTotal, StandardCharsets.UTF_8);
            JSONObject obj = new JSONObject(bodyStr);

            JSArray cleanKeepIds = new JSArray();
            JSONArray rawKeep = obj.optJSONArray("keepIds");
            if (rawKeep != null) {
                int lim = Math.min(rawKeep.length(), 1000);
                for (int i = 0; i < lim; i++) {
                    String id = sanitizeManageId(rawKeep.optString(i, ""));
                    if (!id.isEmpty()) cleanKeepIds.put(id);
                }
            }

            JSArray cleanUnkeepIds = new JSArray();
            JSONArray rawUnkeep = obj.optJSONArray("unkeepIds");
            if (rawUnkeep != null) {
                int lim = Math.min(rawUnkeep.length(), 1000);
                for (int i = 0; i < lim; i++) {
                    String id = sanitizeManageId(rawUnkeep.optString(i, ""));
                    if (!id.isEmpty()) cleanUnkeepIds.put(id);
                }
            }

            JSArray cleanDeleteIds = new JSArray();
            JSONArray rawDel = obj.optJSONArray("deleteIds");
            if (rawDel != null) {
                int lim = Math.min(rawDel.length(), 1000);
                for (int i = 0; i < lim; i++) {
                    String id = sanitizeManageId(rawDel.optString(i, ""));
                    if (!id.isEmpty()) cleanDeleteIds.put(id);
                }
            }

            JSArray cleanEdits = new JSArray();
            JSONArray rawEdits = obj.optJSONArray("edits");
            if (rawEdits != null) {
                int lim = Math.min(rawEdits.length(), 500);
                for (int i = 0; i < lim; i++) {
                    JSONObject ed = rawEdits.optJSONObject(i);
                    if (ed == null) continue;
                    String id = sanitizeManageId(ed.optString("id", ""));
                    if (id.isEmpty()) continue;
                    JSObject cleanEd = new JSObject();
                    cleanEd.put("id", id);
                    boolean hasAny = false;
                    if (ed.optBoolean("hasTitle", false)) {
                        cleanEd.put("hasTitle", true);
                        cleanEd.put("title", sanitizeUploadMetaText(ed.optString("title", ""), 80));
                        hasAny = true;
                    }
                    if (ed.optBoolean("hasCreator", false)) {
                        cleanEd.put("hasCreator", true);
                        cleanEd.put("creator", sanitizeUploadMetaText(ed.optString("creator", ""), 64));
                        hasAny = true;
                    }
                    if (ed.optBoolean("hasAlbum", false)) {
                        cleanEd.put("hasAlbum", true);
                        cleanEd.put("album", sanitizeUploadMetaText(ed.optString("album", ""), 48));
                        hasAny = true;
                    }
                    if (ed.optBoolean("hasDescription", false)) {
                        cleanEd.put("hasDescription", true);
                        cleanEd.put("description", sanitizeUploadMetaText(ed.optString("description", ""), 320));
                        hasAny = true;
                    }
                    if (ed.optBoolean("hasLocationLabel", false)) {
                        cleanEd.put("hasLocationLabel", true);
                        cleanEd.put("locationLabel", sanitizeUploadMetaText(ed.optString("locationLabel", ""), 100));
                        hasAny = true;
                    }
                    if (ed.optBoolean("hasCoords", false)) {
                        cleanEd.put("hasCoords", true);
                        if (ed.has("latitude") && !ed.isNull("latitude") && ed.has("longitude") && !ed.isNull("longitude")) {
                            double lat = ed.optDouble("latitude", Double.NaN);
                            double lon = ed.optDouble("longitude", Double.NaN);
                            if (Double.isFinite(lat) && Double.isFinite(lon)
                                && lat >= -90.0 && lat <= 90.0 && lon >= -180.0 && lon <= 180.0) {
                                cleanEd.put("latitude", Math.round(lat * 1000000.0) / 1000000.0);
                                cleanEd.put("longitude", Math.round(lon * 1000000.0) / 1000000.0);
                            }
                        }
                        hasAny = true;
                    }
                    if (ed.optBoolean("hasWeatherTags", false)) {
                        JSArray cleanTags = new JSArray();
                        JSONArray rawTags = ed.optJSONArray("weatherTags");
                        if (rawTags != null) {
                            for (int j = 0; j < rawTags.length(); j++) {
                                String wt = sanitizeWeatherTagCode(rawTags.optString(j, ""));
                                if (wt != null) cleanTags.put(wt);
                            }
                        }
                        if (cleanTags.length() == 0) cleanTags.put("none");
                        cleanEd.put("hasWeatherTags", true);
                        cleanEd.put("weatherTags", cleanTags);
                        hasAny = true;
                    }
                    if (hasAny) cleanEdits.put(cleanEd);
                }
            }

            if (cleanKeepIds.length() == 0 && cleanUnkeepIds.length() == 0
                && cleanDeleteIds.length() == 0 && cleanEdits.length() == 0) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"error\":\"No changes to apply.\"}");
                return;
            }

            long reqBatchSeq = qrManageNextBatchSeq.incrementAndGet();
            JSObject eventData = new JSObject();
            eventData.put("token", expectedToken);
            eventData.put("batchSeq", reqBatchSeq);
            eventData.put("keepIds", cleanKeepIds);
            eventData.put("unkeepIds", cleanUnkeepIds);
            eventData.put("deleteIds", cleanDeleteIds);
            eventData.put("edits", cleanEdits);
            notifyListeners("qrLibraryManageApplied", eventData);

            boolean synced = false;
            String freshStateJson = null;
            long deadline = System.currentTimeMillis() + 4500L;
            synchronized (qrManageStateLock) {
                while (qrManageAckSeq < reqBatchSeq && qrServerSocket == expectedSocket) {
                    long rem = deadline - System.currentTimeMillis();
                    if (rem <= 0) break;
                    qrManageStateLock.wait(Math.min(250L, rem));
                }
                if (qrManageAckSeq >= reqBatchSeq) {
                    synced = true;
                    freshStateJson = qrManageStateJson;
                }
            }

            if (synced && freshStateJson != null && !freshStateJson.isEmpty()) {
                writeHttpResponse(
                    out,
                    200,
                    "OK",
                    "application/json; charset=utf-8",
                    "{\"ok\":true,\"synced\":true,\"batchSeq\":" + reqBatchSeq + ",\"state\":" + freshStateJson + "}"
                );
            } else {
                writeHttpResponse(
                    out,
                    200,
                    "OK",
                    "application/json; charset=utf-8",
                    "{\"ok\":true,\"synced\":false,\"batchSeq\":" + reqBatchSeq + "}"
                );
            }
        } catch (Throwable ignored) {
            // Client timed out or disconnected
        } finally {
            try {
                client.close();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    @PluginMethod
    public void startQrManageLibrarySession(PluginCall call) {
        stopQrPasteInternal();

        String snapshotJson = call.getString("snapshotJson", "{}");
        if (snapshotJson == null || snapshotJson.trim().isEmpty()) {
            snapshotJson = "{}";
        }

        InetAddress lanAddr = resolveLocalLanIpv4();
        if (lanAddr == null) {
            call.reject("No active Wi-Fi or Ethernet IPv4 address found.");
            return;
        }

        try {
            final ServerSocket server = new ServerSocket(0, 32, lanAddr);
            server.setReuseAddress(true);
            server.setSoTimeout(1500);
            final String token = generateQrToken();
            final int port = server.getLocalPort();
            final String hostIp = lanAddr.getHostAddress();
            final String sessionUrl = "http://" + hostIp + ":" + port + "/m/" + token;

            long nowMs = System.currentTimeMillis();
            synchronized (qrManageStateLock) {
                qrManageStateJson = snapshotJson;
                qrManageAckSeq = qrManageNextBatchSeq.get();
                qrManageBackgroundMode = false;
                qrManageActiveToken = token;
                qrManagePairedHash = null;
                qrManageSessionStartedAt = nowMs;
                qrManageLastActivityAt = nowMs;
                qrManageStateLock.notifyAll();
            }

            Thread worker = new Thread(() -> {
                while (!Thread.currentThread().isInterrupted() && !server.isClosed()) {
                    try {
                        final Socket client = server.accept();
                        submitQrClientTask(client, () -> handleQrManageLibraryClient(client, server, token));
                    } catch (SocketTimeoutException ignored) {
                        if (expireQrManageSessionIfNeeded(server, token)) {
                            break;
                        }
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "TvQrManageLibraryServer");
            worker.setDaemon(true);

            synchronized (qrLock) {
                qrServerSocket = server;
                qrServerThread = worker;
            }
            acquireQrWifiLock();
            worker.start();

            JSObject res = new JSObject();
            res.put("url", sessionUrl);
            res.put("token", token);
            res.put("ip", hostIp);
            res.put("port", port);
            call.resolve(res);
        } catch (Exception ex) {
            stopQrPasteInternal();
            call.reject("Unable to start local QR library manager server", ex);
        }
    }

    @PluginMethod
    public void updateQrManageLibrarySession(PluginCall call) {
        String snapshotJson = call.getString("snapshotJson", null);
        Integer ackInt = call.getInt("ackBatchSeq");
        synchronized (qrManageStateLock) {
            if (snapshotJson != null && !snapshotJson.trim().isEmpty()) {
                qrManageStateJson = snapshotJson;
            }
            if (ackInt != null && ackInt.longValue() > qrManageAckSeq) {
                qrManageAckSeq = ackInt.longValue();
            }
            qrManageStateLock.notifyAll();
        }
        call.resolve();
    }

    @PluginMethod
    public void saveQrManageThumbnail(PluginCall call) {
        String thumbKey = call.getString("thumbKey", "");
        String rawB64 = call.getString("dataBase64", "");
        if (!isSafeQrThumbKey(thumbKey) || rawB64 == null || rawB64.isEmpty()) {
            call.reject("Invalid thumbnail data.");
            return;
        }
        try {
            String cleanB64 = rawB64;
            int comma = cleanB64.indexOf(',');
            if (comma >= 0) {
                cleanB64 = cleanB64.substring(comma + 1);
            }
            byte[] decoded = Base64.decode(cleanB64, Base64.DEFAULT);
            if (decoded == null || decoded.length == 0 || decoded.length > 524288) {
                call.reject("Invalid thumbnail size.");
                return;
            }
            File dir = getQrManageThumbsDir();
            String dirCanonical = dir.getCanonicalPath();
            File outFile = new File(dir, thumbKey + ".jpg");
            if (!outFile.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                call.reject("Invalid thumbnail path.");
                return;
            }
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(decoded);
                fos.flush();
            }
            call.resolve();
        } catch (Exception ex) {
            call.reject("Unable to save thumbnail", ex);
        }
    }

    @PluginMethod
    public void setQrManageBackgroundMode(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        boolean socketActive;
        synchronized (qrLock) {
            socketActive = qrServerSocket != null;
        }
        JSObject res = new JSObject();
        synchronized (qrManageStateLock) {
            boolean active = socketActive && qrManageActiveToken != null;
            if (active) {
                qrManageBackgroundMode = enabled;
                if (enabled) {
                    qrManageLastActivityAt = System.currentTimeMillis();
                }
            } else {
                qrManageBackgroundMode = false;
            }
            res.put("active", active);
            res.put("backgroundEnabled", active && qrManageBackgroundMode);
            res.put("paired", active && qrManagePairedHash != null);
            if (active && qrManageActiveToken != null) {
                res.put("token", qrManageActiveToken);
            }
        }
        call.resolve(res);
    }

    @PluginMethod
    public void getQrManageSessionStatus(PluginCall call) {
        ServerSocket sock;
        String tok;
        synchronized (qrLock) {
            sock = qrServerSocket;
        }
        tok = qrManageActiveToken;
        if (sock != null && tok != null) {
            expireQrManageSessionIfNeeded(sock, tok);
        }
        boolean socketActive;
        synchronized (qrLock) {
            socketActive = qrServerSocket != null;
        }
        JSObject res = new JSObject();
        synchronized (qrManageStateLock) {
            boolean active = socketActive && qrManageActiveToken != null;
            res.put("active", active);
            res.put("backgroundEnabled", active && qrManageBackgroundMode);
            res.put("paired", active && qrManagePairedHash != null);
            if (active && qrManageActiveToken != null) {
                res.put("token", qrManageActiveToken);
            }
        }
        call.resolve(res);
    }

    @PluginMethod
    public void stopQrManageLibrarySession(PluginCall call) {
        stopQrPasteInternal();
        call.resolve();
    }

    @PluginMethod
    public void clearImageCache(PluginCall call) {
        cleanupStaleQrUploads(10 * 60 * 1000L);
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                final WebView webView = getBridge().getWebView();
                webView.post(() -> {
                    try {
                        webView.clearCache(true);
                    } catch (Throwable ignored) {
                        // Ignore cache clear failures
                    }
                });
            }
        } catch (Throwable ignored) {
            // Ignore bridge lookup errors
        }
        call.resolve();
    }

    private static final int SHARPNESS_MAX_BYTES = 12 * 1024 * 1024;
    private static final int SHARPNESS_MAX_REDIRECTS = 3;
    private static final int SHARPNESS_CROP_MAX_W = 768;
    private static final int SHARPNESS_CROP_MAX_H = 432;
    private static final int SHARPNESS_CROP_MIN_W = 128;
    private static final int SHARPNESS_CROP_MIN_H = 72;
    private static final double SHARPNESS_ACTIVE_STD_MIN = 6.0;
    private static final double SHARPNESS_ACTIVE_LAP_MIN = 4.0;
    private static final double SHARPNESS_DARK_LUMA_MAX = 42.0;
    private static final double SHARPNESS_NATIVE_VERY_SOFT = 28.0;
    private static final double SHARPNESS_NATIVE_SOFT = 65.0;
    private static final double SHARPNESS_UPSCALE_RATIO = 0.42;
    private static final double SHARPNESS_UPSCALE_NATIVE_CAP = 220.0;

    private static final class SharpnessPatch {
        final double meanLuma;
        final double lumaStd;
        final double lapNative;
        final double lapHalf;
        final double ratio;

        SharpnessPatch(
            double meanLuma,
            double lumaStd,
            double lapNative,
            double lapHalf,
            double ratio
        ) {
            this.meanLuma = meanLuma;
            this.lumaStd = lumaStd;
            this.lapNative = lapNative;
            this.lapHalf = lapHalf;
            this.ratio = ratio;
        }
    }

    private boolean isPublicHttpsUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            URL url = new URL(rawUrl);
            if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
            if (url.getUserInfo() != null && !url.getUserInfo().isEmpty()) return false;
            int port = url.getPort();
            if (port != -1 && port != 443) return false;
            String host = url.getHost();
            if (host == null || host.isEmpty()) return false;
            String lowerHost = host.toLowerCase(Locale.US);
            if (
                "localhost".equals(lowerHost) ||
                lowerHost.endsWith(".localhost") ||
                lowerHost.endsWith(".local") ||
                lowerHost.endsWith(".internal")
            ) {
                return false;
            }
            InetAddress[] resolved = InetAddress.getAllByName(host);
            if (resolved == null || resolved.length == 0) return false;
            for (InetAddress addr : resolved) {
                if (
                    addr.isAnyLocalAddress() ||
                    addr.isLoopbackAddress() ||
                    addr.isSiteLocalAddress() ||
                    addr.isLinkLocalAddress() ||
                    addr.isMulticastAddress()
                ) {
                    return false;
                }
                byte[] bytes = addr.getAddress();
                if (bytes != null && bytes.length == 4) {
                    int b0 = bytes[0] & 0xFF;
                    int b1 = bytes[1] & 0xFF;
                    // Block CGNAT 100.64.0.0/10 and 0.0.0.0/8
                    if (b0 == 0 || (b0 == 100 && b1 >= 64 && b1 <= 127)) {
                        return false;
                    }
                } else if (bytes != null && bytes.length == 16) {
                    int b0 = bytes[0] & 0xFF;
                    // Block IPv6 unique local fc00::/7
                    if ((b0 & 0xFE) == 0xFC) {
                        return false;
                    }
                }
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private byte[] fetchPublicImageBytes(String initialUrl) {
        String currentUrl = initialUrl;
        for (int hop = 0; hop <= SHARPNESS_MAX_REDIRECTS; hop++) {
            if (!isPublicHttpsUrl(currentUrl)) return null;
            HttpURLConnection conn = null;
            InputStream in = null;
            try {
                URL url = new URL(currentUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(8000);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("Accept", "image/*");
                conn.setRequestProperty("User-Agent", "AmbientTVLauncher/1.0");
                int code = conn.getResponseCode();
                if (
                    code == HttpURLConnection.HTTP_MOVED_PERM ||
                    code == HttpURLConnection.HTTP_MOVED_TEMP ||
                    code == HttpURLConnection.HTTP_SEE_OTHER ||
                    code == 307 ||
                    code == 308
                ) {
                    String location = conn.getHeaderField("Location");
                    if (location == null || location.trim().isEmpty()) return null;
                    URL resolved = new URL(url, location.trim());
                    currentUrl = resolved.toString();
                    continue;
                }
                if (code != HttpURLConnection.HTTP_OK) return null;
                String contentType = conn.getContentType();
                if (
                    contentType != null &&
                    !contentType.toLowerCase(Locale.US).startsWith("image/")
                ) {
                    return null;
                }
                long contentLen = conn.getContentLengthLong();
                if (contentLen > SHARPNESS_MAX_BYTES) return null;
                in = new BufferedInputStream(conn.getInputStream());
                ByteArrayOutputStream out = new ByteArrayOutputStream(
                    contentLen > 0 && contentLen < 512 * 1024 ? (int) contentLen : 65536
                );
                byte[] buf = new byte[16384];
                int total = 0;
                int n;
                while ((n = in.read(buf)) != -1) {
                    total += n;
                    if (total > SHARPNESS_MAX_BYTES) return null;
                    out.write(buf, 0, n);
                }
                return out.toByteArray();
            } catch (Throwable ignored) {
                return null;
            } finally {
                if (in != null) {
                    try {
                        in.close();
                    } catch (Throwable ignored) {
                        // Ignore close errors
                    }
                }
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Throwable ignored) {
                        // Ignore disconnect errors
                    }
                }
            }
        }
        return null;
    }

    private static double computeLaplacianVariance(
        float[] gray,
        int stride,
        int xStart,
        int yStart,
        int xEnd,
        int yEnd
    ) {
        double sum = 0.0;
        double sumSq = 0.0;
        int count = 0;
        for (int y = yStart; y < yEnd; y++) {
            int rowOff = y * stride;
            int upOff = rowOff - stride;
            int downOff = rowOff + stride;
            for (int x = xStart; x < xEnd; x++) {
                double lap =
                    4.0 * gray[rowOff + x] -
                    gray[upOff + x] -
                    gray[downOff + x] -
                    gray[rowOff + x - 1] -
                    gray[rowOff + x + 1];
                sum += lap;
                sumSq += lap * lap;
                count++;
            }
        }
        if (count == 0) return 0.0;
        double mean = sum / count;
        return Math.max(0.0, sumSq / count - mean * mean);
    }

    private static JSObject buildUncheckedSharpnessResult() {
        JSObject out = new JSObject();
        out.put("status", "unchecked");
        out.put("tier", "unchecked");
        return out;
    }

    private static JSObject evaluateNativeSharpnessBitmap(Bitmap crop, int natW, int natH) {
        int width = crop.getWidth();
        int height = crop.getHeight();
        if (width < SHARPNESS_CROP_MIN_W || height < SHARPNESS_CROP_MIN_H) {
            return buildUncheckedSharpnessResult();
        }
        int totalPixels = width * height;
        int[] argb = new int[totalPixels];
        crop.getPixels(argb, 0, width, 0, 0, width, height);
        float[] gray = new float[totalPixels];
        for (int i = 0; i < totalPixels; i++) {
            int px = argb[i];
            int r = (px >> 16) & 0xFF;
            int g = (px >> 8) & 0xFF;
            int b = px & 0xFF;
            gray[i] = (float) (0.299 * r + 0.587 * g + 0.114 * b);
        }

        int halfW = width / 2;
        int halfH = height / 2;
        float[] halfGray = new float[halfW * halfH];
        for (int y = 0; y < halfH; y++) {
            int sy = y * 2;
            int row0 = sy * width;
            int row1 = row0 + width;
            int dRow = y * halfW;
            for (int x = 0; x < halfW; x++) {
                int sx = x * 2;
                halfGray[dRow + x] =
                    0.25f *
                    (gray[row0 + sx] +
                        gray[row0 + sx + 1] +
                        gray[row1 + sx] +
                        gray[row1 + sx + 1]);
            }
        }

        int cols = Math.max(2, Math.min(6, (width - 2) / 64));
        int rows = Math.max(2, Math.min(4, (height - 2) / 48));
        int innerW = width - 2;
        int innerH = height - 2;

        List<SharpnessPatch> allPatches = new ArrayList<>();
        int darkPatchCount = 0;

        for (int r = 0; r < rows; r++) {
            int yStart = 1 + (r * innerH) / rows;
            int yEnd = 1 + ((r + 1) * innerH) / rows;
            int hyStart = Math.max(1, yStart / 2);
            int hyEnd = Math.min(halfH - 1, yEnd / 2);
            if (hyEnd <= hyStart) continue;
            for (int c = 0; c < cols; c++) {
                int xStart = 1 + (c * innerW) / cols;
                int xEnd = 1 + ((c + 1) * innerW) / cols;
                int hxStart = Math.max(1, xStart / 2);
                int hxEnd = Math.min(halfW - 1, xEnd / 2);
                if (hxEnd <= hxStart) continue;

                double lSum = 0.0;
                double lSumSq = 0.0;
                int lCount = 0;
                for (int y = yStart; y < yEnd; y++) {
                    int off = y * width;
                    for (int x = xStart; x < xEnd; x++) {
                        double v = gray[off + x];
                        lSum += v;
                        lSumSq += v * v;
                        lCount++;
                    }
                }
                if (lCount == 0) continue;
                double meanLuma = lSum / lCount;
                double lumaStd = Math.sqrt(Math.max(0.0, lSumSq / lCount - meanLuma * meanLuma));
                if (meanLuma < SHARPNESS_DARK_LUMA_MAX) darkPatchCount++;

                double lapNative = computeLaplacianVariance(gray, width, xStart, yStart, xEnd, yEnd);
                double lapHalf = computeLaplacianVariance(
                    halfGray,
                    halfW,
                    hxStart,
                    hyStart,
                    hxEnd,
                    hyEnd
                );
                double ratio = lapNative / (lapHalf + 1.0);
                allPatches.add(new SharpnessPatch(meanLuma, lumaStd, lapNative, lapHalf, ratio));
            }
        }

        if (allPatches.isEmpty()) return buildUncheckedSharpnessResult();

        boolean isDarkScene = ((double) darkPatchCount / allPatches.size()) >= 0.5;
        List<SharpnessPatch> activePatches = new ArrayList<>();
        for (SharpnessPatch p : allPatches) {
            if (p.lumaStd >= SHARPNESS_ACTIVE_STD_MIN || p.lapNative >= SHARPNESS_ACTIVE_LAP_MIN) {
                activePatches.add(p);
            }
        }

        String status = "sharp";
        String tier = "sharp";
        double score = 0.0;
        double halfScore = 0.0;
        double blurRatio = 1.0;

        if (isDarkScene) {
            if (!activePatches.isEmpty()) {
                Collections.sort(
                    activePatches,
                    (a, b) -> Double.compare(b.lapNative, a.lapNative)
                );
                SharpnessPatch peak = activePatches.get(0);
                if (peak.lapNative >= 30.0 && peak.ratio >= 0.65) {
                    score = peak.lapNative;
                    halfScore = peak.lapHalf;
                    blurRatio = peak.ratio;
                } else {
                    int checkCount = Math.min(2, activePatches.size());
                    double natSum = 0.0;
                    double hSum = 0.0;
                    for (int i = 0; i < checkCount; i++) {
                        natSum += activePatches.get(i).lapNative;
                        hSum += activePatches.get(i).lapHalf;
                    }
                    score = natSum / checkCount;
                    halfScore = hSum / checkCount;
                    blurRatio = score / (halfScore + 1.0);
                    if (score < SHARPNESS_NATIVE_VERY_SOFT * 0.65) {
                        status = "blurry";
                        tier = "very-soft";
                    } else if (blurRatio < 0.35 && score < 140.0) {
                        status = "blurry";
                        tier = "upscaled";
                    }
                }
            }
        } else if (activePatches.isEmpty()) {
            status = "blurry";
            tier = "very-soft";
            score = 0.0;
            halfScore = 0.0;
            blurRatio = 0.0;
        } else {
            Collections.sort(
                activePatches,
                (a, b) -> Double.compare(b.lapNative, a.lapNative)
            );
            int startIdx = activePatches.size() >= 6 ? 1 : 0;
            int topCount = Math.max(2, (int) Math.ceil(activePatches.size() * 0.25));
            int endIdx = Math.min(activePatches.size(), startIdx + topCount);
            int used = Math.max(1, endIdx - startIdx);
            double natSum = 0.0;
            double hSum = 0.0;
            for (int i = startIdx; i < endIdx; i++) {
                natSum += activePatches.get(i).lapNative;
                hSum += activePatches.get(i).lapHalf;
            }
            score = natSum / used;
            halfScore = hSum / used;
            blurRatio = score / (halfScore + 1.0);

            if (score < SHARPNESS_NATIVE_VERY_SOFT) {
                status = "blurry";
                tier = "very-soft";
            } else if (
                blurRatio < SHARPNESS_UPSCALE_RATIO &&
                score < SHARPNESS_UPSCALE_NATIVE_CAP
            ) {
                status = "blurry";
                tier = "upscaled";
            } else if (score < SHARPNESS_NATIVE_SOFT) {
                status = "blurry";
                tier = "soft";
            }
        }

        JSObject out = new JSObject();
        out.put("status", status);
        out.put("tier", tier);
        out.put("score", Math.round(score * 10.0) / 10.0);
        out.put("halfScore", Math.round(halfScore * 10.0) / 10.0);
        out.put("blurRatio", Math.round(blurRatio * 100.0) / 100.0);
        out.put("isDarkScene", isDarkScene);
        out.put("width", natW);
        out.put("height", natH);
        return out;
    }

    @PluginMethod
    public void analyzeImageSharpness(PluginCall call) {
        final String targetUrl = call.getString("url", "");
        if (targetUrl == null || targetUrl.trim().isEmpty()) {
            call.resolve(buildUncheckedSharpnessResult());
            return;
        }
        final String cleanUrl = targetUrl.trim();
        sharpnessExecutor.execute(() -> {
            Bitmap cropBitmap = null;
            Bitmap fullBitmap = null;
            BitmapRegionDecoder decoder = null;
            try {
                byte[] imageBytes = fetchPublicImageBytes(cleanUrl);
                if (imageBytes == null || imageBytes.length == 0) {
                    call.resolve(buildUncheckedSharpnessResult());
                    return;
                }
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(imageBytes, 0, imageBytes.length, bounds);
                int natW = bounds.outWidth;
                int natH = bounds.outHeight;
                if (natW < SHARPNESS_CROP_MIN_W || natH < SHARPNESS_CROP_MIN_H) {
                    call.resolve(buildUncheckedSharpnessResult());
                    return;
                }
                int cropW = Math.min(natW, SHARPNESS_CROP_MAX_W);
                int cropH = Math.min(natH, SHARPNESS_CROP_MAX_H);
                int sx = Math.max(0, (natW - cropW) / 2);
                int sy = Math.max(0, (natH - cropH) / 2);

                BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
                decodeOpts.inPreferredConfig = Bitmap.Config.ARGB_8888;
                try {
                    decoder = BitmapRegionDecoder.newInstance(
                        imageBytes,
                        0,
                        imageBytes.length,
                        false
                    );
                    if (decoder != null) {
                        cropBitmap = decoder.decodeRegion(
                            new Rect(sx, sy, sx + cropW, sy + cropH),
                            decodeOpts
                        );
                    }
                } catch (Throwable ignored) {
                    cropBitmap = null;
                }

                if (cropBitmap == null) {
                    fullBitmap = BitmapFactory.decodeByteArray(
                        imageBytes,
                        0,
                        imageBytes.length,
                        decodeOpts
                    );
                    if (fullBitmap != null) {
                        int safeW = Math.min(fullBitmap.getWidth(), SHARPNESS_CROP_MAX_W);
                        int safeH = Math.min(fullBitmap.getHeight(), SHARPNESS_CROP_MAX_H);
                        int safeX = Math.max(0, (fullBitmap.getWidth() - safeW) / 2);
                        int safeY = Math.max(0, (fullBitmap.getHeight() - safeH) / 2);
                        cropBitmap = Bitmap.createBitmap(fullBitmap, safeX, safeY, safeW, safeH);
                    }
                }

                if (cropBitmap == null) {
                    call.resolve(buildUncheckedSharpnessResult());
                    return;
                }
                JSObject result = evaluateNativeSharpnessBitmap(cropBitmap, natW, natH);
                call.resolve(result);
            } catch (Throwable ignored) {
                call.resolve(buildUncheckedSharpnessResult());
            } finally {
                if (cropBitmap != null && cropBitmap != fullBitmap) {
                    try {
                        cropBitmap.recycle();
                    } catch (Throwable ignored) {
                        // Ignore recycle errors
                    }
                }
                if (fullBitmap != null) {
                    try {
                        fullBitmap.recycle();
                    } catch (Throwable ignored) {
                        // Ignore recycle errors
                    }
                }
                if (decoder != null) {
                    try {
                        decoder.recycle();
                    } catch (Throwable ignored) {
                        // Ignore recycle errors
                    }
                }
            }
        });
    }

    @PluginMethod
    public void getDiagnosticsStatus(PluginCall call) {
        try {
            JSONObject status = AmbientDiagnosticsLog.getStatusJson(getContext());
            call.resolve(JSObject.fromJSONObject(status));
        } catch (Exception ex) {
            call.reject("Unable to read troubleshooting log status", ex);
        }
    }

    @PluginMethod
    public void setDiagnosticsEnabled(PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        try {
            boolean wasEnabled = AmbientDiagnosticsLog.isEnabled(getContext());
            AmbientDiagnosticsLog.setEnabled(getContext(), enabled);
            if (enabled && !wasEnabled) {
                AmbientDiagnosticsLog.logNative(
                    getContext(),
                    "info",
                    "ui",
                    "diag_logging_enabled",
                    "availMemMb=" + AmbientDiagnosticsLog.getAvailMemMb(getContext()),
                    true
                );
            }
            JSONObject status = AmbientDiagnosticsLog.getStatusJson(getContext());
            call.resolve(JSObject.fromJSONObject(status));
        } catch (Exception ex) {
            call.reject("Unable to update troubleshooting log preference", ex);
        }
    }

    @PluginMethod
    public void appendDiagnosticsEvents(PluginCall call) {
        try {
            if (!AmbientDiagnosticsLog.isEnabled(getContext())) {
                JSONObject status = AmbientDiagnosticsLog.getStatusJson(getContext());
                call.resolve(JSObject.fromJSONObject(status));
                return;
            }
            JSArray rawEvents = call.getArray("events");
            boolean flushNow = Boolean.TRUE.equals(call.getBoolean("flushNow", false));
            List<String> lines = new ArrayList<>();
            if (rawEvents != null) {
                int len = Math.min(rawEvents.length(), 100);
                for (int i = 0; i < len; i++) {
                    JSONObject item = rawEvents.optJSONObject(i);
                    if (item == null) continue;
                    String line = AmbientDiagnosticsLog.formatLine(
                        item.optString("ts", ""),
                        item.optString("level", "info"),
                        item.optString("source", "runtime"),
                        item.optString("event", "event"),
                        item.optString("detail", "")
                    );
                    lines.add(line);
                }
            }
            if (!lines.isEmpty()) {
                AmbientDiagnosticsLog.appendFormattedLines(getContext(), lines, flushNow);
            }
            JSONObject status = AmbientDiagnosticsLog.getStatusJson(getContext());
            call.resolve(JSObject.fromJSONObject(status));
        } catch (Exception ex) {
            call.reject("Unable to write troubleshooting events", ex);
        }
    }

    @PluginMethod
    public void readDiagnosticsEvents(PluginCall call) {
        try {
            int limit = call.getInt("limit", AmbientDiagnosticsLog.MAX_ENTRIES);
            JSONObject payload = AmbientDiagnosticsLog.readEventsJson(getContext(), limit);
            call.resolve(JSObject.fromJSONObject(payload));
        } catch (Exception ex) {
            call.reject("Unable to read troubleshooting log", ex);
        }
    }

    @PluginMethod
    public void clearDiagnosticsLog(PluginCall call) {
        try {
            AmbientDiagnosticsLog.clearLog(getContext());
            JSONObject status = AmbientDiagnosticsLog.getStatusJson(getContext());
            call.resolve(JSObject.fromJSONObject(status));
        } catch (Exception ex) {
            call.reject("Unable to clear troubleshooting log", ex);
        }
    }

    private static final String PREF_LOCAL_FOLDER_TREE_URI = "local_photo_folder_tree_uri";
    private static final String PREF_LOCAL_FOLDER_NAME = "local_photo_folder_name";
    private static final int MAX_FOLDER_SCAN_FILES = 300;
    private static final int MAX_FOLDER_SCAN_DEPTH = 6;
    private static final long MAX_FOLDER_SINGLE_FILE_BYTES = 50L * 1024L * 1024L;
    private static final Pattern SUPPORTED_IMAGE_EXT_PATTERN =
        Pattern.compile("\\.(jpe?g|png|webp|gif|avif|bmp|heic|heif|tiff?|dng)$", Pattern.CASE_INSENSITIVE);

    @PluginMethod
    public void getSavedLocalFolderInfo(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String uriStr = prefs.getString(PREF_LOCAL_FOLDER_TREE_URI, null);
            String name = prefs.getString(PREF_LOCAL_FOLDER_NAME, null);
            JSObject out = new JSObject();
            if (uriStr != null && !uriStr.trim().isEmpty() && name != null && !name.trim().isEmpty()) {
                out.put("folderName", name);
            }
            call.resolve(out);
        } catch (Throwable ex) {
            call.resolve(new JSObject());
        }
    }

    @PluginMethod
    public void clearSavedLocalFolder(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                .remove(PREF_LOCAL_FOLDER_TREE_URI)
                .remove(PREF_LOCAL_FOLDER_NAME)
                .apply();
        } catch (Throwable ignored) {
            // Best-effort clear
        }
        call.resolve();
    }

    @PluginMethod
    public void pickLocalFolder(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        Intent treeIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        treeIntent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );

        List<ResolveInfo> treeHandlers = null;
        try {
            treeHandlers = pm.queryIntentActivities(treeIntent, 0);
        } catch (Throwable ignored) {
            treeHandlers = null;
        }

        if (treeHandlers != null && !treeHandlers.isEmpty()) {
            Intent chooser = Intent.createChooser(treeIntent, "Choose photo folder");
            try {
                startActivityForResult(call, chooser, "handleLocalFolderPicked");
                return;
            } catch (ActivityNotFoundException ignored) {
                // Fall through to multi-file GET_CONTENT fallback below
            } catch (Throwable ex) {
                JSObject out = new JSObject();
                out.put("supported", false);
                out.put("cancelled", false);
                out.put("error", "Could not open folder picker on this TV. Use Select Photos or Phone QR instead.");
                out.put("entries", new JSArray());
                call.resolve(out);
                return;
            }
        }

        // Fallback for Android TV / Google TV devices without DocumentsUI folder tree picker
        // (e.g., when CX File Explorer or another file manager is installed).
        launchMultiFileGetContentFallback(call, pm);
    }

    private void launchMultiFileGetContentFallback(PluginCall call, PackageManager pm) {
        Intent multiIntent = new Intent(Intent.ACTION_GET_CONTENT);
        multiIntent.addCategory(Intent.CATEGORY_OPENABLE);
        multiIntent.setType("*/*");
        multiIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        multiIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

        List<ResolveInfo> fileHandlers = null;
        try {
            fileHandlers = pm.queryIntentActivities(multiIntent, 0);
        } catch (Throwable ignored) {
            fileHandlers = null;
        }

        if (fileHandlers == null || fileHandlers.isEmpty()) {
            JSObject out = new JSObject();
            out.put("supported", false);
            out.put("cancelled", false);
            out.put("error", "No folder or file explorer app found on this TV. Try Phone QR upload instead.");
            out.put("entries", new JSArray());
            call.resolve(out);
            return;
        }

        Intent chooser = Intent.createChooser(multiIntent, "Choose photos from folder");
        try {
            startActivityForResult(call, chooser, "handleMultiFilesPickedAsFolder");
        } catch (ActivityNotFoundException ex) {
            JSObject out = new JSObject();
            out.put("supported", false);
            out.put("cancelled", false);
            out.put("error", "No folder or file explorer app found on this TV. Try Phone QR upload instead.");
            out.put("entries", new JSArray());
            call.resolve(out);
        } catch (Throwable ex) {
            JSObject out = new JSObject();
            out.put("supported", false);
            out.put("cancelled", false);
            out.put("error", "Could not open file explorer on this TV. Try Phone QR upload instead.");
            out.put("entries", new JSArray());
            call.resolve(out);
        }
    }

    @ActivityCallback
    private void handleMultiFilesPickedAsFolder(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result != null ? result.getData() : null;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || data == null) {
            JSObject out = new JSObject();
            out.put("supported", true);
            out.put("cancelled", true);
            out.put("usedFileFallback", true);
            out.put("entries", new JSArray());
            call.resolve(out);
            return;
        }

        final List<Uri> selectedUris = new ArrayList<>();
        ClipData clipData = data.getClipData();
        if (clipData != null && clipData.getItemCount() > 0) {
            for (int i = 0; i < clipData.getItemCount() && selectedUris.size() < MAX_FOLDER_SCAN_FILES; i++) {
                ClipData.Item item = clipData.getItemAt(i);
                if (item != null && item.getUri() != null) {
                    selectedUris.add(item.getUri());
                }
            }
        } else if (data.getData() != null) {
            selectedUris.add(data.getData());
        }

        if (selectedUris.isEmpty()) {
            JSObject out = new JSObject();
            out.put("supported", true);
            out.put("cancelled", true);
            out.put("usedFileFallback", true);
            out.put("entries", new JSArray());
            call.resolve(out);
            return;
        }

        new Thread(() -> {
            JSArray entries = new JSArray();
            int errorCount = 0;
            int skippedNonImages = 0;
            String folderName = "Picked Photos";
            try {
                ContentResolver resolver = getContext().getContentResolver();
                File outDir = getQrUploadsDir();
                if (!outDir.exists()) {
                    outDir.mkdirs();
                }
                String outDirCanonical = outDir.getCanonicalPath();

                for (int i = 0; i < selectedUris.size() && entries.length() < MAX_FOLDER_SCAN_FILES; i++) {
                    Uri fileUri = selectedUris.get(i);
                    if (fileUri == null) continue;

                    String displayName = resolvePickedFileDisplayName(resolver, fileUri, i);
                    String mime = null;
                    try {
                        mime = resolver.getType(fileUri);
                    } catch (Throwable ignored) {
                        mime = null;
                    }

                    if (!isSupportedFolderImage(displayName, mime)) {
                        skippedNonImages++;
                        continue;
                    }

                    String safeFileKey = "fld_" + System.currentTimeMillis() + "_" + entries.length() + "_"
                        + displayName.replaceAll("[^A-Za-z0-9._-]", "_");
                    File dest = new File(outDir, safeFileKey);
                    if (!dest.getCanonicalPath().startsWith(outDirCanonical + File.separator)) {
                        errorCount++;
                        continue;
                    }

                    InputStream in = null;
                    OutputStream out = null;
                    try {
                        in = resolver.openInputStream(fileUri);
                        if (in == null) {
                            errorCount++;
                            continue;
                        }
                        out = new FileOutputStream(dest);
                        byte[] buf = new byte[16 * 1024];
                        int read;
                        long totalRead = 0L;
                        boolean tooBig = false;
                        while ((read = in.read(buf)) != -1) {
                            totalRead += read;
                            if (totalRead > MAX_FOLDER_SINGLE_FILE_BYTES) {
                                tooBig = true;
                                break;
                            }
                            out.write(buf, 0, read);
                        }
                        out.flush();
                        if (tooBig || totalRead <= 0L) {
                            dest.delete();
                            errorCount++;
                            continue;
                        }

                        JSObject entry = new JSObject();
                        entry.put("filePath", dest.getAbsolutePath());
                        entry.put("fileName", displayName);
                        entry.put("mimeType", mime != null && !mime.isEmpty() ? mime : "application/octet-stream");
                        entry.put("relativePath", folderName + "/" + displayName);
                        entries.put(entry);
                    } catch (Throwable copyEx) {
                        dest.delete();
                        errorCount++;
                    } finally {
                        if (in != null) {
                            try { in.close(); } catch (Throwable ignored) {}
                        }
                        if (out != null) {
                            try { out.close(); } catch (Throwable ignored) {}
                        }
                    }
                }

                JSObject res = new JSObject();
                res.put("supported", true);
                res.put("cancelled", false);
                res.put("usedFileFallback", true);
                res.put("folderName", folderName);
                res.put("entries", entries);
                res.put("errorCount", errorCount);
                if (entries.length() == 0 && skippedNonImages > 0 && errorCount == 0) {
                    res.put("error", "No supported image files were selected.");
                }
                call.resolve(res);
            } catch (Throwable ex) {
                JSObject res = new JSObject();
                res.put("supported", true);
                res.put("cancelled", false);
                res.put("usedFileFallback", true);
                res.put("error", "Could not read selected files from that app on this TV.");
                res.put("entries", new JSArray());
                call.resolve(res);
            }
        }, "AmbientFolderMultiPick").start();
    }

    private String resolvePickedFileDisplayName(ContentResolver resolver, Uri fileUri, int index) {
        Cursor cursor = null;
        try {
            cursor = resolver.query(
                fileUri,
                new String[] { OpenableColumns.DISPLAY_NAME },
                null,
                null,
                null
            );
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.trim().isEmpty()) {
                    return name.trim();
                }
            }
        } catch (Throwable ignored) {
            // Fallback below
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Throwable ignored) {
                    // Ignore close errors
                }
            }
        }
        try {
            String segment = fileUri.getLastPathSegment();
            if (segment != null && !segment.trim().isEmpty()) {
                int slash = segment.lastIndexOf('/');
                String tail = slash >= 0 ? segment.substring(slash + 1) : segment;
                if (!tail.trim().isEmpty()) {
                    return tail.trim();
                }
            }
        } catch (Throwable ignored) {
            // Fallback below
        }
        return "photo_" + (index + 1) + ".jpg";
    }

    @PluginMethod
    public void syncLocalFolder(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String uriStr = prefs.getString(PREF_LOCAL_FOLDER_TREE_URI, null);
            String savedName = prefs.getString(PREF_LOCAL_FOLDER_NAME, "Selected Folder");
            if (uriStr == null || uriStr.trim().isEmpty()) {
                JSObject out = new JSObject();
                out.put("supported", true);
                out.put("needsPick", true);
                out.put("cancelled", false);
                out.put("entries", new JSArray());
                call.resolve(out);
                return;
            }
            Uri treeUri = Uri.parse(uriStr);
            scanTreeUriAndResolve(call, treeUri, savedName != null && !savedName.trim().isEmpty() ? savedName : "Selected Folder");
        } catch (Throwable ex) {
            JSObject out = new JSObject();
            out.put("supported", true);
            out.put("needsPick", true);
            out.put("cancelled", false);
            out.put("entries", new JSArray());
            call.resolve(out);
        }
    }

    @ActivityCallback
    private void handleLocalFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result != null ? result.getData() : null;
        if (result == null || result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject out = new JSObject();
            out.put("supported", true);
            out.put("cancelled", true);
            out.put("entries", new JSArray());
            call.resolve(out);
            return;
        }

        Uri treeUri = data.getData();
        ContentResolver resolver = getContext().getContentResolver();
        try {
            int takeFlags = data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
            if (takeFlags == 0) takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION;
            resolver.takePersistableUriPermission(treeUri, takeFlags);
        } catch (Throwable ignored) {
            // Some third-party file managers do not support persistable grants
        }

        String folderName = resolveTreeFolderDisplayName(resolver, treeUri);
        try {
            getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(PREF_LOCAL_FOLDER_TREE_URI, treeUri.toString())
                .putString(PREF_LOCAL_FOLDER_NAME, folderName)
                .apply();
        } catch (Throwable ignored) {
            // Best-effort persist
        }

        scanTreeUriAndResolve(call, treeUri, folderName);
    }

    private String resolveTreeFolderDisplayName(ContentResolver resolver, Uri treeUri) {
        Cursor cursor = null;
        try {
            String treeDocId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId);
            cursor = resolver.query(
                docUri,
                new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME },
                null,
                null,
                null
            );
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.trim().isEmpty()) {
                    return name.trim();
                }
            }
            if (treeDocId != null) {
                int slash = Math.max(treeDocId.lastIndexOf('/'), treeDocId.lastIndexOf(':'));
                String tail = slash >= 0 ? treeDocId.substring(slash + 1) : treeDocId;
                if (!tail.trim().isEmpty()) return tail.trim();
            }
        } catch (Throwable ignored) {
            // Fallback below
        } finally {
            if (cursor != null) {
                try {
                    cursor.close();
                } catch (Throwable ignored) {
                    // Ignore close errors
                }
            }
        }
        return "Selected Folder";
    }

    private boolean isSupportedFolderImage(String name, String mimeType) {
        if (mimeType != null && mimeType.toLowerCase(Locale.US).startsWith("image/")) {
            return true;
        }
        return name != null && SUPPORTED_IMAGE_EXT_PATTERN.matcher(name).find();
    }

    private static final class FolderScanNode {
        final String docId;
        final String relativePrefix;
        final int depth;

        FolderScanNode(String docId, String relativePrefix, int depth) {
            this.docId = docId;
            this.relativePrefix = relativePrefix;
            this.depth = depth;
        }
    }

    private void scanTreeUriAndResolve(PluginCall call, Uri treeUri, String folderName) {
        new Thread(() -> {
            JSArray entries = new JSArray();
            int errorCount = 0;
            try {
                ContentResolver resolver = getContext().getContentResolver();
                String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
                File outDir = getQrUploadsDir();
                if (!outDir.exists()) {
                    outDir.mkdirs();
                }
                String outDirCanonical = outDir.getCanonicalPath();

                Deque<FolderScanNode> queue = new ArrayDeque<>();
                queue.add(new FolderScanNode(rootDocId, folderName, 0));

                String[] projection = new String[] {
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                    DocumentsContract.Document.COLUMN_SIZE
                };

                while (!queue.isEmpty() && entries.length() < MAX_FOLDER_SCAN_FILES) {
                    FolderScanNode node = queue.poll();
                    if (node == null) continue;
                    Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, node.docId);
                    Cursor cursor = null;
                    try {
                        cursor = resolver.query(childrenUri, projection, null, null, null);
                        if (cursor == null) continue;
                        while (cursor.moveToNext() && entries.length() < MAX_FOLDER_SCAN_FILES) {
                            String childDocId = cursor.getString(0);
                            String name = cursor.getString(1);
                            String mime = cursor.getString(2);
                            long size = cursor.isNull(3) ? -1L : cursor.getLong(3);
                            if (childDocId == null || name == null || name.trim().isEmpty()) continue;
                            String cleanName = name.trim();
                            if (cleanName.startsWith(".")) continue;

                            if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                                if (node.depth < MAX_FOLDER_SCAN_DEPTH) {
                                    queue.add(new FolderScanNode(
                                        childDocId,
                                        node.relativePrefix + "/" + cleanName,
                                        node.depth + 1
                                    ));
                                }
                                continue;
                            }

                            if (!isSupportedFolderImage(cleanName, mime)) continue;
                            if (size > MAX_FOLDER_SINGLE_FILE_BYTES) {
                                errorCount++;
                                continue;
                            }

                            Uri fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, childDocId);
                            String safeFileKey = "fld_" + System.currentTimeMillis() + "_" + entries.length() + "_"
                                + cleanName.replaceAll("[^A-Za-z0-9._-]", "_");
                            File dest = new File(outDir, safeFileKey);
                            if (!dest.getCanonicalPath().startsWith(outDirCanonical + File.separator)) {
                                errorCount++;
                                continue;
                            }

                            InputStream in = null;
                            OutputStream out = null;
                            try {
                                in = resolver.openInputStream(fileUri);
                                if (in == null) {
                                    errorCount++;
                                    continue;
                                }
                                out = new FileOutputStream(dest);
                                byte[] buf = new byte[16 * 1024];
                                int read;
                                long totalRead = 0L;
                                boolean tooBig = false;
                                while ((read = in.read(buf)) != -1) {
                                    totalRead += read;
                                    if (totalRead > MAX_FOLDER_SINGLE_FILE_BYTES) {
                                        tooBig = true;
                                        break;
                                    }
                                    out.write(buf, 0, read);
                                }
                                out.flush();
                                if (tooBig || totalRead <= 0L) {
                                    dest.delete();
                                    errorCount++;
                                    continue;
                                }

                                JSObject entry = new JSObject();
                                entry.put("filePath", dest.getAbsolutePath());
                                entry.put("fileName", cleanName);
                                entry.put("mimeType", mime != null && !mime.isEmpty() ? mime : "application/octet-stream");
                                entry.put("relativePath", node.relativePrefix + "/" + cleanName);
                                entries.put(entry);
                            } catch (Throwable copyEx) {
                                dest.delete();
                                errorCount++;
                            } finally {
                                if (in != null) {
                                    try { in.close(); } catch (Throwable ignored) {}
                                }
                                if (out != null) {
                                    try { out.close(); } catch (Throwable ignored) {}
                                }
                            }
                        }
                    } catch (Throwable dirEx) {
                        errorCount++;
                    } finally {
                        if (cursor != null) {
                            try {
                                cursor.close();
                            } catch (Throwable ignored) {
                                // Ignore close errors
                            }
                        }
                    }
                }

                JSObject res = new JSObject();
                res.put("supported", true);
                res.put("cancelled", false);
                res.put("folderName", folderName);
                res.put("entries", entries);
                res.put("errorCount", errorCount);
                call.resolve(res);
            } catch (SecurityException secEx) {
                JSObject res = new JSObject();
                res.put("supported", true);
                res.put("needsPick", true);
                res.put("cancelled", false);
                res.put("error", "Folder permission expired. Please pick the folder again.");
                res.put("entries", new JSArray());
                call.resolve(res);
            } catch (Throwable ex) {
                JSObject res = new JSObject();
                res.put("supported", true);
                res.put("cancelled", false);
                res.put("error", "Could not read files from that folder on this TV.");
                res.put("entries", new JSArray());
                call.resolve(res);
            }
        }, "AmbientFolderScan").start();
    }

    @PluginMethod
    public void syncSmartCleanupConfig(PluginCall call) {
        try {
            boolean nightlyEnabled = Boolean.TRUE.equals(call.getBoolean("nightlyEnabled", false));
            String nightlyTime = call.getString("nightlyTime", "03:00");
            boolean screenOffEnabled = Boolean.TRUE.equals(call.getBoolean("screenOffEnabled", false));
            boolean trimCaches = !Boolean.FALSE.equals(call.getBoolean("trimLauncherCaches", true));
            JSArray rawPkgs = call.getArray("enabledPackages");
            List<String> pkgs = new ArrayList<>();
            if (rawPkgs != null) {
                for (int i = 0; i < rawPkgs.length(); i++) {
                    String p = rawPkgs.optString(i, null);
                    if (p != null && !p.trim().isEmpty()) {
                        pkgs.add(p.trim());
                    }
                }
            }
            SmartCleanupManager.saveConfig(
                getContext(),
                nightlyEnabled,
                nightlyTime,
                screenOffEnabled,
                trimCaches,
                pkgs
            );
            JSObject out = new JSObject();
            out.put("ok", true);
            JSONObject last = SmartCleanupManager.getLastResult(getContext());
            if (last != null) {
                out.put("lastResult", JSObject.fromJSONObject(last));
            }
            call.resolve(out);
        } catch (Throwable ex) {
            call.reject("Unable to save Smart Cleanup configuration", ex instanceof Exception ? (Exception) ex : null);
        }
    }

    @PluginMethod
    public void getSmartCleanupStatus(PluginCall call) {
        try {
            JSObject out = new JSObject();
            JSONObject last = SmartCleanupManager.getLastResult(getContext());
            if (last != null) {
                out.put("lastResult", JSObject.fromJSONObject(last));
            }
            call.resolve(out);
        } catch (Throwable ex) {
            call.resolve(new JSObject());
        }
    }

    @PluginMethod
    public void setCleanupRuntimeState(PluginCall call) {
        boolean arcade = Boolean.TRUE.equals(call.getBoolean("arcadeActive", false));
        SmartCleanupManager.setArcadeActive(arcade);
        call.resolve();
    }

    @PluginMethod
    public void runSmartCleanupNow(PluginCall call) {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                SmartCleanupManager.setActiveWebView(getBridge().getWebView());
            }
            SmartCleanupManager.runCleanup(getContext(), "manual", result -> {
                try {
                    call.resolve(JSObject.fromJSONObject(result));
                } catch (Throwable ex) {
                    call.resolve(new JSObject());
                }
            });
        } catch (Throwable ex) {
            call.reject("Unable to run Smart Cleanup", ex instanceof Exception ? (Exception) ex : null);
        }
    }
}
