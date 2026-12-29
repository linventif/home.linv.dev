package dev.linv.home

import android.net.Uri
import androidx.core.net.toUri

/** Le hub familial : seule origine affichée dans l'appli, tout le reste s'ouvre dans le navigateur. */
object Hub {
    const val ORIGIN = BuildConfig.HUB_URL
    private val base = ORIGIN.toUri()

    fun owns(uri: Uri): Boolean = uri.scheme == base.scheme && uri.authority == base.authority

    /** Adresse complète d'une page (« /cars/12 »), ou l'accueil si elle ne mène pas au hub. */
    fun page(path: String?): String {
        if (path == null) return "$ORIGIN/"
        val uri = (if (path.startsWith("/")) ORIGIN + path else path).toUri()
        return if (owns(uri)) uri.toString() else "$ORIGIN/"
    }
}
