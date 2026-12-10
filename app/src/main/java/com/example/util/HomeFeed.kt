package com.example.util

import com.example.data.model.Project
import com.example.data.model.ProjectIssue
import com.example.data.model.ProjectPayment
import com.example.data.model.WeeklyReportStamp
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/** The home page's Coming up and Latest activity, the same lists as the website's (logic.js upcomingCompletions, recentActivity). */
object HomeFeed {

    data class Due(val project: Project, val day: LocalDate, val daysLeft: Long)

    enum class Kind { UPDATE, BILLING, ISSUE }

    data class Activity(
        val kind: Kind,
        val project: Project,
        val day: LocalDate,
        val text: String,
        val amount: Double = 0.0,
        val critical: Boolean = false,
        val resolved: Boolean = false,
        val at: Long = 0
    )

    /** Unfinished projects by completion date (revised when set), soonest first; overdue ones lead with negative days. */
    fun upcoming(projects: List<Project>, today: LocalDate, max: Int = 5): List<Due> =
        projects.filter { !it.isCompleted }
            .mapNotNull { p -> day(ProjectSchedule.effectiveCompletion(p.completionDateOriginal, p.completionDateRevised))?.let { Due(p, it, ChronoUnit.DAYS.between(today, it)) } }
            .sortedBy { it.daysLeft }
            .take(max)

    /** Field updates, billings and issues of [projects], newest first. */
    fun recent(
        projects: List<Project>,
        reports: List<WeeklyReportStamp>,
        payments: List<ProjectPayment>,
        issues: List<ProjectIssue>,
        zone: ZoneId = ZoneId.systemDefault(),
        max: Int = 8
    ): List<Activity> {
        val byId = projects.associateBy { it.id }
        val out = mutableListOf<Activity>()
        reports.forEach { r ->
            val p = byId[r.projectId] ?: return@forEach
            if (r.createdAtTimestamp <= 0) return@forEach
            val by = r.submittedByStaff.trim()
            out += Activity(Kind.UPDATE, p, Instant.ofEpochMilli(r.createdAtTimestamp).atZone(zone).toLocalDate(),
                if (by.isEmpty()) "Field update" else "Field update by $by", at = r.createdAtTimestamp)
        }
        payments.forEach { x ->
            val p = byId[x.projectId] ?: return@forEach
            val d = day(x.date) ?: return@forEach
            out += Activity(Kind.BILLING, p, d, x.name.ifBlank { "Billing" }, amount = x.grossAmount)
        }
        issues.forEach { x ->
            val p = byId[x.projectId] ?: return@forEach
            val d = day(x.date) ?: return@forEach
            out += Activity(Kind.ISSUE, p, d, x.description.ifBlank { "Issue" }, critical = x.isCritical,
                resolved = x.status.contains("resolved", ignoreCase = true), at = x.timestamp)
        }
        return out.sortedWith(compareByDescending<Activity> { it.day }.thenByDescending { it.at }).take(max)
    }

    private fun day(s: String): LocalDate? = runCatching { LocalDate.parse(s.trim()) }.getOrNull()
}
