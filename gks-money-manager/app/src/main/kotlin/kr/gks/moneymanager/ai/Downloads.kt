package kr.gks.moneymanager.ai

import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

class Stopped : IOException("stopped")

/**
 * Fetches model and voice files. This is the only part of the assistant that uses the internet, only when the user presses
 * Download, and only from the addresses below. Nothing about the user is sent. A file is used only if its checksum is right.
 */
class Downloads(private val cancelled: () -> Boolean, private val progress: (Long, Long) -> Unit) {
    fun model(repository: String, sha: String, size: Long, target: File) {
        require(repository.matches(Regex("ai/[a-z0-9.]+")) && sha.matches(Regex("[0-9a-f]{64}")))
        val token = connect("https://auth.docker.io/token?service=registry.docker.io&scope=repository:$repository:pull", 0, null)
            .inputStream.use { JSONObject(it.reader().readText()).getString("token") }
        fetch("https://registry-1.docker.io/v2/$repository/blobs/sha256:$sha", token, sha, size, target)
    }

    fun fetch(address: String, token: String?, sha: String, size: Long, target: File) {
        val part = File(target.path + ".part")
        if (part.length() > size) part.delete()
        if (part.length() < size) {
            val from = part.length()
            val connection = connect(address, from, token)
            val append = from > 0 && connection.responseCode == HttpURLConnection.HTTP_PARTIAL
            var done = if (append) from else 0L
            var shown = 0L
            FileOutputStream(part, append).use { out ->
                connection.inputStream.use { input ->
                    val buffer = ByteArray(1 shl 17)
                    while (true) {
                        if (cancelled()) throw Stopped()
                        val n = input.read(buffer)
                        if (n < 0) break
                        out.write(buffer, 0, n)
                        done += n
                        if (System.currentTimeMillis() - shown > 300) {
                            shown = System.currentTimeMillis()
                            progress(done, size)
                        }
                    }
                }
            }
        }
        if (part.length() < size) throw IOException("The download was interrupted. Start it again to go on from here.")
        progress(size, size)
        if (part.length() != size || sha256(part) != sha) {
            part.delete()
            throw IOException("The downloaded file was damaged. Please try again.")
        }
        if (!part.renameTo(target)) throw IOException("The file could not be stored.")
    }

    // Redirects are followed here so that the access token never reaches another server.
    private fun connect(address: String, from: Long, token: String?): HttpURLConnection {
        var next = URL(address)
        var access = token
        repeat(6) {
            if (next.protocol != "https") throw IOException("Only secure downloads are allowed.")
            val c = next.openConnection() as HttpURLConnection
            c.instanceFollowRedirects = false
            c.connectTimeout = 20_000
            c.readTimeout = 30_000
            if (from > 0) c.setRequestProperty("Range", "bytes=$from-")
            if (access != null) c.setRequestProperty("Authorization", "Bearer $access")
            when (val code = c.responseCode) {
                200, 206 -> return c
                301, 302, 303, 307, 308 -> {
                    val to = URL(next, c.getHeaderField("Location") ?: throw IOException("The download site gave no address."))
                    c.disconnect()
                    if (to.host != next.host) access = null
                    next = to
                }
                else -> throw IOException("The download site answered with error $code.")
            }
        }
        throw IOException("The download site did not answer properly.")
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(1 shl 18)
            while (true) {
                if (cancelled()) throw Stopped()
                val n = input.read(buffer)
                if (n < 0) break
                digest.update(buffer, 0, n)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    /** Unpacks the wanted files of a voice pack. The pack's own top folder is dropped. */
    fun unpack(archive: File, target: File, wanted: (String) -> Boolean) {
        val temporary = File(target.path + ".new")
        temporary.deleteRecursively()
        TarArchiveInputStream(BZip2CompressorInputStream(BufferedInputStream(archive.inputStream(), 1 shl 18))).use { tar ->
            while (true) {
                if (cancelled()) throw Stopped()
                val entry = tar.nextEntry ?: break
                val name = entry.name.removePrefix("./").substringAfter('/', "")
                if (!entry.isFile || name.isEmpty() || !wanted(name)) continue
                val file = File(temporary, name)
                if (!file.canonicalPath.startsWith(temporary.canonicalPath + File.separator)) throw IOException("The voice pack is damaged.")
                file.parentFile?.mkdirs()
                file.outputStream().use { tar.copyTo(it, 1 shl 17) }
            }
        }
        target.deleteRecursively()
        if (!temporary.renameTo(target)) throw IOException("The voice pack could not be stored.")
    }
}
