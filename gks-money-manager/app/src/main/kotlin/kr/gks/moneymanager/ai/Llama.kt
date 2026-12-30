package kr.gks.moneymanager.ai

/** The AI model engine (llama.cpp), see app/src/main/cpp. Text crosses as UTF-8 bytes, because Java strings use another form. */
class Llama {
    fun interface Listener {
        fun onText(text: ByteArray)
    }

    external fun start(libraries: ByteArray)

    /** Returns an empty text when the model is open, otherwise what went wrong. */
    external fun load(path: ByteArray, context: Int, threads: Int): ByteArray
    external fun unload()
    external fun stop()
    external fun about(): ByteArray
    external fun generate(prompt: ByteArray, grammar: ByteArray, limit: Int, temp: Float, listener: Listener): ByteArray
}
