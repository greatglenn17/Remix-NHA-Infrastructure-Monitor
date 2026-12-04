package com.example

import com.example.data.model.DailyHourlyWeather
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

/** The same project, logs and figures as web/logic.test.mjs's unworkable days tests, so both say the same. */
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

    /** A day's 24 hours, [bad] of its 8 AM–4 PM hours as [kind], the rest Fair. */
    private fun log(date: String, bad: Int, kind: String = "RAINY") =
        DailyHourlyWeather(projectId = 1, date = date, dayOfWeek = "", hourlyConditionsCsv = (0 until 24).joinToString(",") { if (it >= 8 && it < 8 + bad) kind else "FAIR" })

    // A second Nov 3 log and an October day do not count.
    private val weather = listOf(log("2026-11-03", 6), log("2026-11-05", 4, "RAIN_SHOWERS"), log("2026-11-12", 5, "STORMY"), log("2026-11-20", 4), log("2026-11-03", 0), log("2026-10-30", 9))

    private fun declared(vararg days: Day) = UnworkableDeclaration(projectId = 1, month = "2026-11", declaredDaysJson = UnworkableDays.daysJson(days.toList()))
    private fun rain(d: String) = Day(LocalDate.parse(d), Reason.RAIN)
    private fun near(expected: Double, actual: Double?) = assertEquals(expected, actual!!, 1e-9)

    @Test
    fun unworkable_isMoreThanFourRainyOrStormyWorkHours() {
        assertTrue(BlueBookForms.unworkable(log("2026-11-03", 5)))
        assertFalse(BlueBookForms.unworkable(log("2026-11-03", 4)))
        assertFalse(BlueBookForms.unworkable(log("2026-11-03", 9, "RAIN_SHOWERS")))
    }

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
    fun month_setsTheWeatherLogAgainstTheDeclaration_inTheWebsitesWords() {
        val m = UnworkableDays.month(project, emptyList(), weather, declared(rain("2026-11-12"), rain("2026-11-05"), rain("2026-12-01")), november)
        assertEquals(4, m.logged)
        assertEquals(listOf("2026-11-03", "2026-11-12"), m.log.dates.map { it.toString() })
        assertEquals(listOf("2026-11-05", "2026-11-12"), m.declared.dates.map { it.toString() })
        assertEquals(listOf("2026-11-03"), m.notDeclared.dates.map { it.toString() })
        assertEquals(listOf("2026-11-05"), m.disputed.dates.map { it.toString() })
        near(8.0, m.log.pct); near(6.0, m.notDeclared.pct); near(8.0, m.declared.pct); near(2.0, m.log.time)
        assertEquals(listOf("A", "B"), m.items.map { it.first }); near(2.0, m.items[0].second); near(4.0, m.items[1].second)
        assertTrue(m.flag)
        assertEquals("The contractor declared 2 unworkable days for November 2026. Unworkable in the weather log but not declared: Nov 3, carrying 6.00% of planned work. Declared for rain but not unworkable in the weather log: Nov 5.", m.note)

        val hot = UnworkableDays.month(project, emptyList(), weather, declared(rain("2026-11-03"), rain("2026-11-12"), Day(LocalDate.of(2026, 11, 20), Reason.HEAT)), november)
        assertEquals(emptyList<LocalDate>(), hot.disputed.dates); assertEquals(3, hot.declared.days); assertFalse(hot.flag)
        assertEquals("The contractor declared 3 unworkable days for November 2026 (2 for rain, 1 for heat index). The weather log does not record the heat index, so Nov 20 cannot be checked against it. The rain days match the weather log.", hot.note)

        assertEquals("The contractor declared no unworkable days for November 2026, although the weather log shows 2 (Nov 3, Nov 12), carrying 8.00% of planned work.",
            UnworkableDays.month(project, emptyList(), weather, null, november).note)
        val plain = UnworkableDays.month(project.copy(barChartJson = ""), emptyList(), weather, null, november)
        assertNull(plain.log.pct)
        assertEquals("The contractor declared no unworkable days for November 2026, although the weather log shows 2 (Nov 3, Nov 12).", plain.note)
        assertNull(UnworkableDays.month(project, emptyList(), emptyList(), null, november).note)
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
    fun monthlyReport_sectionV_hasTheDeclaredDays_thePlannedWork_andTheRemark() {
        val html = BlueBookForms.monthlyReport(
            project, november, null, emptyList(), emptyList(), emptyList(), com.example.util.ContractLogs.from(project, emptyList()), emptyList(),
            listOf(log("2026-11-03", 6), log("2026-11-12", 6)), null, com.example.util.Signatories("", "", "", "", "", ""), "",
            listOf(declared(rain("2026-11-12")))
        )
        assertTrue(html, html.contains("<th>DECLARED BY CONTRACTOR</th><th>% OF PLANNED WORK</th>"))
        assertTrue(html, html.contains("<td>November 2026</td><td class='n'>0</td><td class='n'>2</td><td class='n'>1</td><td class='n'>8.00%</td>"))
        assertTrue(html, html.contains("Remark: The contractor declared 1 unworkable day for November 2026. Unworkable in the weather log but not declared: Nov 3, carrying 6.00% of planned work."))
    }
}
