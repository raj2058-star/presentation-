package kr.gks.moneymanager.ai

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.content.res.Configuration
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.OpenableColumns
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.Collections
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import kotlin.concurrent.thread

/**
 * What the Assistant page can ask the phone to do. Models and voices are kept in the app's private storage, and everything
 * except pressing Download works without internet.
 */
class LocalAi(private val activity: Activity, private val web: WebView, private val requestModel: Int, private val requestMicrophone: Int) {
    private val models = File(activity.filesDir, "models").apply { mkdirs() }
    private val voices = File(activity.filesDir, "voices").apply { mkdirs() }
    private val memory = ActivityManager.MemoryInfo().also { activity.getSystemService(ActivityManager::class.java).getMemoryInfo(it) }.totalMem
    private val voice = Voice(activity, voices, threads().coerceAtMost(4), memory > 5_500_000_000)
    private val brain = Executors.newSingleThreadExecutor()
    private val speech = Executors.newSingleThreadExecutor()
    private val downloading = Collections.synchronizedSet(HashSet<String>())
    private var llama: Llama? = null
    private var open = ""
    private var wanted: Pair<String, Int>? = null
    private var waitingImport: Pair<String, JSONObject>? = null
    private var waitingListen: Pair<String, JSONObject>? = null

    @Volatile private var closed = false
    @Volatile private var talking = false

    /** Whether the phone itself is set to a dark screen. The page cannot see that, because the app's own theme is light. */
    @JavascriptInterface
    fun dark() = activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    /** Every answer goes back to the page with the id of its question. */
    @JavascriptInterface
    fun call(id: String, name: String, json: String) {
        val a = JSONObject(json)
        when (name) {
            "info" -> aside(id) { info() }
            "download" -> aside(id) { download(id, a) }
            "pack" -> aside(id) { pack(id, a.getString("id")) }
            "cancel" -> { downloading.remove(a.getString("name")); done(id, true) }
            "remove" -> run(brain, id) { remove(modelFile(a.getString("name"))) }
            "removePack" -> run(speech, id) {
                voice.release()
                File(voices, Voice.packs.getValue(a.getString("id")).id).deleteRecursively()
            }
            "import" -> activity.runOnUiThread { pick(id, a) }
            "load" -> run(brain, id) { load(modelFile(a.getString("name")).name, a.getInt("context")) }
            "unload" -> run(brain, id) { unload(); true }
            "generate" -> run(brain, id) { generate(id, a) }
            "stop" -> { llama?.stop(); done(id, true) }
            "speak" -> run(speech, id) {
                val parts = a.getJSONArray("parts")
                voice.speak(
                    List(parts.length()) { parts.getString(it) }, a.getString("lang"), a.getInt("sid"),
                    a.getDouble("speed").toFloat().coerceIn(.5f, 2f), a.getDouble("volume").toFloat().coerceIn(0f, 1f),
                ) { level, part -> progress(id, JSONArray().put(level.toDouble()).put(part)) }
                true
            }
            "hush" -> { voice.hush(); done(id, true) }
            "pause", "resume" -> { voice.pause(name == "pause"); done(id, true) }
            "listen" -> activity.runOnUiThread { listen(id, a) }
            "dropListen" -> {
                voice.dropListening()
                activity.runOnUiThread {
                    waitingListen?.let { done(it.first, "") }
                    waitingListen = null
                }
                done(id, true)
            }
            "awake" -> { talking = a.getBoolean("on"); awake(talking); done(id, true) }
            "endListen" -> { voice.endListening(); done(id, true) }
            "selfTest" -> run(speech, id) { voice.selfTest(a.getString("text"), a.getString("lang"), a.getInt("sid")) }
            else -> failed(id, "This is not available.")
        }
    }

    private fun modelFile(name: String): File {
        require(name.matches(Regex("[A-Za-z0-9_-][A-Za-z0-9._-]{0,120}\\.gguf"))) { "This file name cannot be used." }
        return File(models, name)
    }

    private fun info() = JSONObject()
        .put("files", JSONObject().also { all -> models.listFiles()?.forEach { all.put(it.name, it.length()) } })
        .put("free", activity.filesDir.usableSpace).put("ram", memory).put("threads", threads()).put("open", open)
        .put("voice", JSONObject().also { all -> Voice.packs.keys.forEach { all.put(it, voice.ready(it)) } })

    /** The fast processor cores. Using the slow ones as well makes a model slower on most phones. */
    private fun threads(): Int {
        val speeds = (0 until Runtime.getRuntime().availableProcessors()).mapNotNull {
            try {
                File("/sys/devices/system/cpu/cpu$it/cpufreq/cpuinfo_max_freq").readText().trim().toLongOrNull()
            } catch (e: IOException) {
                null
            }
        }
        val fast = speeds.count { it > (speeds.minOrNull() ?: 0L) }
        return (if (fast > 0) fast else Runtime.getRuntime().availableProcessors()).coerceIn(2, 6)
    }

    private fun getting(id: String, key: String, work: (Downloads) -> Unit) {
        if (!downloading.add(key)) throw IOException("This is already being downloaded.")
        awake(true)
        try {
            work(Downloads({ closed || key !in downloading }) { n, all -> progress(id, JSONArray().put(n).put(all)) })
        } finally {
            downloading.remove(key)
            awake(false)
        }
    }

    private fun download(id: String, a: JSONObject): Any {
        val file = modelFile(a.getString("name"))
        val size = a.getLong("size")
        if (activity.filesDir.usableSpace + File(file.path + ".part").length() < size + 200_000_000) throw IOException("There is not enough free storage for this model.")
        getting(id, file.name) { it.model(a.getString("repo"), a.getString("sha"), size, file) }
        return true
    }

    private fun pack(id: String, name: String): Any {
        val pack = Voice.packs.getValue(name)
        if (activity.filesDir.usableSpace < pack.size * 3 + 100_000_000) throw IOException("There is not enough free storage for this voice pack.")
        val archive = File(voices, "$name.tar.bz2")
        getting(id, name) {
            if (!archive.exists()) it.fetch(pack.address, null, pack.sha, pack.size, archive)
            it.unpack(archive, File(voices, name), pack.keep)
            archive.delete()
        }
        return true
    }

    private fun awake(on: Boolean) = activity.runOnUiThread {
        val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (on) activity.window.addFlags(flag) else if (downloading.isEmpty() && !talking) activity.window.clearFlags(flag)
    }

    private fun remove(file: File): Any {
        if (open == file.name) unload()
        if (wanted?.first == file.name) wanted = null
        file.delete()
        File(file.path + ".part").delete()
        return true
    }

    private fun load(name: String, context: Int): Any {
        val engine = llama ?: try {
            System.loadLibrary("gksai")
            Llama().also { it.start(activity.applicationInfo.nativeLibraryDir.toByteArray()) }.also { llama = it }
        } catch (e: UnsatisfiedLinkError) {
            throw IOException("This phone's processor is not supported by the AI model engine.")
        }
        if (open != name) {
            unload()
            val problem = String(engine.load(File(models, name).path.toByteArray(), context.coerceIn(1024, 8192), threads()))
            if (problem.isNotEmpty()) throw IOException("The model could not be opened. There may not be enough free memory. Try a smaller one.")
            open = name
            wanted = name to context
        }
        val about = String(engine.about()).split('|', limit = 2)
        return JSONObject().put("arch", about[0]).put("name", about.getOrElse(1) { "" })
    }

    private fun unload() {
        if (open.isNotEmpty()) llama?.unload()
        open = ""
    }

    private fun generate(id: String, a: JSONObject): Any {
        // The model may have been closed to give memory back while the app was in the background.
        if (open.isEmpty()) wanted?.let { load(it.first, it.second) }
        val engine = llama
        if (open.isEmpty() || engine == null) throw IOException("No model is open.")
        val text = java.io.ByteArrayOutputStream()
        var shown = 0L
        val problem = String(
            engine.generate(
                a.getString("prompt").toByteArray(), a.optString("grammar").toByteArray(),
                a.getInt("limit").coerceIn(1, 1024), a.getDouble("temp").toFloat(),
            ) { piece ->
                text.write(piece)
                if (System.currentTimeMillis() - shown > 80) {
                    shown = System.currentTimeMillis()
                    progress(id, JSONArray().put(String(text.toByteArray()).trimEnd('\uFFFD')))
                }
            },
        )
        if (problem.isNotEmpty()) throw IOException(problem)
        return String(text.toByteArray()).trimEnd('\uFFFD')
    }

    private fun pick(id: String, a: JSONObject) {
        waitingImport = id to a
        try {
            @Suppress("DEPRECATION")
            activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), requestModel)
        } catch (e: android.content.ActivityNotFoundException) {
            waitingImport = null
            failed(id, "No file manager is available on this device.")
        }
    }

    fun picked(uri: Uri?) {
        val (id, a) = waitingImport ?: return
        waitingImport = null
        if (uri == null) return done(id, "")
        aside(id) { import(uri, a) }
    }

    private fun import(uri: Uri, a: JSONObject): Any {
        val (shown, size) = activity.contentResolver.query(uri, null, null, null, null)?.use {
            if (!it.moveToFirst()) return@use null
            val n = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            val s = it.getColumnIndex(OpenableColumns.SIZE)
            (if (n >= 0) it.getString(n) else null) to (if (s >= 0) it.getLong(s) else 0L)
        } ?: ("model.gguf" to 0L)
        if (activity.filesDir.usableSpace < size + 200_000_000) throw IOException("There is not enough free storage for this model.")
        val known = a.optJSONObject("known")?.optString(size.toString()).orEmpty()
        val name = known.ifEmpty { (shown ?: "model").removeSuffix(".gguf").replace(Regex("[^A-Za-z0-9_-]+"), "_").trimStart('.').take(80).ifEmpty { "model" } + ".gguf" }
        val target = modelFile(name)
        val part = File(target.path + ".part")
        try {
            (activity.contentResolver.openInputStream(uri) ?: throw IOException("The file could not be read.")).use { input ->
                val start = ByteArray(4)
                java.io.DataInputStream(input).readFully(start)
                if (String(start, Charsets.ISO_8859_1) != "GGUF") throw IOException("This is not a GGUF model file.")
                part.outputStream().use {
                    it.write(start)
                    input.copyTo(it, 1 shl 18)
                }
            }
            if (!part.renameTo(target)) throw IOException("The file could not be stored.")
        } catch (e: java.io.EOFException) {
            throw IOException("This is not a GGUF model file.")
        } finally {
            part.delete()
        }
        return name
    }

    private fun listen(id: String, a: JSONObject) {
        if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            waitingListen = id to a
            activity.requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), requestMicrophone)
            return
        }
        progress(id, JSONArray().put("listening"))
        val asked = voice.wish
        run(speech, id) {
            voice.listen(a.getString("lang"), asked, { progress(id, JSONArray().put("reading")) }) { progress(id, JSONArray().put(it.toDouble())) }
        }
    }

    fun microphoneAnswered(granted: Boolean) {
        val (id, a) = waitingListen ?: return
        waitingListen = null
        if (granted) listen(id, a) else failed(id, "The microphone is not allowed. You can allow it in Android settings, or type instead.")
    }

    /** Android asks for memory back while the app is in the background: the model opens again with the next question. */
    fun giveMemoryBack() {
        voice.endListening()
        try {
            brain.execute { unload() }
            speech.execute { voice.release() }
        } catch (e: RejectedExecutionException) {
            // Already closed.
        }
    }

    fun leave() {
        voice.hush()
        voice.dropListening()
    }

    fun close() {
        closed = true
        leave()
        llama?.stop()
        brain.execute { unload() }
        speech.execute { voice.release() }
        brain.shutdown()
        speech.shutdown()
    }

    private fun aside(id: String, work: () -> Any) {
        thread(name = "assistant") { answer(id, work) }
    }

    private fun run(where: java.util.concurrent.Executor, id: String, work: () -> Any) = where.execute { answer(id, work) }

    private fun answer(id: String, work: () -> Any) = try {
        done(id, work())
    } catch (e: java.net.UnknownHostException) {
        failed(id, "The download needs internet. Connect and try again.")
    } catch (e: IOException) {
        failed(id, e.message ?: "This did not work.")
    } catch (e: Exception) {
        failed(id, "This did not work: ${e.message}")
    } catch (e: OutOfMemoryError) {
        failed(id, "There is not enough free memory for this.")
    }

    private fun done(id: String, value: Any) = reply(id, "done", if (value is String) JSONObject.quote(value) else value.toString())
    private fun failed(id: String, message: String) = reply(id, "error", JSONObject.quote(message))
    private fun progress(id: String, values: JSONArray) = reply(id, "progress", values.toString())

    private fun reply(id: String, kind: String, json: String) = activity.runOnUiThread {
        if (!closed) web.evaluateJavascript("window.GKSAssistant&&GKSAssistant.reply(${JSONObject.quote(id)},'$kind',$json)", null)
    }
}
