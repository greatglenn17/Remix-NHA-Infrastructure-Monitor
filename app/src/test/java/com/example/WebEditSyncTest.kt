package com.example

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.example.data.local.AppDatabase
import com.example.data.local.RecordSyncSchema
import com.example.data.model.Project
import com.example.data.model.ProjectIssue
import com.example.data.remote.RecordSync
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The website edits an issue the way web/logic.js editedRecord and auditRecord build it: the phone's own cloud
 * document with `data` changed, the revision up by one and a new edit time, plus a new audit_logs record. A phone
 * must take both and must not send them back.
 */
@RunWith(RobolectricTestRunner::class)
class WebEditSyncTest {
    private lateinit var db: AppDatabase
    private lateinit var recordSync: RecordSync
    private val sql get() = db.openHelper.writableDatabase

    @Before
    fun setUp() {
        db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), AppDatabase::class.java)
            .allowMainThreadQueries().build()
        RecordSyncSchema.install(sql)
        recordSync = RecordSync(db)
    }

    @After
    fun tearDown() = db.close()

    private fun string(query: String, vararg args: Any?) = sql.query(query, args).use { it.moveToFirst(); it.getString(0) }
    private fun long(query: String, vararg args: Any?) = sql.query(query, args).use { it.moveToFirst(); it.getLong(0) }

    @Test
    fun websiteIssueEdit_andItsAuditEntry_reachThePhone() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 0.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        val issue = ProjectIssue(
            projectId = projectId, date = "2026-10-28", description = "Late rebars", actionTaken = "Wrote the supplier",
            remarks = "Follow up on Monday", loggedBy = "Engr. Sample", isCritical = true, actionBy = "Contractor/Developer"
        )
        db.projectDao().insertProjectIssue(issue)
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")

        // What the cloud holds after this phone's upload, then the website's edit on top of it.
        val cloud = recordSync.buildDocument("project_issues", issue.uuid, "phone")!!
        val data = JSONObject(cloud["data"] as String)
            .put("status", "Approved").put("actionTaken", "Supplier delivered the rebars").put("isCritical", 0)
        val revision = (cloud["revision"] as Long) + 1
        val edited = cloud + mapOf("revision" to revision, "updatedAt" to 1_794_292_093_231L, "updatedByUid" to "web", "data" to data.toString())
        val audit = mapOf(
            "uuid" to "0f8fad5b-d9cb-469f-a165-70867728950e", "type" to "audit_logs", "projectUuid" to project.projectUuid,
            "assignedUids" to listOf("web"), "revision" to 1L, "updatedAt" to 1_794_292_093_231L, "updatedByUid" to "web", "isDeleted" to false,
            "data" to JSONObject().put("timestamp", 1_794_292_093_231L).put("user", "Engr. Web").put("device", "Website")
                .put("actionType", "Issue Creation").put("oldValue", "Previous issue state")
                .put("newValue", "Status: Approved, Remarks: Follow up on Monday").put("details", "Updated issue from 2026-10-28").toString()
        )

        recordSync.applyRemote(listOf(edited, audit))

        assertEquals("Approved", string("SELECT status FROM project_issues WHERE uuid = ?", issue.uuid))
        assertEquals("Supplier delivered the rebars", string("SELECT actionTaken FROM project_issues WHERE uuid = ?", issue.uuid))
        assertEquals(0L, long("SELECT isCritical FROM project_issues WHERE uuid = ?", issue.uuid))
        assertEquals("fields the website left alone stay", "Follow up on Monday", string("SELECT remarks FROM project_issues WHERE uuid = ?", issue.uuid))
        assertEquals(revision, long("SELECT revision FROM project_issues WHERE uuid = ?", issue.uuid))
        assertEquals("Website", string("SELECT device FROM audit_logs WHERE uuid = ?", audit["uuid"]))
        assertEquals(projectId, long("SELECT projectId FROM audit_logs WHERE uuid = ?", audit["uuid"]))
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/logic.js weatherChanges: the weekly report's record with one day's hours changed in `_weather`. */
    @Test
    fun websiteWeatherEdit_replacesThatWeeksWeather() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 0.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        val report = com.example.data.model.WeeklyReport(
            projectId = projectId, reportingWeek = "October 31, 2026 - November 06, 2026", daysElapsed = 90, remainingDays = 60,
            targetAccomplishmentPct = 40.0, actualAccomplishmentPct = 38.5, manpowerJson = "[]", equipmentJson = "[]",
            activitiesJson = "[{\"day\":\"Monday\",\"description\":\"Rebar works\"}]", issuesJson = "[]", accomplishmentItemsJson = "[]",
            documentsIssuedReceivedJson = "[]", attachedPhotoUrlsJson = "[]", submittedByStaff = "Engr. Sample"
        )
        val days = listOf("Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday")
        val fair = List(24) { "FAIR" }.joinToString(",")
        com.example.data.local.WeeklyReportWeatherWriter(db, db.reportDao()).create(report, days.mapIndexed { i, day ->
            com.example.data.model.DailyHourlyWeather(projectId = projectId, date = "2026-${if (i == 0) "10-31" else "11-0$i"}", dayOfWeek = day, hourlyConditionsCsv = fair)
        })
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")

        val cloud = recordSync.buildDocument("weekly_reports", report.uuid, "phone")!!
        val data = JSONObject(cloud["data"] as String)
        val stormyAfternoon = List(24) { if (it in 14..17) "STORMY" else "FAIR" }.joinToString(",")
        data.getJSONArray("_weather").getJSONObject(3).put("hourlyConditionsCsv", stormyAfternoon) // Tuesday, 2026-11-03
        val revision = (cloud["revision"] as Long) + 1
        recordSync.applyRemote(listOf(cloud + mapOf("revision" to revision, "updatedAt" to 1_794_292_093_231L, "updatedByUid" to "web", "data" to data.toString())))

        assertEquals(7L, long("SELECT COUNT(*) FROM daily_hourly_weather WHERE projectId = ?", projectId))
        assertEquals(stormyAfternoon, string("SELECT hourlyConditionsCsv FROM daily_hourly_weather WHERE date = '2026-11-03'"))
        assertEquals("Tuesday", string("SELECT dayOfWeek FROM daily_hourly_weather WHERE date = '2026-11-03'"))
        assertEquals(fair, string("SELECT hourlyConditionsCsv FROM daily_hourly_weather WHERE date = '2026-11-02'"))
        assertEquals("the rest of the report stays", report.activitiesJson, string("SELECT activitiesJson FROM weekly_reports WHERE uuid = ?", report.uuid))
        assertEquals(revision, long("SELECT revision FROM weekly_reports WHERE uuid = ?", report.uuid))
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/logic.js newIssueRecord: a brand-new issue the phone has never seen. */
    @Test
    fun websiteNewIssue_isAddedToTheProject() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 0.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")
        val uuid = "6f1c2a9e-3b7d-4c55-9a0e-1d2f3a4b5c6d"
        val issue = mapOf(
            "uuid" to uuid, "type" to "project_issues", "projectUuid" to project.projectUuid, "assignedUids" to listOf("web"),
            "revision" to 1L, "updatedAt" to 1_794_292_093_231L, "updatedByUid" to "web", "isDeleted" to false,
            "data" to JSONObject().put("date", "2026-11-10").put("description", "Flooded access road").put("actionTaken", "Asked for a pump")
                .put("remarks", "").put("loggedBy", "Engr. Web").put("timestamp", 1_794_292_093_231L).put("status", "Pending")
                .put("isCritical", 1).put("targetDate", "").put("actionBy", "Contractor/Developer").toString()
        )

        recordSync.applyRemote(listOf(issue))

        assertEquals(projectId, long("SELECT projectId FROM project_issues WHERE uuid = ?", uuid))
        assertEquals("Flooded access road", string("SELECT description FROM project_issues WHERE uuid = ?", uuid))
        assertEquals("Engr. Web", string("SELECT loggedBy FROM project_issues WHERE uuid = ?", uuid))
        assertEquals(1L, long("SELECT isCritical FROM project_issues WHERE uuid = ?", uuid))
        assertEquals("Contractor/Developer", string("SELECT actionBy FROM project_issues WHERE uuid = ?", uuid))
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/logic.js newPaymentRecord: a new housing billing, with JSON's whole numbers (2400000, not 2400000.0). */
    @Test
    fun websiteNewBilling_isAddedToTheProject() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 51_500_000.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")
        val uuid = "9b2e7c41-5d3a-4f6e-8a1b-2c3d4e5f6a7b"
        val billing = mapOf(
            "uuid" to uuid, "type" to "project_payments", "projectUuid" to project.projectUuid, "assignedUids" to listOf("web"),
            "revision" to 1L, "updatedAt" to 1_794_292_093_231L, "updatedByUid" to "web", "isDeleted" to false,
            "data" to """{"name":"3rd partial billing","dvNo":"DV-2026-11-0007","date":"2026-11-11","periodCovered":"November 1 - 30, 2026",""" +
                """"grossAmount":2400000,"percentage":4.660194174757281,"balanceAmount":35100000,"balancePercentage":68.15533980582524,""" +
                """"fileUrl":"","billingType":"M1 - Housing unit","units":3,"unitPrice":800000,"retentionPct":10}"""
        )

        recordSync.applyRemote(listOf(billing))

        val saved = db.projectDao().getProjectPaymentsForProject(projectId).first().single()
        assertEquals("3rd partial billing", saved.name)
        assertEquals(2_400_000.0, saved.grossAmount, 0.0)
        assertEquals(35_100_000.0, saved.balanceAmount, 0.0)
        assertEquals(3, saved.units)
        assertEquals(800_000.0, saved.unitPrice, 0.0)
        assertEquals(10.0, saved.retentionPct, 0.0)
        assertEquals(2_160_000.0, saved.grossAmount * (1 - saved.retentionPct / 100), 1e-6)
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/logic.js newLetterRecord: a new letter to the contractor, no attachments yet. */
    @Test
    fun websiteNewLetter_isAddedToTheProject() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 51_500_000.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")
        val letter = mapOf(
            "uuid" to "3f1c9a52-7b4e-4d2a-9c6f-1a2b3c4d5e6f", "type" to "contractor_letters", "projectUuid" to project.projectUuid,
            "assignedUids" to listOf("web"), "revision" to 1L, "updatedAt" to 1_794_292_093_231L, "updatedByUid" to "web", "isDeleted" to false,
            "data" to """{"dateSent":"2026-11-12","subject":"Catch-up plan for Block 5","actionTaken":"","dateReplied":"","replyFileUrl":"",""" +
                """"dateReceived":"2026-11-13","receivedFileUrl":""}"""
        )

        recordSync.applyRemote(listOf(letter))

        val saved = db.projectDao().getContractorLettersForProject(projectId).first().single()
        assertEquals("Catch-up plan for Block 5", saved.subject)
        assertEquals("2026-11-12", saved.dateSent)
        assertEquals("2026-11-13", saved.dateReceived)
        assertEquals("", saved.dateReplied)
        assertEquals("3f1c9a52-7b4e-4d2a-9c6f-1a2b3c4d5e6f", saved.uuid)
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/logic.js newRequestRecord and newDocumentRecord: a new developer request and the order it files in Documents. */
    @Test
    fun websiteNewRequest_isAddedWithItsPendingOrder() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 51_500_000.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")
        fun record(uuid: String, type: String, data: String) = mapOf(
            "uuid" to uuid, "type" to type, "projectUuid" to project.projectUuid, "assignedUids" to listOf("web"), "revision" to 1L,
            "updatedAt" to 1_794_292_093_231L, "updatedByUid" to "web", "isDeleted" to false, "data" to data
        )

        recordSync.applyRemote(listOf(
            record(
                "7a2d4c10-5e3b-4f6a-8b1c-2d3e4f5a6b7c", "developer_requests",
                """{"requestType":"Variation Order","details":"Letter 12","dateRequested":"","dateReceived":"2026-11-12","datePackaged":"","requestFileUrl":""}"""
            ),
            record(
                "9c8b7a65-4d3c-4b2a-9f1e-0d9c8b7a6f5e", "pending_documents",
                """{"documentName":"Variation Order No. 2 (Deductive) - PHP 1,500,000.50","status":"Pending",""" +
                    """"remarks":"Reason: Less fill | Date Approved: 2026-11-05","isCoreChecklist":0,"fileUrl":""}"""
            )
        ))

        val request = db.projectDao().getDeveloperRequestsForProject(projectId).first().single()
        assertEquals("Variation Order", request.requestType)
        assertEquals("Letter 12", request.details)
        assertEquals("2026-11-12", request.dateReceived)
        assertEquals("", request.datePackaged)
        val order = db.projectDao().getPendingDocumentsForProject(projectId).first().single { it.uuid == "9c8b7a65-4d3c-4b2a-9f1e-0d9c8b7a6f5e" }
        assertEquals("Variation Order No. 2 (Deductive) - PHP 1,500,000.50", order.documentName)
        assertEquals("Pending", order.status)
        assertEquals("Reason: Less fill | Date Approved: 2026-11-05", order.remarks)
        assertEquals("off the core checklist", false, order.isCoreChecklist)
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/logic.js newAbstractRecord: an abstract uploaded on the website (Actual Accomplishment tab), with JSON's whole numbers. */
    @Test
    fun websiteNewAbstract_isAddedToTheProject() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 10_000_000.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2025-01-06", completionDateOriginal = "2025-12-31", completionDateRevised = "2025-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")
        val rows = """[{"kind":"part","no":"2","name":"LAND DEVELOPMENT","qty":null,"unit":"","unitCost":null,"amount":null,""" +
            """"prev":[null,null,null],"period":[null,null,null],"toDate":[null,null,null],"balance":[null,null]},""" +
            """{"kind":"item","no":"2.1.1","name":"Mobilization/Demobilization","qty":1,"unit":"l.s.","unitCost":400000,"amount":400000,""" +
            """"prev":[0,0,0],"period":[0.25,100000,25],"toDate":[0.25,100000,25],"balance":[0.75,300000]},""" +
            """{"kind":"subtotal","no":"","name":"Subtotal (Land Development)","qty":null,"unit":"","unitCost":null,"amount":2000000,""" +
            """"prev":[null,null,null],"period":[null,null,null],"toDate":[null,504000,25.21],"balance":[null,null]}]"""
        val abstract = mapOf(
            "uuid" to "5d2f8b1a-6c3e-4a7d-9b0f-1e2d3c4b5a69", "type" to "project_abstracts", "projectUuid" to project.projectUuid,
            "assignedUids" to listOf("web"), "revision" to 1L, "updatedAt" to 1_794_292_093_231L, "updatedByUid" to "web", "isDeleted" to false,
            "data" to JSONObject().put("asOf", "2025-03-14").put("overallPct", 5).put("rowsJson", rows)
                .put("fileName", "abstract.xlsx").put("uploadedBy", "Engr. Web").toString()
        )

        recordSync.applyRemote(listOf(abstract))

        val saved = db.projectDao().getProjectAbstractsForProject(projectId).first().single()
        assertEquals("2025-03-14", saved.asOf)
        assertEquals(5.0, saved.overallPct, 0.0)
        assertEquals("abstract.xlsx", saved.fileName)
        assertEquals("Engr. Web", saved.uploadedBy)
        assertEquals(0.0, saved.equivUnits, 0.0) // a record from before the column, or one the website made without it
        assertEquals("5d2f8b1a-6c3e-4a7d-9b0f-1e2d3c4b5a69", saved.uuid)
        assertEquals(listOf(0.0, 25.21, 0.0), com.example.util.ProjectAbstracts.lineActuals(saved))
        assertEquals(listOf(0.25, 100000.0, 25.0), com.example.util.ProjectAbstracts.rows(saved.rowsJson)[1].period)
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/app.js bindUnworkable: a month's declared unworkable days saved on the website, then edited there. */
    @Test
    fun websiteUnworkableDeclaration_thenItsEdit_reachThePhone() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 1.0, contractCostRevised = 0.0, contractDurationDays = 100,
            dateStarted = "2026-11-01", completionDateOriginal = "2027-02-08", completionDateRevised = "2027-02-08",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")
        // As web/logic.js newDeclarationRecord writes it.
        fun declaration(revision: Long, days: String, notice: String) = mapOf(
            "uuid" to "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", "type" to "unworkable_declarations", "projectUuid" to project.projectUuid,
            "assignedUids" to listOf("web"), "revision" to revision, "updatedAt" to 1_794_292_093_231L + revision, "updatedByUid" to "web", "isDeleted" to false,
            "data" to JSONObject().put("month", "2026-11").put("declaredDaysJson", days).put("notice", notice).toString()
        )

        recordSync.applyRemote(listOf(declaration(1, """[{"date":"2026-11-03","reason":"RAIN"}]""", "")))
        recordSync.applyRemote(listOf(declaration(2, """[{"date":"2026-11-03","reason":"RAIN"},{"date":"2026-11-09","reason":"HEAT"}]""", "Text to the PE, Nov 9")))

        val saved = db.projectDao().getUnworkableDeclarationsForProject(projectId).first().single()
        assertEquals("2026-11", saved.month)
        assertEquals("Text to the PE, Nov 9", saved.notice)
        assertEquals(2L, saved.revision)
        assertEquals(
            listOf(com.example.util.UnworkableDays.Day(java.time.LocalDate.of(2026, 11, 3), com.example.util.UnworkableDays.Reason.RAIN),
                com.example.util.UnworkableDays.Day(java.time.LocalDate.of(2026, 11, 9), com.example.util.UnworkableDays.Reason.HEAT)),
            com.example.util.UnworkableDays.days(saved.declaredDaysJson)
        )
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/app.js editOrder: an order approved on the website (revision up by one), then deleted there. */
    @Test
    fun websiteOrderApproval_thenDelete_reachThePhone() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 51_500_000.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        val uuid = "5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b"
        fun order(revision: Long, status: String, remarks: String, deleted: Boolean = false) = mapOf(
            "uuid" to uuid, "type" to "pending_documents", "projectUuid" to project.projectUuid, "assignedUids" to listOf("web"),
            "revision" to revision, "updatedAt" to 1_794_292_093_231L + revision, "updatedByUid" to "web", "isDeleted" to deleted,
            "data" to """{"documentName":"Work Suspension Order No. 3","status":"$status","remarks":"$remarks","isCoreChecklist":0,"fileUrl":""}"""
        )
        recordSync.applyRemote(listOf(order(1, "Pending", "Duration: 10 Days | Effectivity: 2026-11-01 | End: 2026-11-10")))
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")

        recordSync.applyRemote(listOf(order(2, "Approved", "Duration: 12 Days | Effectivity: 2026-11-01 | End: 2026-11-12 | Typhoon")))

        val approved = db.projectDao().getPendingDocumentsForProject(projectId).first().single { it.uuid == uuid }
        assertEquals("Approved", approved.status)
        assertEquals("Duration: 12 Days | Effectivity: 2026-11-01 | End: 2026-11-12 | Typhoon", approved.remarks)
        assertEquals("Work Suspension Order No. 3", approved.documentName)

        recordSync.applyRemote(listOf(order(3, "Approved", "Duration: 12 Days | Effectivity: 2026-11-01 | End: 2026-11-12 | Typhoon", deleted = true)))

        assertEquals("the order is gone", 0, db.projectDao().getPendingDocumentsForProject(projectId).first().count { it.uuid == uuid })
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/logic.js newLotProgressRecord and lotSave: a lot's first progress record from the website, then its edit onto the phone's own row. */
    @Test
    fun websiteLotProgress_isAddedToItsLot_andMergesWithThePhonesRow() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 51_500_000.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val dao = db.projectDao()
        val projectId = dao.insertProject(project)
        val plan = com.example.data.model.SdpPlan(projectId = projectId, planName = "SDP", pdfFileUrl = "", uploadedDate = "2026-11-09", uploadedBy = "x")
        val planId = dao.insertSdpPlan(plan)
        fun lot(no: String) = com.example.data.model.SdpLot(projectId = projectId, sdpPlanId = planId, blockNumber = "3", lotNumber = no, polygonNormalizedJson = "[]")
        val first = lot("12")
        val second = lot("13")
        val firstId = dao.insertSdpLot(first)
        val secondId = dao.insertSdpLot(second)
        // The phone already started a row for the second lot.
        dao.insertOrUpdateLotProgress(com.example.data.model.SdpLotProgress(projectId = projectId, sdpPlanId = planId, sdpLotId = secondId, physicalProgress = 25))
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")
        fun progress(uuid: String, lotUuid: String, revision: Long, pct: Int, m1: String) = mapOf(
            "uuid" to uuid, "type" to "sdp_lot_progress", "projectUuid" to project.projectUuid, "assignedUids" to listOf("web"),
            "revision" to revision, "updatedAt" to 4_102_444_800_000L + revision, "updatedByUid" to "web", "isDeleted" to false,
            "data" to """{"physicalProgress":$pct,"drainageProgress":0,"constructionStatus":"Under Construction","currentActivity":"Walls",""" +
                """"startDate":"","targetCompletionDate":"","contractor":"C","remarks":"","billingStatus":"$m1","billingDate":"2026-11-12 14:05",""" +
                """"billedBy":"Engr. Web","billingReference":"DV-7","billingRemarks":"","m2BillingStatus":"NOT BILLED","m2BillingDate":"","m2BilledBy":"",""" +
                """"m2BillingReference":"","m2BillingRemarks":"","photosJson":"[\"nhafile:p/a.jpg\"]","createdBy":"Engr. Web","createdDate":"2026-11-12 14:05",""" +
                """"lastModifiedBy":"Engr. Web","lastModifiedDate":"2026-11-12 14:05","_ref_sdpPlanId":"${plan.uuid}","_ref_sdpLotId":"$lotUuid"}"""
        )

        recordSync.applyRemote(listOf(
            progress("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", first.uuid, 1, 50, "BILLED"),
            progress("2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e", second.uuid, 3, 75, "NOT BILLED")
        ))

        val rows = dao.getLotProgressForPlan(planId).first()
        assertEquals("one row for each lot", 2, rows.size)
        val added = rows.single { it.sdpLotId == firstId }
        assertEquals(50, added.physicalProgress)
        assertEquals("BILLED", added.billingStatus)
        assertEquals("DV-7", added.billingReference)
        assertEquals("[\"nhafile:p/a.jpg\"]", added.photosJson)
        val merged = rows.single { it.sdpLotId == secondId }
        assertEquals("the website's edit lands on the phone's own row", 75, merged.physicalProgress)
        assertEquals("2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e", merged.uuid)
    }

    /** Both started the lot's progress offline: the phone's unsent row keeps its edit and replaces the cloud copy. */
    @Test
    fun lotProgress_thePhonesUnsentRowKeepsItsEdit() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 1.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val dao = db.projectDao()
        val projectId = dao.insertProject(project)
        val plan = com.example.data.model.SdpPlan(projectId = projectId, planName = "SDP", pdfFileUrl = "", uploadedDate = "2026-11-09", uploadedBy = "x")
        val planId = dao.insertSdpPlan(plan)
        val lot = com.example.data.model.SdpLot(projectId = projectId, sdpPlanId = planId, blockNumber = "3", lotNumber = "12", polygonNormalizedJson = "[]")
        val lotId = dao.insertSdpLot(lot)
        dao.insertOrUpdateLotProgress(com.example.data.model.SdpLotProgress(projectId = projectId, sdpPlanId = planId, sdpLotId = lotId, physicalProgress = 25, billingStatus = "BILLED"))
        val cloudUuid = "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f"

        recordSync.applyRemote(listOf(mapOf(
            "uuid" to cloudUuid, "type" to "sdp_lot_progress", "projectUuid" to project.projectUuid, "assignedUids" to listOf("web"),
            "revision" to 3L, "updatedAt" to 4_102_444_800_003L, "updatedByUid" to "web", "isDeleted" to false,
            "data" to """{"physicalProgress":40,"billingStatus":"NOT BILLED","_ref_sdpPlanId":"${plan.uuid}","_ref_sdpLotId":"${lot.uuid}"}"""
        )))

        val row = dao.getLotProgressForPlan(planId).first().single()
        assertEquals("BILLED", row.billingStatus)
        assertEquals(25, row.physicalProgress)
        assertEquals(cloudUuid, row.uuid)
        assertEquals(4L, row.revision)
        assertEquals("its upload is queued", 1L, long("SELECT COUNT(*) FROM sync_outbox WHERE entityUuid = ? AND state = 'PENDING'", cloudUuid))
    }

    /** web/logic.js newWeeklyReport: a weekly report added on the website, which has no weather log yet. */
    @Test
    fun websiteNewWeeklyReport_isAddedToTheProject_withNoWeather() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 51_500_000.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-01-01", completionDateOriginal = "2026-12-31", completionDateRevised = "",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")
        val uuid = "3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f"

        recordSync.applyRemote(listOf(mapOf(
            "uuid" to uuid, "type" to "weekly_reports", "projectUuid" to project.projectUuid, "assignedUids" to listOf("web"),
            "revision" to 1L, "updatedAt" to 4_102_444_800_000L, "updatedByUid" to "web", "isDeleted" to false,
            // Whole numbers arrive without a decimal point, as JavaScript writes them.
            "data" to """{"reportingWeek":"Feb 14, 2026 - Feb 20, 2026","daysElapsed":51,"remainingDays":314,"targetAccomplishmentPct":31.000000000000004,""" +
                """"actualAccomplishmentPct":30,"manpowerJson":"[{\"designation\":\"Foreman\",\"count\":2,\"remarks\":\"\"}]","equipmentJson":"[]",""" +
                """"activitiesJson":"[{\"day\":\"Monday - Wednesday\",\"description\":\"Excavation\",\"remarks\":\"ok\"}]","issuesJson":"[]",""" +
                """"accomplishmentItemsJson":"[{\"itemDescription\":\"Land Development\",\"targetPct\":51,\"actualPct\":50,\"weightPct\":60}]",""" +
                """"documentsIssuedReceivedJson":"[]","attachedPhotoUrlsJson":"[]","photoDetailsJson":"{}","submittedByStaff":"Engr. Web",""" +
                """"createdAtTimestamp":4102444800000,"_weather":[]}"""
        )))

        val report = db.reportDao().getWeeklyReportsForProject(projectId).first().single()
        assertEquals(uuid, report.uuid)
        assertEquals("Feb 14, 2026 - Feb 20, 2026", report.reportingWeek)
        assertEquals(51, report.daysElapsed)
        assertEquals(314, report.remainingDays)
        assertEquals(30.0, report.actualAccomplishmentPct, 0.0)
        assertEquals(31.0, report.targetAccomplishmentPct, 1e-9)
        assertEquals("Engr. Web", report.submittedByStaff)
        assertEquals(2, com.example.ui.detail.tabs.parseManpowerList(report.manpowerJson).single().count)
        assertEquals("Monday - Wednesday", com.example.ui.detail.tabs.parseActivitiesList(report.activitiesJson).single().day)
        assertEquals(50.0, com.example.ui.detail.tabs.parseAccomplishmentItemsList(report.accomplishmentItemsJson).single { it.itemDescription == "Land Development" }.actualPct, 0.0)
        assertEquals("no weather until it is logged", 0, db.reportDao().getDailyWeatherForProject(projectId).first().size)
    }

    /** web/logic.js editedWeeklyReport: a report's week moved a day and its figures changed on the website, then the report deleted there. */
    @Test
    fun websiteWeeklyReportEdit_thenDelete_reachThePhone() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 0.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        val report = com.example.data.model.WeeklyReport(
            projectId = projectId, reportingWeek = "Oct 31, 2026 - Nov 6, 2026", daysElapsed = 98, remainingDays = 55,
            targetAccomplishmentPct = 40.0, actualAccomplishmentPct = 38.5, manpowerJson = "[]", equipmentJson = "[]",
            activitiesJson = "[{\"day\":\"Monday\",\"description\":\"Rebar works\"}]", issuesJson = "[]", accomplishmentItemsJson = "[]",
            documentsIssuedReceivedJson = "[]", attachedPhotoUrlsJson = "[\"nhafile:p/a.jpg\"]", submittedByStaff = "Engr. Sample"
        )
        val fair = List(24) { "FAIR" }.joinToString(",")
        com.example.data.local.WeeklyReportWeatherWriter(db, db.reportDao()).create(report, listOf("10-31", "11-01", "11-02", "11-03", "11-04", "11-05", "11-06").map {
            com.example.data.model.DailyHourlyWeather(projectId = projectId, date = "2026-$it", dayOfWeek = "x", hourlyConditionsCsv = fair)
        })
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")

        // The edit: every other field in the record's data stays as the phone uploaded it.
        val cloud = recordSync.buildDocument("weekly_reports", report.uuid, "phone")!!
        val data = JSONObject(cloud["data"] as String)
        data.put("reportingWeek", "Nov 1, 2026 - Nov 7, 2026").put("daysElapsed", 99).put("remainingDays", 54).put("actualAccomplishmentPct", 41)
            .put("activitiesJson", "[{\"day\":\"Monday - Wednesday\",\"description\":\"Rebar works\",\"remarks\":\"\"}]")
        data.getJSONArray("_weather").remove(0) // Oct 31 is outside the new week
        val revision = (cloud["revision"] as Long) + 1
        val edited = cloud + mapOf("revision" to revision, "updatedAt" to 4_102_444_800_000L, "updatedByUid" to "web", "data" to data.toString())
        recordSync.applyRemote(listOf(edited))

        val row = db.reportDao().getWeeklyReportsForProject(projectId).first().single()
        assertEquals("Nov 1, 2026 - Nov 7, 2026", row.reportingWeek)
        assertEquals(99, row.daysElapsed)
        assertEquals(41.0, row.actualAccomplishmentPct, 0.0)
        assertEquals("the photos stay", "[\"nhafile:p/a.jpg\"]", row.attachedPhotoUrlsJson)
        assertEquals("Engr. Sample", row.submittedByStaff)
        assertEquals(6L, long("SELECT COUNT(*) FROM daily_hourly_weather WHERE projectId = ?", projectId))
        assertEquals(0L, long("SELECT COUNT(*) FROM daily_hourly_weather WHERE date = '2026-10-31'"))

        recordSync.applyRemote(listOf(edited + mapOf("revision" to revision + 1, "updatedAt" to 4_102_444_800_001L, "isDeleted" to true)))

        assertEquals("the report is gone", 0, db.reportDao().getWeeklyReportsForProject(projectId).first().size)
        assertEquals("and its weather with it", 0L, long("SELECT COUNT(*) FROM daily_hourly_weather WHERE projectId = ?", projectId))
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }

    /** web/logic.js newMonthlyRecord: recommendations typed on the website make the month's report; a later save changes them. */
    @Test
    fun websiteMonthlyRecommendations_areAdded_thenEdited() = runBlocking {
        val project = Project(
            name = "P", location = "L", implementingOffice = "O", contractor = "C", scopeOfWork = "S",
            contractCostOriginal = 0.0, contractCostRevised = 0.0, contractDurationDays = 1,
            dateStarted = "2026-08-01", completionDateOriginal = "2026-12-31", completionDateRevised = "2026-12-31",
            assignedUids = "[\"web\"]"
        )
        val projectId = db.projectDao().insertProject(project)
        sql.execSQL("UPDATE sync_outbox SET state = 'SYNCED'")
        val uuid = "0b9d6c1e-7a4f-4e2b-8c3d-5f6a7b8c9d0e"
        fun report(revision: Long, recommendations: String) = mapOf(
            "uuid" to uuid, "type" to "monthly_reports", "projectUuid" to project.projectUuid, "assignedUids" to listOf("web"),
            "revision" to revision, "updatedAt" to 1_794_292_093_231L + revision, "updatedByUid" to "web", "isDeleted" to false,
            "data" to JSONObject().put("reportingMonth", "September 2026").put("scopeWeightPct", 100).put("scopeTargetPct", 38).put("scopeActualPct", 36.5)
                .put("paymentsJson", "[]").put("unworkableDaysCount", 0).put("workableDaysCount", 0).put("cpesIssuesJson", "[]")
                .put("recommendations", recommendations).put("preparedByName", "Engr. Web").put("preparedByStatus", "Reviewed")
                .put("checkedByName", "").put("checkedByStatus", "Pending Review").put("notedByName", "").put("notedByStatus", "Pending Review")
                .put("auditTrailJson", "").put("accomplishmentItemsJson", "[]").toString()
        )

        recordSync.applyRemote(listOf(report(1, "Fast-track the drainage works.")))

        val row = db.reportDao().getMonthlyReportsForProject(projectId).first().single()
        assertEquals("September 2026", row.reportingMonth)
        assertEquals("Fast-track the drainage works.", row.recommendations)
        assertEquals(38.0, row.scopeTargetPct, 0.0)
        assertEquals(36.5, row.scopeActualPct, 0.0)
        assertEquals("Engr. Web", row.preparedByName)

        recordSync.applyRemote(listOf(report(2, "Add a second shift.")))

        assertEquals("Add a second shift.", db.reportDao().getMonthlyReportsForProject(projectId).first().single().recommendations)
        assertEquals("nothing goes back up", 0L, long("SELECT COUNT(*) FROM sync_outbox WHERE state = 'PENDING'"))
    }
}
