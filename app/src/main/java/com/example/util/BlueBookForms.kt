package com.example.util

import androidx.compose.ui.graphics.toArgb
import com.example.data.model.AccomplishmentItem
import com.example.data.model.DailyActivity
import com.example.data.model.DailyHourlyWeather
import com.example.data.model.DeveloperRequest
import com.example.data.model.EquipmentItem
import com.example.data.model.ISSUE_ACTION_BY
import com.example.data.model.ManpowerItem
import com.example.data.model.MonthlyReport
import com.example.data.model.PendingDocument
import com.example.data.model.Project
import com.example.data.model.ProjectAbstract
import com.example.data.model.ProjectIssue
import com.example.data.model.ProjectPayment
import com.example.data.model.SdpSites
import com.example.data.model.WeatherCondition
import com.example.data.model.WeeklyIssue
import com.example.data.model.WeeklyReport
import com.example.data.model.isCommunityFacility
import com.example.data.model.netAmount
import com.example.ui.theme.WeatherCloudyYellow
import com.example.ui.theme.WeatherFairGreen
import com.example.ui.theme.WeatherRainShowersCyan
import com.example.ui.theme.WeatherRainyBlue
import com.example.ui.theme.WeatherStormyRed
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.cos
import kotlin.math.sin

/** The person printing the form, for the "Prepared by" block. */
data class Preparer(val name: String, val title: String, val office: String)

/**
 * The Prepared by / Checked by / Noted by block of the weekly and monthly reports. The billing abstract adds Reviewed by
 * and prints Noted as Recommending Approval; the other prints ignore Reviewed by.
 */
data class Signatories(
    val preparedName: String, val preparedPosition: String,
    val checkedName: String, val checkedPosition: String,
    val notedName: String, val notedPosition: String,
    val preparedOffice: String = "", val checkedOffice: String = "", val notedOffice: String = "",
    val reviewedName: String = "", val reviewedPosition: String = "", val reviewedOffice: String = ""
)

data class Extension(val no: String, val days: Int, val reason: String, val status: String)

/** A suspension or variation as the forms list it, e.g. "Work Suspension Order No. 1", "146 calendar days – January 3, 2019 to May 29, 2019". */
data class Order(val label: String, val value: String, val reason: String, val status: String)

/**
 * The contract figures and orders the forms list, read from the project's Orders the same way
 * the Key Dates and Money cards read them. Orders not yet approved are marked "(for approval)".
 */
data class ContractLogs(
    val originalCost: Double,
    /** Null until a variation order is approved. */
    val revisedCost: Double?,
    val revisedCompletion: String,
    val suspensions: List<Order>,
    val resumptions: List<Pair<String, String>>,
    val extensions: List<Extension>,
    val variations: List<Order>
) {
    companion object {
        fun from(project: Project, documents: List<PendingDocument>): ContractLogs {
            fun field(remarks: String, key: String) = Regex("$key: ([^|]*)").find(remarks)?.groupValues?.get(1)?.trim().orEmpty()
            fun mark(d: PendingDocument) = if (d.status.equals("Approved", ignoreCase = true)) "" else " (for approval)"
            // The cloud gives a project's orders in no order: suspensions and resumptions list by their Effectivity, time
            // extensions and variation orders by their number, one without it last (the website's inOrder).
            fun named(prefix: String) = ProjectSchedule.byNumber(documents.filter { it.documentName.startsWith(prefix, ignoreCase = true) })
            val original = ContractCost.original(project.scopeOfWork, project.contractCostOriginal)
            return ContractLogs(
                originalCost = original,
                revisedCost = ContractCost.revised(project.scopeOfWork, project.contractCostOriginal, documents),
                revisedCompletion = ProjectSchedule.revisedCompletion(project.dateStarted, project.contractDurationDays, documents)
                    ?: ProjectSchedule.effectiveCompletion(project.completionDateOriginal, project.completionDateRevised),
                // Continuances ("1st Continuance of Work Suspension Order No. 1") are listed with their suspension, without its reason again.
                suspensions = ProjectSchedule.byEffectivity(documents.filter { it.documentName.contains("Work Suspension", ignoreCase = true) }).map { d ->
                    val ran = BarChart.inEffect(d, documents) // the days it ran: cut short by its resumption order
                    val days = field(ran, "Duration").substringBefore(" ").takeIf { it.isNotEmpty() }?.let { "$it calendar days – " }.orEmpty()
                    val from = BlueBookForms.date(field(d.remarks, "Effectivity"))
                    val to = field(ProjectSchedule.withEnd(ran), "End")
                    Order(
                        ProjectSchedule.orderLabel(d.documentName), days + (if (to.isEmpty()) from else "$from to ${BlueBookForms.date(to)}"),
                        if (ProjectSchedule.isSuspension(d)) field(d.remarks, "Reason") else "", mark(d).trim()
                    )
                },
                resumptions = ProjectSchedule.byEffectivity(documents.filter { it.documentName.contains("Work Resumption", ignoreCase = true) }).map { d ->
                    ProjectSchedule.orderLabel(d.documentName) to BlueBookForms.date(field(d.remarks, "Effectivity")) + mark(d)
                },
                extensions = named("Time Extension").map { d ->
                    val m = Regex("Time Extension No\\. ?(\\S*) - (\\d+) Days", RegexOption.IGNORE_CASE).find(d.documentName)
                    Extension(m?.groupValues?.get(1).orEmpty(), m?.groupValues?.get(2)?.toIntOrNull() ?: 0, field(d.remarks, "Reason"), mark(d).trim())
                },
                variations = named("Variation Order").map { d ->
                    val amount = d.documentName.substringAfter(" - ", "")
                    Order(
                        d.documentName.substringBefore(" - ").substringBefore(" ("),
                        amount.removePrefix("PHP").replace(",", "").toDoubleOrNull()?.let(BlueBookForms::peso) ?: amount.replace("PHP", "Php"),
                        field(d.remarks, "Reason"), mark(d).trim()
                    )
                }
            )
        }
    }
}

/**
 * Builds the NHA Blue Book forms (Project Profile, weekly and monthly Project Engineer's
 * Report) as A4 HTML pages filled from the app's own records, for [BlueBookPrint].
 */
object BlueBookForms {

    fun projectProfile(project: Project, logs: ContractLogs, preparer: Preparer, asOf: LocalDate, banner: String = ""): String {
        val rows = StringBuilder()
        fun row(label: String, value: String) { rows.append("<tr><td class='pl'>${esc(label)}</td><td class='pc'>:</td><td>$value</td></tr>") }
        fun sub(label: String, value: String) { rows.append("<tr><td class='pl ps'>${esc(label)}</td><td class='pc'>:</td><td>$value</td></tr>") }
        // The reason goes on its own line, under the days or amount.
        fun withReason(value: String, status: String, reason: String) =
            esc(value + if (status.isEmpty()) "" else " $status") + if (reason.isEmpty()) "" else "<br>(${esc(reason)})"
        val asOfText = asOf.format(LONG_DATE)
        row("Project Title", esc(project.name))
        row("Project Location", esc(project.location))
        val facility = isCommunityFacility(project.projectType)
        if (!facility) row("Projected Beneficiaries", esc(project.projectedBeneficiaries))
        row("Contractor", esc(project.contractor))
        row("Board Resolution/Date", esc(project.boardResolution))
        row("Notice of Award", esc(date(project.noticeOfAward)))
        row("Notice to Proceed", esc(date(project.noticeToProceed)))
        row("Date Commenced", esc(date(project.dateStarted)))
        if (!facility) {
            row("Land Area", esc(project.landArea))
            row("Number of Units", esc(project.numberOfUnits))
        }
        row("Original Contract Amount", esc(peso(logs.originalCost)))
        row("Original Contract Duration", esc("${project.contractDurationDays} calendar days (c.d.)"))
        row("Contract Suspension/s", if (logs.suspensions.isEmpty()) "None" else "")
        // A suspension reads as three lines: its days, its effectivity dates, its reason.
        logs.suspensions.forEach { sub(it.label, withReason(it.value.replaceFirst(" – ", "\n"), it.status, it.reason).replaceFirst("\n", "<br>")) }
        row("Contract Resumption", if (logs.resumptions.isEmpty()) "None" else "")
        logs.resumptions.forEach { (label, value) -> sub(label, esc(value)) }
        row("Contract Time Extensions", if (logs.extensions.isEmpty()) "None" else "")
        logs.extensions.forEach { sub("Time Extension No. ${it.no}", withReason("${it.days} calendar days", it.status, it.reason)) }
        row("Variation Order/s", if (logs.variations.isEmpty()) "None" else "")
        logs.variations.forEach { sub(it.label, withReason(it.value, it.status, it.reason)) }
        row("Revised Contract Cost", logs.revisedCost?.let { esc(peso(it)) }.orEmpty())
        row("Revised Completion Date", esc(date(logs.revisedCompletion)))
        row("% Actual Accomplishment as of $asOfText", esc(pct(project.actualAccomplishment)))
        row("% Target Accomplishment as of $asOfText", esc(pct(project.targetAccomplishment)))
        row("% Delay/Advance", esc(pct(project.variance)))
        row("Status of the Project", esc(project.displayStatus))
        return page(
            "Project Profile",
            """
            <h1 class='title'>PROJECT PROFILE</h1>
            <table class='profile'>$rows</table>
            <div class='sig1'>Prepared By:<br><br><br><b>${esc(preparer.name.uppercase())}</b><br>${esc(preparer.title)}<br>${esc(preparer.office)}</div>
            """,
            banner
        )
    }

    fun weeklyReport(
        project: Project,
        report: WeeklyReport,
        manpower: List<ManpowerItem>,
        equipment: List<EquipmentItem>,
        activities: List<DailyActivity>,
        issues: List<WeeklyIssue>,
        accomplishment: List<AccomplishmentItem>,
        weather: List<DailyHourlyWeather>,
        photos: List<Pair<String, String>>,  // image src to its title
        logs: ContractLogs,
        signatories: Signatories,
        banner: String = "",
        documentsIssued: List<List<String>> = emptyList()  // weekDocuments
    ): String {
        val b = StringBuilder()
        b.append(header("For the Week of ${esc(report.reportingWeek.replace(Regex("^Week \\d+: "), ""))}"))
        b.append(basicInfo(project, "DAYS ELAPSED:", "${report.daysElapsed} calendar days", "REMAINING DAYS:", "${report.remainingDays} calendar days", logs))

        // II. The app's own 24-hour weather clock per day, as on the Weather tab.
        b.append("<table><tr><th class='sec'>II. DAILY WEATHER CHART</th></tr><tr><td>")
        b.append("<div class='legend'>LEGEND: ")
        WeatherCondition.entries.forEach { b.append("<span><i style='background:${weatherHex(it)}'></i>${esc(it.label)}</span>") }
        b.append("</div><table class='clocks'><tr>")
        WEEK_DAYS.forEach { b.append("<th>${it.uppercase()}</th>") }
        b.append("</tr><tr>")
        WEEK_DAYS.forEach { day ->
            val log = weather.firstOrNull { it.dayOfWeek.equals(day, ignoreCase = true) }
            b.append("<td>${weatherClock(log)}<div class='small'>${esc(log?.date?.let(::date) ?: "")}</div></td>")
        }
        b.append("</tr></table></td></tr></table>")

        // III & IV side by side, as on the form.
        b.append("<table><tr><th colspan='2' class='sec'>III. MANPOWER</th><th colspan='6' class='sec'>IV. TOOLS, PLANT AND EQUIPMENT (O-Operational, I-Idle, R-Reserve)</th></tr>")
        b.append("<tr><th rowspan='2'>DESIGNATION</th><th rowspan='2'>NO.</th><th rowspan='2'>DESCRIPTION</th><th rowspan='2'>NO.</th><th colspan='3'>STATUS</th><th rowspan='2'>REMARKS</th></tr><tr><th>O</th><th>I</th><th>R</th></tr>")
        repeat(maxOf(7, manpower.size, equipment.size)) { i ->
            val m = manpower.getOrNull(i)
            val e = equipment.getOrNull(i)
            fun mark(s: String) = if (e != null && e.status.startsWith(s, ignoreCase = true)) "&#10003;" else ""
            b.append("<tr><td>${i + 1}. ${esc(m?.designation ?: "")}</td><td class='n'>${m?.count ?: ""}</td>")
            b.append("<td>${i + 1}. ${esc(e?.description ?: "")}</td><td class='n'>${e?.count ?: ""}</td>")
            b.append("<td class='c'>${mark("O")}</td><td class='c'>${mark("I")}</td><td class='c'>${mark("R")}</td><td>${esc(e?.remarks ?: "")}</td></tr>")
        }
        b.append("<tr class='tot'><td>TOTAL (Weekly)</td><td class='n'>${manpower.sumOf { it.count }}</td><td>TOTAL (Weekly)</td><td class='n'>${equipment.sumOf { it.count }}</td><td colspan='4'></td></tr></table>")

        b.append("<table><tr><th colspan='3' class='sec'>V. ACTIVITIES OF THE WEEK</th></tr><tr><th>DAY OF THE WEEK</th><th>DESCRIPTION</th><th>REMARKS</th></tr>")
        // One row per day or day range, in week order; weekdays no activity covers stay as blank rows.
        val labels = activities.map { it.day.trim() }.distinctBy { it.lowercase() }
        val covered = labels.flatMap { ActivityDays.covered(it) }.toSet()
        val blank = ActivityDays.DAYS.take(5).filterIndexed { i, _ -> i !in covered }
        (labels + blank).sortedBy { ActivityDays.start(it).let { i -> if (i < 7) (i + 2) % 7 else i } }.forEach { day ->
            val list = activities.filter { it.day.trim().equals(day, ignoreCase = true) }
            b.append("<tr><td class='day'>${esc(day.uppercase())}</td><td>${lines(list.map { it.description })}</td><td>${lines(list.map { it.remarks })}</td></tr>")
        }
        b.append("</table>")

        b.append("<table><tr><th colspan='4' class='sec'>VI. ISSUES / PROBLEMS ENCOUNTERED FOR THIS WEEK</th></tr>")
        b.append("<tr><th rowspan='2'>DESCRIPTION</th><th colspan='2'>ACTION TAKEN</th><th rowspan='2'>REMARKS</th></tr><tr><th>IMPLEMENTING OFFICE</th><th>CONTRACTOR/DEVELOPER</th></tr>")
        numbered(maxOf(5, issues.size)) { i ->
            issues.getOrNull(i).let {
                // An issue saved before "action by" existed keeps its action under the Implementing Office, as the monthly form does.
                val byContractor = it?.actionBy == ISSUE_ACTION_BY[1]
                listOf(it?.description, it?.actionTaken.takeUnless { byContractor }, it?.actionTaken.takeIf { byContractor }, it?.remarks)
            }
        }.let(b::append)
        b.append("</table>")

        b.append("<table><tr><th colspan='4' class='sec'>VII. WEEKLY ACCOMPLISHMENT STATUS</th></tr><tr><th>ITEM DESCRIPTION</th><th>TARGET ACCOMPLISHMENT</th><th>ACTUAL ACCOMPLISHMENT</th><th>VARIANCE</th></tr>")
        repeat(accomplishment.size) { i ->
            val a = accomplishment.getOrNull(i)
            b.append("<tr><td>${esc(a?.itemDescription ?: "")}</td><td class='n'>${a?.let { pct(it.targetPct) } ?: ""}</td><td class='n'>${a?.let { pct(it.actualPct) } ?: ""}</td><td class='n'>${a?.let { pct(it.variancePct) } ?: ""}</td></tr>")
        }
        b.append("<tr class='tot'><td>GRAND TOTAL</td><td class='n'>${pct(report.targetAccomplishmentPct)}</td><td class='n'>${pct(report.actualAccomplishmentPct)}</td><td class='n'>${pct(report.actualAccomplishmentPct - report.targetAccomplishmentPct)}</td></tr></table>")

        b.append("<table><tr><th colspan='4' class='sec'>VIII. DOCUMENTS ISSUED (If any) – SITE INSTRUCTION / SITE MEMORANDUM / NON-CONFORMANCE REPORT, ETC.</th></tr>")
        b.append("<tr><th rowspan='2'>DOCUMENTS ISSUED / RECEIVED BY THE CONTRACTOR/DEVELOPER</th><th colspan='3'>ACTION TAKEN</th></tr><tr><th>DATE</th><th>IMPLEMENTING OFFICE</th><th>CONTRACTOR/ DEVELOPER</th></tr>")
        // Developer requests and letters to the contractor from that week; spare rows are left for writing by hand.
        numbered(maxOf(5, documentsIssued.size)) { i -> documentsIssued.getOrNull(i) ?: listOf(null, null, null, null) }.let(b::append)
        b.append("</table>")

        b.append("<table class='photos'><tr><th colspan='2' class='sec'>IX. ATTACHED PHOTOS FOR THE UPDATES IN THE SITE</th></tr>")
        if (photos.isEmpty()) b.append("<tr><td colspan='2' class='empty'>No photos attached.</td></tr>")
        photos.chunked(2).forEach { pair ->
            b.append("<tr>")
            pair.forEach { (src, title) -> b.append("<td><img src='$src'>${if (title.isBlank()) "" else "<div>${esc(title)}</div>"}</td>") }
            if (pair.size == 1) b.append("<td></td>")
            b.append("</tr>")
        }
        b.append("</table>")

        b.append("<div class='keep'><p class='note'>This form must be submitted to NHA Regional Office, duly accomplished and signed by the concerned personnel on a weekly basis.</p>")
        b.append(signatures(signatories, "Checked and Reviewed by")).append("</div>")
        return page("Weekly Project Engineer's Report", b.toString(), banner, narrow = true)
    }

    /**
     * The monthly form for [month] ("July 2026"), as the Monthly tab shows it: progress from the
     * month's last weekly report, payments up to month end, issues dated in the month, and
     * the unworkable days the contractor declared ([declarations]) with the bar chart's planned work on them, and the
     * month's other contract days as workable. [saved] supplies recommendations and sign-offs.
     */
    fun monthlyReport(
        project: Project,
        month: YearMonth,
        lastWeekly: WeeklyReport?,
        accomplishment: List<AccomplishmentItem>,
        payments: List<ProjectPayment>,
        issues: List<ProjectIssue>,
        logs: ContractLogs,
        documents: List<PendingDocument>,
        saved: MonthlyReport?,
        signatories: Signatories,
        banner: String = "",
        declarations: List<com.example.data.model.UnworkableDeclaration> = emptyList()
    ): String {
        val b = StringBuilder()
        b.append(header("For the Month of ${esc(month.format(MONTH))}"))
        fun list(items: List<Order>) = items.joinToString("<br>") {
            esc("${it.label}: ${it.value}" + (if (it.reason.isEmpty()) "" else " (${it.reason})") + if (it.status.isEmpty()) "" else " ${it.status}")
        }.ifEmpty { "None" }
        b.append(basicInfo(project, "VARIATION ORDER/S", list(logs.variations), "WORK SUSPENSION ORDER/S", list(logs.suspensions), logs))

        b.append("<table><tr><th colspan='5' class='sec'>II. PROJECT STATUS</th></tr><tr><th colspan='5' class='sub'>STATUS OF ACCOMPLISHMENT</th></tr>")
        b.append("<tr><th>ITEM</th><th>% WEIGHT</th><th>TARGET ACCOMPLISHMENT</th><th>ACTUAL ACCOMPLISHMENT</th><th>TOTAL</th></tr>")
        // A community facility has no housing lines to fall back on.
        val items = accomplishment.ifEmpty { if (isCommunityFacility(project.projectType)) emptyList() else com.example.data.model.ACCOMPLISHMENT_LINES.map { AccomplishmentItem(it, 0.0, 0.0, 0.0) } }
        items.forEach { a ->
            b.append("<tr><td>${esc(a.itemDescription)}</td><td class='n'>${pct(a.weightPct)}</td><td class='n'>${pct(a.targetPct)}</td><td class='n'>${pct(a.actualPct)}</td><td class='n'>${pct(a.weightPct * a.actualPct / 100)}</td></tr>")
        }
        b.append("<tr class='tot'><td>TOTAL</td><td class='n'>${pct(items.sumOf { it.weightPct })}</td><td class='n'>${lastWeekly?.let { pct(it.targetAccomplishmentPct) } ?: ""}</td><td class='n'>${lastWeekly?.let { pct(it.actualAccomplishmentPct) } ?: ""}</td><td class='n'>${pct(items.sumOf { it.weightPct * it.actualPct / 100 })}</td></tr></table>")

        b.append("<table><tr><th colspan='6' class='sec'>III. STATUS OF PAYMENT</th></tr><tr><th rowspan='2'></th><th rowspan='2'>DATE</th><th rowspan='2'>PERIOD COVERED</th><th colspan='2'>PAYMENTS MADE</th><th rowspan='2'>BALANCE</th></tr><tr><th>NET AMOUNT</th><th>%</th></tr>")
        // Balances from the contract cost in date order, as the Payments tab shows them: the saved ones count every billing entered before, of any date.
        val cost = ContractCost.current(project.scopeOfWork, project.contractCostOriginal, documents)
        val paid = com.example.data.model.netBillings(payments, cost).filter { p -> parseDate(p.date)?.let { YearMonth.from(it) <= month } ?: true }
        repeat(maxOf(3, paid.size)) { i ->
            val p = paid.getOrNull(i)
            b.append("<tr><td>${i + 1}. ${esc(p?.name ?: "")}</td><td>${esc(p?.date?.let(::date) ?: "")}</td><td>${esc(p?.periodCovered ?: "")}</td><td class='n'>${p?.let { esc(peso(it.netAmount)) } ?: ""}</td><td class='n'>${p?.let { pct(it.percentage) } ?: ""}</td><td class='n'>${p?.let { esc("${peso(it.balanceAmount)} (${pct(it.balancePercentage)})") } ?: ""}</td></tr>")
        }
        // The balance after the last billing is what is left; the shares add up as the rows show them.
        val lastPaid = paid.lastOrNull()
        b.append("<tr class='tot'><td colspan='3'>GRAND TOTAL</td><td class='n'>${esc(peso(paid.sumOf { it.netAmount }))}</td><td class='n'>${pct(paid.sumOf { it.percentage })}</td><td class='n'>${lastPaid?.let { esc("${peso(it.balanceAmount)} (${pct(it.balancePercentage)})") } ?: ""}</td></tr>")
        b.append("</table>")

        b.append("<table><tr><th colspan='7' class='sec'>IV. CONTRACT SCHEDULE STATUS</th></tr><tr><th>TIME EXTENSION NO.</th><th>NO. OF DAYS</th><th>REVISED CONTRACT DURATION</th><th>PERIOD CONSIDERED (AS APPLICABLE)</th><th>REASON FOR TIME EXTENSION</th><th>REVISED COMPLETION DATE</th><th>REMARKS</th></tr>")
        // Each extension adds its days to the running duration, as the Key Dates card does.
        var duration = project.contractDurationDays
        val start = parseDate(project.dateStarted)
        repeat(maxOf(4, logs.extensions.size)) { i ->
            val t = logs.extensions.getOrNull(i)
            if (t != null) duration += t.days
            val end = if (t != null) start?.let { ProjectSchedule.lastDay(it, duration) }?.format(LONG_DATE).orEmpty() else ""
            b.append("<tr><td class='c'>${esc(t?.no ?: "${i + 1}")}</td><td class='n'>${t?.days ?: ""}</td><td class='n'>${if (t != null) "$duration c.d." else ""}</td><td></td><td>${esc(t?.reason ?: "")}</td><td>$end</td><td>${esc(t?.status ?: "")}</td></tr>")
        }
        b.append("</table>")

        b.append("<table><tr><th colspan='5' class='sec'>V. SUMMARY OF UNWORKABLE DAYS DUE TO WEATHER CONDITION</th></tr><tr><th>MONTH NO.</th><th>PERIOD COVERED</th><th>NO. OF WORKABLE DAYS</th><th>NO. OF UNWORKABLE DAYS</th><th>% OF PLANNED WORK</th></tr>")
        // Every contract month to this one (this one alone without a start date), numbered by contract month. A day is
        // unworkable only when the contractor declared it; the workable days are the month's other contract days.
        val first = start?.let { YearMonth.from(it) }
        val months = if (first != null && first <= month) generateSequence(first) { it.plusMonths(1) }.takeWhile { it <= month }.toList() else listOf(month)
        val ud = months.map { UnworkableDays.month(project, documents, UnworkableDays.declarationOf(declarations, it), it) }
        months.forEachIndexed { i, m ->
            val no = first?.let { (ChronoUnit.MONTHS.between(it, m) + 1).toInt() } ?: (i + 1)
            val u = ud[i]
            b.append("<tr><td class='c'>$no</td><td>${esc(m.format(MONTH))}</td><td class='n'>${u.workable}</td><td class='n'>${u.declared.days}</td><td class='n'>${u.declared.pct?.let(::pct).orEmpty()}</td></tr>")
        }
        val pcts = ud.mapNotNull { it.declared.pct }
        b.append("<tr class='tot'><td colspan='2'>GRAND TOTAL</td><td class='n'>${ud.sumOf { it.workable }}</td><td class='n'>${ud.sumOf { it.declared.days }}</td><td class='n'>${if (pcts.isEmpty()) "" else pct(pcts.sum())}</td></tr>")
        b.append("<tr><td colspan='5' class='remark'>Remark: ${esc(ud.last().note)}</td></tr></table>")

        b.append("<table><tr><th colspan='3' class='sec'>VI. STATUS OF SUBMISSION OF DOCUMENTARY REQUIREMENTS</th></tr><tr><th>DOCUMENT</th><th>STATUS</th><th>REMARKS</th></tr>")
        numbered(maxOf(5, documents.size)) { i -> documents.getOrNull(i).let { listOf(it?.documentName, it?.status, it?.remarks) } }.let(b::append)
        b.append("</table>")

        b.append("<table><tr><th colspan='4' class='sec'>VII. ISSUES / CONCERNS / SITE INSTRUCTIONS</th></tr>")
        b.append("<tr><th rowspan='2'>ISSUES/CONCERNS/OBSERVATIONS (INCLUDING COMPLIANCE WITH CPES REQUIREMENTS, ETC.)</th><th colspan='3'>ACTION TAKEN</th></tr><tr><th>DATE</th><th>IMPLEMENTING OFFICE</th><th>CONTRACTOR/DEVELOPER</th></tr>")
        val monthIssues = issues.filter { parseDate(it.date)?.let { d -> YearMonth.from(d) == month } ?: false }
        numbered(maxOf(5, monthIssues.size)) { i ->
            monthIssues.getOrNull(i).let { issue ->
                val action = issue?.let { listOf(it.actionTaken, it.remarks).filter(String::isNotBlank).joinToString("; ") }
                // An issue logged before "action taken by" existed keeps its action under the Implementing Office.
                val byContractor = issue?.actionBy == ISSUE_ACTION_BY[1]
                listOf(issue?.description, issue?.date?.let(::date), action?.takeUnless { byContractor }, action?.takeIf { byContractor })
            }
        }.let(b::append)
        b.append("</table>")

        b.append("<div class='keep'><table><tr><th class='sec'>VIII. RECOMMENDATIONS (If any)</th></tr><tr><td class='rec'>${esc(saved?.recommendations ?: "").replace("\n", "<br>")}</td></tr></table>")
        b.append("<p class='note'>This form must be submitted to NHA Regional Office, duly accomplished and signed by the concerned personnel on or before end of each month.</p>")
        b.append(signatures(signatories)).append("</div>")
        return page("Monthly Project Engineer's Report", b.toString(), banner, narrow = true)
    }

    /** A weekly report of the month with its lists read, for [monthlyInspection]. */
    class InspectionWeek(val report: WeeklyReport, val manpower: List<ManpowerItem>, val equipment: List<EquipmentItem>, val activities: List<DailyActivity>)

    /** A photo for [monthlyInspection]: its image src, title and when it was taken. */
    class InspectionPhoto(val src: String, val title: String, val takenAt: String)

    /**
     * [month]'s weekly reports in week order (any week with a day in it), and the last report before them: the latest
     * whose week starts before the month and is not one of them, for the "previous" figures. web/print.js inspectionWeeks.
     */
    fun inspectionWeeks(all: List<WeeklyReport>, month: YearMonth): Pair<List<WeeklyReport>, WeeklyReport?> {
        val name = month.format(MONTH)
        val weeks = all.filter { weekInMonth(it.reportingWeek, name) }.sortedWith(com.example.ui.dialogs.WeekRange.byWeek)
        val previous = all.filter { it !in weeks && weekStart(it.reportingWeek)?.isBefore(month.atDay(1)) == true }
            .maxWithOrNull(com.example.ui.dialogs.WeekRange.byWeek)
        return weeks to previous
    }

    /**
     * The day's code on the inspection report's weather log ("F", "C", "RS", "R", "S"): the most common condition of its
     * 8 AM–4 PM hours, the worse one on a tie; blank when none reads. web/print.js dayCode.
     */
    internal fun dayCode(log: DailyHourlyWeather): String {
        val hours = log.hourlyConditionsCsv.split(",")
        val counts = (8..16).mapNotNull { h -> runCatching { WeatherCondition.valueOf(hours[h].trim()) }.getOrNull() }.groupingBy { it }.eachCount()
        val top = counts.entries.maxWithOrNull(compareBy({ it.value }, { it.key.ordinal }))?.key ?: return ""
        return DAY_CODES[top.ordinal]
    }

    /** A count to one decimal, none when whole: "4", "2.5". */
    private fun count(v: Double) = java.text.DecimalFormat("#,##0.#", java.text.DecimalFormatSymbols(Locale.US)).apply { roundingMode = java.math.RoundingMode.HALF_UP }.format(v)

    /** A slippage at 2 decimals, "+" when ahead. */
    private fun signed(v: Double) = (Math.round(v * 100) / 100.0 + 0.0).let { if (it > 0) "+${pct(it)}" else pct(it) }

    /**
     * The Monthly Inspection Report for [month], filled from the records: the contract figures as of month end, the
     * month's weather day by day, progress from its last weekly report against the last one before it, manpower
     * averaged over its weekly reports (man-days: each week's count times its days in the month not marked no work, the
     * days the contractor declared unworkable in [declarations]),
     * equipment from its last weekly report that lists any, the weeks' activities, the issues and letters to the
     * contractor dated in the month, and the [photos] chosen on the Monthly tab. [inspection] gives what the records do not hold.
     * web/print.js monthlyInspectionHtml prints the same page.
     */
    fun monthlyInspection(
        project: Project,
        month: YearMonth,
        weeks: List<InspectionWeek>,
        previous: WeeklyReport?,
        weather: List<DailyHourlyWeather>,
        issues: List<ProjectIssue>,
        letters: List<com.example.data.model.ContractorLetter>,
        logs: ContractLogs,
        inspection: com.example.data.model.MonthlyInspection,
        photos: List<InspectionPhoto>,
        signatories: Signatories,
        banner: String = "",
        documents: List<PendingDocument> = emptyList(),
        declarations: List<com.example.data.model.UnworkableDeclaration> = emptyList()
    ): String {
        val b = StringBuilder()
        val first = month.atDay(1)
        val last = month.atEndOfMonth()
        val start = parseDate(project.dateStarted)
        val monthNo = start?.let { (ChronoUnit.MONTHS.between(YearMonth.from(it), month) + 1).toString() }.orEmpty()
        b.append("<h1>MONTHLY INSPECTION REPORT</h1>")
        b.append("<table class='info'><tr><td class='lab'>MIR NO.</td><td>${esc(monthNo)}</td><td class='lab'>REPORTING MONTH</td><td>${esc(month.format(MONTH))}</td></tr>")
        b.append("<tr><td class='lab'>PERIOD COVERED</td><td colspan='3'>${first.format(LONG_DATE)} to ${last.format(LONG_DATE)}</td></tr></table>")

        // As of month end, against the completion date the orders give.
        val end = parseDate(logs.revisedCompletion)
        val total = if (start != null && end != null) ChronoUnit.DAYS.between(start, end).toInt() + 1 else null
        val (elapsed, remaining) = ProjectSchedule.elapsedAndRemaining(project.dateStarted, logs.revisedCompletion, last.toString())
        val known = total != null
        val orders = (logs.extensions.map { "Time Extension No. ${it.no}: ${it.days} c.d." + if (it.status.isEmpty()) "" else " ${it.status}" } +
            logs.suspensions.map { "${it.label}: ${it.value}" + if (it.status.isEmpty()) "" else " ${it.status}" }).joinToString("<br>") { esc(it) }.ifEmpty { "None" }
        b.append("""
            <table class='info'>
              <tr><th colspan='4' class='sec'>I. PROJECT INFORMATION</th></tr>
              <tr><td class='lab'>PROJECT NAME</td><td colspan='3'>${esc(project.name)}</td></tr>
              <tr><td class='lab'>LOCATION</td><td colspan='3'>${esc(project.location)}</td></tr>
              <tr><td class='lab'>CONTRACTOR</td><td colspan='3'>${esc(project.contractor)}</td></tr>
              <tr><td class='lab'>IMPLEMENTING OFFICE</td><td colspan='3'>${esc(project.implementingOffice)}</td></tr>
              <tr><td class='lab'>CONTRACT AMOUNT</td><td colspan='3'>${esc(peso(logs.revisedCost ?: logs.originalCost))}</td></tr>
              <tr><td class='lab'>PROJECT DURATION</td><td>${project.contractDurationDays} calendar days</td><td class='lab'>DAYS ELAPSED</td><td class='nw'>${if (known) "$elapsed calendar days" else ""}</td></tr>
              <tr><td class='lab'>PROJECT START</td><td>${esc(date(project.dateStarted))}</td><td class='lab'>% TIME ELAPSED</td><td class='nw'>${total?.takeIf { it > 0 }?.let { pct(elapsed * 100.0 / it) }.orEmpty()}</td></tr>
              <tr><td class='lab'>COMPLETION DATE</td><td>${esc(date(project.completionDateOriginal))}</td><td class='lab'>REMAINING DAYS</td><td class='nw'>${if (known) "$remaining calendar days" else ""}</td></tr>
              <tr><td class='lab'>TIME EXT. / SUSPENSION</td><td>$orders</td><td class='lab'>REVISED COMPLETION</td><td class='nw'>${esc(date(logs.revisedCompletion))}</td></tr>
            </table>
        """.trimIndent())

        // The month's logged days, one log a day.
        val days = weather.mapNotNull { log -> parseDate(log.date)?.takeIf { YearMonth.from(it) == month }?.let { it to log } }
            .distinctBy { it.first }.toMap()
        val codes = days.mapValues { dayCode(it.value) }
        // No work only on the days the contractor declared unworkable; the workable days are the month's other contract days.
        val ud = UnworkableDays.month(project, documents, UnworkableDays.declarationOf(declarations, month), month)
        val noWork = ud.declared.dates.toSet()
        b.append("<table><tr><th colspan='7' class='sec'>II. WEATHER SUMMARY FOR THE MONTH (NO. OF DAYS)</th></tr><tr>")
        DAY_LABELS.forEach { b.append("<th>${esc(it)}</th>") }
        b.append("<th>WORKABLE DAYS</th><th>UNWORKABLE DAYS</th></tr><tr>")
        DAY_CODES.forEach { code -> b.append("<td class='c'>${codes.values.count { it == code }}</td>") }
        b.append("<td class='c'>${ud.workable}</td><td class='c'>${noWork.size}</td></tr></table>")
        val n = month.lengthOfMonth()
        b.append("<table class='days'><tr><th colspan='${n + 1}' class='sec'>DAILY WEATHER LOG (F-Fair, C-Cloudy, RS-Rain Shower, R-Rainy, S-Stormy; &#10005; under NO WORK for the days the contractor declared unworkable)</th></tr>")
        b.append("<tr><th>DAY</th>${(1..n).joinToString("") { "<th>$it</th>" }}</tr>")
        b.append("<tr><th>WEATHER</th>${(1..n).joinToString("") { "<td>${codes[month.atDay(it)].orEmpty()}</td>" }}</tr>")
        b.append("<tr><th>NO WORK</th>${(1..n).joinToString("") { "<td>${if (month.atDay(it) in noWork) "&#10005;" else ""}</td>" }}</tr></table>")

        // Previous is the last report before the month (none: nothing done yet); to date the month's last.
        val toDate = weeks.lastOrNull()?.report
        val prevPlanned = previous?.targetAccomplishmentPct ?: 0.0
        val prevActual = previous?.actualAccomplishmentPct ?: 0.0
        fun cells(planned: Boolean) = if (toDate == null) "<td></td><td></td><td></td>" else {
            val p = if (planned) prevPlanned else prevActual
            val d = if (planned) toDate.targetAccomplishmentPct else toDate.actualAccomplishmentPct
            "<td class='n'>${pct(p)}</td><td class='n'>${pct(d - p)}</td><td class='n'>${pct(d)}</td>"
        }
        val slip = toDate?.let { Math.round((it.actualAccomplishmentPct - it.targetAccomplishmentPct) * 100) / 100.0 }
        fun box(on: Boolean) = if (on) "&#9746;" else "&#9744;"
        b.append("<table><tr><th colspan='4' class='sec'>III. PHYSICAL ACCOMPLISHMENT (%)</th></tr><tr><th></th><th>PREVIOUS (TO LAST MONTH)</th><th>THIS MONTH</th><th>TO DATE</th></tr>")
        b.append("<tr><td class='lab'>PLANNED</td>${cells(true)}</tr><tr><td class='lab'>ACTUAL</td>${cells(false)}</tr>")
        b.append("<tr><td class='lab'>SLIPPAGE (+ ahead / &#8211; behind)</td>")
        b.append(if (toDate == null) "<td></td><td></td><td></td>" else "<td class='n'>${signed(prevActual - prevPlanned)}</td><td class='n'>${signed((toDate.actualAccomplishmentPct - prevActual) - (toDate.targetAccomplishmentPct - prevPlanned))}</td><td class='n'>${signed(toDate.actualAccomplishmentPct - toDate.targetAccomplishmentPct)}</td>")
        b.append("</tr><tr><td colspan='4'>STATUS: &nbsp; ${box(slip != null && slip > 0)} Ahead of Schedule &nbsp;&nbsp; ${box(slip == 0.0)} On Schedule &nbsp;&nbsp; ${box(slip != null && slip < 0)} Behind Schedule</td></tr></table>")

        // Manpower by designation over the month's weeks; equipment as the last week that lists any left it.
        val daysWorked = weeks.map { w ->
            weekStart(w.report.reportingWeek)?.let { s -> (0L..6L).map { s.plusDays(it) }.count { YearMonth.from(it) == month && it !in noWork } } ?: 0
        }
        val designations = weeks.flatMap { w -> w.manpower.map { it.designation.trim() } }.filter { it.isNotEmpty() }.distinctBy { it.lowercase() }
        val manpower = designations.map { d ->
            val counts = weeks.map { w -> w.manpower.filter { it.designation.trim().equals(d, ignoreCase = true) }.sumOf { it.count } }
            Triple(d, counts.sum().toDouble() / weeks.size, counts.indices.sumOf { counts[it] * daysWorked[it] })
        }
        val equipment = weeks.lastOrNull { it.equipment.isNotEmpty() }?.equipment.orEmpty()
        b.append("<table><tr><th colspan='3' class='sec'>IV. MANPOWER</th><th colspan='6' class='sec'>V. TOOLS, PLANT AND EQUIPMENT (O-Operational, I-Idle, R-Reserve)</th></tr>")
        b.append("<tr><th rowspan='2'>DESIGNATION</th><th rowspan='2'>AVE. NO. / DAY</th><th rowspan='2'>TOTAL MAN-DAYS</th><th rowspan='2'>DESCRIPTION</th><th rowspan='2'>NO.</th><th colspan='3'>STATUS</th><th rowspan='2'>REMARKS</th></tr><tr><th>O</th><th>I</th><th>R</th></tr>")
        repeat(maxOf(6, manpower.size, equipment.size)) { i ->
            val m = manpower.getOrNull(i)
            val e = equipment.getOrNull(i)
            fun mark(s: String) = if (e != null && e.status.startsWith(s, ignoreCase = true)) "&#10003;" else ""
            b.append("<tr><td>${esc(m?.first ?: "")}</td><td class='n'>${m?.let { count(it.second) } ?: ""}</td><td class='n'>${m?.third ?: ""}</td>")
            b.append("<td>${esc(e?.description ?: "")}</td><td class='n'>${e?.count ?: ""}</td><td class='c'>${mark("O")}</td><td class='c'>${mark("I")}</td><td class='c'>${mark("R")}</td><td>${esc(e?.remarks ?: "")}</td></tr>")
        }
        b.append("<tr class='tot'><td>TOTAL</td><td class='n'>${count(manpower.sumOf { it.second })}</td><td class='n'>${manpower.sumOf { it.third }}</td><td>TOTAL</td><td class='n'>${equipment.sumOf { it.count }}</td><td colspan='4'></td></tr></table>")

        // Each activity once, in the order the weeks first give it, with every remark it was given.
        val done = linkedMapOf<String, Pair<String, MutableList<String>>>()
        weeks.flatMap { it.activities }.filter { it.description.isNotBlank() }.forEach { a ->
            val row = done.getOrPut(a.description.trim().lowercase()) { a.description.trim() to mutableListOf() }
            a.remarks.trim().takeIf { it.isNotEmpty() && it !in row.second }?.let(row.second::add)
        }
        val work = done.values.toList()
        b.append("<table><tr><th colspan='2' class='sec'>VI. WORK ACCOMPLISHED FOR THE MONTH</th></tr><tr><th>DESCRIPTION</th><th>REMARKS</th></tr>")
        numbered(maxOf(5, work.size)) { i -> work.getOrNull(i).let { listOf(it?.first, it?.second?.joinToString("; ")) } }.let(b::append)
        b.append("</table>")

        b.append("<table><tr><th colspan='2' class='sec'>VII. PLANNED ACTIVITIES FOR NEXT MONTH</th></tr><tr><th>DESCRIPTION</th><th>TARGET DATE / REMARKS</th></tr>")
        numbered(maxOf(3, inspection.planned.size)) { i -> inspection.planned.getOrNull(i).let { listOf(it?.description, it?.target) } }.let(b::append)
        b.append("</table>")

        val monthIssues = issues.filter { parseDate(it.date)?.let { d -> YearMonth.from(d) == month } ?: false }
        b.append("<table><tr><th colspan='2' class='sec'>VIII. ISSUES / PROBLEMS ENCOUNTERED</th></tr><tr><th>ISSUE / PROBLEM</th><th>ACTION TAKEN / RECOMMENDATION</th></tr>")
        numbered(maxOf(3, monthIssues.size)) { i ->
            monthIssues.getOrNull(i).let { listOf(it?.description, it?.let { x -> listOf(x.actionTaken, x.remarks).filter(String::isNotBlank).joinToString("; ") }) }
        }.let(b::append)
        b.append("</table>")

        fun typed(v: String) = if (v.isBlank()) "________" else "<b>${esc(v)}</b>"
        b.append("<table><tr><th class='sec'>IX. SAFETY / ACCIDENT REPORT</th></tr><tr><td>No. of accidents / incidents this month: ${typed(inspection.accidents)} &nbsp;&nbsp;&nbsp; Lost-time incidents: ${typed(inspection.lostTime)}</td></tr></table>")

        // Letters to the contractor sent in the month; their reference numbers are written by hand.
        val sent = letters.filter { parseDate(it.dateSent)?.let { d -> YearMonth.from(d) == month } ?: false }.sortedBy { it.dateSent }
        b.append("<table><tr><th colspan='4' class='sec'>X. SITE INSTRUCTION / SITE MEMORANDUM / NON-CONFORMANCE REPORT ISSUED FOR THE MONTH (If any)</th></tr><tr><th>REFERENCE NO.</th><th>DATE</th><th>SUBJECT / DESCRIPTION</th><th>STATUS</th></tr>")
        repeat(maxOf(3, sent.size)) { i ->
            val l = sent.getOrNull(i)
            val status = when {
                l == null -> ""
                l.dateReplied.isNotBlank() -> "Replied ${date(l.dateReplied)}"
                l.dateReceived.isNotBlank() -> "Received ${date(l.dateReceived)}"
                else -> "Issued"
            }
            b.append("<tr><td></td><td>${esc(l?.dateSent?.let(::date) ?: "")}</td><td>${esc(l?.subject ?: "")}</td><td>${esc(status)}</td></tr>")
        }
        b.append("</table>")

        b.append("<table class='photos newpage'><tr><th colspan='2' class='sec'>PHOTO DOCUMENTATION (Project: ${esc(project.name)} &nbsp; Month: ${esc(month.format(MONTH))})</th></tr>")
        if (photos.isEmpty()) b.append("<tr><td colspan='2' class='empty'>No photos attached.</td></tr>")
        photos.chunked(2).forEachIndexed { r, pair ->
            b.append("<tr>")
            pair.forEachIndexed { c, p ->
                b.append("<td><img src='${p.src}'><div>Photo ${r * 2 + c + 1}: ${esc(p.title)}</div><div>Date taken: ${esc(p.takenAt)}</div></td>")
            }
            if (pair.size == 1) b.append("<td></td>")
            b.append("</tr>")
        }
        b.append("</table>")

        b.append("<div class='keep'><table class='sig'><tr>${signer("Prepared by:", signatories.preparedName, signatories.preparedPosition, signatories.preparedOffice)}")
        b.append("${signer("Noted by:", signatories.notedName, signatories.notedPosition, signatories.notedOffice)}</tr></table></div>")
        return page("Monthly Inspection Report", b.toString(), banner, narrow = true)
    }

    /** One site's plan for [sdpPlan]: [image] is the framed plan as a data URI. */
    class SdpSheet(val site: String, val image: String, val summary: SdpSummary.Summary)

    const val LANDSCAPE_PAGE = "size: A4 landscape"

    /**
     * The bar chart [version] (0 the original) as the website's Excel download lays it out: an item a row, its bars as
     * filled 5-day cells under Month 1, Month 2..., the cash flow, and the billing abstract's signers with Approved by
     * left to sign. [writer] is web/shared/export.js (the app's assets), which draws the sheet on load (chartModel) and
     * leaves it in window.nhaSheetModel for the Excel, under the NHA [banner] when given. Printed on landscape A4, shrunk
     * to the page's width.
     */
    fun barChart(project: Project, version: BarChart.Version, index: Int, completion: String, s: Signatories, writer: String, banner: String = ""): String {
        fun row(vararg cells: String) = org.json.JSONArray(cells.toList())
        fun signer(title: String, name: String, position: String, office: String) = row(title, name, listOf(position, office).filter { it.isNotBlank() }.joinToString("\n"))
        val info = org.json.JSONObject()
            .put("name", version.label.ifBlank { "Chart ${index + 1}" } + if (index > 0) " · from ${date(version.effective)}" else "")
            .put("durationDays", if (index > 0) 0 else project.contractDurationDays)
            .put("rows", org.json.JSONArray(listOf(
                row("PROJECT TITLE", project.name, "CONTRACT COST", peso(version.total)),
                row("LOCATION", project.location, "CONTRACT DURATION", "${project.contractDurationDays} calendar days"),
                row("CONTRACTOR", project.contractor, "CONTRACT PERIOD", "${date(project.dateStarted)} - ${date(completion)}"),
            )))
            .put("signers", org.json.JSONArray(listOf(
                signer("Prepared by:", s.preparedName, s.preparedPosition, s.preparedOffice),
                signer("Checked by:", s.checkedName, s.checkedPosition, s.checkedOffice),
                signer("Reviewed by:", s.reviewedName, s.reviewedPosition, s.reviewedOffice),
                signer("Recommending Approval:", s.notedName, s.notedPosition, s.notedOffice),
                row("Approved by:", "", ""),
            )))
        if (banner.isNotEmpty()) info.put("banner", banner)
        // "</" written as "<\/" so a name holding "</script>" cannot end the script.
        val data = { json: String -> json.replace("</", "<\\/") }
        return """
            <!doctype html><html><head><meta charset='utf-8'><title>Bar Chart</title><style>
            @page { $LANDSCAPE_PAGE; margin: 6mm; }
            body { font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; margin: 0; }
            @media screen { html { background: #9e9e9e; } body { width: max-content; padding: 6mm; margin: 6mm auto; } }
            table.xl td { padding: 0 2px; overflow: hidden; }
            </style></head><body><script>$writer</script><script>
            window.nhaSheetModel = SheetExport.chartModel(${data(BarChart.toJson(listOf(version)))}[0], ${data(info.toString())});
            document.body.insertAdjacentHTML('beforeend', SheetExport.modelHtml(window.nhaSheetModel));
            // 285 mm across the landscape page, in CSS px: a wider sheet prints shrunk to fit.
            const wide = document.querySelector('table.xl').offsetWidth, fit = Math.min(1, 285 * 96 / 25.4 / wide);
            document.head.insertAdjacentHTML('beforeend', '<style>@media print { table.xl { zoom: ' + fit + '; } }</style>');
            </script></body></html>
        """.trimIndent()
    }

    /**
     * The subdivision plan coloured by lot progress, filling one A4 page, with a legend of saleable
     * units per band over its bottom-left corner. With several [sheets] (sites) the plans sit side by
     * side on a [landscape] page, or one above the other on a portrait one, and the legend counts each
     * site and the total. [bandHex] the colour of each band of [SdpSummary.BANDS]; road lots take its red, yellow and green.
     */
    fun sdpPlan(project: Project, sheets: List<SdpSheet>, bandHex: List<String>, asOf: LocalDate, banner: String = "", landscape: Boolean = false): String {
        val multi = sheets.size > 1
        // Columns after "Progress": each site, then the total; one site has just its units.
        val span = if (multi) sheets.size + 2 else 2
        fun counts(of: (SdpSummary.Summary) -> Int) =
            (if (multi) sheets.joinToString("") { "<td class='n'>${of(it.summary)}</td>" } else "") + "<td class='n'>${sheets.sumOf { of(it.summary) }}</td>"
        val legend = StringBuilder("<table class='lg'><tr><th class='sec' colspan='$span'>LEGEND</th></tr><tr><th class='sub'>Progress</th>")
        if (multi) sheets.forEach { legend.append("<th class='sub'>${esc(SdpSites.label(it.site))}</th>") }
        legend.append("<th class='sub'>${if (multi) "Total" else "Units"}</th></tr>")
        SdpSummary.BANDS.forEachIndexed { i, band ->
            legend.append("<tr><td><i class='sw' style='background:${bandHex[i]}'></i>${esc(band)}</td>${counts { it.saleableBands[i] }}</tr>")
        }
        legend.append("<tr class='tot'><td>Total units</td>${counts { it.saleable.count }}</tr>")
        // Road lot colours always show, so the key is the same on every print.
        legend.append("<tr><th class='sub' colspan='$span'>Road lot</th></tr>")
        SdpSummary.ROAD_STATES.forEachIndexed { i, state ->
            legend.append("<tr><td colspan='$span'><i class='sw' style='background:${bandHex[listOf(0, 3, 5)[i]]}'></i>${esc(state)}</td></tr>")
        }
        legend.append("</table>")
        // Height left for plans under the banner and title: 244mm portrait, 157mm landscape; a site name takes 6mm.
        // One plan has the legend over its corner; several plans would lose lots under it, so it sits beside
        // them (landscape) or below them (portrait, about 6mm a row).
        val room = if (landscape) 157 else 244
        val legendHeight = 12 * 6
        val maxHeight = when {
            !multi -> room
            landscape -> room - 6
            else -> (room - legendHeight - sheets.size * 9) / sheets.size
        }
        val style = if (multi || landscape) " style='max-height:${maxHeight}mm'" else ""
        val plan = if (!multi) "<div class='plan'><img src='${sheets.single().image}'$style>$legend</div>"
        else "<div class='plan multi${if (landscape) " row" else ""}'>" +
            sheets.joinToString("") { "<figure><figcaption>${esc(SdpSites.label(it.site))}</figcaption><img src='${it.image}'$style></figure>" } +
            "$legend</div>"
        return page(
            "Subdivision Plan Progress",
            """
            <h1>STATUS OF CONSTRUCTION</h1>
            <div class='period'>${esc(listOf(project.name, project.location).filter { it.isNotBlank() }.joinToString(", "))} &#183; as of ${asOf.format(LONG_DATE)}</div>
            $plan
            """,
            banner,
            fullPage = true,
            landscape = landscape
        )
    }

    /**
     * The Abstract of Physical Accomplishment the contractor attaches before a billing, on a landscape sheet laid out
     * as the district's billing format, printed from [uploaded], an abstract of the Actual Accomplishment tab: each
     * line's contract quantity, unit cost and amount, what was billed before, in this billing ([period], typed) and to
     * date (quantity, amount, share of the line). [units] is the project's lots or housing units. Its target and
     * actual are [actualAbstract]'s: the plan on the "As of" date and the abstract's own overall actual, not what is
     * billed. It has neither BALANCE nor equivalent-units columns. web/print.js billingAbstractHtml prints the same page.
     */
    fun billingAbstract(
        project: Project, documents: List<PendingDocument>, payments: List<ProjectPayment>, uploaded: ProjectAbstract,
        period: BillingAbstract.Period, units: Int, signatories: Signatories, banner: String = ""
    ): String {
        // A community facility has no lots or units to bill by: its sheet is the abstract's own rows, as on Print abstract.
        if (com.example.data.model.isCommunityFacility(project.projectType)) return actualAbstract(project, documents, uploaded, signatories, banner, billing = period)
        val abstract = BillingAbstract.of(project, documents, payments, uploaded, period, units)
        fun money(v: Double) = "%,.2f".format(Locale.US, v)
        // A quantity: always 2 decimals (1.00), as web/print.js qty.
        val quantity = java.text.DecimalFormat("#,##0.00", java.text.DecimalFormatSymbols(Locale.US)).apply { roundingMode = java.math.RoundingMode.HALF_UP }
        fun qty(v: Double) = quantity.format(v)
        class Row(val amount: Double, val previous: Double, val thisPeriod: Double)
        fun sumOf(lines: List<BillingAbstract.Line>) = Row(lines.sumOf { it.amount }, lines.sumOf { it.previous }, lines.sumOf { it.thisPeriod })
        // Previous, this period, to date: quantity (a line's only), amount, share of the row's contract amount.
        fun billed(r: Row, unitCost: Double) = listOf(r.previous, r.thisPeriod, r.previous + r.thisPeriod).joinToString("") { x ->
            "<td class='n'>${if (unitCost > 0) qty(x / unitCost) else ""}</td><td class='n'>${money(x)}</td><td class='n'>${if (r.amount > 0) pct(x / r.amount * 100) else ""}</td>"
        }
        fun line(l: BillingAbstract.Line): String {
            val unitCost = l.amount / units
            return "<tr><td class='c'>${l.no}</td><td>${l.name}</td><td class='n'>${qty(units.toDouble())}</td><td class='c'>${l.unit}</td><td class='n'>${money(unitCost)}</td><td class='n'>${money(l.amount)}</td>" +
                "${billed(Row(l.amount, l.previous, l.thisPeriod), unitCost)}</tr>"
        }
        fun total(label: String, r: Row) = "<tr class='tot'><td></td><td>${esc(label)}</td><td></td><td></td><td class='n'>${money(r.amount / units)}</td><td class='n'>${money(r.amount)}</td>" +
            "${billed(r, 0.0)}</tr>"
        val all = sumOf(abstract.parts.flatMap { it.lines })
        val rows = abstract.parts.joinToString("") { p ->
            (p.heading?.let { "<tr><td class='c'>${it.first}</td><td colspan='14'>${it.second}</td></tr>" } ?: "") + p.lines.joinToString("", transform = ::line) + total("Subtotal (${p.name})", sumOf(p.lines))
        }
        // A billing of housing construction alone (milestone units typed, no lots) is an abstract of milestones.
        val milestones = (period.m1 > 0 || period.m2 > 0) && period.lots <= 0 && period.development <= 0
        val title = if (milestones) "ABSTRACT OF MILESTONE ACCOMPLISHMENT" else "SUMMARY OF WORK ACCOMPLISHED"
        return page(
            if (milestones) "Abstract of Milestone Accomplishment" else "Summary of Work Accomplished",
            """
            ${apaTop(period.covered.trim().let { if (it.isEmpty()) "As of ${date(uploaded.asOf)}" else "Period covered: $it" }, project, documents, abstract.targetPct, uploaded.overallPct, title)}
            <table class='apa'>
              ${apaHead()}
              $rows
              ${total("GRAND TOTAL", all)}
            </table>
            <div class='keep'>${billingSignatures(signatories)}</div>
            """,
            banner,
            fullPage = true,
            landscape = true
        )
    }

    /**
     * The district's column layout of an Abstract of Physical Accomplishment under three header rows: 15 columns, up to
     * TO DATE. Neither printed abstract has the sheet's BALANCE columns. An abstract in terms of a variation order has
     * [earlier] more columns under each of QTY, UNIT COST and AMOUNT: "Original", then "V.O.#1" on. web/print.js apaHead.
     */
    private fun apaHead(earlier: Int = 0): String {
        // shortcut: the columns are named in order, not as the sheet names them; keep the sheet's names when one differs.
        val names = (listOf("Original") + (1..earlier).map { "V.O.#$it" }).joinToString("") { "<th>$it</th>" }
        fun over(name: String) = if (earlier > 0) "<th rowspan='2' colspan='${earlier + 1}'>$name</th>" else "<th rowspan='3'>$name</th>"
        return "<tr><th rowspan='3'>ITEM NO.</th><th rowspan='3'>ITEM DESCRIPTION</th>${over("QTY")}<th rowspan='3'>UNIT</th>${over("UNIT COST")}" +
            "${over("AMOUNT")}<th colspan='9'>ACCOMPLISHMENT</th></tr>" +
            "<tr><th colspan='3'>PREVIOUS</th><th colspan='3'>THIS PERIOD</th><th colspan='3'>TO DATE</th></tr>" +
            "<tr>${if (earlier > 0) names.repeat(3) else ""}${"<th>QTY</th><th>AMOUNT</th><th>% WT</th>".repeat(3)}</tr>"
    }

    /**
     * The top of both abstracts, under the banner: the [title] (the billing abstract's is SUMMARY OF WORK ACCOMPLISHED, or ABSTRACT OF MILESTONE ACCOMPLISHMENT for housing construction alone), the [period] line, then the project, its contract
     * (its duration and dates at the sheet's right edge) and, after a blank line, its target, actual and
     * advance/slippage, the last as the two at 2 decimals each. As on the district's sheet, the contract's own cost,
     * duration and completion date stay, and what an approved variation order or time extension made of them is on the
     * REVISED lines: "360 C.D. + 291 C.D. (T.E. 1) = 651 C.D.", the total alone when the orders' names do not give the days.
     * web/print.js apaTop.
     */
    /**
     * The project's lines on the left and the contract's time on the right of the abstracts' top, as rows of apa-info:
     * the right ones in a table of their own over all the rows, so they stay one under the other when a long project
     * name wraps (sideBySide in print.js).
     */
    private fun sideBySide(left: List<Pair<String, String>>, right: List<Pair<String, String>>): String {
        val rows = List(maxOf(left.size, right.size)) { left.getOrNull(it) ?: ("" to "") } // as many as the right's, so none stretch
        val side = "<td colspan='2' rowspan='${rows.size}'><table>${right.joinToString("") { (l, v) -> "<tr><td class='pl'>$l</td><td>: ${esc(v)}</td></tr>" }}</table></td>"
        return rows.mapIndexed { i, (l, v) -> "<tr><td class='pl'>$l</td><td class='pc'>${if (l.isEmpty()) "" else ":"}</td><td>${esc(v)}</td>${if (i == 0) side else ""}</tr>" }.joinToString("")
    }

    private fun apaTop(period: String, project: Project, documents: List<PendingDocument>, targetPct: Double, actual: Double, title: String = "ABSTRACT OF PHYSICAL ACCOMPLISHMENT"): String {
        fun info(label: String, value: String, label2: String = "", value2: String = "") =
            "<tr><td class='pl'>$label</td><td class='pc'>${if (label.isEmpty()) "" else ":"}</td><td>${esc(value)}</td><td class='pl'>$label2</td><td>${if (label2.isEmpty()) "" else ": ${esc(value2)}"}</td></tr>"
        val logs = ContractLogs.from(project, documents)
        val added = ProjectSchedule.addedDays(documents)
        val revisedDays = ProjectSchedule.revisedDurationDays(project.dateStarted, project.contractDurationDays, added, project.completionDateRevised, project.completionDateOriginal)
        val extensions = logs.extensions.filter { it.status.isEmpty() && it.days > 0 }
        val sum = if (added > 0 && extensions.sumOf { it.days } == added) "${project.contractDurationDays} C.D. + ${extensions.joinToString(" + ") { "${it.days} C.D. (T.E. ${it.no})" }} = " else ""
        val time = if (revisedDays == null) emptyList() else listOf("REVISED CONTRACT DURATION" to "$sum$revisedDays C.D.", "REVISED COMPLETION DATE" to date(logs.revisedCompletion))
        val left = listOf("PROJECT NAME" to project.name, "LOCATION" to project.location, "CONTRACTOR" to project.contractor, "CONTRACT COST" to peso(logs.originalCost)) +
            listOfNotNull(logs.revisedCost?.let { "REVISED CONTRACT COST" to peso(it) })
        val right = listOf("CONTRACT DURATION" to "${project.contractDurationDays} C.D.", "DATE STARTED" to date(project.dateStarted),
            "COMPLETION DATE" to date(if (revisedDays == null) ProjectSchedule.effectiveCompletion(project.completionDateOriginal, project.completionDateRevised) else project.completionDateOriginal)) + time
        return """
            <h1>$title</h1>
            <div class='period'>${esc(period)}</div>
            <table class='apa-info'>
              ${sideBySide(left, right)}
              <tr><td colspan='5'>&nbsp;</td></tr>
              ${info("TARGET ACCOMPLISHMENT", pct(targetPct))}
              ${info("ACTUAL ACCOMPLISHMENT", pct(actual))}
              ${info("ADVANCE/SLIPPAGE", pct(Math.round(actual * 100) / 100.0 - Math.round(targetPct * 100) / 100.0))}
            </table>"""
    }

    /**
     * The abstract of the actual work, the detailed one ("Print abstract" on the Actual Accomplishment tab), on a
     * landscape sheet: the same top as the billing format, with the target the tab shows for its "As of" date
     * ([ProjectAbstracts.standing]'s Overall) and the abstract's own actual, then every row in the abstract's columns
     * up to TO DATE, an empty cell left blank, and the signatures. The header rows repeat on each page. Neither BALANCE
     * nor the sheet's "EQUIVALENT TO N UNITS" columns are shown. An abstract in terms of a variation order (its rows have
     * was) prints as its sheet: the Original quantity, unit cost and amount beside the V.O.'s. web/print.js actualAbstractHtml prints the same page.
     * With [billing] (a community facility's billing abstract) it is titled SUMMARY OF WORK ACCOMPLISHED over the period
     * covered, else its "As of" date, and signed by the billing abstract's four.
     */
    fun actualAbstract(project: Project, documents: List<PendingDocument>, abstract: ProjectAbstract, signatories: Signatories, banner: String = "", billing: BillingAbstract.Period? = null): String {
        val overall = ProjectAbstracts.standing(project, documents, abstract).last()
        // A quantity: 2 to 4 decimals (1.00, 1.2346), as web/print.js.
        val quantity = java.text.DecimalFormat("#,##0.00##", java.text.DecimalFormatSymbols(Locale.US)).apply { roundingMode = java.math.RoundingMode.HALF_UP }
        fun n(text: String?) = "<td class='n'>${text.orEmpty()}</td>"
        fun money(v: Double?) = n(v?.let { "%,.2f".format(Locale.US, it) })
        fun qty(v: Double?) = n(v?.let { quantity.format(it) })
        fun figures(f: List<Double?>) = qty(f.getOrNull(0)) + money(f.getOrNull(1)) + n(f.getOrNull(2)?.let(::pct))
        val read = ProjectAbstracts.rows(abstract.rowsJson)
        val earlier = read.maxOfOrNull { it.was.size } ?: 0
        // A figure after the same one in each earlier column (was: 0 quantity, 1 unit cost, 2 amount).
        fun cells(r: AbstractExcel.Row, i: Int, v: Double?, show: (Double?) -> String) = (0 until earlier).joinToString("") { j -> show(r.was.getOrNull(j)?.getOrNull(i)) } + show(v)
        val rows = read.joinToString("") { r ->
            val name = esc(r.name).let { if (r.kind == "part" || r.kind == "group") "<b>$it</b>" else it }
            "<tr${if (r.kind == "subtotal" || r.kind == "total") " class='tot'" else ""}><td class='c'>${esc(r.no)}</td><td>$name</td>${cells(r, 0, r.qty, ::qty)}<td class='c'>${esc(r.unit)}</td>" +
                "${cells(r, 1, r.unitCost, ::money)}${cells(r, 2, r.amount, ::money)}${figures(r.prev)}${figures(r.period)}${figures(r.toDate)}</tr>"
        }
        val asOf = "As of ${date(abstract.asOf)}"
        val target = overall.target ?: project.targetAccomplishment
        return page(
            if (billing != null) "Summary of Work Accomplished" else "Abstract of Physical Accomplishment",
            """
            ${if (billing != null) apaTop(billing.covered.trim().ifEmpty { null }?.let { "Period covered: $it" } ?: asOf, project, documents, target, overall.actual, "SUMMARY OF WORK ACCOMPLISHED")
              else apaTop(asOf, project, documents, target, overall.actual)}
            <table class='apa'>
              <thead>${apaHead(earlier)}</thead>
              <tbody>$rows</tbody>
            </table>
            <div class='keep'>${if (billing != null) billingSignatures(signatories) else signatures(signatories, "Checked by", "Approved by")}</div>
            """,
            banner,
            fullPage = true,
            landscape = true
        )
    }

    private fun header(period: String) = """
        <h1>PROJECT ENGINEER&#8217;S REPORT</h1><div class='period'>$period</div>
    """

    /** Section I, shared by both reports; the right-hand cells of the first two rows differ. */
    private fun basicInfo(project: Project, label1: String, value1: String, label2: String, value2: String, logs: ContractLogs): String {
        val te = logs.extensions.joinToString("<br>") { esc("No. ${it.no}: ${it.days} c.d." + if (it.status.isEmpty()) "" else " ${it.status}") }.ifEmpty { "None" }
        // N/A until an approved time extension or variation order revises it (as the website's basicInfo).
        val extended = logs.extensions.any { it.status.isEmpty() && it.days > 0 }
        return """
        <table class='info'>
          <tr><th colspan='4' class='sec'>I. BASIC INFORMATION</th></tr>
          <tr><td class='lab'>PROJECT NAME</td><td colspan='3'>${esc(project.name)}</td></tr>
          <tr><td class='lab'>LOCATION</td><td colspan='3'>${esc(project.location)}</td></tr>
          <tr><td class='lab'>IMPLEMENTING OFFICE</td><td colspan='3'>${esc(project.implementingOffice)}</td></tr>
          <tr><td class='lab'>CONTRACTOR</td><td colspan='3'>${esc(project.contractor)}</td></tr>
          <tr><td class='lab'>SCOPE OF WORK</td><td colspan='3'>${scopeText(project.scopeOfWork)}</td></tr>
          <tr><td class='lab'>CONTRACT COST (ORIGINAL)</td><td class='nw'>${esc(peso(logs.originalCost))}</td><td class='lab'>$label1</td><td>$value1</td></tr>
          <tr><td class='lab'>CONTRACT COST (REVISED)</td><td class='nw'>${logs.revisedCost?.let { esc(peso(it)) } ?: "N/A"}</td><td class='lab'>$label2</td><td>$value2</td></tr>
          <tr><td class='lab'>CONTRACT DURATION</td><td colspan='3'>${project.contractDurationDays} calendar days</td></tr>
          <tr><td class='lab'>DATE STARTED</td><td>${esc(date(project.dateStarted))}</td><td class='lab'>TIME EXTENSION/S</td><td>$te</td></tr>
          <tr><td class='lab'>COMPLETION DATE (ORIGINAL)</td><td>${esc(date(project.completionDateOriginal))}</td><td class='lab'>REVISED COMPLETION DATE</td><td>${if (extended) esc(date(logs.revisedCompletion)) else "N/A"}</td></tr>
        </table>
        """
    }

    private fun office(name: String) = if (name.isBlank()) "" else "<br>${esc(name.trim())}"

    private fun signer(title: String, name: String, position: String, officeName: String) =
        "<td>$title<br><br><br><b>${esc(name.uppercase())}</b><div class='line'></div>${esc(position)}${office(officeName)}</td>"

    private fun signatures(s: Signatories, checkedTitle: String = "Checked by", notedTitle: String = "Noted by") = """
        <table class='sig'><tr>
          ${signer("Prepared by:", s.preparedName, s.preparedPosition, s.preparedOffice)}
          ${signer("$checkedTitle:", s.checkedName, s.checkedPosition, s.checkedOffice)}
          ${signer("$notedTitle:", s.notedName, s.notedPosition, s.notedOffice)}
        </tr></table>
    """

    /** The billing abstract's four signers in one row; Recommending Approval has no colon, as on the district's sheet. */
    private fun billingSignatures(s: Signatories) = """
        <table class='sig'><tr>
          ${signer("Prepared by:", s.preparedName, s.preparedPosition, s.preparedOffice)}
          ${signer("Checked by:", s.checkedName, s.checkedPosition, s.checkedOffice)}
          ${signer("Reviewed by:", s.reviewedName, s.reviewedPosition, s.reviewedOffice)}
          ${signer("Recommending Approval", s.notedName, s.notedPosition, s.notedOffice)}
        </tr></table>
    """

    /** The Weather tab's clock: inner ring 12 AM–11 AM, outer ring 12 PM–11 PM, one slice per hour. */
    internal fun weatherClock(log: DailyHourlyWeather?): String {
        val parts = log?.hourlyConditionsCsv?.split(",").orEmpty()
        fun cond(hour: Int): WeatherCondition? =
            if (log == null) null else runCatching { WeatherCondition.valueOf(parts.getOrNull(hour)?.trim() ?: "FAIR") }.getOrDefault(WeatherCondition.FAIR)
        val cx = 50.0; val cy = 50.0; val r = 36.0; val inner = r * 0.6; val center = r * 0.25
        fun x(radius: Double, deg: Double) = "%.2f".format(Locale.US, cx + radius * cos(Math.toRadians(deg)))
        fun y(radius: Double, deg: Double) = "%.2f".format(Locale.US, cy + radius * sin(Math.toRadians(deg)))
        fun wedge(radius: Double, i: Int, c: WeatherCondition?): String {
            val a = -90.0 + i * 30
            val fill = c?.let(::weatherHex) ?: "none"
            return "<path d='M$cx,$cy L${x(radius, a)},${y(radius, a)} A$radius,$radius 0 0 1 ${x(radius, a + 30)},${y(radius, a + 30)} Z' fill='$fill'/>"
        }
        val s = StringBuilder("<svg viewBox='0 0 100 100' class='clock'>")
        for (i in 0..11) s.append(wedge(r, i, cond(i + 12)))
        for (i in 0..11) s.append(wedge(inner, i, cond(i)))
        s.append("<circle cx='$cx' cy='$cy' r='$center' fill='#fff'/>")
        listOf(r, inner, center).forEach { s.append("<circle cx='$cx' cy='$cy' r='$it' fill='none' stroke='#888' stroke-width='0.5'/>") }
        for (i in 0..11) {
            val a = -90.0 + i * 30
            s.append("<line x1='${x(center, a)}' y1='${y(center, a)}' x2='${x(r, a)}' y2='${y(r, a)}' stroke='#888' stroke-width='0.5'/>")
            s.append("<text x='${x(r + 7, a)}' y='${y(r + 7, a)}' font-size='6' text-anchor='middle' dominant-baseline='middle'>${if (i == 0) 12 else i}</text>")
        }
        log?.date?.let { d -> runCatching { LocalDate.parse(d).dayOfMonth }.getOrNull() }?.let {
            s.append("<text x='$cx' y='$cy' font-size='8' font-weight='bold' text-anchor='middle' dominant-baseline='middle'>$it</text>")
        }
        return s.append("</svg>").toString()
    }

    private fun weatherHex(c: WeatherCondition) = when (c) {
        WeatherCondition.FAIR -> WeatherFairGreen
        WeatherCondition.CLOUDY -> WeatherCloudyYellow
        WeatherCondition.RAIN_SHOWERS -> WeatherRainShowersCyan
        WeatherCondition.RAINY -> WeatherRainyBlue
        WeatherCondition.STORMY -> WeatherStormyRed
    }.toArgb().let { "#%06X".format(it and 0xFFFFFF) }

    private fun numbered(count: Int, cells: (Int) -> List<String?>): String = buildString {
        repeat(count) { i ->
            val c = cells(i)
            append("<tr><td>${i + 1}. ${esc(c.first() ?: "")}</td>")
            c.drop(1).forEach { append("<td>${esc(it ?: "")}</td>") }
            append("</tr>")
        }
    }

    private fun lines(values: List<String>) = values.filter { it.isNotBlank() }.joinToString("<br>") { esc(it).replace(Regex("\r?\n"), "<br>") }

    private fun scopeText(scopeJson: String): String = runCatching {
        val arr = org.json.JSONArray(scopeJson)
        (0 until arr.length()).joinToString("<br>") { esc(arr.getJSONObject(it).getString("name")) }
    }.getOrElse { esc(scopeJson) }

    fun parseMonth(month: String): YearMonth? = runCatching { YearMonth.parse(month.trim(), MONTH) }.getOrNull()

    /** First day of a reporting week: "Oct 24, 2026 - Oct 30, 2026", or the older "Week 30: July 20 - July 26, 2026". */
    fun weekStart(reportingWeek: String): LocalDate? {
        val parts = reportingWeek.replace(Regex("^Week \\d+: "), "").split(" - ").map { it.trim() }
        if (parts.size != 2) return null
        fun parse(text: String) = WEEK_FORMATS.firstNotNullOfOrNull { runCatching { LocalDate.parse(text, it) }.getOrNull() }
        val end = parse(parts[1]) ?: return null
        return parse(parts[0]) ?: parse("${parts[0]}, ${end.year}")
    }

    /**
     * The month or two a week's label covers ("December 2026", "January 2027"), its first and last day's; null for a
     * label that does not read. A first day written without its year ("Dec 28 - Jan 3, 2027") is in the year before
     * when it would come after the last. The website has the same (logic.js weekMonths).
     */
    fun weekMonths(reportingWeek: String): List<String>? {
        val parts = reportingWeek.replace(Regex("^Week \\d+: "), "").split(" - ").map { it.trim() }
        if (parts.size != 2) return null
        fun parse(text: String) = WEEK_FORMATS.firstNotNullOfOrNull { runCatching { LocalDate.parse(text, it) }.getOrNull() }
        val end = parse(parts[1]) ?: return null
        val start = parse(parts[0])
            ?: parse("${parts[0]}, ${end.year}")?.let { if (it.isAfter(end)) it.minusYears(1) else it }
            ?: return null
        return listOf(start, end).map { YearMonth.from(it).format(MONTH) }.distinct()
    }

    /**
     * The week is in [month] ("January 2027"): one of its days is. A label that does not read as dates counts when it
     * names the month (or its first 3 letters) and its year.
     */
    fun weekInMonth(reportingWeek: String, month: String): Boolean {
        // A month that reads ("October 2026", "oct 2026") is compared by dates; anything else goes by its words, as before.
        val full = runCatching { YearMonth.parse(month.trim(), TYPED_MONTH) }.getOrNull()?.format(MONTH)
        if (full != null) weekMonths(reportingWeek)?.let { months -> return full in months }
        val name = month.split(" ").firstOrNull().orEmpty()
        val year = month.split(" ").lastOrNull().orEmpty()
        return (reportingWeek.contains(name, ignoreCase = true) || reportingWeek.contains(name.take(3), ignoreCase = true)) &&
            reportingWeek.contains(year, ignoreCase = true)
    }

    /**
     * Section VIII rows for [report]'s week as (document, date, implementing office, contractor/developer):
     * developer requests NHA received that week and letters the contractor received that week, by date.
     */
    fun weekDocuments(report: WeeklyReport, letters: List<com.example.data.model.ContractorLetter>, requests: List<DeveloperRequest>): List<List<String>> {
        val start = weekStart(report.reportingWeek) ?: return emptyList()
        fun inWeek(day: String) = parseDate(day)?.let { !it.isBefore(start) && !it.isAfter(start.plusDays(6)) } == true
        val fromDeveloper = requests.filter { inWeek(it.dateReceived) }.map { r ->
            listOf(
                "Developer's request: ${r.requestType}" + r.details.takeIf { it.isNotBlank() }?.let { " – $it" }.orEmpty(),
                r.dateReceived,
                if (r.datePackaged.isBlank()) "Received; not yet packaged" else "Packaged ${date(r.datePackaged)}",
                r.dateRequested.takeIf { it.isNotBlank() }?.let { "Requested ${date(it)}" }.orEmpty()
            )
        }
        val received = letters.filter { inWeek(it.dateReceived) }.map { l ->
            listOf(l.subject, l.dateReceived, "Letter issued", "Received ${date(l.dateReceived)}")
        }
        return (fromDeveloper + received).sortedBy { it[1] }.map { row -> row.toMutableList().also { it[1] = date(it[1]) } }
    }

    private fun parseDate(value: String): LocalDate? = runCatching { LocalDate.parse(value.trim()) }.getOrNull()

    internal fun date(value: String): String = parseDate(value)?.format(LONG_DATE) ?: value

    internal fun peso(amount: Double) = "Php " + "%,.2f".format(Locale.US, amount)

    private fun pct(value: Double) = "%.2f%%".format(Locale.US, value)

    internal fun esc(text: String) = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("'", "&#39;").replace("\"", "&quot;")

    private val LONG_DATE = DateTimeFormatter.ofPattern("MMMM d, yyyy", Locale.ENGLISH)
    private val MONTH = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH)
    /** A month as typed on the monthly form: full or short name, any case. */
    private val TYPED_MONTH = java.time.format.DateTimeFormatterBuilder().parseCaseInsensitive()
        .appendPattern("[MMMM][MMM] yyyy").toFormatter(Locale.ENGLISH)
    private val WEEK_FORMATS = listOf("MMM d, yyyy", "MMMM d, yyyy").map { DateTimeFormatter.ofPattern(it, Locale.ENGLISH) }
    // The reporting week runs Saturday to Friday.
    private val WEEK_DAYS = listOf("Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday")
    // The inspection report's weather codes and names, in WeatherCondition order.
    private val DAY_CODES = listOf("F", "C", "RS", "R", "S")
    private val DAY_LABELS = listOf("FAIR", "CLOUDY", "RAIN SHOWER", "RAINY", "STORMY")

    // Print ink, not app colours: black text on white A4 paper.
    // [banner] is the NHA header image as a data URI; blank leaves it out.
    // [narrow] is the website's 6mm page margin (web/style.css @page), so both print the same pages; the profile keeps 12mm.
    private fun page(title: String, body: String, banner: String, fullPage: Boolean = false, landscape: Boolean = false, narrow: Boolean = fullPage) = """
        <!doctype html><html><head><meta charset='utf-8'><title>${esc(title)}</title><style>
        @page { ${if (landscape) LANDSCAPE_PAGE else "size: A4"}; margin: ${if (narrow) "6mm" else "12mm"}; }
        body { font-family: Arial, Helvetica, sans-serif; font-size: 9pt; color: #000; background: #fff; margin: 0; }
        /* On screen (the app's print preview) the form sits on an A4-wide sheet; printing ignores this. */
        @media screen { html { background: #9e9e9e; } body { width: ${if (landscape) "285mm" else if (narrow) "198mm" else "186mm"}; padding: ${if (narrow) "6mm" else "12mm"}; margin: 6mm auto; } }
        table { width: 100%; border-collapse: collapse; margin-bottom: 3mm; page-break-inside: auto; }
        tr { page-break-inside: avoid; }
        /* A title or column-header row never ends a page: it moves on with the rows below it. */
        tr:has(> th) { break-after: avoid; }
        th, td { border: 0.6pt solid #000; padding: 1.2mm 1.5mm; vertical-align: top; text-align: left; height: 4mm; }
        th { font-weight: bold; text-align: center; vertical-align: middle; }
        th.sec { text-align: left; background: #d9d9d9; }
        th.sub { background: #f2f2f2; }
        td.lab { font-weight: bold; width: 22%; }
        td.n { text-align: right; white-space: nowrap; }
        td.c { text-align: center; }
        td.nw { white-space: nowrap; }
        td.day { font-weight: bold; width: 18%; }
        /* Room to write a few lines; typed recommendations make it taller. Short, so the sign-offs fit under section VII. */
        td.rec { height: 10mm; }
        td.remark { font-style: italic; height: auto; }
        td.empty { text-align: center; color: #555; }
        tr.tot { break-before: avoid; }
        tr.tot td { font-weight: bold; }
        h1 { font-size: 13pt; text-align: center; margin: 3mm 0 0; }
        h1.title { font-size: 14pt; margin: 4mm 0 6mm; text-decoration: underline; }
        .period { text-align: center; margin-bottom: 3mm; font-weight: bold; }
        .legend { margin-bottom: 1.5mm; }
        .legend span { margin-right: 3mm; white-space: nowrap; }
        .legend i { display: inline-block; width: 3mm; height: 3mm; border: 0.4pt solid #000; margin-right: 1mm; vertical-align: middle; }
        table.clocks th, table.clocks td { text-align: center; width: 14.28%; padding: 0.5mm; font-size: 7pt; }
        svg.clock { width: 100%; height: auto; }
        .small { font-size: 6.5pt; }
        table.photos td { width: 50%; text-align: center; }
        table.photos img { max-width: 100%; max-height: 80mm; }
        table.newpage { break-before: page; }
        table.days th, table.days td { padding: 0.8mm 0.3mm; text-align: center; font-size: 7pt; }
        table.days th.sec { text-align: left; }
        table.profile td { border: none; padding: 0.8mm 1mm; font-size: 10.5pt; }
        td.pl { width: 38%; font-weight: bold; }
        table.profile td.ps { font-weight: normal; padding-left: 10mm; }
        td.pc { width: 3%; }
        .sig1 { margin-top: 12mm; font-size: 10.5pt; }
        table.apa-info td { border: none; padding: 0 1mm; line-height: 1.5; height: auto; width: auto; white-space: nowrap; } /* no padding above or below: a wrapped name is exactly two of the lines beside it */
        /* The value takes the room between, so the contract's duration and dates sit at the sheet's right edge. */
        table.apa-info td:nth-child(3) { width: 100%; white-space: normal; } /* a long name wraps so the right side stays on the page */
        table.apa-info td[rowspan] { padding: 0; } /* the contract's time, one under the other whatever the left rows' heights */
        table.apa-info table { width: auto; margin: 0; }
        table.apa { font-size: 7.5pt; }
        table.apa th, table.apa td { padding: 1mm 0.8mm; }
        img.banner { display: block; width: 100%; margin-bottom: 3mm; }
        table.sig { margin-top: 6mm; table-layout: fixed; } /* equal columns, three or four signers */
        table.sig td { border: none; }
        .line { border-top: 0.6pt solid #000; width: 85%; margin-top: 0.5mm; }
        .note { font-size: 8pt; font-style: italic; }
        /* The closing note and sign-offs (with the monthly recommendations) print on one page. */
        .keep { break-inside: avoid; }
        /* SDP print: narrow margins, the plan as big as one page allows and the legend over its bottom-left corner. */
        body.full img.banner { width: auto; max-height: 22mm; margin: 0 auto 1mm; }
        body.full h1 { font-size: 16pt; margin: 1mm 0 0; }
        body.full .period { font-size: 10pt; margin-bottom: 2mm; }
        div.plan { position: relative; text-align: center; }
        div.plan img { max-width: 100%; max-height: 244mm; }
        div.plan figure { margin: 0 0 3mm; }
        div.plan figcaption { font-weight: bold; font-size: 11pt; margin-bottom: 1mm; }
        div.plan.row { display: flex; gap: 3mm; justify-content: center; align-items: flex-start; }
        div.plan.row figure { flex: 1 1 0; min-width: 0; }
        table.lg { position: absolute; left: 0; bottom: 0; width: auto; background: #fff; font-size: 10pt; margin: 0; }
        div.plan.multi table.lg { position: static; }
        div.plan.row table.lg { flex: none; align-self: flex-end; }
        table.lg th, table.lg td { padding: 1mm 2mm; height: auto; white-space: nowrap; }
        i.sw { display: inline-block; width: 4mm; height: 4mm; border: 0.4pt solid #000; margin-right: 1.5mm; vertical-align: middle; }
        </style></head><body${if (fullPage) " class='full'" else ""}>${if (banner.isEmpty()) "" else "<img class='banner' src='$banner'>"}$body${if (landscape) FIT_WIDTH else ""}</body></html>
    """.trimIndent()

    /**
     * A landscape sheet wider than the page's 285 mm (an abstract with a V.O.'s columns) drawn smaller to fit across it,
     * top and all, on screen and on paper (web/print.js fitWidth). The Excel reads it full size: export.js undoes the
     * body's zoom.
     */
    private const val FIT_WIDTH = """<script>
        const wide = Math.max(0, ...[...document.querySelectorAll('table')].map(t => t.offsetWidth)), room = 285 * 96 / 25.4;
        if (wide > room + 1) Object.assign(document.body.style, { width: wide + 'px', zoom: String(room / wide) });
        </script>"""
}
