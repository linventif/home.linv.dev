package dev.linv.home

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import androidx.core.net.toUri
import org.json.JSONObject

object Notifications {
    private const val NEWS = "news"
    private const val ALERTS = "alerts"
    private const val UPDATES = "updates"

    private fun prefs(context: Context) = context.getSharedPreferences("notifications", Context.MODE_PRIVATE)

    fun allowed(context: Context) = NotificationManagerCompat.from(context).areNotificationsEnabled()

    /** Mêmes valeurs que `Notification.permission` dans un navigateur. */
    fun permission(context: Context): String = when {
        allowed(context) -> "granted"
        prefs(context).getBoolean("asked", false) -> "denied"
        else -> "default"
    }

    fun markAsked(context: Context) = prefs(context).edit { putBoolean("asked", true) }

    fun openSettings(context: Context) = context.startActivity(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
    )

    /** Message du hub, voir `Payload` dans backend/src/push.rs. */
    fun show(context: Context, data: JSONObject) {
        val urgent = data.optBoolean("requireInteraction")
        val body = data.optString("body")
        val tag = data.optString("tag").ifEmpty { System.currentTimeMillis().toString() }
        val open = Intent(context, HubActivity::class.java)
            .setAction(Intent.ACTION_VIEW)
            .setData(Hub.page(data.optString("url", "/")).toUri())
        post(
            context,
            tag,
            NotificationCompat.Builder(context, if (urgent) ALERTS else NEWS)
                .setContentTitle(data.optString("title", "Maison"))
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setCategory(if (urgent) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_SOCIAL)
                .setPriority(if (urgent) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_HIGH),
            open,
        )
    }

    /** Android refuse d'installer seul (avant Android 12, notamment) : il faut toucher pour confirmer. */
    fun showUpdate(context: Context, confirm: Intent) = post(
        context,
        UPDATES,
        NotificationCompat.Builder(context, UPDATES)
            .setContentTitle(context.getString(R.string.update_ready))
            .setContentText(context.getString(R.string.update_tap)),
        confirm,
    )

    @SuppressLint("MissingPermission") // Vérifiée par allowed().
    private fun post(context: Context, tag: String, builder: NotificationCompat.Builder, open: Intent) {
        if (!allowed(context)) return
        createChannels(context)
        val tap = PendingIntent.getActivity(
            context,
            tag.hashCode(),
            open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        builder.setSmallIcon(AppIcon.shape(context))
            .setLargeIcon(AppIcon.picture(context))
            .setColor(context.getColor(R.color.brand))
            .setContentIntent(tap)
            .setAutoCancel(true)
        NotificationManagerCompat.from(context).notify(tag, 0, builder.build())
    }

    private fun createChannels(context: Context) {
        fun channel(id: String, name: Int, info: Int?, importance: Int) =
            NotificationChannel(id, context.getString(name), importance).apply { info?.let { description = context.getString(it) } }
        context.getSystemService(NotificationManager::class.java).createNotificationChannels(
            listOf(
                channel(NEWS, R.string.channel_news, R.string.channel_news_info, NotificationManager.IMPORTANCE_HIGH),
                channel(ALERTS, R.string.channel_alerts, R.string.channel_alerts_info, NotificationManager.IMPORTANCE_HIGH).apply {
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 600, 300, 600, 300, 600)
                },
                channel(UPDATES, R.string.channel_updates, null, NotificationManager.IMPORTANCE_LOW),
            ),
        )
    }
}
