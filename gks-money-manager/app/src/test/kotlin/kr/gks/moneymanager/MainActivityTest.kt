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

    private fun choose(accept: String, camera: Boolean, got: (Array<Uri>?) -> Unit) = shadowOf(web).webChromeClient.onShowFileChooser(web, { got(it) }, object : android.webkit.WebChromeClient.FileChooserParams() {
        override fun getMode() = MODE_OPEN
        override fun getAcceptTypes() = arrayOf(accept)
        override fun isCaptureEnabled() = camera
        override fun getTitle() = null
        override fun getFilenameHint() = null
        override fun createIntent() = Intent()
    })

    @Test
    fun takesPhotoAndPicksPicture() {
        var got: Array<Uri>? = null
        assertTrue(choose("image/*", true) { got = it })
        val camera = shadowOf(activity).nextStartedActivityForResult
        assertEquals("android.media.action.IMAGE_CAPTURE", camera.intent.action)
        shadowOf(activity).receiveResult(camera.intent, Activity.RESULT_OK, null)
        assertEquals("kr.gks.moneymanager.photos", got!!.single().authority)
        assertTrue(choose("image/*", false) { got = it })
        val gallery = shadowOf(activity).nextStartedActivityForResult.intent
        assertEquals("image/*", gallery.type)
        shadowOf(activity).receiveResult(gallery, Activity.RESULT_CANCELED, null)
        assertNull(got)
    }

    @Test
    fun microphoneOnlyForOwnPage() {
        class Ask(val from: String, val what: Array<String>) : android.webkit.PermissionRequest() {
            var answer = ""
            override fun getOrigin() = Uri.parse(from)
            override fun getResources() = what
            override fun grant(resources: Array<out String>) { answer = "yes" }
            override fun deny() { answer = "no" }
        }
        val audio = arrayOf(android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE)
        val client = shadowOf(web).webChromeClient
        val foreign = Ask("https://example.com/", audio).also(client::onPermissionRequest)
        val camera = Ask("file:///", audio + android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE).also(client::onPermissionRequest)
        val own = Ask("file:///", audio).also(client::onPermissionRequest)
        assertEquals(listOf("no", "no", ""), listOf(foreign.answer, camera.answer, own.answer))
        activity.onRequestPermissionsResult(6, arrayOf(android.Manifest.permission.RECORD_AUDIO), intArrayOf(android.content.pm.PackageManager.PERMISSION_GRANTED))
        assertEquals("yes", own.answer)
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

    @Test
    fun answersTheFileReaderFromTheAppOnly() {
        fun request(url: String, main: Boolean = false) = object : WebResourceRequest {
            override fun getUrl() = Uri.parse(url)
            override fun isForMainFrame() = main
            override fun isRedirect() = false
            override fun hasGesture() = false
            override fun getMethod() = "GET"
            override fun getRequestHeaders() = emptyMap<String, String>()
        }
        val client = shadowOf(web).webViewClient
        val site = "https://appassets.androidplatform.net/"
        fun answer(name: String) = client.shouldInterceptRequest(web, request(site + name))!!
        assertEquals(200, answer("ai/files.html").let { if (it.mimeType == "text/html") 200 else it.statusCode })
        assertEquals("text/javascript", answer("ai/files/pdf.min.mjs").mimeType)
        assertTrue(answer("ai/files/kor.traineddata.gz").data.readBytes().size > 1_000_000)
        for (other in listOf("index.html", "ai/files/../../index.html", "ai/files/none.js", "x")) assertEquals(404, answer(other).statusCode)
        assertNull(client.shouldInterceptRequest(web, request("https://example.com/ai/files.html")))
        assertTrue(client.shouldOverrideUrlLoading(web, request(site + "ai/files.html", main = true)))
        assertTrue(!client.shouldOverrideUrlLoading(web, request(site + "ai/files.html")))
    }

    @Test
    fun microphoneIsAskedForOnlyWhenListening() {
        assertNull(shadowOf(activity).lastRequestedPermission)
        val local = shadowOf(web).getJavascriptInterface("GKSLocal") as kr.gks.moneymanager.ai.LocalAi
        local.call("c1", "listen", "{\"lang\":\"en\"}")
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(listOf(android.Manifest.permission.RECORD_AUDIO), shadowOf(activity).lastRequestedPermission.requestedPermissions.toList())
        activity.onRequestPermissionsResult(shadowOf(activity).lastRequestedPermission.requestCode, emptyArray(), intArrayOf(-1))
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(shadowOf(web).lastEvaluatedJavascript.contains("'error'"))
    }

    @Test
    fun listeningEndsAfterTheSpeakerIsSilent() {
        fun run(sound: List<Double>): Pair<Int, Boolean> {
            val end = kr.gks.moneymanager.ai.SpeechEnd()
            val n = sound.indexOfFirst { end.finished(it) }
            return n to end.spoke
        }
        val quiet = List(400) { 40.0 }
        assertEquals(79 to false, run(quiet))
        assertEquals(33 to true, run(List(10) { 40.0 } + List(5) { 3000.0 } + List(6) { 60.0 } + List(5) { 2500.0 } + List(20) { 50.0 }).let { it.first - 5 to it.second })
        assertEquals(279 to true, run(List(5) { 40.0 } + List(400) { 3000.0 }))
        assertEquals(false, run(List(400) { 900.0 }).second)
    }

    @Test
    fun aDownloadIsKeptOnlyWhenItsChecksumIsRight() {
        val folder = java.nio.file.Files.createTempDirectory("pack").toFile()
        val archive = java.io.File(folder, "a.tar.bz2")
        org.apache.commons.compress.archivers.tar.TarArchiveOutputStream(
            org.apache.commons.compress.compressors.bzip2.BZip2CompressorOutputStream(archive.outputStream()),
        ).use { tar ->
            for (name in listOf("top/model.onnx", "top/sub/data", "top/skip.wav")) {
                val body = name.toByteArray()
                tar.putArchiveEntry(org.apache.commons.compress.archivers.tar.TarArchiveEntry(name).apply { size = body.size.toLong() })
                tar.write(body)
                tar.closeArchiveEntry()
            }
        }
        val tools = kr.gks.moneymanager.ai.Downloads({ false }) { _, _ -> }
        tools.unpack(archive, java.io.File(folder, "out")) { !it.endsWith(".wav") }
        assertEquals("top/sub/data", java.io.File(folder, "out/sub/data").readText())
        assertTrue(java.io.File(folder, "out/model.onnx").exists() && !java.io.File(folder, "out/skip.wav").exists())

        val target = java.io.File(folder, "m.gguf")
        java.io.File(folder, "m.gguf.part").writeText("GGUF damaged")
        val problem = runCatching { tools.fetch("https://127.0.0.1:1/x", null, "0".repeat(64), 12, target) }.exceptionOrNull()
        assertTrue(problem!!.message!!.contains("damaged") && !target.exists() && !java.io.File(folder, "m.gguf.part").exists())
    }

    @Test
    fun opensAgainWhenAndroidStopsThePageButNotForever() {
        val client = shadowOf(web).webViewClient
        val detail = object : android.webkit.RenderProcessGoneDetail() {
            override fun didCrash() = false
            override fun rendererPriorityAtExit() = 0
        }
        assertTrue(!client.onRenderProcessGone(web, detail))
        org.robolectric.shadows.ShadowSystemClock.advanceBy(java.time.Duration.ofSeconds(10))
        assertTrue(client.onRenderProcessGone(web, detail))
        assertTrue(ShadowToast.getTextOfLatestToast().contains("opened again"))
    }

    /** Uses the internet, so it runs only when asked for: GKS_DOWNLOADS=1 ./gradlew testDebugUnitTest */
    @Test
    fun realDownloadsArriveCompleteAndCanBeContinued() {
        org.junit.Assume.assumeTrue(System.getenv("GKS_DOWNLOADS") == "1")
        val folder = java.nio.file.Files.createTempDirectory("real").toFile()
        val model = java.io.File(folder, "m.gguf")
        var stopAt = 20_000_000L
        val tools = kr.gks.moneymanager.ai.Downloads({ java.io.File(folder, "m.gguf.part").length() > stopAt }) { _, _ -> }
        fun get() = tools.model("ai/smollm2", System.getenv("GKS_MODEL_SHA"), 105_454_144, model)
        assertEquals("stopped", runCatching { get() }.exceptionOrNull()!!.message)
        assertTrue(java.io.File(folder, "m.gguf.part").length() in stopAt..90_000_000L)
        stopAt = Long.MAX_VALUE
        get()
        assertEquals(105_454_144, model.length())
        val pack = kr.gks.moneymanager.ai.Voice.packs.getValue("voice-ne")
        val archive = java.io.File(folder, "v.tar.bz2")
        tools.fetch(pack.address, null, pack.sha, pack.size, archive)
        tools.unpack(archive, java.io.File(folder, pack.id), pack.keep)
        for (needed in pack.needs) assertTrue(needed, java.io.File(folder, pack.id + "/" + needed).exists())
        folder.deleteRecursively()
    }

    /**
     * Speaks with the real voice packs and listens to itself, on a computer. Runs only when asked for:
     * GKS_VOICES=/folder/with/packs LD_LIBRARY_PATH=/sherpa-onnx-linux-x64-jni/lib ./gradlew testDebugUnitTest
     */
    @Test
    fun realVoicesAreUnderstood() {
        val packs = System.getenv("GKS_VOICES")
        org.junit.Assume.assumeTrue(packs != null)
        val voice = kr.gks.moneymanager.ai.Voice(activity, java.io.File(packs!!), 2, false)
        val heard = { text: String, lang: String -> voice.selfTest(text, lang, 0).also { println("HEARD $lang: $it") } }
        assertTrue(heard("How much did I send to Nepal this month?", "en").lowercase().contains("how much did i send to nepal"))
        // These letters reach the app in two pieces: 썼, 월, 피, 비.
        assertTrue(heard("이번 달에 얼마 썼어?", "ko").replace(" ", "").contains("이번달에얼마썼어"))
        assertTrue(heard("지난달 월급이 얼마였죠?", "ko").contains("월급"))
        assertTrue(heard("교통비를 줄이고 싶어요.", "ko").contains("교통비"))
        for (more in listOf("커피 사는 데 돈을 썼습니다.", "저금을 얼마나 했어요?", "네팔에 돈을 보냈어요.")) heard(more, "ko")
        assertTrue(heard("मैले नेपाल कति पैसा पठाएँ?", "ne").contains("नेपाल"))
        voice.release()
    }
}
