package com.ambient.tvlauncher

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

@CapacitorPlugin(name = "TvApps")
class TvAppsPlugin : Plugin() {

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val updateExecutor = Executors.newSingleThreadExecutor()
    private val safePackageRegex = Regex("^[a-zA-Z0-9_.]+$")
    private val updateInProgress = AtomicBoolean(false)
    private val updateCancelled = AtomicBoolean(false)

    private data class ResolvedEntry(
        val packageName: String,
        val resolveInfo: ResolveInfo?,
        val activityInfo: ActivityInfo?,
        val appInfo: ApplicationInfo?,
        val isTvApp: Boolean
    )

    private data class PackageMeta(
        val versionName: String,
        val versionCode: Long,
        val lastUpdateTime: Long
    )

    private data class AppManifestMeta(
        val item: ResolvedEntry,
        val label: String,
        val meta: PackageMeta
    )

    override fun handleOnDestroy() {
        ioExecutor.shutdownNow()
        updateExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    private fun sha256Hex(text: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(text.toByteArray(StandardCharsets.UTF_8))
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) {
            sb.append(String.format("%02x", b.toInt() and 0xff))
        }
        return sb.toString()
    }

    private fun getIconCacheDir(): File {
        val dir = File(context.cacheDir, "app_icons_v1")
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return dir
    }

    private fun cleanupStaleCachedIcons(cacheDir: File, activeFileNames: Set<String>) {
        try {
            val files = cacheDir.listFiles() ?: return
            for (f in files) {
                if (f != null && f.isFile && !activeFileNames.contains(f.name)) {
                    f.delete()
                }
            }
        } catch (_: Throwable) {
            // Ignore icon cache prune errors
        }
    }

    @PluginMethod
    fun getInstalledApps(call: PluginCall) {
        val knownSignature = call.getString("knownSignature")?.trim() ?: ""
        ioExecutor.execute {
            try {
                val pm = context.packageManager
                val selfPackage = context.packageName

                val leanbackIntent = Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
                }
                val standardIntent = Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_LAUNCHER)
                }

                val leanbackApps = runCatching { queryActivitiesCompat(pm, leanbackIntent) }.getOrDefault(emptyList())
                val standardApps = runCatching { queryActivitiesCompat(pm, standardIntent) }.getOrDefault(emptyList())

                val uniqueByPackage = LinkedHashMap<String, ResolvedEntry>()

                for (ri in leanbackApps) {
                    val act = ri.activityInfo ?: continue
                    val pkg = act.packageName ?: continue
                    if (pkg.isBlank() || pkg == selfPackage) continue
                    if (!uniqueByPackage.containsKey(pkg)) {
                        uniqueByPackage[pkg] = ResolvedEntry(
                            packageName = pkg,
                            resolveInfo = ri,
                            activityInfo = act,
                            appInfo = act.applicationInfo,
                            isTvApp = true
                        )
                    }
                }

                for (ri in standardApps) {
                    val act = ri.activityInfo ?: continue
                    val pkg = act.packageName ?: continue
                    if (pkg.isBlank() || pkg == selfPackage) continue
                    if (!uniqueByPackage.containsKey(pkg)) {
                        uniqueByPackage[pkg] = ResolvedEntry(
                            packageName = pkg,
                            resolveInfo = ri,
                            activityInfo = act,
                            appInfo = act.applicationInfo,
                            isTvApp = false
                        )
                    }
                }

                // Fallback scan for OEM Android TV ROMs where queryIntentActivities omits launchable packages
                val installedApps = runCatching { getInstalledApplicationsCompat(pm) }.getOrDefault(emptyList())
                for (appInfo in installedApps) {
                    val pkg = appInfo.packageName ?: continue
                    if (pkg.isBlank() || pkg == selfPackage || uniqueByPackage.containsKey(pkg)) continue

                    val leanbackLaunch = runCatching { pm.getLeanbackLaunchIntentForPackage(pkg) }.getOrNull()
                    val standardLaunch = if (leanbackLaunch == null) {
                        runCatching { pm.getLaunchIntentForPackage(pkg) }.getOrNull()
                    } else null

                    val targetIntent = leanbackLaunch ?: standardLaunch ?: continue
                    val resolved = runCatching { resolveActivityCompat(pm, targetIntent) }.getOrNull()

                    uniqueByPackage[pkg] = ResolvedEntry(
                        packageName = pkg,
                        resolveInfo = resolved,
                        activityInfo = resolved?.activityInfo,
                        appInfo = appInfo,
                        isTvApp = leanbackLaunch != null
                    )
                }

                val manifestEntries = uniqueByPackage.values.map { item ->
                    val pkg = item.packageName
                    val label = runCatching {
                        item.resolveInfo?.loadLabel(pm)?.toString()?.trim()
                            ?: item.appInfo?.loadLabel(pm)?.toString()?.trim()
                    }.getOrNull().takeUnless { it.isNullOrBlank() } ?: pkg
                    val meta = getPackageMetadataCompat(pm, pkg)
                    AppManifestMeta(item = item, label = label, meta = meta)
                }

                val signaturePayload = manifestEntries
                    .map { m ->
                        "${m.item.packageName}|${m.label}|${m.meta.versionCode}|${m.meta.lastUpdateTime}|${if (m.item.isTvApp) 1 else 0}"
                    }
                    .sorted()
                    .joinToString("\n")
                val manifestSignature = sha256Hex(signaturePayload)

                if (knownSignature.isNotEmpty() && knownSignature == manifestSignature) {
                    val unchangedRes = JSObject()
                    unchangedRes.put("unchanged", true)
                    unchangedRes.put("signature", manifestSignature)
                    unchangedRes.put("apps", JSArray())
                    call.resolve(unchangedRes)
                    return@execute
                }

                val iconCacheDir = getIconCacheDir()
                val dirCanonical = iconCacheDir.canonicalPath
                val activeCacheFiles = HashSet<String>(manifestEntries.size * 2)

                val entries = manifestEntries.mapNotNull { entry ->
                    runCatching {
                        val item = entry.item
                        val pkg = item.packageName
                        val label = entry.label
                        val meta = entry.meta
                        val category = resolveCategoryLabel(item.appInfo, item.isTvApp)

                        val safePkgKey = pkg.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                        val cacheFileName = "${safePkgKey}_${meta.versionCode}_${meta.lastUpdateTime}_${if (item.isTvApp) 1 else 0}.webp"
                        activeCacheFiles.add(cacheFileName)
                        val cachedFile = File(iconCacheDir, cacheFileName)

                        var iconDataUrl = ""
                        var iconTransparent = true
                        var iconIsBanner = false

                        if (cachedFile.exists()
                            && cachedFile.isFile
                            && cachedFile.length() in 1L..524288L
                            && cachedFile.canonicalPath.startsWith(dirCanonical + File.separator)
                        ) {
                            val cachedBytes = runCatching { cachedFile.readBytes() }.getOrNull()
                            if (cachedBytes != null && cachedBytes.isNotEmpty()) {
                                val encoded = Base64.encodeToString(cachedBytes, Base64.NO_WRAP)
                                iconDataUrl = "data:image/webp;base64,$encoded"
                                iconTransparent = false
                                iconIsBanner = true
                            }
                        }

                        if (iconDataUrl.isEmpty()) {
                            val bannerDrawable = resolveBannerDrawable(pm, item)
                            val webpBytes = if (bannerDrawable != null) {
                                encodeWideBanner16x9WebpBytes(bannerDrawable, fillWide = true)
                            } else {
                                val iconDrawable = runCatching {
                                    pm.getApplicationIcon(pkg)
                                }.getOrElse {
                                    item.resolveInfo?.loadIcon(pm) ?: item.appInfo?.loadIcon(pm)
                                }
                                encodeFallbackIcon16x9WebpBytes(iconDrawable)
                            }

                            if (webpBytes != null && webpBytes.isNotEmpty()) {
                                if (cachedFile.canonicalPath.startsWith(dirCanonical + File.separator)) {
                                    runCatching {
                                        val tmpFile = File(iconCacheDir, "$cacheFileName.tmp")
                                        FileOutputStream(tmpFile).use { fos ->
                                            fos.write(webpBytes)
                                            fos.flush()
                                        }
                                        if (!tmpFile.renameTo(cachedFile)) {
                                            FileOutputStream(cachedFile).use { fos ->
                                                fos.write(webpBytes)
                                                fos.flush()
                                            }
                                            tmpFile.delete()
                                        }
                                    }
                                }
                                val encoded = Base64.encodeToString(webpBytes, Base64.NO_WRAP)
                                iconDataUrl = "data:image/webp;base64,$encoded"
                                iconTransparent = false
                                iconIsBanner = true
                            }
                        }

                        Triple(item.isTvApp, label.lowercase(), JSObject().apply {
                            put("name", label)
                            put("packageName", pkg)
                            put("icon", iconDataUrl)
                            put("iconTransparent", iconTransparent)
                            put("iconIsBanner", iconIsBanner)
                            put("version", meta.versionName)
                            put("category", category)
                            put("isTvApp", item.isTvApp)
                        })
                    }.getOrNull()
                }.sortedWith(
                    compareByDescending<Triple<Boolean, String, JSObject>> { it.first }
                        .thenBy { it.second }
                )

                cleanupStaleCachedIcons(iconCacheDir, activeCacheFiles)

                val jsonApps = JSArray()
                for ((_, _, obj) in entries) {
                    jsonApps.put(obj)
                }

                val result = JSObject()
                result.put("unchanged", false)
                result.put("signature", manifestSignature)
                result.put("apps", jsonApps)
                call.resolve(result)
            } catch (ex: Exception) {
                call.reject("Failed to query installed apps", ex)
            }
        }
    }

    @PluginMethod
    fun launchApp(call: PluginCall) {
        val packageName = call.getString("packageName")?.trim() ?: ""
        if (!safePackageRegex.matches(packageName) || packageName == context.packageName) {
            call.reject("Invalid target package name")
            return
        }

        val pm = context.packageManager
        val launchIntent = pm.getLeanbackLaunchIntentForPackage(packageName)
            ?: pm.getLaunchIntentForPackage(packageName)

        if (launchIntent == null) {
            call.reject("No launchable activity found for package")
            return
        }

        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(launchIntent)
            val result = JSObject()
            result.put("launched", true)
            result.put("packageName", packageName)
            call.resolve(result)
        } catch (ex: Exception) {
            call.reject("Unable to launch application", ex)
        }
    }

    @PluginMethod
    fun openAppDetails(call: PluginCall) {
        val packageName = call.getString("packageName")?.trim() ?: ""
        if (!safePackageRegex.matches(packageName)) {
            call.reject("Invalid target package name")
            return
        }

        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.fromParts("package", packageName, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (ex: Exception) {
            call.reject("Unable to open app details", ex)
        }
    }

    @PluginMethod
    fun uninstallApp(call: PluginCall) {
        val packageName = call.getString("packageName")?.trim() ?: ""
        if (!safePackageRegex.matches(packageName) || packageName == context.packageName) {
            call.reject("Invalid target package name")
            return
        }

        val intent = Intent(Intent.ACTION_DELETE).apply {
            data = Uri.fromParts("package", packageName, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("initiated", true))
        } catch (ex: Exception) {
            call.reject("Unable to start uninstall flow", ex)
        }
    }

    private fun canRequestPackageInstallsCompat(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true
        }
        return runCatching { context.packageManager.canRequestPackageInstalls() }.getOrDefault(false)
    }

    @PluginMethod
    fun canInstallUpdates(call: PluginCall) {
        call.resolve(JSObject().put("canInstall", canRequestPackageInstallsCompat()))
    }

    @PluginMethod
    fun openInstallPermissionSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(JSObject().put("opened", false))
            return
        }
        val pm = context.packageManager
        val pkgUri = Uri.parse("package:" + context.packageName)
        val candidates = listOf(
            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, pkgUri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            },
            Intent(Settings.ACTION_SECURITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            },
            Intent(Settings.ACTION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        )
        for (intent in candidates) {
            try {
                if (intent.resolveActivity(pm) != null) {
                    context.startActivity(intent)
                    call.resolve(JSObject().put("opened", true))
                    return
                }
            } catch (_: Throwable) {
                // Try next fallback settings screen
            }
        }
        call.resolve(JSObject().put("opened", false))
    }

    @PluginMethod
    fun cancelAppUpdateDownload(call: PluginCall) {
        updateCancelled.set(true)
        call.resolve(JSObject().put("cancelled", true))
    }

    private fun getUpdatesCacheDir(): File {
        val dir = File(context.cacheDir, "updates")
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return dir
    }

    private fun cleanupUpdatesDir(keepFileName: String? = null) {
        try {
            val dir = File(context.cacheDir, "updates")
            if (!dir.exists() || !dir.isDirectory) return
            val files = dir.listFiles() ?: return
            for (f in files) {
                if (f != null && f.isFile && f.name != keepFileName) {
                    f.delete()
                }
            }
        } catch (_: Throwable) {
            // Ignore cleanup failure
        }
    }

    private fun sanitizeVersionFileTag(rawTag: String?): String {
        val src = (rawTag ?: "").trim()
        val sb = StringBuilder()
        for (ch in src) {
            if (sb.length >= 32) break
            if ((ch in 'a'..'z') || (ch in 'A'..'Z') || (ch in '0'..'9') || ch == '.' || ch == '_' || ch == '-') {
                sb.append(ch)
            }
        }
        val cleaned = sb.toString().trim('.', '-', '_')
        return if (cleaned.isNotEmpty()) cleaned else "latest"
    }

    private fun isTrustedGithubAssetUrl(rawUrl: String): Boolean {
        return try {
            val parsed = URL(rawUrl)
            if (!"https".equals(parsed.protocol, ignoreCase = true)) return false
            if (!parsed.userInfo.isNullOrEmpty()) return false
            val port = parsed.port
            if (port != -1 && port != 443) return false
            val host = (parsed.host ?: "").lowercase()
            val allowedHost = host == "github.com"
                || host == "objects.githubusercontent.com"
                || host == "release-assets.githubusercontent.com"
                || host == "github-releases.githubusercontent.com"
            if (!allowedHost) return false

            val addrs = InetAddress.getAllByName(host)
            if (addrs.isEmpty()) return false
            for (addr in addrs) {
                if (addr.isAnyLocalAddress
                    || addr.isLoopbackAddress
                    || addr.isLinkLocalAddress
                    || addr.isSiteLocalAddress
                    || addr.isMulticastAddress
                ) {
                    return false
                }
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun verifyDownloadedSelfApk(apkFile: File): Boolean {
        if (!apkFile.exists() || !apkFile.isFile || apkFile.length() < 102400L) {
            return false
        }
        // Verify ZIP/APK header magic bytes PK\x03\x04
        try {
            val header = ByteArray(4)
            apkFile.inputStream().use { stream ->
                if (stream.read(header) != 4) return false
            }
            if (header[0] != 0x50.toByte() || header[1] != 0x4B.toByte()
                || header[2] != 0x03.toByte() || header[3] != 0x04.toByte()
            ) {
                return false
            }
        } catch (_: Throwable) {
            return false
        }

        return try {
            val pm = context.packageManager
            val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageArchiveInfo(
                    apkFile.absolutePath,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageArchiveInfo(apkFile.absolutePath, 0)
            }
            pkgInfo != null && pkgInfo.packageName == context.packageName
        } catch (_: Throwable) {
            false
        }
    }

    private fun emitUpdateProgress(
        status: String,
        bytesDownloaded: Long,
        totalBytes: Long,
        percent: Int
    ) {
        val evt = JSObject()
        evt.put("status", status)
        evt.put("bytesDownloaded", bytesDownloaded)
        evt.put("totalBytes", totalBytes)
        evt.put("percent", percent)
        notifyListeners("apkUpdateProgress", evt)
    }

    private fun launchApkInstallerIntent(apkFile: File): Boolean {
        val authority = context.packageName + ".fileprovider"
        val apkUri = FileProvider.getUriForFile(context, authority, apkFile)
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
        }
        try {
            context.startActivity(viewIntent)
            return true
        } catch (_: ActivityNotFoundException) {
            @Suppress("DEPRECATION")
            val installIntent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
                data = apkUri
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
            }
            return try {
                context.startActivity(installIntent)
                true
            } catch (_: Throwable) {
                false
            }
        } catch (_: Throwable) {
            return false
        }
    }

    @PluginMethod
    fun downloadAndInstallUpdate(call: PluginCall) {
        val rawUrl = call.getString("apkUrl")?.trim() ?: ""
        val versionTag = sanitizeVersionFileTag(call.getString("versionTag"))
        val expectedSizeHint = (call.getDouble("expectedSizeBytes") ?: 0.0).toLong().coerceAtLeast(0L)

        if (!isTrustedGithubAssetUrl(rawUrl)) {
            call.reject("Update URL must be an HTTPS GitHub release asset.")
            return
        }

        if (!updateInProgress.compareAndSet(false, true)) {
            call.reject("An update download is already in progress.")
            return
        }
        updateCancelled.set(false)

        updateExecutor.execute {
            val updatesDir = getUpdatesCacheDir()
            val dirCanonical = updatesDir.canonicalPath
            val finalFileName = "ambient-tv-" + versionTag + ".apk"
            val finalApkFile = File(updatesDir, finalFileName)
            val tempApkFile = File(updatesDir, finalFileName + ".part")

            try {
                if (!finalApkFile.canonicalPath.startsWith(dirCanonical + File.separator)
                    || !tempApkFile.canonicalPath.startsWith(dirCanonical + File.separator)
                ) {
                    call.reject("Invalid cache destination path.")
                    return@execute
                }

                // Reuse already-downloaded, verified APK for this exact version (e.g. after granting permission)
                if (verifyDownloadedSelfApk(finalApkFile)) {
                    cleanupUpdatesDir(keepFileName = finalFileName)
                    val len = finalApkFile.length()
                    if (!canRequestPackageInstallsCompat()) {
                        emitUpdateProgress("permission-required", len, len, 100)
                        call.resolve(
                            JSObject()
                                .put("status", "permission-required")
                                .put("cached", true)
                        )
                        return@execute
                    }
                    val launched = launchApkInstallerIntent(finalApkFile)
                    if (!launched) {
                        call.reject("Could not open Android's package installer on this TV.")
                        return@execute
                    }
                    emitUpdateProgress("installer-launched", len, len, 100)
                    call.resolve(
                        JSObject()
                            .put("status", "installer-launched")
                            .put("cached", true)
                    )
                    return@execute
                }

                cleanupUpdatesDir()
                if (tempApkFile.exists()) {
                    tempApkFile.delete()
                }

                emitUpdateProgress("downloading", 0L, expectedSizeHint, 0)

                var currentUrl = rawUrl
                var connection: HttpURLConnection? = null
                var redirectCount = 0
                while (redirectCount < 6) {
                    if (updateCancelled.get()) {
                        emitUpdateProgress("cancelled", 0L, expectedSizeHint, 0)
                        call.resolve(
                            JSObject()
                                .put("status", "cancelled")
                                .put("cached", false)
                        )
                        return@execute
                    }
                    if (!isTrustedGithubAssetUrl(currentUrl)) {
                        call.reject("Blocked untrusted redirect host during update download.")
                        return@execute
                    }
                    val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = false
                        connectTimeout = 15000
                        readTimeout = 30000
                        requestMethod = "GET"
                        setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream")
                        setRequestProperty("User-Agent", "AmbientTvLauncher-Updater/1.0")
                    }
                    val code = conn.responseCode
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308
                    ) {
                        val location = conn.getHeaderField("Location")
                        conn.disconnect()
                        if (location.isNullOrBlank()) {
                            call.reject("Broken redirect while fetching update APK.")
                            return@execute
                        }
                        currentUrl = URL(URL(currentUrl), location).toString()
                        redirectCount += 1
                        continue
                    }
                    connection = conn
                    break
                }

                if (connection == null) {
                    call.reject("Too many redirects while downloading update APK.")
                    return@execute
                }

                try {
                    val statusCode = connection.responseCode
                    if (statusCode < 200 || statusCode >= 300) {
                        call.reject("Download failed with HTTP status " + statusCode + ".")
                        return@execute
                    }

                    val headerLen = connection.getHeaderField("Content-Length")?.trim()?.toLongOrNull()
                        ?: connection.contentLength.toLong()
                    val totalBytes = if (headerLen > 0L) headerLen else expectedSizeHint
                    val maxBytes = 150L * 1024L * 1024L
                    if (totalBytes > maxBytes) {
                        call.reject("Update package exceeds 150 MB safety limit.")
                        return@execute
                    }

                    var downloaded = 0L
                    var lastEmitMs = 0L
                    var lastEmitPct = -1

                    BufferedInputStream(connection.inputStream, 16384).use { input ->
                        FileOutputStream(tempApkFile).use { output ->
                            val buf = ByteArray(16384)
                            while (true) {
                                if (updateCancelled.get()) {
                                    tempApkFile.delete()
                                    emitUpdateProgress("cancelled", downloaded, totalBytes, 0)
                                    call.resolve(
                                        JSObject()
                                            .put("status", "cancelled")
                                            .put("cached", false)
                                    )
                                    return@execute
                                }
                                val read = input.read(buf)
                                if (read == -1) break
                                downloaded += read
                                if (downloaded > maxBytes) {
                                    tempApkFile.delete()
                                    call.reject("Update package exceeded 150 MB safety limit.")
                                    return@execute
                                }
                                output.write(buf, 0, read)

                                val pct = if (totalBytes > 0L) {
                                    ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 99)
                                } else {
                                    0
                                }
                                val now = System.currentTimeMillis()
                                if (now - lastEmitMs >= 160L || pct >= lastEmitPct + 2) {
                                    lastEmitMs = now
                                    lastEmitPct = pct
                                    emitUpdateProgress("downloading", downloaded, totalBytes, pct)
                                }
                            }
                            output.flush()
                        }
                    }

                    emitUpdateProgress("verifying", downloaded, downloaded, 100)

                    if (!verifyDownloadedSelfApk(tempApkFile)) {
                        tempApkFile.delete()
                        call.reject("Downloaded file is not a valid Ambient TV Launcher APK.")
                        return@execute
                    }

                    if (finalApkFile.exists()) {
                        finalApkFile.delete()
                    }
                    if (!tempApkFile.renameTo(finalApkFile)) {
                        tempApkFile.delete()
                        call.reject("Could not finalize downloaded update file.")
                        return@execute
                    }

                    val finalSize = finalApkFile.length()
                    if (!canRequestPackageInstallsCompat()) {
                        emitUpdateProgress("permission-required", finalSize, finalSize, 100)
                        call.resolve(
                            JSObject()
                                .put("status", "permission-required")
                                .put("cached", true)
                        )
                        return@execute
                    }

                    val launched = launchApkInstallerIntent(finalApkFile)
                    if (!launched) {
                        call.reject("Could not open Android's package installer on this TV.")
                        return@execute
                    }

                    emitUpdateProgress("installer-launched", finalSize, finalSize, 100)
                    call.resolve(
                        JSObject()
                            .put("status", "installer-launched")
                            .put("cached", false)
                    )
                } finally {
                    connection.disconnect()
                }
            } catch (ex: Exception) {
                if (tempApkFile.exists()) {
                    tempApkFile.delete()
                }
                val msg = ex.message?.takeIf { it.isNotBlank() } ?: "Could not download update APK."
                call.reject(msg, ex)
            } finally {
                updateInProgress.set(false)
            }
        }
    }

    private fun resolveBannerDrawable(pm: PackageManager, entry: ResolvedEntry): Drawable? {
        runCatching { entry.activityInfo?.loadBanner(pm) }.getOrNull()?.let { return it }
        val actName = entry.activityInfo?.name
        if (!actName.isNullOrBlank()) {
            runCatching {
                pm.getActivityBanner(ComponentName(entry.packageName, actName))
            }.getOrNull()?.let { return it }
        }
        runCatching { pm.getApplicationBanner(entry.packageName) }.getOrNull()?.let { return it }
        return runCatching { entry.appInfo?.loadBanner(pm) }.getOrNull()
    }

    private fun queryActivitiesCompat(pm: PackageManager, intent: Intent): List<ResolveInfo> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(
                intent,
                PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong())
            )
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(intent, PackageManager.MATCH_ALL)
        }
    }

    private fun resolveActivityCompat(pm: PackageManager, intent: Intent): ResolveInfo? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.resolveActivity(intent, PackageManager.ResolveInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.resolveActivity(intent, 0)
        }
    }

    private fun getInstalledApplicationsCompat(pm: PackageManager): List<ApplicationInfo> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getInstalledApplications(PackageManager.ApplicationInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.getInstalledApplications(0)
        }
    }

    private fun getPackageMetadataCompat(pm: PackageManager, packageName: String): PackageMeta {
        return runCatching {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, 0)
            }
            val versionName = info.versionName?.takeIf { it.isNotBlank() } ?: "1.0"
            val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                info.versionCode.toLong()
            }
            PackageMeta(
                versionName = versionName,
                versionCode = versionCode,
                lastUpdateTime = info.lastUpdateTime
            )
        }.getOrDefault(PackageMeta(versionName = "1.0", versionCode = 0L, lastUpdateTime = 0L))
    }

    private fun resolveCategoryLabel(appInfo: ApplicationInfo?, isTvApp: Boolean): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && appInfo != null) {
            when (appInfo.category) {
                ApplicationInfo.CATEGORY_GAME -> return "Games"
                ApplicationInfo.CATEGORY_AUDIO -> return "Music & Audio"
                ApplicationInfo.CATEGORY_VIDEO -> return "Video & Streaming"
                ApplicationInfo.CATEGORY_IMAGE -> return "Photos & Media"
                ApplicationInfo.CATEGORY_SOCIAL -> return "Social"
                ApplicationInfo.CATEGORY_NEWS -> return "News"
                ApplicationInfo.CATEGORY_MAPS -> return "Maps & Navigation"
                ApplicationInfo.CATEGORY_PRODUCTIVITY -> return "Productivity"
            }
        }
        return if (isTvApp) "Android TV" else "Installed App"
    }

    private fun encodeWideBanner16x9WebpBytes(drawable: Drawable, fillWide: Boolean): ByteArray? {
        val targetW = 256
        val targetH = 144
        val bitmap = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.rgb(5, 6, 8))

        val iw = drawable.intrinsicWidth
        val ih = drawable.intrinsicHeight
        val isWideDrawable = iw <= 0 || ih <= 0 || (iw.toFloat() / ih.toFloat()) >= 1.35f

        if (fillWide && isWideDrawable) {
            drawable.setBounds(0, 0, targetW, targetH)
            drawable.draw(canvas)
        } else {
            val boxH = (targetH * 0.72f).roundToInt()
            val ratio = if (iw > 0 && ih > 0) iw.toFloat() / ih.toFloat() else 1f
            val boxW = (boxH * ratio).roundToInt().coerceAtMost((targetW * 0.86f).roundToInt())
            val left = (targetW - boxW) / 2
            val top = (targetH - boxH) / 2
            drawable.setBounds(left, top, left + boxW, top + boxH)
            drawable.draw(canvas)
        }

        val stream = ByteArrayOutputStream()
        val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            @Suppress("DEPRECATION")
            Bitmap.CompressFormat.WEBP
        }
        bitmap.compress(format, 85, stream)
        bitmap.recycle()
        return stream.toByteArray()
    }

    private fun encodeFallbackIcon16x9WebpBytes(drawable: Drawable?): ByteArray? {
        if (drawable == null) return null
        val targetW = 256
        val targetH = 144
        val bitmap = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.rgb(5, 6, 8))

        val iw = drawable.intrinsicWidth
        val ih = drawable.intrinsicHeight
        val boxH = (targetH * 0.68f).roundToInt()
        val ratio = if (iw > 0 && ih > 0) iw.toFloat() / ih.toFloat() else 1f
        val boxW = (boxH * ratio).roundToInt().coerceAtMost((targetW * 0.84f).roundToInt())
        val left = (targetW - boxW) / 2
        val top = (targetH - boxH) / 2
        drawable.setBounds(left, top, left + boxW, top + boxH)
        drawable.draw(canvas)

        val stream = ByteArrayOutputStream()
        val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            @Suppress("DEPRECATION")
            Bitmap.CompressFormat.WEBP
        }
        bitmap.compress(format, 85, stream)
        bitmap.recycle()
        return stream.toByteArray()
    }
}
