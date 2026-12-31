package dev.linv.home

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.CookieManager
import android.webkit.JsResult
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.core.content.FileProvider
import androidx.core.graphics.ColorUtils
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import java.io.File

/**
 * Affiche la webapp du hub et lui apporte ce qu'une WebView ne sait pas faire seule : passkeys, appareil
 * photo, téléchargements, liens externes, et les fonctions natives de [Bridge].
 */
class HubActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var offline: View

    private val bars = Bars()

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var photo: Uri? = null
    private var permissionCallback: (() -> Unit)? = null

    private val pickFile = registerForActivityResult(StartActivityForResult()) { result ->
        val callback = fileCallback ?: return@registerForActivityResult
        fileCallback = null
        val clip = result.data?.clipData
        val files = when {
            result.resultCode != RESULT_OK -> emptyList()
            clip != null -> List(clip.itemCount) { clip.getItemAt(it).uri }
            // L'appareil photo ne renvoie rien : la photo est dans le fichier qu'on lui a donné.
            else -> listOfNotNull(result.data?.data ?: photo)
        }
        callback.onReceiveValue(files.toTypedArray())
    }

    private val askPermission = registerForActivityResult(RequestPermission()) {
        permissionCallback?.invoke()
        permissionCallback = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        web = createWebView()
        offline = createOfflineScreen()
        val root = FrameLayout(this).apply {
            background = bars
            addView(web, MATCH_PARENT, MATCH_PARENT)
            addView(offline, MATCH_PARENT, MATCH_PARENT)
        }
        paintBars(getColor(R.color.surface), getColor(R.color.surface))
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)

        onBackPressedDispatcher.addCallback(this) {
            if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
        }

        // Appli tuée par Android entre-temps : on revient à la même page. Si une notification la relance,
        // onNewIntent() charge ensuite la sienne.
        val link = intent.data?.let(::destinationOf)
        web.loadUrl(Hub.page(savedInstanceState?.getString(PAGE) ?: link?.toString()))
        if (savedInstanceState == null && link != null && !Hub.owns(link)) visit(link)
        Updater.schedule(this)
    }

    /** Appli déjà ouverte : notification, raccourci ou lien touché. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.data?.let(::destinationOf)?.let(::visit)
    }

    fun visit(link: Uri) {
        val address = originOf(link) ?: return
        if (address == Hub.origin) return web.loadUrl(link.toString())
        AlertDialog.Builder(this)
            .setTitle(getString(R.string.change_house_title, link.host))
            .setMessage(R.string.change_house_text)
            .setPositiveButton(R.string.change_house_yes) { _, _ -> moveTo(address, link) }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun moveTo(address: String, link: Uri) {
        Push.unsubscribe(this)
        Hub.move(this, address)
        val fresh = Intent(this, HubActivity::class.java).setData(link)
        startActivity(fresh.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
    }

    private fun askForAnAddress() {
        val field = EditText(this).apply {
            hint = getString(R.string.address_hint)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        }
        AlertDialog.Builder(this)
            .setTitle(R.string.other_house)
            .setView(field)
            .setPositiveButton(android.R.string.ok) { _, _ ->
                addressTyped(field.text.toString())?.let(::visit) ?: toast(getString(R.string.not_a_house))
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(PAGE, web.url)
    }

    override fun onStart() {
        super.onStart()
        inUse = true
    }

    override fun onPause() {
        super.onPause()
        // La session doit survivre à une fermeture brutale de l'appli.
        CookieManager.getInstance().flush()
    }

    override fun onStop() {
        super.onStop()
        // Pendant une prise de photo l'appli passe derrière, mais elle sert encore.
        inUse = fileCallback != null
        if (!inUse) {
            Updater.checkSoon(this)
            // While the app is on screen, some launchers would close it.
            AppIcon.apply(this)
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        web.destroy()
    }

    /** Behind the system bars, the page goes on: the sky above the house, the ground below. */
    fun paintBars(top: Int, bottom: Int) {
        bars.top = top
        bars.bottom = bottom
        bars.invalidateSelf()
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = ColorUtils.calculateLuminance(top) > 0.4
            isAppearanceLightNavigationBars = ColorUtils.calculateLuminance(bottom) > 0.4
        }
    }

    /** Demande l'autorisation d'afficher des notifications (Android 13+), puis appelle [then]. */
    fun requestNotifications(then: () -> Unit) {
        if (Build.VERSION.SDK_INT < 33 || Notifications.allowed(this)) return then()
        Notifications.markAsked(this)
        permissionCallback = then
        askPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    @SuppressLint("SetJavaScriptEnabled") // Seul le hub est chargé, voir shouldOverrideUrlLoading.
    private fun createWebView() = WebView(this).apply {
        setBackgroundColor(getColor(R.color.surface))
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            userAgentString += " MaisonApp/${BuildConfig.VERSION_NAME}"
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            WebSettingsCompat.setWebAuthenticationSupport(settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP)
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        webViewClient = Pages()
        webChromeClient = Dialogs()
        setDownloadListener { url, userAgent, disposition, mime, _ -> download(url, userAgent, disposition, mime) }
        Bridge(this@HubActivity).attach(this)
    }

    private fun createOfflineScreen() = LinearLayout(this).apply {
        visibility = View.GONE
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        setBackgroundColor(getColor(R.color.surface))
        val gap = (24 * resources.displayMetrics.density).toInt()
        addView(TextView(context).apply {
            setText(R.string.offline)
            setTextColor(getColor(R.color.on_surface))
            textSize = 16f
            gravity = Gravity.CENTER
            setPadding(gap, gap, gap, gap)
        })
        addView(
            Button(context).apply {
                setText(R.string.retry)
                setOnClickListener { web.reload() }
            },
            LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT),
        )
        addView(
            Button(context).apply {
                setText(R.string.other_house)
                setOnClickListener { askForAnAddress() }
            },
            LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT),
        )
    }

    private inner class Pages : WebViewClient() {
        private var failed = false

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (Hub.owns(request.url)) return false
            openOutside(request.url)
            return true
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            failed = false
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            failed = true
            offline.visibility = View.VISIBLE
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (!failed) offline.visibility = View.GONE
        }

        /** Android a fermé le moteur web (mémoire) : on repart d'une WebView neuve au lieu de planter. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }

    private inner class Dialogs : WebChromeClient() {
        override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult): Boolean {
            AlertDialog.Builder(this@HubActivity).setMessage(message)
                .setPositiveButton(android.R.string.ok, null)
                .setOnDismissListener { result.confirm() }
                .show()
            return true
        }

        override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean {
            var accepted = false
            AlertDialog.Builder(this@HubActivity).setMessage(message)
                .setPositiveButton(android.R.string.ok) { _, _ -> accepted = true }
                .setNegativeButton(android.R.string.cancel, null)
                .setOnDismissListener { if (accepted) result.confirm() else result.cancel() }
                .show()
            return true
        }

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            photo = null
            val types = params.acceptTypes.filter { it.isNotBlank() }
            val images = types.isNotEmpty() && types.all { it.startsWith("image/") }
            val camera = if (images) cameraIntent() else null
            val pick = Intent(Intent.ACTION_GET_CONTENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(if (images) "image/*" else "*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
            val intent = when {
                camera == null -> pick
                params.isCaptureEnabled -> camera
                else -> Intent.createChooser(pick, getString(R.string.choose_photo))
                    .putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera))
            }
            return try {
                pickFile.launch(intent)
                true
            } catch (_: ActivityNotFoundException) {
                fileCallback = null
                false
            }
        }
    }

    private fun cameraIntent(): Intent {
        val dir = File(cacheDir, "photos").apply { mkdirs() }
        // Les photos précédentes ont déjà été envoyées.
        dir.listFiles()?.filter { it.lastModified() < System.currentTimeMillis() - 24 * 3600_000 }?.forEach { it.delete() }
        val uri = FileProvider.getUriForFile(this, "$packageName.files", File(dir, "photo-${System.currentTimeMillis()}.jpg"))
        photo = uri
        return Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
    }

    private fun openOutside(uri: Uri) {
        // Pas de « intent: » ni de « file: » : une note partagée ne doit pas pouvoir piloter le téléphone.
        if (uri.scheme !in setOf("https", "http", "mailto", "tel", "sms", "geo", "webcal")) return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: ActivityNotFoundException) {
            toast(getString(R.string.no_app))
        }
    }

    private fun download(url: String, userAgent: String, disposition: String?, mime: String?) {
        val uri = url.toUri()
        if (!Hub.owns(uri)) return openOutside(uri)
        // Le hub envoie les photos en « inline », dont guessFileName() ignore le nom.
        val name = URLUtil.guessFileName(url, disposition?.replaceFirst("inline", "attachment"), mime)
        try {
            val request = DownloadManager.Request(uri)
                .setTitle(name)
                .setMimeType(mime)
                .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url).orEmpty())
                .addRequestHeader("User-Agent", userAgent)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            // Avant Android 10, le dossier public demande une permission de plus : on garde celui de l'appli.
            if (Build.VERSION.SDK_INT >= 29) {
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
            } else {
                request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name)
            }
            getSystemService(DownloadManager::class.java).enqueue(request)
            toast(getString(R.string.downloading, name))
        } catch (_: RuntimeException) {
            toast(getString(R.string.download_failed))
        }
    }

    private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

    companion object {
        private const val PAGE = "page"

        /** Vrai tant que quelqu'un se sert de l'appli : une mise à jour la fermerait sous ses doigts. */
        @Volatile
        var inUse = false
            private set
    }
}
