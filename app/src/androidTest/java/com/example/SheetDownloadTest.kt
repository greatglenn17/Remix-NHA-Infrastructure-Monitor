package com.example

import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.example.data.model.Project
import com.example.util.BarChart
import com.example.util.BlueBookForms
import com.example.util.BlueBookPrint
import com.example.util.Signatories
import java.io.ByteArrayInputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

// The print preview's Excel and Word downloads: the website's writer (assets/export.js) runs on the page in a WebView.
@RunWith(AndroidJUnit4::class)
class SheetDownloadTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext

    /** Loads [html] as PrintPreview does, then runs [BlueBookPrint.makeSheet] on it. */
    private fun make(html: String, format: BlueBookPrint.SheetFile, title: String): ByteArray {
        var made: ByteArray? = null
        val done = CountDownLatch(1)
        instrumentation.runOnMainSync {
            val bridge = BlueBookPrint.SheetBridge()
            val view = WebView(context)
            view.settings.javaScriptEnabled = true
            view.addJavascriptInterface(bridge, BlueBookPrint.BRIDGE)
            view.layout(0, 0, 1080, 1920)
            view.webViewClient = object : WebViewClient() {
                override fun onPageFinished(page: WebView, url: String?) =
                    BlueBookPrint.makeSheet(page, bridge, format, title) { made = it; done.countDown() }
            }
            view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
        }
        assertTrue("$format not made in time", done.await(60, TimeUnit.SECONDS))
        return assertNotNull("$format failed", made).let { made!! }
    }

    private fun parts(xlsx: ByteArray): Map<String, String> = ZipInputStream(ByteArrayInputStream(xlsx)).use { zip ->
        generateSequence { zip.nextEntry }.associate { it.name to zip.readBytes().decodeToString() }
    }

    private val form = """
        <!doctype html><html><head><style>@page { size: A4 landscape; } body { width: 285mm; }
        td { border: 1px solid #000; } td.n { text-align: right; } img.banner { display: block; width: 100%; }
        table.sig { table-layout: fixed; width: 100%; } table.sig td { border: none; } .line { border-top: 0.6pt solid #000; width: 85%; }</style></head><body>
        <img class='banner' src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAYAAAABCAIAAAByq0inAAAADUlEQVR4nGNgMJiAhgAncwSB1C6fWgAAAABJRU5ErkJggg=='>
        <h1>SUMMARY OF WORK ACCOMPLISHED</h1>
        <table><tr><td colspan='2'>LAND DEVELOPMENT</td></tr><tr><td>Amount</td><td class='n'>Php 1,234.50</td></tr></table>
        <table class='sig'><tr><td>Prepared by:<br><br><br><b>JUAN DELA CRUZ</b><div class='line'></div>Engineer</td><td>Checked by:<br><br><br><b></b><div class='line'></div>Manager</td></tr></table>
        </body></html>
    """.trimIndent()

    @Test
    fun abstractBecomesAnExcelWorkbook() {
        val sheet = parts(make(form, BlueBookPrint.SheetFile.EXCEL, "Billing Abstract - As of Nov 6, 2026"))
        val xml = sheet.getValue("xl/worksheets/sheet1.xml")
        listOf("SUMMARY OF WORK ACCOMPLISHED", "LAND DEVELOPMENT", "<v>1234.5</v>", "orientation=\"landscape\"", "<mergeCell ", "<oddHeader>&amp;C&amp;G</oddHeader>", "<legacyDrawingHF r:id=\"rId2\"/>").forEach { assertTrue(it, xml.contains(it)) }
        assertTrue(sheet.getValue("xl/workbook.xml").contains("name=\"Billing Abstract\""))
        // The banner is the page header, on every printed page, and the signer's name is a cell of its own, in bold, under room to sign.
        assertTrue(sheet.containsKey("xl/media/header.png"))
        val styles = sheet.getValue("xl/styles.xml")
        val fonts = Regex("<font>(.*?)</font>").findAll(styles).map { it.groupValues[1] }.toList()
        val xfs = Regex("""<xf numFmtId="\d+" fontId="(\d+)"""").findAll(styles.substringAfter("<cellXfs")).map { it.groupValues[1].toInt() }.toList()
        val name = Regex("""<c r="A(\d+)" s="(\d+)" t="inlineStr"><is><t xml:space="preserve">JUAN DELA CRUZ</t>""").find(xml)
        val title = Regex("""<c r="A(\d+)"[^>]*><is><t xml:space="preserve">Prepared by:</t>""").find(xml)
        assertNotNull(name); assertNotNull(title)
        assertTrue(fonts[xfs[name!!.groupValues[2].toInt()]].contains("<b/>"))
        assertTrue("room to sign", name.groupValues[1].toInt() - title!!.groupValues[1].toInt() >= 2)
    }

    @Test
    fun reportBecomesAWordDocument() {
        val doc = make(form, BlueBookPrint.SheetFile.WORD, "Weekly Report - Oct 31, 2026").decodeToString()
        assertTrue(doc.startsWith("MIME-Version: 1.0"))
        assertTrue(doc.contains("Content-Location: file:///C:/nha/sheet.htm"))
    }

    @Test
    fun barChartBecomesTheChartsExcel() {
        val project = Project(
            name = "Sample", location = "Pandi", implementingOffice = "Bulacan District Office", contractor = "ABC", scopeOfWork = "",
            contractCostOriginal = 1000.0, contractCostRevised = 1000.0, contractDurationDays = 60,
            dateStarted = "2026-01-05", completionDateOriginal = "2026-03-05", completionDateRevised = ""
        )
        val version = BarChart.Version("Original", "2026-01-05", listOf(BarChart.Item("Site works", 1000.0, listOf(BarChart.Bar(1, 30)))))
        val writer = context.assets.open("export.js").bufferedReader().use { it.readText() }
        val html = BlueBookForms.barChart(project, version, 0, project.completionDateOriginal, Signatories("", "", "", "", "", ""), writer)
        val xml = parts(make(html, BlueBookPrint.SheetFile.EXCEL, "Bar Chart - Sample")).getValue("xl/worksheets/sheet1.xml")
        listOf("Month 1", "Month 2", "Site works", "Monthly cash flow (PHP)").forEach { assertTrue(it, xml.contains(it)) }
    }
}
