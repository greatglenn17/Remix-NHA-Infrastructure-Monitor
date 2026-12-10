package com.example

import androidx.test.core.app.ApplicationProvider
import android.content.Context
import com.example.data.model.DeveloperRequest
import com.example.data.model.PendingDocument
import com.example.util.MemoEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** The phone runs the website's memo code: its records must reach it in the website's shape, and the code must ship. */
@RunWith(RobolectricTestRunner::class)
class MemoEngineTest {
    @Test
    fun recordsGoInTheWebsiteShape() {
        val doc = MemoEngine.web(PendingDocument(projectId = 3, documentName = "Time Extension No. 2 - 30 Days", remarks = "Reason: rain", uuid = "d4"))
        assertEquals("Time Extension No. 2 - 30 Days", doc.getString("documentName"))
        assertEquals("Reason: rain", doc.getString("remarks"))
        assertEquals("d4", doc.getString("uuid"))
        assertEquals(1, doc.getInt("isCoreChecklist")) // a row's 1/0, as the synced data carries it
        val requests = MemoEngine.web(listOf(DeveloperRequest(projectId = 3, requestType = "Time Extension", dateRequested = "2026-10-29")))
        assertEquals("Time Extension", requests.getJSONObject(0).getString("requestType"))
        assertEquals("2026-10-29", requests.getJSONObject(0).getString("dateRequested"))
    }

    @Test
    fun theWebsitesMemoCodeIsInTheAssets() {
        val assets = ApplicationProvider.getApplicationContext<Context>().assets
        for (file in listOf("memo-engine.js", "export.js", "memo-template.docx", "notice-template.xlsx", "memo/memo.js", "memo/logic.js", "memo/print.js", "memo/chart-excel.js", "memo/checklists.js")) {
            assertTrue(file, assets.open(file).use { it.read() } >= 0)
        }
    }
}
