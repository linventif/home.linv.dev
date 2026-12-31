package dev.linv.home

import android.content.ClipboardManager
import android.util.Base64
import android.webkit.WebView
import androidx.core.graphics.toColorInt
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * Fonctions natives offertes à la webapp (`window.MaisonNative`, côté web : frontend/src/lib/native.ts).
 * Échanges JSON : `{id, method, params}` → `{id, result}` ou `{id, error}`. Injecté seulement dans les pages
 * du hub.
 */
class Bridge(private val activity: HubActivity) {
    fun attach(web: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(web, "MaisonNative", setOf(Hub.origin)) { _, message, _, isMainFrame, reply ->
            if (!isMainFrame) return@addWebMessageListener
            val call = JSONObject(message.data ?: return@addWebMessageListener)
            activity.lifecycleScope.launch {
                val answer = JSONObject().put("id", call.getInt("id"))
                try {
                    answer.put("result", handle(call.getString("method"), call.optJSONObject("params") ?: JSONObject()))
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    answer.put("error", e.message ?: "Erreur de l'application")
                }
                reply.postMessage(answer.toString())
            }
        }
    }

    private suspend fun handle(method: String, params: JSONObject): Any = when (method) {
        "push.status" -> pushStatus()
        "push.enable" -> {
            suspendCancellableCoroutine { activity.requestNotifications { it.resume(Unit) } }
            if (Notifications.allowed(activity)) Push.subscribe(activity, params.getString("vapid"))
            pushStatus()
        }
        "push.disable" -> {
            Push.unsubscribe(activity)
            pushStatus()
        }
        "push.settings" -> {
            Notifications.openSettings(activity)
            JSONObject()
        }
        "update.status" -> JSONObject().put("needsPermission", Updater.needsPermission(activity))
        "update.allow" -> {
            Updater.openPermission(activity)
            JSONObject()
        }
        "bars.set" -> {
            activity.paintBars(params.getString("top").toColorInt(), params.getString("bottom").toColorInt())
            JSONObject()
        }
        "icon.set" -> {
            AppIcon.choose(activity, params.getString("icon"))
            JSONObject()
        }
        "house.scan" -> JSONObject().put("text", Scanner.read(activity))
        "house.open" -> {
            val address = addressTyped(params.getString("url"))
            requireNotNull(address) { activity.getString(R.string.not_a_house) }
            activity.visit(address)
            JSONObject()
        }
        "clipboard.read" -> readClipboard()
        else -> throw IllegalArgumentException("Fonction inconnue : mets l'application à jour")
    }

    private fun pushStatus() = JSONObject()
        .put("permission", Notifications.permission(activity))
        .put("subscription", Push.subscription(activity) ?: JSONObject.NULL)

    /** Les WebView refusent `navigator.clipboard.read()` ; l'écriture, elle, fonctionne. */
    private fun readClipboard(): JSONObject {
        val item = activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0) ?: return JSONObject()
        val uri = item.uri
        val mime = uri?.let { activity.contentResolver.getType(it) }
        if (uri != null && mime?.startsWith("image/") == true) {
            val bytes = activity.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return JSONObject()
            return JSONObject().put("mime", mime).put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
        }
        return JSONObject().put("text", item.coerceToText(activity).toString())
    }
}
