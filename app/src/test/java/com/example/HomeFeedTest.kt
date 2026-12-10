package com.example

import com.example.data.model.Project
import com.example.data.model.ProjectIssue
import com.example.data.model.ProjectPayment
import com.example.data.model.WeeklyReportStamp
import com.example.ui.dashboard.daysLeft
import com.example.util.HomeFeed
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneOffset

class HomeFeedTest {

    private fun project(id: Long, name: String, due: String, revised: String = "", actual: Double = 50.0) = Project(
        id = id, name = name, location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "[]",
        contractCostOriginal = 0.0, contractCostRevised = 0.0, contractDurationDays = 0,
        dateStarted = "", completionDateOriginal = due, completionDateRevised = revised,
        targetAccomplishment = 50.0, actualAccomplishment = actual
    )

    private val today = LocalDate.parse("2026-12-10")

    @Test
    fun comingUp_skipsFinishedAndUndated_soonestFirst_revisedWins() {
        val list = HomeFeed.upcoming(
            listOf(
                project(1, "Later", "2027-03-01"),
                project(2, "Overdue", "2026-12-01"),
                project(3, "Done", "2026-12-12", actual = 100.0),
                project(4, "No date", ""),
                project(5, "Revised", "2026-12-11", revised = "2027-01-09")
            ), today
        )
        assertEquals(listOf("Overdue", "Revised", "Later"), list.map { it.project.name })
        assertEquals(listOf(-9L, 30L, 81L), list.map { it.daysLeft })
        assertEquals("9 days overdue", daysLeft(-9))
        assertEquals("Due today", daysLeft(0))
        assertEquals("1 day left", daysLeft(1))
    }

    @Test
    fun latestActivity_newestFirst_onlyScopedProjects() {
        val a = project(1, "A", "2027-01-01")
        val noon = LocalDate.parse("2026-12-09").atTime(12, 0).toInstant(ZoneOffset.UTC).toEpochMilli()
        val list = HomeFeed.recent(
            listOf(a),
            reports = listOf(WeeklyReportStamp(1, "Juan", noon), WeeklyReportStamp(9, "Other", noon)),
            payments = listOf(ProjectPayment(projectId = 1, name = "1st billing", date = "2026-12-10", periodCovered = "", grossAmount = 1000.0, percentage = 0.0, balanceAmount = 0.0, balancePercentage = 0.0)),
            issues = listOf(
                ProjectIssue(projectId = 1, date = "2026-12-08", description = "Flooding", actionTaken = "", remarks = "", loggedBy = "", isCritical = true),
                ProjectIssue(projectId = 1, date = "not a date", description = "Skipped", actionTaken = "", remarks = "", loggedBy = "")
            ),
            zone = ZoneOffset.UTC
        )
        assertEquals(listOf("1st billing", "Field update by Juan", "Flooding"), list.map { it.text })
        assertEquals(1000.0, list[0].amount, 0.0)
        assertTrue(list[2].critical)
    }
}
