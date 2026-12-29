package dev.linv.home

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.core.content.IntentCompat
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

private const val TAG = "MaisonUpdate"

/**
 * Mise à jour de l'appli depuis le hub (`/app/version.json` et `/app/maison.apk`, produits par la CI).
 * L'interface, elle, vient du site : elle suit chaque déploiement sans passer par ici.
 *
 * L'installation est silencieuse à partir d'Android 12, une fois l'appli autorisée à « installer des applis
 * inconnues » (demandé sur l'accueil). Sinon une notification propose de confirmer. Android vérifie que la
 * nouvelle version porte la même signature que celle déjà installée.
 */
object Updater {
    private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    fun schedule(context: Context) {
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            "update",
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<UpdateWorker>(12, TimeUnit.HOURS).setConstraints(online).build(),
        )
    }

    /** Peu après avoir quitté l'appli : le bon moment pour la remplacer. */
    fun checkSoon(context: Context) {
        WorkManager.getInstance(context).enqueueUniqueWork(
            "update-soon",
            ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<UpdateWorker>().setInitialDelay(1, TimeUnit.MINUTES).setConstraints(online).build(),
        )
    }

    private fun silent(context: Context) = Build.VERSION.SDK_INT >= 31 && context.packageManager.canRequestPackageInstalls()

    /** Vrai s'il ne manque que l'accord de l'utilisateur pour des mises à jour silencieuses. */
    fun needsPermission(context: Context) = Build.VERSION.SDK_INT >= 31 && !silent(context)

    fun openPermission(context: Context) = context.startActivity(
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, "package:${context.packageName}".toUri()),
    )

    fun run(context: Context) {
        val latest = latest() ?: return
        val version = latest.getInt("versionCode")
        val apk = File(context.cacheDir, "update.apk")
        if (version <= BuildConfig.VERSION_CODE) {
            apk.delete()
            return
        }
        val prefs = context.getSharedPreferences("update", Context.MODE_PRIVATE)
        // Confirmation déjà demandée récemment : ne pas harceler.
        if (!silent(context) && System.currentTimeMillis() < prefs.getLong("quietUntil", 0)) return
        val sha256 = latest.getString("sha256")
        if (!apk.exists() || digest(apk) != sha256) {
            download("${Hub.ORIGIN}/app/maison.apk", apk)
            if (digest(apk) != sha256) {
                apk.delete()
                throw IOException("APK incomplet")
            }
        }
        if (HubActivity.inUse) return
        Log.i(TAG, "installation de la version $version")
        install(context, apk)
    }

    /** `null` si le hub ne publie pas d'APK (il répond alors par la page d'accueil). */
    private fun latest(): JSONObject? {
        val connection = open("${Hub.ORIGIN}/app/version.json")
        try {
            if (connection.responseCode != 200 || connection.contentType?.startsWith("application/json") != true) return null
            return JSONObject(connection.inputStream.bufferedReader().readText())
        } finally {
            connection.disconnect()
        }
    }

    private fun download(url: String, target: File) {
        val connection = open(url)
        try {
            if (connection.responseCode != 200) throw IOException("HTTP ${connection.responseCode}")
            connection.inputStream.use { input -> target.outputStream().use { input.copyTo(it) } }
        } finally {
            connection.disconnect()
        }
    }

    private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 15_000
        readTimeout = 30_000
        useCaches = false
    }

    private fun digest(file: File): String {
        val sha = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                sha.update(buffer, 0, n)
            }
        }
        return sha.digest().joinToString("") { "%02x".format(it) }
    }

    private fun install(context: Context, apk: File) {
        val installer = context.packageManager.packageInstaller
        installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        if (Build.VERSION.SDK_INT >= 31) {
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("maison.apk", 0, apk.length()).use { out ->
                apk.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            // MUTABLE : le système y ajoute le résultat de l'installation.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            val result = PendingIntent.getBroadcast(context, id, Intent(context, InstallReceiver::class.java), flags)
            session.commit(result.intentSender)
        }
    }
}

class UpdateWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        // Seasons change even when nobody opens the app.
        if (!HubActivity.inUse) AppIcon.apply(applicationContext)
        try {
            Updater.run(applicationContext)
            Result.success()
        } catch (e: IOException) {
            Log.w(TAG, "mise à jour impossible : ${e.message}")
            if (runAttemptCount < 3) Result.retry() else Result.failure()
        }
    }
}

/** Résultat de l'installation. En cas de succès silencieux, Android a déjà remplacé et fermé l'appli. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_SUCCESS -> Unit
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java) ?: return
                context.getSharedPreferences("update", Context.MODE_PRIVATE)
                    .edit { putLong("quietUntil", System.currentTimeMillis() + TimeUnit.HOURS.toMillis(24)) }
                Notifications.showUpdate(context, confirm)
            }
            else -> Log.w(TAG, "installation refusée ($status) : ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
        }
    }
}
