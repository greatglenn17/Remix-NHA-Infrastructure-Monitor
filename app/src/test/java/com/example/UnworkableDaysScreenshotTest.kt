package com.example

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import com.example.data.model.AppThemeMode
import com.example.data.model.DailyHourlyWeather
import com.example.data.model.Project
import com.example.data.model.UnworkableDeclaration
import com.example.ui.detail.tabs.UnworkableDaysCard
import com.example.ui.theme.NHATheme
import com.example.util.BarChart
import com.example.util.BarChart.Bar
import com.example.util.BarChart.Item
import com.example.util.BarChart.Version
import com.github.takahirom.roborazzi.captureScreenRoboImage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.YearMonth

/** The Weather tab's unworkable days card on a phone: a day not declared (amber), one disputed (red), one for heat index. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w411dp-h891dp")
class UnworkableDaysScreenshotTest {

    @get:Rule val rule = createComposeRule()

    private val project = Project(
        name = "P", location = "", implementingOffice = "", contractor = "", scopeOfWork = "",
        contractCostOriginal = 0.0, contractCostRevised = 0.0, contractDurationDays = 100,
        dateStarted = "2026-11-01", completionDateOriginal = "", completionDateRevised = "",
        barChartJson = BarChart.toJson(listOf(Version("Original", "2026-11-01", listOf(Item("Land development", 600.0, listOf(Bar(1, 30))), Item("Housing units", 400.0, listOf(Bar(1, 10)))))))
    )
    private fun log(day: Int, kind: String) = DailyHourlyWeather(projectId = 1, date = "2026-11-%02d".format(day), dayOfWeek = "",
        hourlyConditionsCsv = (0 until 24).joinToString(",") { if (it in 8..16) kind else "FAIR" })
    private val weather = (1..12).map { log(it, if (it == 3 || it == 6) "RAINY" else if (it == 8) "CLOUDY" else "FAIR") }
    private val declaration = UnworkableDeclaration(projectId = 1, month = "2026-11", notice = "Text to the PE, Nov 5",
        declaredDaysJson = """[{"date":"2026-11-03","reason":"RAIN"},{"date":"2026-11-04","reason":"RAIN"},{"date":"2026-11-05","reason":"HEAT"}]""")

    private fun shoot(mode: AppThemeMode) {
        rule.setContent {
            NHATheme(themeMode = mode) {
                Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).verticalScroll(rememberScrollState()).padding(12.dp)) {
                    UnworkableDaysCard(project, emptyList(), weather, listOf(declaration), YearMonth.of(2026, 11)) { _, _ -> }
                }
            }
        }
        rule.waitForIdle()
        captureScreenRoboImage("src/test/screenshots/card_unworkable_days_411_${mode.name.lowercase()}.png")
    }

    @Test fun phone_light() = shoot(AppThemeMode.LIGHT)
    @Test fun phone_dark() = shoot(AppThemeMode.DARK)
}
