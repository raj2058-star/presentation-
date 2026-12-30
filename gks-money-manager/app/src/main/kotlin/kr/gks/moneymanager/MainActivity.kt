package kr.gks.moneymanager

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.Toast
import java.io.IOException

/** Hosts the bundled web app and supplies the browser features a bare WebView lacks. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private var openCallback: ValueCallback<Array<Uri>>? = null
    private var pendingSave: String? = null

    @SuppressLint("SetJavaScriptEnabled") // Only the bundled page is ever loaded; the app has no internet access.
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        web = WebView(this).apply {
            setBackgroundColor(0xFFF5F7FA.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true // localStorage holds all of the user's data
            settings.allowContentAccess = false
            addJavascriptInterface(Bridge(), "AndroidApp")
            webChromeClient = Chrome()
        }
        setContentView(web)
        // Keep this address: localStorage belongs to it, so changing it would hide existing data.
        web.loadUrl("file:///android_asset/index.html")
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        web.evaluateJavascript("window.appBack ? window.appBack() : false") { handled ->
            if (handled != "true") moveTaskToBack(true)
        }
    }

    override fun onDestroy() {
        (web.parent as? ViewGroup)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        val uri = if (result == RESULT_OK) data?.data else null
        when (request) {
            REQUEST_OPEN -> {
                openCallback?.onReceiveValue(uri?.let { arrayOf(it) })
                openCallback = null
            }
            REQUEST_SAVE -> {
                if (uri != null) writePending(uri)
                pendingSave = null
            }
        }
    }

    private fun writePending(uri: Uri) {
        val content = pendingSave
        if (content == null) { // Android closed the app while the file picker was open
            toast("Could not save. Please export again.")
            return
        }
        try {
            val out = contentResolver.openOutputStream(uri, "wt") ?: throw IOException("No output stream")
            out.use { it.write(content.toByteArray()) }
            toast("File saved.")
        } catch (e: IOException) {
            toast("Could not save the file.")
        } catch (e: SecurityException) {
            toast("Could not save the file.")
        }
    }

    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_LONG).show()

    private fun launch(intent: Intent, request: Int): Boolean = try {
        startActivityForResult(intent, request)
        true
    } catch (e: ActivityNotFoundException) {
        toast("No file manager is available on this phone.")
        false
    }

    private inner class Bridge {
        /** Called by download() in index.html, because a WebView cannot download blob: URLs. */
        @JavascriptInterface
        fun saveFile(name: String, content: String, mime: String) = runOnUiThread {
            pendingSave = content
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime)
                .putExtra(Intent.EXTRA_TITLE, name)
            if (!launch(intent, REQUEST_SAVE)) pendingSave = null
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onShowFileChooser(
            view: WebView?,
            callback: ValueCallback<Array<Uri>>,
            params: FileChooserParams?,
        ): Boolean {
            openCallback?.onReceiveValue(null)
            openCallback = callback
            // Many file managers do not recognise JSON, so filtering would grey out valid backups.
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            if (launch(intent, REQUEST_OPEN)) return true
            openCallback = null
            return false
        }

        override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult): Boolean {
            dialog(message, result).show()
            return true
        }

        override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult): Boolean {
            dialog(message, result).setNegativeButton(android.R.string.cancel) { _, _ -> result.cancel() }.show()
            return true
        }

        private fun dialog(message: String?, result: JsResult) = AlertDialog.Builder(this@MainActivity)
            .setMessage(message)
            .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm() }
            .setOnCancelListener { result.cancel() }
    }

    private companion object {
        const val REQUEST_OPEN = 1
        const val REQUEST_SAVE = 2
    }
}
