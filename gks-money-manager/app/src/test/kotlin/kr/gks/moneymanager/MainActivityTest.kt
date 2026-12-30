package kr.gks.moneymanager

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Looper
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowToast
import java.io.ByteArrayOutputStream

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MainActivityTest {
    private lateinit var activity: MainActivity
    private lateinit var web: WebView

    @Before
    fun start() {
        activity = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        web = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as WebView
    }

    @Test
    fun opensBundledPageWithStorage() {
        assertEquals("file:///android_asset/index.html", shadowOf(web).lastLoadedUrl)
        assertTrue(web.settings.javaScriptEnabled && web.settings.domStorageEnabled)
        assertTrue(activity.assets.open("index.html").reader().readText().contains("GKS Money Manager 2027"))
    }

    @Test
    fun keepsOtherPagesOutAndIncludesSync() {
        fun blocked(url: String) = shadowOf(web).webViewClient.shouldOverrideUrlLoading(web, object : WebResourceRequest {
            override fun getUrl() = Uri.parse(url)
            override fun isForMainFrame() = true
            override fun isRedirect() = false
            override fun hasGesture() = true
            override fun getMethod() = "GET"
            override fun getRequestHeaders() = emptyMap<String, String>()
        })
        assertTrue(blocked("https://example.com/") && blocked("file:///sdcard/x.html") && !blocked("file:///android_asset/index.html"))
        assertTrue(activity.assets.open("cloud.js").readBytes().size > 100_000)
    }

    @Test
    fun savesExportToChosenFile() {
        val bridge = shadowOf(web).getJavascriptInterface("AndroidApp")
        bridge.javaClass.getMethod("saveFile", String::class.java, String::class.java, String::class.java)
            .apply { isAccessible = true }.invoke(bridge, "x.csv", "₩ नेपाल", "text/csv")
        shadowOf(Looper.getMainLooper()).idle()
        val intent = shadowOf(activity).nextStartedActivityForResult.intent
        assertEquals(Intent.ACTION_CREATE_DOCUMENT, intent.action)
        val uri = Uri.parse("content://test/1")
        val out = ByteArrayOutputStream()
        shadowOf(activity.contentResolver).registerOutputStream(uri, out)
        shadowOf(activity).receiveResult(intent, Activity.RESULT_OK, Intent().setData(uri))
        assertEquals("₩ नेपाल", out.toString("UTF-8"))
        assertEquals("File saved.", ShadowToast.getTextOfLatestToast())
    }

    @Test
    fun returnsChosenBackupOrNothing() {
        var chosen: Array<Uri>? = null
        val chrome = shadowOf(web).webChromeClient
        val uri = Uri.parse("content://test/2")
        assertTrue(chrome.onShowFileChooser(web, { chosen = it }, null))
        shadowOf(activity).receiveResult(shadowOf(activity).nextStartedActivityForResult.intent, Activity.RESULT_OK, Intent().setData(uri))
        assertEquals(uri, chosen!![0])
        chrome.onShowFileChooser(web, { chosen = it }, null)
        shadowOf(activity).receiveResult(shadowOf(activity).nextStartedActivityForResult.intent, Activity.RESULT_CANCELED, null)
        assertNull(chosen)
    }
}
