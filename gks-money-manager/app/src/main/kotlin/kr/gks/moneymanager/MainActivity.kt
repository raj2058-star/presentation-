package kr.gks.moneymanager

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ComponentCallbacks2
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.os.SystemClock
import android.provider.MediaStore
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kr.gks.moneymanager.ai.LocalAi
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException

/** Hosts the bundled web app and supplies the browser features a bare WebView lacks. */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private var openCallback: ValueCallback<Array<Uri>>? = null
    private var pendingSave: String? = null
    private var ai: LocalAi? = null
    private var photo: Uri? = null
    private var microphone: PermissionRequest? = null

    @SuppressLint("SetJavaScriptEnabled") // Only the bundled page is ever loaded.
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        // Off in the app that is installed: only the emulatorTest build is debuggable.
        WebView.setWebContentsDebuggingEnabled(applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        web = WebView(this).apply {
            setBackgroundColor(0xFFF5F7FA.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true // localStorage holds all of the user's data
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = false // the online voice answers after the user has spoken
            addJavascriptInterface(Bridge(), "AndroidApp")
            webChromeClient = Chrome()
            webViewClient = BundledPageOnly()
        }
        ai = LocalAi(this, web, REQUEST_MODEL, REQUEST_MICROPHONE).also { web.addJavascriptInterface(it, "GKSLocal") }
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

    override fun onRequestPermissionsResult(request: Int, permissions: Array<out String>, results: IntArray) {
        val granted = results.firstOrNull() == PackageManager.PERMISSION_GRANTED
        if (request == REQUEST_MICROPHONE) ai?.microphoneAnswered(granted)
        if (request == REQUEST_ONLINE_VOICE) {
            microphone?.let { if (granted) it.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else it.deny() }
            microphone = null
        }
    }

    /** The assistant never speaks or listens while the app is not on the screen. */
    override fun onStop() {
        ai?.leave()
        super.onStop()
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) ai?.giveMemoryBack()
    }

    override fun onDestroy() {
        ai?.close()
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
            REQUEST_PHOTO -> {
                openCallback?.onReceiveValue(if (result == RESULT_OK) photo?.let { arrayOf(it) } else null)
                openCallback = null
                photo = null
            }
            REQUEST_SAVE -> {
                if (uri != null) writePending(uri)
                pendingSave = null
            }
            REQUEST_MODEL -> ai?.picked(uri)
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
        toast(if (request == REQUEST_PHOTO) "No camera app is available on this device." else "No file manager is available on this device.")
        false
    }

    /**
     * Google does not allow sign-in inside a WebView, so Android's own account picker is used.
     * The resulting one-time token goes straight to Firebase Authentication in the page.
     */
    private fun signIn(clientId: String) {
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(GetSignInWithGoogleOption.Builder(clientId).build())
            .build()
        CredentialManager.create(this).getCredentialAsync(
            this, request, CancellationSignal(), mainExecutorCompat(),
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(result: GetCredentialResponse) {
                    val credential = result.credential
                    if (credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                        report("googleToken", GoogleIdTokenCredential.createFrom(credential.data).idToken)
                    } else {
                        report("googleFailed", "Google did not return an account.")
                    }
                }

                override fun onError(e: GetCredentialException) {
                    when (e) {
                        is GetCredentialCancellationException -> Unit
                        is NoCredentialException -> report("googleFailed", "No Google account could be used. Add your account in Android settings, and check that this app's SHA-1 is registered in Firebase.")
                        else -> report("googleFailed", "Google sign-in failed: ${e.message}")
                    }
                }
            },
        )
    }

    private fun mainExecutorCompat() = java.util.concurrent.Executor { runOnUiThread(it) }

    private fun report(function: String, value: String) =
        web.evaluateJavascript("window.GKSCloud && GKSCloud.$function(${JSONObject.quote(value)})", null)

    /** Links can never replace the bundled page, which has access to the user's records. */
    private inner class BundledPageOnly : WebViewClient() {
        private val opened = SystemClock.elapsedRealtime()

        /**
         * Android can stop the page to free memory, for example while a large AI model is open.
         * Without this the whole app would close. The records are on the device, so it opens again.
         */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view !== web || SystemClock.elapsedRealtime() - opened < 5_000) return false
            toast("The page was closed to free memory and opened again.")
            recreate()
            return true
        }

        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?) =
            request?.url?.toString()?.startsWith("file:///android_asset/") != true &&
                !(request?.isForMainFrame == false && request.url?.host == FILE_READER)

        /** The assistant's file reader needs a web address to start its workers. It is answered from the app itself, never from the internet. */
        override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
            val url = request?.url ?: return null
            if (url.host != FILE_READER) return null
            val name = url.path.orEmpty().removePrefix("/")
            // Android's build tools store .gz files unpacked and without their ending.
            val content = if (name.startsWith("ai/files") && ".." !in name) asset(name) ?: asset(name.removeSuffix(".gz")) else null
            val type = when (name.substringAfterLast('.')) {
                "html" -> "text/html"
                "js", "mjs" -> "text/javascript"
                "wasm" -> "application/wasm"
                else -> "application/octet-stream"
            }
            return if (content == null) WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            else WebResourceResponse(type, if (type.startsWith("text/")) "utf-8" else null, content)
        }

        private fun asset(name: String) = try {
            assets.open(name)
        } catch (e: IOException) {
            null
        }
    }

    private inner class Bridge {
        @JavascriptInterface
        fun googleSignIn(clientId: String) = runOnUiThread { signIn(clientId) }

        @JavascriptInterface
        fun googleSignOut() = runOnUiThread {
            CredentialManager.create(this@MainActivity).clearCredentialStateAsync(
                ClearCredentialStateRequest(), null, mainExecutorCompat(),
                object : CredentialManagerCallback<Void?, ClearCredentialException> {
                    override fun onResult(result: Void?) = Unit
                    override fun onError(e: ClearCredentialException) = Unit // Firebase is signed out either way
                },
            )
        }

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
            val pictures = params?.acceptTypes.orEmpty().any { it.startsWith("image/") }
            if (pictures && params?.isCaptureEnabled == true) {
                // The camera app writes one picture into this app's own temporary folder. Earlier ones are removed first.
                val folder = File(cacheDir, "photos").apply { deleteRecursively(); mkdirs() }
                photo = FileProvider.getUriForFile(this@MainActivity, "$packageName.photos", File(folder, "photo-${System.currentTimeMillis()}.jpg"))
                val camera = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                if (launch(camera, REQUEST_PHOTO)) return true
                openCallback = null
                return false
            }
            if (pictures) {
                if (launch(Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"), REQUEST_OPEN)) return true
                openCallback = null
                return false
            }
            // Many file managers do not recognise JSON, so filtering would grey out valid backups.
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            if (launch(intent, REQUEST_OPEN)) return true
            openCallback = null
            return false
        }

        /** Only the app's own page may use the microphone, and only for the online voice the user started. Never the camera or anything else. */
        override fun onPermissionRequest(request: PermissionRequest) {
            if (request.origin?.scheme != "file" || !request.resources.contentEquals(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))) return request.deny()
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) return request.grant(request.resources)
            microphone?.deny()
            microphone = request
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_ONLINE_VOICE)
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (microphone === request) microphone = null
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
        const val REQUEST_MODEL = 3
        const val REQUEST_MICROPHONE = 4
        const val REQUEST_PHOTO = 5
        const val REQUEST_ONLINE_VOICE = 6
        const val FILE_READER = "appassets.androidplatform.net"
    }
}
