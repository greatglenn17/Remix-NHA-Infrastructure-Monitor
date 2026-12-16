package com.example

import com.example.data.model.DailyHourlyWeather
import com.example.data.model.DeveloperRequest
import com.example.data.model.PendingDocument
import com.example.data.model.Project
import com.example.data.model.WeeklyReport
import com.example.data.model.DailyActivity
import com.example.data.model.EquipmentItem
import com.example.data.model.ManpowerItem
import com.example.data.model.MonthlyInspection
import com.example.data.model.PlannedActivity
import com.example.util.BlueBookForms
import com.example.util.ContractLogs
import com.example.util.ContractorLetters
import com.example.util.Order
import com.example.util.Preparer
import com.example.util.Signatories
import java.time.LocalDate
import java.time.YearMonth
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BlueBookFormsTest {

    private val project = Project(
        name = "St. Ildephonsus <Phase 1>", location = "Brgy. Anyatam, San Ildefonso, Bulacan",
        implementingOffice = "Bulacan District Office", contractor = "ARR Construction", scopeOfWork = "",
        contractCostOriginal = 495_623_331.0, contractCostRevised = 495_623_331.0, contractDurationDays = 405,
        dateStarted = "2018-10-01", completionDateOriginal = "2019-11-09", completionDateRevised = "",
        boardResolution = "NHA-BR-6252 dated December 12, 2018", noticeToProceed = "2018-09-24"
    )

    private fun doc(name: String, status: String, remarks: String) =
        PendingDocument(projectId = 1, documentName = name, status = status, remarks = remarks)

    private val docs = listOf(
        doc("Work Suspension No. 1 (Full)", "Approved", "Duration: 146 Days | Effectivity: 2019-01-03 | End: 2019-05-29 | Reason: Road widening"),
        doc("Work Resumption No. 1", "Approved", "Effectivity: 2019-05-30 | Remarks: "),
        doc("Time Extension No. 1 - 146 Days", "Approved", "Reason: Right of way"),
        doc("Time Extension No. 2 - 130 Days", "Pending", "Reason: Rain"),
        doc("Variation Order No. 1 (Additive) - PHP 1,250000", "Approved", "Reason: Realignment")
    )

    private fun day(date: String, csv: String) =
        DailyHourlyWeather(projectId = 1, date = date, dayOfWeek = LocalDate.parse(date).dayOfWeek.name.lowercase().replaceFirstChar { it.uppercase() }, hourlyConditionsCsv = csv)

    private fun hours(rainyWorkingHours: Int) = List(24) { h -> if (h in 8 until 8 + rainyWorkingHours) "RAINY" else "FAIR" }.joinToString(",")

    @Test
    fun orders_becomeTheProfileLists() {
        val logs = ContractLogs.from(project, docs)
        // Older names read in the new form; Full is left out.
        assertEquals(listOf(Order("Work Suspension Order No. 1", "146 calendar days – January 3, 2019 to May 28, 2019", "Road widening", "")), logs.suspensions)
        assertEquals(listOf("Work Resumption Order No. 1" to "May 30, 2019"), logs.resumptions)
        assertEquals(listOf("1" to 146, "2" to 130), logs.extensions.map { it.no to it.days })
        assertEquals("(for approval)", logs.extensions[1].status)
        assertEquals("Right of way", logs.extensions[0].reason)
        assertEquals(listOf(Order("Variation Order No. 1", "Php 1,250,000.00", "Realignment", "")), logs.variations)
    }

    @Test
    fun orders_listInOrder_andASuspensionCutShortGivesTheDaysItRan() {
        // As the cloud may give them: in no order.
        val logs = ContractLogs.from(
            project,
            listOf(
                doc("1st Continuance of Work Suspension Order No. 1", "Approved", "Duration: 90 Days | Effectivity: 2019-02-01 | End: 2019-05-01"),
                doc("Work Suspension Order No. 1", "Approved", "Duration: 31 Days | Effectivity: 2019-01-01 | End: 2019-01-31 | Reason: Rain"),
                doc("Work Resumption Order No. 1", "Approved", "Effectivity: 2019-03-18"),
                doc("Partial Work Resumption Order No. 1", "Approved", "Effectivity: 2019-02-10"),
                doc("Time Extension No. 2 - 30 Days", "Approved", ""), doc("Time Extension No. 1 - 76 Days", "Approved", ""),
                doc("Variation Order No. 2 (Deductive)", "Approved", ""), doc("Variation Order No. 1 (Additive) - PHP 500", "Approved", "")
            )
        )
        assertEquals(
            listOf(
                "Work Suspension Order No. 1" to "31 calendar days – January 1, 2019 to January 31, 2019",
                // Approved for 90 days, resumed on March 18; the Partial resumption of February 10 leaves it on.
                "1st Continuance of Work Suspension Order No. 1" to "45 calendar days – February 1, 2019 to March 17, 2019"
            ),
            logs.suspensions.map { it.label to it.value }
        )
        assertEquals(listOf("Partial Work Resumption Order No. 1" to "February 10, 2019", "Work Resumption Order No. 1" to "March 18, 2019"), logs.resumptions)
        assertEquals(listOf("1", "2"), logs.extensions.map { it.no })
        assertEquals(listOf("Variation Order No. 1", "Variation Order No. 2"), logs.variations.map { it.label })
    }

    @Test
    fun profile_putsReasonsUnderTheDaysOrAmount_andContinuancesCarryNone() {
        val continuance = doc("1st Continuance of Work Suspension Order No. 1", "Pending", "Duration: 30 Days | Effectivity: 2019-05-30 | End: 2019-06-28 | Reason: Road widening")
        val html = BlueBookForms.projectProfile(project, ContractLogs.from(project, docs + continuance), Preparer("", "", ""), LocalDate.of(2026, 5, 31))
        assertTrue(html.contains("Work Suspension Order No. 1</td><td class='pc'>:</td><td>146 calendar days<br>January 3, 2019 to May 28, 2019<br>(Road widening)</td>"))
        assertTrue(html.contains("1st Continuance of Work Suspension Order No. 1</td><td class='pc'>:</td><td>30 calendar days<br>May 30, 2019 to June 28, 2019 (for approval)</td>"))
        assertTrue(html.contains("Time Extension No. 2</td><td class='pc'>:</td><td>130 calendar days (for approval)<br>(Rain)</td>"))
        assertTrue(html.contains("Variation Order/s</td><td class='pc'>:</td><td></td></tr><tr><td class='pl ps'>Variation Order No. 1</td><td class='pc'>:</td><td>Php 1,250,000.00<br>(Realignment)</td>"))
        val none = BlueBookForms.projectProfile(project, ContractLogs.from(project, emptyList()), Preparer("", "", ""), LocalDate.of(2026, 5, 31))
        assertTrue(none.contains("Variation Order/s</td><td class='pc'>:</td><td>None</td>"))
        // The revised cost shows only once a variation order is approved.
        assertTrue(html.contains("Revised Contract Cost</td><td class='pc'>:</td><td>Php 496,873,331.00</td>"))
        assertTrue(none.contains("Revised Contract Cost</td><td class='pc'>:</td><td></td>"))
        val pendingVo = docs.map { if (it.documentName.startsWith("Variation")) it.copy(status = "Pending") else it }
        assertTrue(BlueBookForms.projectProfile(project, ContractLogs.from(project, pendingVo), Preparer("", "", ""), LocalDate.of(2026, 5, 31))
            .contains("Revised Contract Cost</td><td class='pc'>:</td><td></td>"))
    }

    @Test
    fun profile_isA4AndEscapesText() {
        val html = BlueBookForms.projectProfile(project, ContractLogs.from(project, docs), Preparer("Glenn C. Aprovechado", "Principal Engineer C", "Bulacan District Office"), LocalDate.of(2026, 5, 31))
        assertTrue(html.contains("size: A4; margin: 12mm"))
        assertTrue(html.contains("St. Ildephonsus &lt;Phase 1&gt;"))
        assertFalse(html.contains("<Phase 1>"))
        assertTrue(html.contains("September 24, 2018"))
        assertTrue(html.contains("GLENN C. APROVECHADO"))
    }

    @Test
    fun profile_ofACommunityFacility_hasNoBeneficiariesLandAreaOrUnits() {
        val housingRows = listOf("Projected Beneficiaries", "Land Area", "Number of Units")
        fun html(type: String) = BlueBookForms.projectProfile(
            project.copy(projectType = type, landArea = "5 Hectares", numberOfUnits = "400", projectedBeneficiaries = "ISFs"),
            ContractLogs.from(project, emptyList()), Preparer("", "", ""), LocalDate.of(2026, 5, 31)
        )
        housingRows.forEach { assertTrue(it, html("Housing Project").contains(">$it<")) }
        // Left out even with values saved from when the project was housing.
        housingRows.forEach { assertFalse(it, html("Community Facility").contains(">$it<")) }
    }

    @Test
    fun weekStart_readsBothWeekFormats() {
        assertEquals(LocalDate.of(2026, 10, 26), BlueBookForms.weekStart("Oct 26, 2026 - Nov 1, 2026"))
        assertEquals(LocalDate.of(2026, 7, 20), BlueBookForms.weekStart("Week 30: July 20 - July 26, 2026"))
    }

    // "Dec 28, 2026 - Jan 3, 2027" names "Jan" and "2026", so the old name match put it in January 2026.
    @Test
    fun weekOverNewYear_isInDecemberAndTheNextJanuary() {
        assertEquals(listOf("December 2026", "January 2027"), BlueBookForms.weekMonths("Dec 28, 2026 - Jan 3, 2027"))
        assertEquals(listOf("December 2026", "January 2027"), BlueBookForms.weekMonths("Week 52: Dec 26 - Jan 1, 2027"))
        assertEquals(listOf("October 2026"), BlueBookForms.weekMonths("Oct 24, 2026 - Oct 30, 2026"))
        assertEquals(null, BlueBookForms.weekMonths("This week"))
        assertFalse(BlueBookForms.weekInMonth("Dec 28, 2026 - Jan 3, 2027", "January 2026"))
        assertTrue(BlueBookForms.weekInMonth("Dec 28, 2026 - Jan 3, 2027", "January 2027"))
        assertTrue(BlueBookForms.weekInMonth("Dec 28, 2026 - Jan 3, 2027", "December 2026"))
        assertTrue("a label that does not read as dates still goes by its words", BlueBookForms.weekInMonth("Week 41: October 2026", "October 2026"))
        assertTrue("a short month name still finds its weeks", BlueBookForms.weekInMonth("Oct 24, 2026 - Oct 30, 2026", "Oct 2026"))
        assertFalse("a short or lowercase month goes by dates too", BlueBookForms.weekInMonth("Dec 28, 2026 - Jan 3, 2027", "jan 2026"))
        assertTrue(BlueBookForms.weekInMonth("Dec 28, 2026 - Jan 3, 2027", "jan 2027"))
    }

    @Test
    fun monthly_listsLoggedMonthsWithTotals_andPutsActionsUnderWhoTookThem() {
        fun issue(text: String, by: String) = com.example.data.model.ProjectIssue(
            projectId = 1, date = "2019-03-10", description = text, actionTaken = "Act on $text", remarks = "", loggedBy = "", actionBy = by
        )
        val billing = com.example.data.model.ProjectPayment(
            projectId = 1, name = "M1 - Housing unit", date = "2019-03-05", periodCovered = "Feb 2019",
            grossAmount = 1_000_000.0, percentage = 0.2, balanceAmount = 494_623_331.0, balancePercentage = 99.8, retentionPct = 10.0
        )
        val html = BlueBookForms.monthlyReport(
            project, YearMonth.of(2019, 3), null, emptyList(), listOf(billing),
            listOf(issue("Office", "Implementing Office"), issue("Contractor", "Contractor/Developer"), issue("Old", "")),
            ContractLogs.from(project, docs), emptyList(),
            null, Signatories("", "", "", "", "", "")
        )
        // October 2018 start: every contract month to March (month 6), each a full month of contract days, none declared unworkable.
        assertTrue(html.contains("<tr><td class='c'>1</td><td>October 2018</td><td class='n'>31</td><td class='n'>0</td><td class='n'></td></tr>"))
        assertTrue(html.contains("<tr><td class='c'>5</td><td>February 2019</td><td class='n'>28</td><td class='n'>0</td><td class='n'></td></tr>"))
        assertTrue(html.contains("<tr><td class='c'>6</td><td>March 2019</td><td class='n'>31</td><td class='n'>0</td><td class='n'></td></tr>"))
        assertFalse(html.contains("April 2019"))
        assertTrue(html.contains("<tr class='tot'><td colspan='2'>GRAND TOTAL</td><td class='n'>182</td><td class='n'>0</td><td class='n'></td></tr>"))
        assertTrue(html.contains("Remark: The contractor declared no unworkable days for March 2019."))
        assertTrue(html.contains("1. Office</td><td>March 10, 2019</td><td>Act on Office</td><td></td>"))
        assertTrue(html.contains("2. Contractor</td><td>March 10, 2019</td><td></td><td>Act on Contractor</td>"))
        assertTrue(html.contains("3. Old</td><td>March 10, 2019</td><td>Act on Old</td><td></td>"))
        assertTrue(html.contains("Variation Order No. 1: Php 1,250,000.00 (Realignment)"))
        assertTrue(html.contains("Work Suspension Order No. 1: 146 calendar days – January 3, 2019 to May 28, 2019 (Road widening)"))
        assertTrue(html.contains("Right of way"))
        // Payments made are the net of retention.
        assertTrue(html.contains("<th>NET AMOUNT</th>"))
        assertTrue(html.contains("900,000.00"))
        assertFalse(html.contains("1,000,000.00"))
        // The grand total: the net paid, the shares added, and the balance after the last billing.
        assertTrue(html.contains("<tr class='tot'><td colspan='3'>GRAND TOTAL</td><td class='n'>Php 900,000.00</td><td class='n'>0.18%</td><td class='n'>Php 494,723,331.00 (99.82%)</td></tr>"))
        // Every section after II. Project Status is numbered, through VIII. Recommendations.
        listOf("III. STATUS OF PAYMENT", "IV. CONTRACT SCHEDULE STATUS", "V. SUMMARY OF UNWORKABLE DAYS", "VI. STATUS OF SUBMISSION",
            "VII. ISSUES / CONCERNS", "VIII. RECOMMENDATIONS").forEach { assertTrue(it, html.contains(it)) }
    }

    @Test
    fun weeklyDocuments_listThatWeeksDeveloperRequestsAndLettersReceived() {
        val report = WeeklyReport(
            projectId = 1, reportingWeek = "Oct 26, 2026 - Nov 1, 2026", daysElapsed = 0, remainingDays = 0,
            targetAccomplishmentPct = 0.0, actualAccomplishmentPct = 0.0, manpowerJson = "[]", equipmentJson = "[]",
            activitiesJson = "[]", issuesJson = "[]", accomplishmentItemsJson = "[]", documentsIssuedReceivedJson = "[]",
            attachedPhotoUrlsJson = "[]", submittedByStaff = ""
        )
        // Letters the Documents tab kept as documents before v2.6, merged with a letter kept as a letter.
        val oldLetters = listOf(
            doc("Letter to Contractor No. 1", "Pending", "Reason: Slow progress | Date Received: 2026-10-30"),
            doc("Letter to Contractor No. 2", "Pending", "Reason: Before the week | Date Received: 2026-10-20"),
            doc("Letter to Contractor No. 3", "Pending", "Reason: Not yet received")
        )
        val letter = com.example.data.model.ContractorLetter(projectId = 1, dateSent = "2026-10-26", subject = "Notice of delay, Block 12", dateReceived = "2026-10-28")
        val letters = ContractorLetters.merged(listOf(letter), docs + oldLetters)
        assertEquals(4, letters.size)
        val requests = listOf(
            DeveloperRequest(projectId = 1, requestType = "Time Extension", details = "Letter 12", dateRequested = "2026-10-20", dateReceived = "2026-10-27"),
            DeveloperRequest(projectId = 1, requestType = "Variation Order", dateReceived = "2026-11-02")
        )
        val rows = BlueBookForms.weekDocuments(report, letters, requests)
        assertEquals(
            listOf(
                listOf("Developer's request: Time Extension – Letter 12", "October 27, 2026", "Received; not yet packaged", "Requested October 20, 2026"),
                listOf("Notice of delay, Block 12", "October 28, 2026", "Letter issued", "Received October 28, 2026"),
                listOf("Letter to Contractor No. 1: Slow progress", "October 30, 2026", "Letter issued", "Received October 30, 2026")
            ),
            rows
        )
        val html = BlueBookForms.weeklyReport(
            project, report, emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), ContractLogs.from(project, docs),
            Signatories("Glenn C. Aprovechado", "Principal Engineer C", "", "", "", "", preparedOffice = "Bulacan District Office", notedOffice = "Region 3 Office"),
            documentsIssued = rows
        )
        assertTrue(html.contains("<tr><td>3. Letter to Contractor No. 1: Slow progress</td><td>October 30, 2026</td><td>Letter issued</td><td>Received October 30, 2026</td></tr>"))
        // Spare rows stay for writing by hand.
        assertTrue(html.contains("<tr><td>5. </td><td></td><td></td><td></td></tr>"))
        assertTrue(html.contains("Principal Engineer C<br>Bulacan District Office</td>"))
        assertTrue(html.contains("<br>Region 3 Office</td>"))
        // Section VI: each action under who took it; one saved before "action by" goes under the Implementing Office.
        val withIssues = BlueBookForms.weeklyReport(
            project, report, emptyList(), emptyList(), emptyList(),
            listOf(
                com.example.data.model.WeeklyIssue("Flooded footing", "Pumped out", "Done", actionBy = "Contractor/Developer"),
                com.example.data.model.WeeklyIssue("Late permit", "Followed up")
            ),
            emptyList(), emptyList(), emptyList(), ContractLogs.from(project, docs), Signatories("A", "B", "", "", "", "")
        )
        assertTrue(withIssues.contains("<th colspan='2'>ACTION TAKEN</th>"))
        assertTrue(withIssues.contains("<tr><td>1. Flooded footing</td><td></td><td>Pumped out</td><td>Done</td></tr>"))
        assertTrue(withIssues.contains("<tr><td>2. Late permit</td><td>Followed up</td><td></td><td></td></tr>"))
    }

    @Test
    fun weekly_drawsOneWeatherClockPerDay() {
        val report = WeeklyReport(
            projectId = 1, reportingWeek = "Week 30: July 20 - July 26, 2026", daysElapsed = 10, remainingDays = 20,
            targetAccomplishmentPct = 50.0, actualAccomplishmentPct = 48.0, manpowerJson = "[]", equipmentJson = "[]",
            activitiesJson = "[]", issuesJson = "[]", accomplishmentItemsJson = "[]", documentsIssuedReceivedJson = "[]",
            attachedPhotoUrlsJson = "[]", submittedByStaff = "Engr. Staff"
        )
        val activities = listOf(
            com.example.data.model.DailyActivity("Monday", "Formworks\nRebar tying", ""),
            com.example.data.model.DailyActivity("Saturday", "Rebar", "")
        )
        val html = BlueBookForms.weeklyReport(
            project, report, emptyList(), emptyList(), activities, emptyList(), emptyList(),
            listOf(day("2026-07-20", hours(5))), listOf("data:image/jpeg;base64,BBBB" to "Footing, Block 3"), ContractLogs.from(project, docs),
            Signatories("Glenn C. Aprovechado", "Principal Engineer C", "Ana Cruz", "District Manager", "", "Regional Manager"),
            banner = "data:image/png;base64,AAAA"
        )
        // The website's page: 6mm margins, the contract cost on one line, the day counts with their unit.
        assertTrue(html.contains("size: A4; margin: 6mm"))
        assertTrue(html.contains("<td class='nw'>Php 495,623,331.00</td><td class='lab'>DAYS ELAPSED:</td><td>10 calendar days</td>"))
        // An activity keeps the lines it was typed with.
        assertTrue(html.contains("<td>Formworks<br>Rebar tying</td>"))
        // Approved extension and variation order: the revised figures; neither approved: N/A.
        assertFalse(html.contains("REVISED COMPLETION DATE</td><td>N/A</td>"))
        assertFalse(html.contains("CONTRACT COST (REVISED)</td><td class='nw'>N/A</td>"))
        val plain = BlueBookForms.weeklyReport(
            project, report, emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), emptyList(),
            ContractLogs.from(project, docs.filter { it.status != "Approved" }), Signatories("A", "B", "", "", "", "")
        )
        assertTrue(plain.contains("REVISED COMPLETION DATE</td><td>N/A</td>"))
        assertTrue(plain.contains("CONTRACT COST (REVISED)</td><td class='nw'>N/A</td>"))
        // Section VII has no empty rows: with no items, the grand total follows the column heads.
        assertTrue(plain.contains("<th>VARIANCE</th></tr><tr class='tot'><td>GRAND TOTAL</td>"))
        assertEquals(7, Regex("<svg").findAll(html).count())
        // 24 hour slices per clock; days with no log are drawn empty.
        assertEquals(7 * 24, Regex("<path").findAll(html).count())
        assertTrue(html.contains("July 20, 2026"))
        assertTrue(html.contains("GLENN C. APROVECHADO"))
        assertTrue(html.contains("Principal Engineer C"))
        assertTrue(html.contains("<img class='banner' src='data:image/png;base64,AAAA'>"))
        assertFalse(html.contains("FORM NO."))
        assertTrue(html.contains("<img src='data:image/jpeg;base64,BBBB'><div>Footing, Block 3</div>"))
        // The week prints Saturday to Friday.
        assertTrue(html.contains("<tr><th>SATURDAY</th><th>SUNDAY</th><th>MONDAY</th>"))
        assertTrue(html.contains("<th>FRIDAY</th></tr>"))
        val order = listOf("<td class='day'>SATURDAY", "<td class='day'>MONDAY", "<td class='day'>TUESDAY", "<td class='day'>FRIDAY").map(html::indexOf)
        assertTrue(order.toString(), order.all { it >= 0 } && order == order.sorted())
    }
    @Test
    fun inspection_fillsItselfFromTheMonthsRecords_asTheWebsitePrintsIt() {
        val p = Project(
            name = "Phase 1", location = "Bulacan", implementingOffice = "Bulacan District Office", contractor = "ARR", scopeOfWork = "",
            contractCostOriginal = 1000.0, contractCostRevised = 1000.0, contractDurationDays = 100,
            dateStarted = "2026-07-01", completionDateOriginal = "2026-10-08", completionDateRevised = ""
        )
        fun week(label: String, target: Double, actual: Double) = WeeklyReport(
            projectId = 1, reportingWeek = label, daysElapsed = 0, remainingDays = 0, targetAccomplishmentPct = target, actualAccomplishmentPct = actual,
            manpowerJson = "[]", equipmentJson = "[]", activitiesJson = "[]", issuesJson = "[]", accomplishmentItemsJson = "[]",
            documentsIssuedReceivedJson = "[]", attachedPhotoUrlsJson = "[]", submittedByStaff = ""
        )
        val all = listOf(week("Aug 22, 2026 - Aug 28, 2026", 10.0, 9.0), week("Aug 29, 2026 - Sep 4, 2026", 12.0, 11.0), week("Sep 26, 2026 - Oct 2, 2026", 20.0, 21.0))
        val (weeks, previous) = BlueBookForms.inspectionWeeks(all, YearMonth.of(2026, 9))
        assertEquals(listOf(12.0, 20.0), weeks.map { it.targetAccomplishmentPct })
        assertEquals(10.0, previous!!.targetAccomplishmentPct, 0.0)
        fun cloudy(rainy: Int) = List(24) { h -> if (h in 8 until 8 + rainy) "RAINY" else "CLOUDY" }.joinToString(",")
        val html = BlueBookForms.monthlyInspection(
            p, YearMonth.of(2026, 9),
            listOf(
                BlueBookForms.InspectionWeek(weeks[0], listOf(ManpowerItem("Mason", 4)), emptyList(), listOf(DailyActivity("Monday", "Formworks", "Blk 1"))),
                BlueBookForms.InspectionWeek(weeks[1], listOf(ManpowerItem("mason", 2), ManpowerItem("Labor", 5)), listOf(EquipmentItem("Backhoe", 1, "Idle")),
                    listOf(DailyActivity("Monday", "formworks", "Blk 2")))
            ),
            previous,
            listOf(day("2026-09-01", cloudy(0)), day("2026-09-02", cloudy(5)), day("2026-08-31", cloudy(9))),
            listOf(com.example.data.model.ProjectIssue(projectId = 1, date = "2026-09-04", description = "Flooding", actionTaken = "Pumped", remarks = "Done", loggedBy = "")),
            listOf(com.example.data.model.ContractorLetter(projectId = 1, dateSent = "2026-09-10", subject = "Site Instruction No. 3", dateReceived = "2026-09-11")),
            ContractLogs.from(p, emptyList()),
            MonthlyInspection(listOf(PlannedActivity("Pour Blk 3", "Oct 15")), "0", ""),
            // Two a week for five weeks: all ten print.
            listOf(BlueBookForms.InspectionPhoto("a.jpg", "Road", "Sep 3, 2026")) + List(9) { BlueBookForms.InspectionPhoto("$it.jpg", "P${it + 2}", "") },
            Signatories("Juan", "Site Engineer", "Ana", "District Manager", "Ben", "Regional Manager")
        )
        listOf(
            "<td class='lab'>MIR NO.</td><td>3</td>", "September 1, 2026 to September 30, 2026", "92 calendar days", "92.00%", "8 calendar days",
            // Sep 2 rained, but nothing was declared: all 30 contract days are workable (the declared days: UnworkableDaysTest).
            "<td class='c'>0</td><td class='c'>1</td><td class='c'>0</td><td class='c'>1</td><td class='c'>0</td><td class='c'>30</td><td class='c'>0</td>",
            "<th>WEATHER</th><td>C</td><td>R</td><td></td>", "<th>NO WORK</th><td></td><td></td><td></td>",
            "<td class='lab'>PLANNED</td><td class='n'>10.00%</td><td class='n'>10.00%</td><td class='n'>20.00%</td>",
            "<td class='lab'>ACTUAL</td><td class='n'>9.00%</td><td class='n'>12.00%</td><td class='n'>21.00%</td>",
            "<td class='n'>-1.00%</td><td class='n'>+2.00%</td><td class='n'>+1.00%</td>", "&#9746; Ahead of Schedule",
            "<td>Mason</td><td class='n'>3</td><td class='n'>26</td><td>Backhoe</td><td class='n'>1</td><td class='c'></td><td class='c'>&#10003;</td>",
            "<td>Labor</td><td class='n'>2.5</td><td class='n'>25</td>", "<td>TOTAL</td><td class='n'>5.5</td><td class='n'>51</td>",
            "1. Formworks</td><td>Blk 1; Blk 2</td>", "1. Pour Blk 3</td><td>Oct 15</td>", "1. Flooding</td><td>Pumped; Done</td>",
            "this month: <b>0</b>", "Lost-time incidents: ________", "<td>September 10, 2026</td><td>Site Instruction No. 3</td><td>Received September 11, 2026</td>",
            "Photo 1: Road</div><div>Date taken: Sep 3, 2026", "Photo 10: P10", "Prepared by:", "Noted by:", "JUAN", "BEN"
        ).forEach { assertTrue(it, html.contains(it)) }
        assertFalse(html.contains("Checked by"))
    }
}

