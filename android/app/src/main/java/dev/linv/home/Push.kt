package dev.linv.home

import android.content.Context
import androidx.core.content.edit
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.UnifiedPush
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

/**
 * Abonnement Web Push de l'appli, au même format que celui d'un navigateur : le hub l'enregistre et lui
 * envoie des messages chiffrés sans savoir qu'il s'agit d'une appli native.
 */
object Push {
    private const val SUBSCRIPTION = "subscription"
    private var waiting: CompletableDeferred<String?>? = null

    private fun prefs(context: Context) = context.getSharedPreferences("push", Context.MODE_PRIVATE)

    fun subscription(context: Context): JSONObject? = prefs(context).getString(SUBSCRIPTION, null)?.let(::JSONObject)

    /** Abonne ce téléphone. Sans effet s'il l'est déjà, mais récupère l'adresse à jour si Google l'a changée. */
    suspend fun subscribe(context: Context, vapid: String) {
        val answer = CompletableDeferred<String?>()
        waiting = answer
        // Toujours les services Google Play, même si une autre appli UnifiedPush est installée.
        UnifiedPush.saveDistributor(context, context.packageName)
        UnifiedPush.register(context, vapid = vapid)
        val error = withTimeoutOrNull(20_000) { answer.await() ?: "" } ?: "Les services Google Play ne répondent pas"
        // Hors ligne, l'abonnement déjà obtenu reste valable.
        if (error.isNotEmpty() && subscription(context) == null) throw IllegalStateException(error)
    }

    fun unsubscribe(context: Context) {
        UnifiedPush.unregister(context)
        prefs(context).edit { remove(SUBSCRIPTION) }
    }

    fun onEndpoint(context: Context, endpoint: PushEndpoint) {
        val keys = endpoint.pubKeySet ?: return
        val json = JSONObject()
            .put("endpoint", endpoint.url)
            .put("keys", JSONObject().put("p256dh", keys.pubKey).put("auth", keys.auth))
        prefs(context).edit { putString(SUBSCRIPTION, json.toString()) }
        waiting?.complete(null)
    }

    fun onFailure(reason: FailedReason) {
        val message = when (reason) {
            FailedReason.NETWORK -> "Pas de connexion : réessaie dans un instant"
            FailedReason.ACTION_REQUIRED -> "Les services Google Play sont absents ou désactivés sur ce téléphone"
            else -> "Google n'a pas accepté l'abonnement aux notifications ($reason)"
        }
        waiting?.complete(message)
    }

    fun onLost(context: Context) = prefs(context).edit { remove(SUBSCRIPTION) }
}

class MaisonPushService : PushService() {
    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) = Push.onEndpoint(this, endpoint)

    override fun onMessage(message: PushMessage, instance: String) {
        // Un message illisible ne vient pas du hub, ou date d'anciennes clés.
        if (!message.decrypted) return
        val data = runCatching { JSONObject(String(message.content)) }.getOrNull() ?: return
        Notifications.show(this, data)
    }

    override fun onRegistrationFailed(reason: FailedReason, instance: String) = Push.onFailure(reason)

    override fun onUnregistered(instance: String) = Push.onLost(this)
}
