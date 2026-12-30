package kr.gks.moneymanager.ai

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import com.k2fsa.sherpa.onnx.GenerationConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineOmnilingualAsrCtcModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsSupertonicModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import com.k2fsa.sherpa.onnx.OfflineWhisperModelConfig
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.Base64
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.math.sqrt

class Sound(val samples: FloatArray, val rate: Int)

/** A voice pack: where it comes from, what it needs to be complete, and which of its files are kept. */
class Pack(val id: String, val address: String, val sha: String, val size: Long, val needs: List<String>, val keep: (String) -> Boolean)

/** Speaking and listening with models stored on the phone (sherpa-onnx). Sound is never saved and never leaves the phone. */
class Voice(private val context: Context, private val folder: File, private val threads: Int, private val roomy: Boolean) {
    private var tts: OfflineTts? = null
    private var ttsFor = ""
    private var ear: OfflineRecognizer? = null
    private var earFor = ""

    @Volatile private var turn = 0
    @Volatile private var paused = false
    @Volatile private var listening = false

    /** Raised by dropListening. A request to listen made before that is no longer wanted, even if it was still waiting. */
    @Volatile var wish = 0
        private set

    fun ready(id: String) = packs.getValue(id).needs.all { File(folder, "$id/$it").exists() }

    private fun path(id: String, name: String) = File(folder, "$id/$name").path

    @Synchronized
    private fun make(text: String, lang: String, sid: Int, speed: Float): Sound {
        val id = if (lang == "ne") "voice-ne" else "voice"
        if (!ready(id)) throw IOException("This voice is not downloaded yet.")
        if (ttsFor != id) {
            tts?.release()
            tts = null
            ttsFor = ""
            val model = if (id == "voice") {
                OfflineTtsModelConfig(
                    supertonic = OfflineTtsSupertonicModelConfig(
                        durationPredictor = path(id, "duration_predictor.int8.onnx"),
                        textEncoder = path(id, "text_encoder.int8.onnx"),
                        vectorEstimator = path(id, "vector_estimator.int8.onnx"),
                        vocoder = path(id, "vocoder.int8.onnx"),
                        ttsJson = path(id, "tts.json"),
                        unicodeIndexer = path(id, "unicode_indexer.bin"),
                        voiceStyle = path(id, "voice.bin"),
                    ),
                    numThreads = threads,
                )
            } else {
                OfflineTtsModelConfig(
                    vits = OfflineTtsVitsModelConfig(
                        model = path(id, "ne_NP-google-x_low.onnx"),
                        tokens = path(id, "tokens.txt"),
                        dataDir = path(id, "espeak-ng-data"),
                    ),
                    numThreads = threads,
                )
            }
            tts = OfflineTts(config = OfflineTtsConfig(model = model))
            ttsFor = id
        }
        val voice = tts!!
        val made = if (id == "voice") {
            // Voices 0 to 4 of this model are the female ones.
            val config = GenerationConfig(sid = sid.coerceIn(0, 4), speed = speed, numSteps = 5, extra = mapOf("lang" to if (lang == "ko") "ko" else "en"))
            voice.generateWithConfig(text, config)
        } else {
            voice.generate(text, sid.coerceIn(0, voice.numSpeakers() - 1), speed)
        }
        return Sound(made.samples, made.sampleRate)
    }

    @Synchronized
    private fun understand(sound: Sound, lang: String): String {
        val id = if (lang == "ne") "listen-ne" else "listen"
        if (!ready(id)) throw IOException("Speech recognition is not downloaded yet.")
        if (earFor != id + lang) {
            ear?.release()
            ear = null
            earFor = ""
            val model = if (id == "listen") {
                OfflineModelConfig(
                    whisper = OfflineWhisperModelConfig(
                        encoder = path(id, "base-encoder.int8.onnx"),
                        decoder = path(id, "base-decoder.int8.onnx"),
                        language = if (lang == "ko") "ko" else "en",
                        task = "transcribe",
                    ),
                    tokens = wholeLetters(File(folder, "$id/base-tokens.txt")).path,
                    numThreads = threads,
                )
            } else {
                OfflineModelConfig(
                    omnilingual = OfflineOmnilingualAsrCtcModelConfig(model = path(id, "model.int8.onnx")),
                    tokens = path(id, "tokens.txt"),
                    numThreads = threads,
                )
            }
            ear = OfflineRecognizer(config = OfflineRecognizerConfig(modelConfig = model))
            earFor = id + lang
        }
        val recognizer = ear!!
        val stream = recognizer.createStream()
        try {
            stream.acceptWaveform(sound.samples, sound.rate)
            recognizer.decode(stream)
            return joinLetters(recognizer.getResult(stream).text).trim()
        } finally {
            stream.release()
            if (!roomy) {
                ear?.release()
                ear = null
                earFor = ""
            }
        }
    }

    /**
     * Whisper writes many Korean letters in two pieces, and sherpa-onnx drops every piece that is not a whole letter.
     * This word table marks such pieces as ⟦hex⟧, and joinLetters puts the letters together again.
     */
    private fun wholeLetters(table: File): File {
        val marked = File(table.parentFile, "base-tokens-marked.txt")
        if (marked.exists()) return marked
        val part = File(table.parentFile, "base-tokens-marked.part")
        part.bufferedWriter().use { out ->
            table.forEachLine { line ->
                val at = line.lastIndexOf(' ')
                val bytes = if (at > 0) runCatching { Base64.getDecoder().decode(line.substring(0, at)) }.getOrNull() else null
                if (bytes == null || bytes.toString(Charsets.UTF_8).toByteArray().contentEquals(bytes)) {
                    out.write(line)
                } else {
                    val mark = "⟦" + bytes.joinToString("") { "%02x".format(it) } + "⟧"
                    out.write(Base64.getEncoder().encodeToString(mark.toByteArray()) + line.substring(at))
                }
                out.write("\n")
            }
        }
        if (!part.renameTo(marked)) throw IOException("The speech files could not be prepared.")
        return marked
    }

    private fun joinLetters(text: String): String {
        val out = ByteArrayOutputStream()
        var from = 0
        for (m in Regex("⟦([0-9a-f]+)⟧").findAll(text)) {
            out.write(text.substring(from, m.range.first).toByteArray())
            out.write(m.groupValues[1].chunked(2).map { it.toInt(16).toByte() }.toByteArray())
            from = m.range.last + 1
        }
        out.write(text.substring(from).toByteArray())
        return out.toString("UTF-8").replace("\uFFFD", "")
    }

    /**
     * Speaks the sentences one after another. The next one is prepared while the current one plays.
     * `playing` is told, about ten times a second, how loud the voice is right now (0 to 1) and which sentence is heard.
     */
    fun speak(parts: List<String>, lang: String, sid: Int, speed: Float, volume: Float, playing: (Float, Int) -> Unit = { _, _ -> }) {
        hush()
        val mine = turn
        val queue = LinkedBlockingQueue<Any>(2)
        val maker = thread(name = "voice") {
            try {
                for (part in parts) {
                    if (turn != mine) break
                    val sound = make(part, lang, sid, speed)
                    while (turn == mine && !queue.offer(sound, 100, TimeUnit.MILLISECONDS)) Unit
                }
            } catch (e: Exception) {
                while (turn == mine && !queue.offer(e, 100, TimeUnit.MILLISECONDS)) Unit
            }
            while (turn == mine && !queue.offer(Unit, 100, TimeUnit.MILLISECONDS)) Unit
        }
        val audio = context.getSystemService(AudioManager::class.java)
        val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
        val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attributes).build()
        audio.requestAudioFocus(focus)
        var track: AudioTrack? = null
        var written = 0
        val steps = ArrayList<Pair<Float, Int>>()
        var stepSize = 1
        var told = -1
        var part = -1
        fun tell() {
            val at = (track ?: return).playbackHeadPosition / stepSize
            if (paused || at == told || at >= steps.size) return
            told = at
            playing(steps[at].first, steps[at].second)
        }
        try {
            while (turn == mine) {
                tell()
                val next = queue.poll(100, TimeUnit.MILLISECONDS) ?: continue
                if (next is Exception) throw next
                if (next !is Sound) break
                val player = track ?: player(next.rate, attributes, volume).also { track = it }
                stepSize = next.rate / 10
                part++
                // The steps are counted over all sentences together, just as the player counts what it has played.
                while (steps.size * stepSize < written + next.samples.size) {
                    val from = steps.size * stepSize - written
                    steps.add(level(next.samples, from.coerceAtLeast(0), from + stepSize) to part)
                }
                var at = 0
                while (at < next.samples.size && turn == mine) {
                    follow(player)
                    tell()
                    val n = if (paused) 0 else player.write(next.samples, at, next.samples.size - at, AudioTrack.WRITE_NON_BLOCKING)
                    if (n < 0) throw IOException("The sound could not be played.")
                    at += n
                    written += n
                    if (n == 0) Thread.sleep(20)
                }
            }
            val player = track
            if (player != null) {
                // Short texts start playing only once the track is told that nothing more follows.
                var still = 0
                var last = -1
                while (turn == mine && player.playbackHeadPosition < written && still < 60) {
                    follow(player)
                    tell()
                    if (!paused) {
                        still = if (player.playbackHeadPosition == last) still + 1 else 0
                        if (still == 10) player.stop()
                    }
                    last = player.playbackHeadPosition
                    Thread.sleep(20)
                }
            }
        } finally {
            track?.pause()
            track?.flush()
            track?.release()
            audio.abandonAudioFocusRequest(focus)
            maker.join()
        }
    }

    private fun level(s: FloatArray, from: Int, to: Int): Float {
        val end = to.coerceAtMost(s.size)
        if (end <= from) return 0f
        var sum = 0.0
        for (i in from until end) sum += s[i].toDouble() * s[i]
        return (sqrt(sum / (end - from)) * 5).toFloat().coerceIn(0f, 1f)
    }

    private fun follow(player: AudioTrack) {
        if (paused && player.playState == AudioTrack.PLAYSTATE_PLAYING) player.pause()
        if (!paused && player.playState == AudioTrack.PLAYSTATE_PAUSED) player.play()
    }

    private fun player(rate: Int, attributes: AudioAttributes, volume: Float) = AudioTrack.Builder()
        .setAudioAttributes(attributes)
        .setAudioFormat(
            AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_FLOAT).setSampleRate(rate)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build(),
        )
        .setBufferSizeInBytes(rate * 2)
        .build().apply {
            setVolume(volume)
            play()
        }

    fun hush() {
        turn++
        paused = false
    }

    fun pause(on: Boolean) {
        paused = on
    }

    fun endListening() {
        listening = false
    }

    /** Stops listening and forgets what was heard. */
    fun dropListening() {
        wish++
        listening = false
    }

    /** Records until the speaker is silent. The caller has made sure that the microphone may be used. */
    @SuppressLint("MissingPermission")
    fun listen(lang: String, asked: Int, reading: () -> Unit, hearing: (Float) -> Unit): String {
        if (asked != wish) return ""
        val rate = 16_000
        val block = rate / 10
        val size = maxOf(AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), block * 8)
        val microphone = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, size)
        if (microphone.state != AudioRecord.STATE_INITIALIZED) {
            microphone.release()
            throw IOException("The microphone could not be opened.")
        }
        val heard = ArrayList<ShortArray>()
        val ends = SpeechEnd()
        listening = true
        try {
            microphone.startRecording()
            while (listening && asked == wish) {
                val buffer = ShortArray(block)
                val n = microphone.read(buffer, 0, block)
                if (n <= 0) throw IOException("The microphone stopped.")
                heard.add(if (n == block) buffer else buffer.copyOf(n))
                val loud = loudness(buffer, n)
                // Speech lies between about 200 and 12,000. The ear hears steps of loudness, not of pressure, hence the logarithm.
                hearing((kotlin.math.ln(loud.coerceAtLeast(150.0) / 150) / 4.4).toFloat().coerceIn(0f, 1f))
                if (ends.finished(loud)) break
            }
        } finally {
            listening = false
            microphone.stop()
            microphone.release()
        }
        if (asked != wish || !ends.spoke) return ""
        reading()
        val samples = FloatArray(heard.sumOf { it.size })
        var at = 0
        for (b in heard) for (s in b) samples[at++] = s / 32768f
        return understand(Sound(samples, rate), lang)
    }

    private fun loudness(b: ShortArray, n: Int): Double {
        var sum = 0.0
        for (i in 0 until n) sum += b[i].toDouble() * b[i]
        return sqrt(sum / n)
    }

    /** Says a sentence and listens to its own voice, without the microphone. Shows that both work on this phone. */
    fun selfTest(text: String, lang: String, sid: Int): String = understand(make(text, lang, sid, 1f), lang)

    @Synchronized
    fun release() {
        tts?.release()
        ear?.release()
        tts = null
        ear = null
        ttsFor = ""
        earFor = ""
    }

    companion object {
        private const val SITE = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
        val packs = listOf(
            Pack(
                "voice", SITE + "tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2",
                "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427", 128_774_318,
                listOf("duration_predictor.int8.onnx", "text_encoder.int8.onnx", "vector_estimator.int8.onnx", "vocoder.int8.onnx", "tts.json", "unicode_indexer.bin", "voice.bin"),
            ) { true },
            Pack(
                "voice-ne", SITE + "tts-models/vits-piper-ne_NP-google-x_low.tar.bz2",
                "135690fa3b6d43fe8c5f270c7bbb3fa927eed0a98d6ac07494a7ec70e7607ede", 33_214_875,
                listOf("ne_NP-google-x_low.onnx", "tokens.txt", "espeak-ng-data/phontab"),
            ) { true },
            Pack(
                "listen", SITE + "asr-models/sherpa-onnx-whisper-base.tar.bz2",
                "911b2083efd7c0dca2ac3b358b75222660dc09fb716d64fbfc417ba6c99ff3de", 207_557_382,
                listOf("base-encoder.int8.onnx", "base-decoder.int8.onnx", "base-tokens.txt"),
            ) { it in setOf("base-encoder.int8.onnx", "base-decoder.int8.onnx", "base-tokens.txt") },
            Pack(
                "listen-ne", SITE + "asr-models/sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-int8-2025-11-12.tar.bz2",
                "cdcd0559c7c73efed54209a926e321afc914d046c5fdbf3665f00dc78180e5ed", 292_571_207,
                listOf("model.int8.onnx", "tokens.txt"),
            ) { !it.startsWith("test_wavs") },
        ).associateBy { it.id }
    }
}

/** Decides from the loudness of each tenth of a second when someone has finished speaking. */
class SpeechEnd {
    private var floor = Double.MAX_VALUE
    private var blocks = 0
    private var loud = 0
    private var quiet = 0
    var spoke = false
        private set

    fun finished(loudness: Double): Boolean {
        blocks++
        // The quietest moment so far is the room itself. It may rise slowly, in case the room gets louder.
        floor = minOf(floor * 1.01, maxOf(loudness, 20.0))
        if (loudness > maxOf(floor * 3, 250.0)) {
            loud++
            quiet = 0
            if (loud >= 2) spoke = true
        } else {
            quiet++
            if (!spoke) loud = 0
        }
        return if (spoke) quiet >= 13 || blocks >= 280 else blocks >= 80
    }
}
