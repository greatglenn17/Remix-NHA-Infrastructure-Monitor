package com.example.util

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import java.io.ByteArrayOutputStream

/**
 * The profile picture as the website keeps it in users/{uid}.photoDataUrl: a small square JPEG as a data URL, so the
 * same picture shows on the website and on every phone without a Storage file.
 */
object ProfilePhoto {
    private const val PREFIX = "data:image/jpeg;base64,"
    const val SIZE = 192

    /** The centre square of [source], [SIZE] px, as a JPEG data URL. */
    fun dataUrl(source: Bitmap): String {
        val side = minOf(source.width, source.height)
        val square = Bitmap.createBitmap(source, (source.width - side) / 2, (source.height - side) / 2, side, side)
        val scaled = Bitmap.createScaledBitmap(square, SIZE, SIZE, true)
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 85, out)
        return PREFIX + encode(out.toByteArray())
    }

    /** A picked image as [dataUrl], read at a reduced size so a large camera photo does not run out of memory. */
    fun fromUri(context: Context, uri: Uri): String {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= SIZE) sample *= 2
        val bitmap = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
            ?: error("That file could not be read as a picture.")
        return dataUrl(bitmap)
    }

    /** The JPEG bytes of a data URL the website or a phone saved, or null when it is not one. */
    fun bytes(dataUrl: String): ByteArray? {
        val at = dataUrl.indexOf(";base64,")
        if (!dataUrl.startsWith("data:image/") || at < 0) return null
        return runCatching { decode(dataUrl.substring(at + 8)) }.getOrNull()
    }

    // java.util.Base64 needs API 26; android.util.Base64 is the same on every version this app runs on.
    private fun encode(b: ByteArray) = android.util.Base64.encodeToString(b, android.util.Base64.NO_WRAP)
    private fun decode(s: String) = android.util.Base64.decode(s, android.util.Base64.DEFAULT)

    /** "Juan Dela Cruz" -> "J": the letter shown when there is no picture. */
    fun initial(name: String): String = name.trim().firstOrNull()?.uppercaseChar()?.toString() ?: "?"
}
