package dev.linv.home

import android.net.Uri
import androidx.core.net.toUri

private const val APP_SCHEME = "maison"
private const val OPEN_ANOTHER_HOUSE = "open"
private const val OPEN_A_PAGE = "page"

fun originOf(uri: Uri): String? {
    val authority = uri.encodedAuthority?.lowercase()?.takeIf { it.isNotEmpty() && '@' !in it } ?: return null
    val local = BuildConfig.DEBUG && uri.scheme == "http" && uri.host == "localhost"
    return "${uri.scheme}://$authority".takeIf { uri.scheme == "https" || local }
}

fun addressTyped(text: String): Uri? {
    val typed = text.trim()
    val uri = (if ("://" in typed) typed else "https://$typed").toUri()
    return uri.takeIf { originOf(it) != null && (uri.host == "localhost" || '.' in uri.host.orEmpty()) }
}

fun destinationOf(link: Uri): Uri? = when {
    link.scheme != APP_SCHEME -> link
    link.host == OPEN_ANOTHER_HOUSE -> link.getQueryParameter("url")?.let(::addressTyped)
    link.host == OPEN_A_PAGE -> Hub.page(link.encodedPath + link.encodedQuery?.let { "?$it" }.orEmpty()).toUri()
    else -> null
}
