package com.example

import com.example.data.model.Project
import com.example.data.model.UnworkableDeclaration
import com.example.util.BarChart
import com.example.util.BarChart.Bar
import com.example.util.BarChart.Item
import com.example.util.BarChart.Version
import com.example.util.BlueBookForms
import com.example.util.UnworkableDays
import com.example.util.UnworkableDays.Day
import com.example.util.UnworkableDays.Reason
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.LocalDate
import java.time.YearMonth

/** The same project and figures as web/logic.test.mjs's unworkable days tests, so both say the same. */
@RunWith(RobolectricTestRunner::class)
class UnworkableDaysTest {

    // A 600 over days 1–30 (2% of the project a day), B 400 over days 1–10 (4% a day); 100 c.d. from Nov 1, 2026.
    private val chart = Version("Original", "2026-11-01", listOf(Item("A", 600.0, listOf(Bar(1, 30))), Item("B", 400.0, listOf(Bar(1, 10)))))
    private val project = Project(
        name = "P", location = "", implementingOffice = "", contractor = "", scopeOfWork = "",
        contractCostOriginal = 0.0, contractCostRevised = 0.0, contractDurationDays = 100,
        dateStarted = "2026-11-01", completionDateOriginal = "", completionDateRevised = "",
        barChartJson = BarChart.toJson(listOf(chart))
    )
    private val november = YearMonth.of(2026, 11)

    private fun declared(vararg days: Day) = UnworkableDeclaration(projectId = 1, month = "2026-11", declaredDaysJson = UnworkableDays.daysJson(days.toList()))
    private fun rain(d: String) = Day(LocalDate.parse(d), Reason.RAIN)
    private fun near(expected: Double, actual: Double?) = assertEquals(expected, actual!!, 1e-9)

    @Test
    fun plannedOn_isTheChartsWorkForThatDay_byItem() {
        val d3 = UnworkableDays.plannedOn(project, emptyList(), LocalDate.of(2026, 11, 3))!!
        near(6.0, d3.total); near(2.0, d3.items["A"]); near(4.0, d3.items["B"])
        near(2.0, UnworkableDays.plannedOn(project, emptyList(), LocalDate.of(2026, 11, 12))!!.total)
        near(6.0, UnworkableDays.plannedOn(project, emptyList(), LocalDate.of(2026, 11, 1))!!.total)
        near(0.0, UnworkableDays.plannedOn(project, emptyList(), LocalDate.of(2026, 12, 5))!!.total)
        assertNull(UnworkableDays.plannedOn(project.copy(barChartJson = ""), emptyList(), LocalDate.of(2026, 11, 3)))
    }

    @Test
    fun month_countsOnlyTheDeclaredDays_inTheWebsitesWords() {
        val m = UnworkableDays.month(project, emptyList(), declared(rain("2026-11-12"), rain("2026-11-03"), Day(LocalDate.of(2026, 11, 20), Reason.HEAT), rain("2026-12-01")), november)
        assertEquals(listOf("2026-11-03", "2026-11-12", "2026-11-20"), m.declared.dates.map { it.toString() }) // December's date is another month's
        assertEquals(2, m.rain.days); assertEquals(1, m.heat.days)
        near(10.0, m.declared.pct); near(8.0, m.rain.pct); near(2.0, m.heat.pct); near(3.0, m.declared.time)
        assertEquals(listOf("A", "B"), m.items.map { it.first }); near(6.0, m.items[0].second); near(4.0, m.items[1].second)
        assertEquals(30, m.contractDays); assertEquals(27, m.workable)
        assertEquals("The contractor declared 3 unworkable days for November 2026: Nov 3 (rain), Nov 12 (rain), Nov 20 (heat index), carrying 10.00% of planned work.", m.note)

        val none = UnworkableDays.month(project, emptyList(), null, november)
        assertEquals("The contractor declared no unworkable days for November 2026.", none.note)
        assertEquals(30, none.workable)
        val plain = UnworkableDays.month(project.copy(barChartJson = ""), emptyList(), declared(rain("2026-11-03")), november)
        assertNull(plain.declared.pct)
        assertEquals("The contractor declared 1 unworkable day for November 2026: Nov 3 (rain).", plain.note)

        val late = project.copy(dateStarted = "2026-11-21")
        assertEquals(10, UnworkableDays.month(late, emptyList(), null, november).contractDays)
        assertEquals(0, UnworkableDays.month(late, emptyList(), null, YearMonth.of(2026, 10)).contractDays)
        assertEquals(28, UnworkableDays.month(late, emptyList(), null, YearMonth.of(2027, 2)).contractDays)
        assertEquals(0, UnworkableDays.month(late, emptyList(), null, YearMonth.of(2027, 3)).contractDays) // the 100th day is Feb 28, 2027
        val extended = listOf(com.example.data.model.PendingDocument(projectId = 1, documentName = "Time Extension No. 1 - 30 Days", status = "Approved"))
        assertEquals(30, UnworkableDays.month(late, extended, null, YearMonth.of(2027, 3)).contractDays)
        assertEquals(30, UnworkableDays.month(project.copy(dateStarted = ""), emptyList(), null, november).contractDays)
    }

    @Test
    fun inspectionReport_marksNoWorkOnlyOnTheDeclaredDays() {
        // Nov 3 and 4 rained all day; only Nov 3 was declared.
        val rainy = (3..4).map { com.example.data.model.DailyHourlyWeather(projectId = 1, date = "2026-11-0$it", dayOfWeek = "", hourlyConditionsCsv = List(24) { "RAINY" }.joinToString(",")) }
        val html = BlueBookForms.monthlyInspection(
            project, november, emptyList(), null, rainy, emptyList(), emptyList(), com.example.util.ContractLogs.from(project, emptyList()),
            com.example.data.model.MonthlyInspection(emptyList(), "", ""), emptyList(), com.example.util.Signatories("", "", "", "", "", ""), "",
            emptyList(), listOf(declared(rain("2026-11-03")))
        )
        assertTrue(html, html.contains("<td class='c'>0</td><td class='c'>0</td><td class='c'>0</td><td class='c'>2</td><td class='c'>0</td><td class='c'>29</td><td class='c'>1</td>"))
        assertTrue(html, html.contains("<th>NO WORK</th><td></td><td></td><td>&#10005;</td><td></td>"))
        assertTrue(html.contains("&#10005; under NO WORK for the days the contractor declared unworkable"))
    }

    @Test
    fun declarations_readAndWriteTheWebsitesJson_andTheAudit() {
        // The website writes this JSON (web/logic.js declarationFields); the phone writes it the same.
        val json = """[{"date":"2026-11-03","reason":"RAIN"},{"date":"2026-11-09","reason":"HEAT"}]"""
        val days = UnworkableDays.days(json)
        assertEquals(listOf(rain("2026-11-03"), Day(LocalDate.of(2026, 11, 9), Reason.HEAT)), days)
        assertEquals(json, UnworkableDays.daysJson(days))
        assertEquals(emptyList<Day>(), UnworkableDays.days("oops"))
        assertEquals(listOf(rain("2026-11-03")), UnworkableDays.days("""[{"date":"2026-11-03","reason":"RAIN"},{"date":"2026-11-03","reason":"HEAT"},{"date":"x","reason":"RAIN"},{"date":"2026-11-04","reason":"WIND"}]"""))

        val old = UnworkableDeclaration(projectId = 1, month = "2026-11", declaredDaysJson = """[{"date":"2026-11-03","reason":"RAIN"}]""", updatedAt = 1)
        assertEquals(old, UnworkableDays.declarationOf(listOf(old, old.copy(month = "2026-10", updatedAt = 3)), november))
        assertEquals(
            Triple("Contractor's declared unworkable days for November 2026: Nov 3 (rain), Nov 9 (heat index). Notice: Text to the PE, Nov 9", "Nov 3 (rain)", "Nov 3 (rain), Nov 9 (heat index)"),
            UnworkableDays.audit(november, days, "Text to the PE, Nov 9", old)
        )
        assertEquals(Triple("Contractor's declared unworkable days for November 2026: none", "", "none"), UnworkableDays.audit(november, emptyList(), "", null))
    }

    @Test
    fun monthlyReport_sectionV_countsTheDeclaredDays_eachContractMonth_withTheRemark() {
        fun print(month: YearMonth) = BlueBookForms.monthlyReport(
            project, month, null, emptyList(), emptyList(), emptyList(), com.example.util.ContractLogs.from(project, emptyList()), emptyList(),
            null, com.example.util.Signatories("", "", "", "", "", ""), "",
            listOf(declared(rain("2026-11-03"), rain("2026-11-12"), Day(LocalDate.of(2026, 11, 20), Reason.HEAT)))
        )
        val nov = print(november)
        assertTrue(nov, nov.contains("<th>NO. OF WORKABLE DAYS</th><th>NO. OF UNWORKABLE DAYS</th><th>% OF PLANNED WORK</th></tr>"))
        assertFalse(nov.contains("DECLARED BY CONTRACTOR"))
        assertTrue(nov, nov.contains("<td class='c'>1</td><td>November 2026</td><td class='n'>27</td><td class='n'>3</td><td class='n'>10.00%</td>"))
        assertTrue(nov.contains("Remark: The contractor declared 3 unworkable days for November 2026: Nov 3 (rain), Nov 12 (rain), Nov 20 (heat index), carrying 10.00% of planned work."))
        val dec = print(YearMonth.of(2026, 12))
        assertTrue(dec, dec.contains("<td class='c'>2</td><td>December 2026</td><td class='n'>31</td><td class='n'>0</td><td class='n'>0.00%</td>"))
        assertTrue(dec.contains("<td colspan='2'>GRAND TOTAL</td><td class='n'>58</td><td class='n'>3</td><td class='n'>10.00%</td>"))
        assertTrue(dec.contains("Remark: The contractor declared no unworkable days for December 2026."))
    }
}
