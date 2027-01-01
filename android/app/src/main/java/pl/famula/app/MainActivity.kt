package pl.famula.app

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.launch
import org.json.JSONObject

/** Shows the family site. Signing in and printing are done by the phone, see web/src/androidApp.ts. */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var offline: View
    private var loadFailed = false

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val pickFile = registerForActivityResult(StartActivityForResult()) { result ->
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data))
        fileCallback = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            setBackgroundColor(getColor(R.color.background))
            webViewClient = Client()
            webChromeClient = Chrome()
        }
        offline = offlineView()
        val root = FrameLayout(this).apply {
            addView(web, MATCH_PARENT, MATCH_PARENT)
            addView(offline, MATCH_PARENT, MATCH_PARENT)
        }
        // Keep the page clear of the status bar, camera cut-out and keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val i = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
            )
            view.updatePadding(i.left, i.top, i.right, i.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            // Only pages from our own address can reach this.
            WebViewCompat.addWebMessageListener(web, "FamulaApp", setOf(BuildConfig.SITE)) { _, message, _, isMainFrame, reply ->
                if (isMainFrame) onPageMessage(message.data.orEmpty()) { reply.postMessage(it) }
            }
        }

        onBackPressedDispatcher.addCallback(this) {
            if (web.canGoBack()) web.goBack() else finish()
        }

        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(BuildConfig.SITE)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush() // the sign-in survives the app being closed
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    private fun onPageMessage(text: String, reply: (String) -> Unit) {
        val message = runCatching { JSONObject(text) }.getOrNull() ?: return
        when (message.optString("type")) {
            "google-sign-in" -> lifecycleScope.launch { reply(signIn(message.optString("clientId")).toString()) }
            "print" -> getSystemService(PrintManager::class.java)
                .print(getString(R.string.app_name), web.createPrintDocumentAdapter(getString(R.string.app_name)), PrintAttributes.Builder().build())
        }
    }

    private suspend fun signIn(clientId: String): JSONObject {
        val answer = JSONObject()
        try {
            val request = GetCredentialRequest.Builder()
                .addCredentialOption(GetSignInWithGoogleOption.Builder(clientId).build())
                .build()
            val credential = CredentialManager.create(this).getCredential(this, request).credential
            if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                answer.put("idToken", GoogleIdTokenCredential.createFrom(credential.data).idToken)
            }
        } catch (e: GetCredentialCancellationException) {
            Log.i("Famula", "Sign-in cancelled: ${e.message}")
            answer.put("cancelled", true)
        } catch (e: Exception) {
            Log.w("Famula", "Sign-in failed", e)
        }
        return answer
    }

    private fun offlineView() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        isVisible = false
        setBackgroundColor(getColor(R.color.background))
        val space = (24 * resources.displayMetrics.density).toInt()
        setPadding(space, space, space, space)
        addView(TextView(context).apply {
            setText(R.string.offline)
            textSize = 18f
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, space)
        })
        addView(Button(context).apply {
            setText(R.string.retry)
            setOnClickListener { web.reload() }
        }, LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT)
    }

    private inner class Client : WebViewClient() {
        /** Links to other sites open in the browser, not here. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            val site = Uri.parse(BuildConfig.SITE)
            if (url.scheme == site.scheme && url.host == site.host) return false
            if (url.scheme in setOf("https", "http", "mailto", "tel")) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                } catch (e: ActivityNotFoundException) {
                    Log.w("Famula", "No app opens $url", e)
                }
            }
            return true
        }

        override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
            loadFailed = false
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            loadFailed = true
            offline.isVisible = true
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (!loadFailed) offline.isVisible = false
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            try {
                pickFile.launch(params.createIntent())
            } catch (e: ActivityNotFoundException) {
                fileCallback = null
                return false
            }
            return true
        }
    }
}
