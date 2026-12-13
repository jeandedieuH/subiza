package xyz.subiza.sdk

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

/**
 * Stateless HTTP layer (PROTOCOL.md §4). All authentication and renewal
 * logic lives in the session layer above; the transport only knows how to
 * serialize requests and map failures onto the typed error model.
 */

/** One file to upload through `POST /api/v1/widget/attachments` (§4.6). */
class SubizaAttachmentUpload private constructor(
    val filename: String,
    val mimeType: String,
    private val bytes: ByteArray?,
    private val path: String?,
) {
    companion object {
        fun fromBytes(bytes: ByteArray, filename: String, mimeType: String) =
            SubizaAttachmentUpload(filename, mimeType, bytes, null)

        fun fromPath(path: String, filename: String, mimeType: String) =
            SubizaAttachmentUpload(filename, mimeType, null, path)

        /** ContentResolver-backed streams: read eagerly so the picker lifecycle can't invalidate them. */
        fun fromStream(bytes: ByteArray, filename: String, mimeType: String) = fromBytes(bytes, filename, mimeType)
    }

    fun readBytes(): ByteArray {
        bytes?.let { return it }
        path?.let { return java.io.File(it).readBytes() }
        throw IllegalStateException("SubizaAttachmentUpload has neither bytes nor a path")
    }
}

/** Injectable HTTP layer — tests point the whole session at a MockWebServer url. */
class SubizaTransport internal constructor(
    apiUrl: String,
    internal val client: OkHttpClient,
    private val ownsClient: Boolean = false,
) {
    val baseUrl: String = apiUrl.trim().trimEnd('/')

    /**
     * JSON request/response round-trip with bearer auth and error mapping.
     * Runs on the IO dispatcher — okhttp's enqueue bridge keeps caller coroutines unblocked.
     */
    suspend fun requestJson(
        method: String = "GET",
        path: String,
        body: JSONObject? = null,
        token: String? = null,
    ): JSONObject {
        val requestBody: RequestBody? = body?.let {
            it.toString().toRequestBody("application/json; charset=utf-8".toMediaType())
        }
        val request = buildRequest(method, path, token, requestBody)
        return execute(request)
    }

    /** Multipart form upload with a single `file` part. */
    suspend fun requestForm(
        path: String,
        file: SubizaAttachmentUpload,
        token: String? = null,
    ): JSONObject {
        val request = withContext(Dispatchers.IO) {
            val bytes = try {
                file.readBytes()
            } catch (e: IOException) {
                throw SubizaNetworkError("Failed to read attachment file: ${e.message}", e)
            }
            val mediaType = try {
                file.mimeType.toMediaType()
            } catch (e: IllegalArgumentException) {
                throw SubizaNetworkError("Invalid attachment MIME type: ${e.message}", e)
            }
            val multipart = MultipartBody.Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart("file", file.filename, bytes.toRequestBody(mediaType))
                .build()
            buildRequest("POST", path, token, multipart)
        }
        return execute(request)
    }

    private fun buildRequest(method: String, path: String, token: String?, body: RequestBody?): Request {
        val builder = try {
            Request.Builder().url("$baseUrl$path")
        } catch (e: IllegalArgumentException) {
            throw SubizaNetworkError("Invalid Subiza URL: ${e.message}", e)
        }
        builder.method(method, if (method == "GET" || method == "HEAD") null else body ?: "".toRequestBody(null))
        token?.let { builder.header("Authorization", "Bearer $it") }
        return builder.build()
    }

    // Blocking execute on the IO dispatcher: okhttp's sync API inside a
    // coroutine-friendly dispatcher keeps the implementation dependency-light
    // (no okhttp-coroutines artifact) without blocking caller threads.
    private suspend fun execute(request: Request): JSONObject = withContext(Dispatchers.IO) {
        val text: String
        val status: Int
        try {
            val response = client.newCall(request).execute()
            response.use {
                status = it.code
                text = it.body?.string().orEmpty()
            }
        } catch (e: IOException) {
            throw SubizaNetworkError("Network request to Subiza failed: ${e.message}", e)
        }
        if (status < 200 || status >= 300) {
            // The API consistently answers errors as `{ error: string }`; fall back
            // to the raw body or status line when a proxy/edge produced something else.
            var message = text
            try {
                val parsed = JSONObject(text)
                if (parsed.has("error") && !parsed.isNull("error")) {
                    message = parsed.optString("error", text)
                }
            } catch (e: org.json.JSONException) {
                // keep raw text
            }
            throw SubizaApiError(
                status,
                message.ifEmpty { "Subiza API request failed with status $status" },
                text.ifEmpty { null },
            )
        }
        if (text.isEmpty()) return@withContext JSONObject()
        try {
            JSONObject(text)
        } catch (e: org.json.JSONException) {
            throw SubizaApiError(status, "Unexpected non-object JSON response", text)
        }
    }

    fun close() {
        if (!ownsClient) return
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
        client.cache?.close()
    }
}
