package dev.linv.home

import android.content.Context
import android.net.Uri
import androidx.core.content.edit
import androidx.core.net.toUri
import java.io.File

object Hub {
    private const val ADDRESS = "address"
    private const val FOLDER_OF_A_WEBVIEW_ALREADY_USED = "app_webview"

    @Volatile
    var origin = BuildConfig.SHARED_SERVER
        private set

    private fun prefs(context: Context) = context.getSharedPreferences("hub", Context.MODE_PRIVATE)

    fun load(context: Context) {
        val known = prefs(context).getString(ADDRESS, null)
        origin = known ?: addressBeforeTheChoiceExisted(context) ?: BuildConfig.SHARED_SERVER
        if (known == null) move(context, origin)
    }

    private fun addressBeforeTheChoiceExisted(context: Context): String? {
        val alreadyUsed = File(context.applicationInfo.dataDir, FOLDER_OF_A_WEBVIEW_ALREADY_USED).exists()
        return BuildConfig.FIRST_HOUSE.takeIf { alreadyUsed }
    }

    fun move(context: Context, address: String) {
        prefs(context).edit(commit = true) { putString(ADDRESS, address) }
        origin = address
    }

    fun owns(uri: Uri): Boolean = originOf(uri) == origin

    fun page(path: String?): String {
        if (path == null) return "$origin/"
        val uri = (if (path.startsWith("/")) origin + path else path).toUri()
        return if (owns(uri)) uri.toString() else "$origin/"
    }
}
