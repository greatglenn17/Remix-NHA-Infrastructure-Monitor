package com.example

import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.hasSetTextAction
import com.example.data.model.AppThemeMode
import com.example.data.model.DailyHourlyWeather
import com.example.data.model.Project
import com.example.ui.detail.tabs.UnworkableDaysCard
import com.example.ui.theme.NHATheme
import com.example.util.BarChart
import com.example.util.BarChart.Bar
import com.example.util.BarChart.Item
import com.example.util.BarChart.Version
import com.example.util.UnworkableDays.Day
import com.example.util.UnworkableDays.Reason
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.LocalDate
import java.time.YearMonth

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class UnworkableDaysCardTest {

    @get:Rule val rule = createComposeRule()

    private val project = Project(
        name = "P", location = "", implementingOffice = "", contractor = "", scopeOfWork = "",
        contractCostOriginal = 0.0, contractCostRevised = 0.0, contractDurationDays = 100,
        dateStarted = "2026-11-01", completionDateOriginal = "", completionDateRevised = "",
        barChartJson = BarChart.toJson(listOf(Version("Original", "2026-11-01", listOf(Item("A", 600.0, listOf(Bar(1, 30))), Item("B", 400.0, listOf(Bar(1, 10)))))))
    )
    private val rainy = DailyHourlyWeather(projectId = 1, date = "2026-11-03", dayOfWeek = "Tuesday", hourlyConditionsCsv = (0 until 24).joinToString(",") { if (it in 8..16) "RAINY" else "FAIR" })

    @Test
    fun nothingDeclared_saysSo_thenTapsMarkRainThenHeatIndex_andSaveSendsThem() {
        val saves = mutableListOf<Pair<List<Day>, String>>()
        rule.setContent {
            NHATheme(themeMode = AppThemeMode.LIGHT) {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    UnworkableDaysCard(project, emptyList(), listOf(rainy), emptyList(), YearMonth.of(2026, 11)) { days, notice -> saves += days to notice }
                }
            }
        }
        rule.onNodeWithText("The contractor declared no unworkable days for November 2026, although the weather log shows 1 (Nov 3), carrying 6.00% of planned work.").assertExists()
        rule.onNodeWithText("Save declaration").assertIsNotEnabled()

        rule.onNodeWithContentDescription("Nov 3, weather R, unworkable in the log, not declared").performScrollTo().performClick()
        rule.onNodeWithText("The contractor declared 1 unworkable day for November 2026. The rain days match the weather log.").assertExists()
        rule.onNodeWithContentDescription("Nov 9, not declared").performScrollTo().performClick()
        rule.onNodeWithContentDescription("Nov 9, declared for rain").performScrollTo().performClick() // a second tap: heat index
        rule.onNodeWithContentDescription("Nov 9, declared for heat index").assertExists()
        rule.onNode(hasSetTextAction()).performScrollTo().performTextReplacement("Text to the PE")
        rule.onNodeWithText("Save declaration").performScrollTo().assertIsEnabled().performClick()

        assertEquals(listOf(listOf(Day(LocalDate.of(2026, 11, 3), Reason.RAIN), Day(LocalDate.of(2026, 11, 9), Reason.HEAT)) to "Text to the PE"), saves)
    }
}
