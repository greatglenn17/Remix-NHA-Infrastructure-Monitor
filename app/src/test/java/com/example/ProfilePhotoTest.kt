package com.example

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.example.util.ProfilePhoto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class ProfilePhotoTest {
    @Test
    fun dataUrl_isASmallSquareJpegThatReadsBack() {
        val url = ProfilePhoto.dataUrl(Bitmap.createBitmap(640, 480, Bitmap.Config.ARGB_8888))
        assertTrue(url.startsWith("data:image/jpeg;base64,"))
        val bytes = ProfilePhoto.bytes(url)!!
        val back = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        assertEquals(ProfilePhoto.SIZE, back.width)
        assertEquals(ProfilePhoto.SIZE, back.height)
    }

    @Test
    fun bytes_refusesWhatIsNotAPictureDataUrl() {
        assertNull(ProfilePhoto.bytes(""))
        assertNull(ProfilePhoto.bytes("https://example.com/a.jpg"))
        assertEquals("J", ProfilePhoto.initial(" juan"))
        assertEquals("?", ProfilePhoto.initial(""))
    }
}
