package com.example

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.example.ui.components.PrintPreview
import com.example.util.BlueBookPrint
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

// The print preview's Download menu offers the PDF and the form's own editable file.
@RunWith(RobolectricTestRunner::class)
class PrintPreviewDownloadTest {
    @get:Rule val rule = createComposeRule()

    @Test
    fun reportOffersPdfAndWord() {
        rule.setContent { PrintPreview("Weekly Report - Test", "<p>x</p>", onPrint = {}, onDismiss = {}, editable = BlueBookPrint.SheetFile.WORD) }
        rule.onNodeWithTag("preview_download_button").performClick()
        rule.onNodeWithText("PDF").assertExists()
        rule.onNodeWithText("Word (.doc)").assertExists()
        rule.onAllNodesWithText("Excel (.xlsx)").assertCountEquals(0)
    }

    @Test
    fun formWithoutAnEditableFileOffersOnlyPdf() {
        rule.setContent { PrintPreview("SDP Progress - Test", "<p>x</p>", onPrint = {}, onDismiss = {}) }
        rule.onNodeWithTag("preview_download_button").performClick()
        rule.onNodeWithText("PDF").assertExists()
        rule.onAllNodesWithText("Word (.doc)").assertCountEquals(0)
    }

    @Test
    fun fileNamesKeepThePdfsName() {
        assert(BlueBookPrint.fileName("Billing Abstract - As of Nov 6, 2026", "xlsx") == "Billing Abstract - As of Nov 6, 2026.xlsx")
        assert(BlueBookPrint.fileName("Weekly Report - Week 1: Oct 31", "doc") == "Weekly Report - Week 1_ Oct 31.doc")
    }
}
