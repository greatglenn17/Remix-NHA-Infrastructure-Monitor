package com.example.util

import android.annotation.SuppressLint
import android.content.Context
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject
import java.lang.reflect.Modifier
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * The website's memo code (web/memo.js, web/checklists.js) run in a hidden WebView from the app's assets
 * (assets/memo-engine.js), so the phone makes the same memos, letters and checklists as the website. [call] runs one
 * of memo-engine.js's functions; records go in the website's shape ([web]).
 */
object MemoEngine {
    // An https origin of the app's own, so the page's module imports load from the assets through [Client].
    private const val BASE = "https://appassets.androidplatform.net/"
    private const val PAGE = """<!doctype html><meta charset="utf-8"><script type="module" src="memo-engine.js"></script>"""

    private var loading: CompletableDeferred<WebView>? = null
    private val calls = ConcurrentHashMap<Int, CompletableDeferred<String>>()
    private val ids = AtomicInteger()

    private class Bridge(private val loaded: CompletableDeferred<WebView>, private val view: WebView) {
        @JavascriptInterface fun ready() { loaded.complete(view) }

        @JavascriptInterface fun result(id: Int, ok: Boolean, value: String) {
            calls.remove(id)?.let { if (ok) it.complete(value) else it.completeExceptionally(IllegalStateException(value)) }
        }
    }

    private class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url.toString()
            if (!url.startsWith(BASE)) return null
            val path = url.removePrefix(BASE).substringBefore('?')
            val type = if (path.endsWith(".js")) "text/javascript" else "application/octet-stream"
            return runCatching { WebResourceResponse(type, "utf-8", view.context.assets.open(path)) }.getOrNull()
        }
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private suspend fun view(context: Context): WebView {
        loading?.let { return it.await() }
        val loaded = CompletableDeferred<WebView>().also { loading = it }
        val web = WebView(context.applicationContext)
        web.settings.javaScriptEnabled = true
        web.addJavascriptInterface(Bridge(loaded, web), "NhaMemo")
        web.webViewClient = Client()
        web.loadDataWithBaseURL(BASE, PAGE, "text/html", "utf-8", null)
        return try {
            withTimeout(30_000) { loaded.await() }
        } catch (e: Exception) {
            loading = null // the next call tries again
            web.destroy()
            throw e
        }
    }

    /**
     * Runs memo-engine.js's [name] with [args] (JSONObject, JSONArray, String, Number, Boolean or null) and returns its
     * result as JSON text. Throws when the page could not load or the function failed.
     */
    suspend fun call(context: Context, name: String, vararg args: Any?): String = withContext(Dispatchers.Main) {
        val page = view(context)
        val id = ids.incrementAndGet()
        val result = CompletableDeferred<String>().also { calls[id] = it }
        val json = JSONArray().apply { args.forEach { put(it ?: JSONObject.NULL) } }.toString()
        page.evaluateJavascript("nhaCall($id, ${JSONObject.quote(name)}, ${JSONObject.quote(json)})", null)
        try {
            withTimeout(60_000) { result.await() }
        } finally {
            calls.remove(id)
        }
    }

    /**
     * A record in the website's shape: its fields by name, as the synced record's data carries them. Booleans go as
     * 1/0, as the rows store them.
     */
    fun web(record: Any): JSONObject = JSONObject().also { json ->
        record.javaClass.declaredFields.filter { !Modifier.isStatic(it.modifiers) && !it.isSynthetic }.forEach { f ->
            f.isAccessible = true
            json.put(f.name, when (val v = f.get(record)) { null -> JSONObject.NULL; is Boolean -> if (v) 1 else 0; else -> v })
        }
    }

    fun web(records: List<Any>): JSONArray = JSONArray().apply { records.forEach { put(web(it)) } }
}
