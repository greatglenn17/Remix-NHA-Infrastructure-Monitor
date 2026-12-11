package com.example.ui.dialogs

import androidx.compose.foundation.shape.CircleShape
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.example.data.files.Attachments
import kotlinx.coroutines.launch
import com.example.data.model.DailyActivity
import com.example.data.model.EquipmentItem
import com.example.data.model.ManpowerItem
import com.example.data.model.WeeklyIssue
import com.example.ui.detail.tabs.parseActivitiesList
import com.example.ui.detail.tabs.parseEquipmentList
import com.example.ui.detail.tabs.parseIssuesList
import com.example.ui.detail.tabs.parseManpowerList
import com.example.ui.components.LongForm
import com.example.ui.theme.LocalNHAColors
import com.example.ui.dashboard.varianceColor
import com.example.ui.theme.WeatherCloudyYellow
import com.example.ui.theme.WeatherFairGreen
import com.example.ui.theme.WeatherRainShowersCyan
import com.example.ui.theme.WeatherRainyBlue
import com.example.ui.theme.WeatherStormyRed
import com.example.util.ActivityDays
import com.example.util.BarChart
import com.example.util.FormValidation
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.atan2
import com.example.ui.components.TextButton

private typealias WeeklySubmit = (
    reportingWeek: String,
    targetAccomplishmentPct: Double,
    actualAccomplishmentPct: Double,
    activitiesJson: String,
    attachedPhotoUrl: String,
    dailyWeatherMap: Map<String, String>,
    dailyWeatherDates: Map<String, String>,
    manpowerJson: String,
    equipmentJson: String,
    issuesJson: String,
    accomplishmentItemsJson: String,
    photoDetailsJson: String
) -> Unit

@Composable
fun AddWeeklyReportDialog(
    project: com.example.data.model.Project?,
    projectId: Long,
    existingReport: com.example.data.model.WeeklyReport? = null,
    onDismiss: () -> Unit,
    onSubmit: WeeklySubmit,
    today: java.time.LocalDate = java.time.LocalDate.now(),
    // The project's orders, so a bar chart target skips Full suspensions.
    documents: List<com.example.data.model.PendingDocument> = emptyList(),
    // The project's saved reports: a new one starts from the latest week's actual.
    reports: List<com.example.data.model.WeeklyReport> = emptyList(),
    // The project's uploaded abstracts: a week takes its Actual % from the latest one on or before its last day.
    abstracts: List<com.example.data.model.ProjectAbstract> = emptyList(),
    // The edited report's saved weather logs, so Save keeps its weather.
    weatherLogs: List<com.example.data.model.DailyHourlyWeather> = emptyList()
) {
    // Only new reports keep a draft; editing a saved report works as before.
    val context = androidx.compose.ui.platform.LocalContext.current
    var draft by remember { mutableStateOf(if (existingReport == null) WeeklyDrafts.load(context, projectId) else null) }
    // Saveable so a rotation while the camera is open comes back to the form, where the photo lands, not to this prompt.
    var decided by rememberSaveable { mutableStateOf(draft == null) }
    val offered = draft
    if (!decided && offered != null) {
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text("Continue your draft?") },
            text = {
                Text("You started a weekly report for ${offered.report.reportingWeek} (last changed ${WeeklyDrafts.savedAtText(offered.savedAt)}). It was not saved yet.")
            },
            confirmButton = { TextButton(onClick = { decided = true }, modifier = Modifier.testTag("continue_weekly_draft")) { Text("Continue") } },
            dismissButton = {
                TextButton(onClick = { WeeklyDrafts.clear(context, projectId); draft = null; decided = true }, modifier = Modifier.testTag("discard_weekly_draft")) {
                    Text("Start over")
                }
            }
        )
        return
    }
    WeeklyReportForm(project, projectId, existingReport, draft, onDismiss, onSubmit, today, documents, reports, abstracts, weatherLogs)
}

@Composable
private fun WeeklyReportForm(
    project: com.example.data.model.Project?,
    projectId: Long,
    existingReport: com.example.data.model.WeeklyReport?,
    draft: WeeklyDraft?,
    onDismiss: () -> Unit,
    onSubmit: WeeklySubmit,
    today: java.time.LocalDate,
    documents: List<com.example.data.model.PendingDocument>,
    reports: List<com.example.data.model.WeeklyReport>,
    abstracts: List<com.example.data.model.ProjectAbstract>,
    weatherLogs: List<com.example.data.model.DailyHourlyWeather>
) {
    // A draft fills the form the same way a saved report does when editing.
    val seed = existingReport ?: draft?.report
    var reportingWeek by remember { mutableStateOf(seed?.reportingWeek ?: WeekRange.containing(today)) }
    
    val daysOfWeekWithDates = remember(reportingWeek) {
        val cal = java.util.Calendar.getInstance().apply { set(today.year, today.monthValue - 1, today.dayOfMonth) }
        try {
            var startDateStr = reportingWeek.split(" - ").first()
            // Remove "Week XX: " if present
            startDateStr = startDateStr.replace(Regex("Week \\d+: "), "")
            
            val formats = listOf(
                java.text.SimpleDateFormat("MMM d, yyyy", java.util.Locale.getDefault()),
                java.text.SimpleDateFormat("MMMM dd, yyyy", java.util.Locale.getDefault()),
                java.text.SimpleDateFormat("MMMM d", java.util.Locale.getDefault())
            )
            
            var parsedDate: java.util.Date? = null
            for (f in formats) {
                try {
                    parsedDate = f.parse(startDateStr)
                    if (parsedDate != null) break
                } catch (e: Exception) {}
            }
            
            if (parsedDate != null) {
                cal.time = parsedDate
                if (cal.get(java.util.Calendar.YEAR) == 1970) {
                    cal.set(java.util.Calendar.YEAR, today.year)
                }
            } else {
                cal.firstDayOfWeek = java.util.Calendar.SATURDAY
                cal.set(java.util.Calendar.DAY_OF_WEEK, java.util.Calendar.SATURDAY)
            }
        } catch (e: Exception) {
            cal.firstDayOfWeek = java.util.Calendar.SATURDAY
            cal.set(java.util.Calendar.DAY_OF_WEEK, java.util.Calendar.SATURDAY)
        }
        val sdfDisplay = java.text.SimpleDateFormat("MMMM dd, yyyy", java.util.Locale.US)
        val sdfDb = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
        val sdfDayName = java.text.SimpleDateFormat("EEEE", java.util.Locale.US)
        
        (0..6).map {
            val name = sdfDayName.format(cal.time)
            val displayStr = sdfDisplay.format(cal.time)
            val dbStr = sdfDb.format(cal.time)
            cal.add(java.util.Calendar.DAY_OF_MONTH, 1)
            Triple(name, displayStr, dbStr)
        }
    }

            
    // The rows are the three accomplishment lines. Their items of work are the approved bar chart's, weighted by amount,
    // and the targets its plan; without a chart they are the Scope of Works items and the targets are typed.
    // shortcut: the chart in force on the week's last day when the form opens sets the weights; a week that crosses a revision keeps them.
    val chartVersion = remember {
        val asOf = daysOfWeekWithDates.lastOrNull()?.third?.let { runCatching { java.time.LocalDate.parse(it) }.getOrNull() }
        project?.let { p -> asOf?.let { BarChart.planOn(p, documents, it)?.version } }?.takeIf { it.total > 0 }
    }
    val workItems = remember { mutableListOf<com.example.data.model.ScopeItem>().apply {
        if (chartVersion != null) {
            chartVersion.items.forEach { add(com.example.data.model.ScopeItem(it.name, it.amount, it.amount / chartVersion.total * 100)) }
        } else if (project != null && project.scopeOfWork.isNotBlank()) {
            try {
                val arr = JSONArray(project.scopeOfWork)
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    add(com.example.data.model.ScopeItem(obj.getString("name"), obj.optDouble("amount", 0.0), obj.getDouble("weightPct")))
                }
            } catch (e: Exception) {
               add(com.example.data.model.ScopeItem(project.scopeOfWork, 0.0, 100.0))
            }
        }
    } }
    // A community facility has no land or housing lines: its rows are the works of the week's abstract (I. General
    // Requirements, II. ...), weighted by their amounts; before the first abstract, the bar chart's own items.
    // shortcut: the abstract of the week the form opens on sets the rows; moving the week keeps them.
    val facility = project != null && com.example.data.model.isCommunityFacility(project.projectType)
    val facilityWorks = remember {
        (if (facility) com.example.util.ProjectAbstracts.forWeek(abstracts, reportingWeek)?.let(com.example.util.ProjectAbstracts::works) else null)
            .orEmpty().takeIf { works -> works.sumOf { it.amount } > 0 }.orEmpty()
    }
    val scopeItems = remember {
        val all = facilityWorks.sumOf { it.amount }
        if (facilityWorks.isNotEmpty()) facilityWorks.map { com.example.data.model.ScopeItem(it.name, it.amount, it.amount / all * 100) }
        else if (facility) workItems.toList() else com.example.data.model.accomplishmentScope(workItems)
    }
    
    // Accomps = Map of Scope Name to Pair<Target, Actual>
    val accomplishmentMap = remember { 
        mutableStateMapOf<String, Pair<String, String>>().apply {
            if (seed != null) {
                // A report saved item by item opens as its three lines.
                com.example.ui.detail.tabs.parseAccomplishmentItemsList(seed.accomplishmentItemsJson, facility).forEach {
                    put(it.itemDescription, Pair(twoDecimals(it.targetPct), twoDecimals(it.actualPct)))
                }
            } else {
                // A week without a new abstract keeps the last actual.
                val carried = com.example.util.BillingAbstract.carriedActuals(reports, facility)
                scopeItems.forEach { put(it.name, Pair("0.00", twoDecimals(carried[it.name] ?: 0.0))) }
            }
        }
    }
    
    // With an approved bar chart the targets are its plan as of the week's last day, not typed.
    val chartAsOf = daysOfWeekWithDates.lastOrNull()?.third
    val chartTargets = remember(chartAsOf, project?.barChartJson, documents) {
        project?.takeIf { chartVersion != null }?.let { p -> chartAsOf?.let { runCatching { java.time.LocalDate.parse(it) }.getOrNull() }?.let { BarChart.itemTargetsOn(p, documents, it) } }
            ?.let { t ->
                // A facility's work takes the plan of the chart items that belong to it.
                if (facilityWorks.isNotEmpty()) com.example.util.ProjectAbstracts.workTargets(facilityWorks, chartVersion?.items.orEmpty(), t)
                else if (facility) t else com.example.data.model.lineAverages(workItems, { it.name }, { it.weightPct }, { t[it.name] ?: 0.0 })
            }
    }
    fun targetText(name: String) = chartTargets?.let { twoDecimals(it[name] ?: 0.0) } ?: accomplishmentMap[name]?.first ?: "0.00"
    // The latest abstract on or before the week's last day (Actual Accomplishment tab) gives the three actuals, not typed; a line it has no part for is 0.
    val weekAbstract = remember(reportingWeek, abstracts) { com.example.util.ProjectAbstracts.forWeek(abstracts, reportingWeek) }
    // A facility's actual is the abstract work of the row's name; a row it has no work for is not in the map and stays typed.
    val abstractActuals = remember(weekAbstract) {
        weekAbstract?.let {
            if (facility) com.example.util.ProjectAbstracts.workActuals(it)
            else com.example.data.model.ACCOMPLISHMENT_LINES.zip(com.example.util.ProjectAbstracts.lineActuals(it)).toMap()
        }
    }
    fun actualText(name: String) = abstractActuals?.get(name)?.let { twoDecimals(it) } ?: accomplishmentMap[name]?.second ?: "0.00"
    val overallTarget by remember(chartTargets) { androidx.compose.runtime.derivedStateOf { scopeItems.sumOf { (targetText(it.name).toDoubleOrNull() ?: 0.0) * (it.weightPct / 100.0) } } }
    val overallActual by remember(abstractActuals) { androidx.compose.runtime.derivedStateOf { scopeItems.sumOf { (actualText(it.name).toDoubleOrNull() ?: 0.0) * (it.weightPct / 100.0) } } }
    val overallVariance = overallActual - overallTarget
    
    // When editing, start from the report's saved rows instead of blank defaults.
    var activityItems by remember {
        mutableStateOf(
            seed?.let { parseActivitiesList(it.activitiesJson) }?.takeIf { it.isNotEmpty() }
                ?: listOf(DailyActivity("Monday", "", ""))
        )
    }
    val photoUrls = remember { mutableStateListOf<String>().apply {
        if (seed != null && seed.attachedPhotoUrlsJson.length > 4) {
            try {
                val arr = JSONArray(seed.attachedPhotoUrlsJson)
                for (i in 0 until arr.length()) { add(arr.getString(i)) }
            } catch(e: Exception) {}
        }
    } }

    val photoDetails = remember {
        mutableStateMapOf<String, com.example.data.files.PhotoDetail>().apply {
            putAll(com.example.data.files.PhotoDetails.parse(seed?.photoDetailsJson ?: "{}"))
        }
    }
    // Geo-tag: new photos get the time and GPS position printed on them and kept with the report.
    // Saveable: a photo taken across a rotation is stamped as the switch was set.
    var geoTag by rememberSaveable { mutableStateOf(false) }
    // Photos being copied in (a geo-tagged one waits up to ~15 s for a GPS fix); Save waits for them.
    var importing by remember { mutableStateOf(0) }
    var captionFor by remember { mutableStateOf<String?>(null) }
    var showPhotoSourceDialog by remember { mutableStateOf(false) }
    var showDateRangePicker by remember { mutableStateOf(false) }

    // Picked and captured photos are copied into the app (shrunk) and attached by reference.
    val context = androidx.compose.ui.platform.LocalContext.current
    val photoScope = rememberCoroutineScope()
    val projectUuid = com.example.ui.components.LocalProjectUuid.current
    fun attachFailed(e: Exception) {
        android.widget.Toast.makeText(context, "Photo not attached: ${e.message}", android.widget.Toast.LENGTH_LONG).show()
    }
    val galleryLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickMultipleVisualMedia()
    ) { uris ->
        importing++
        photoScope.launch {
            for (uri in uris) {
                try {
                    val detail = com.example.data.files.PhotoDetails.fromExif(context, uri)
                    val ref = Attachments.import(context, uri, Attachments.Kind.PHOTO, projectUuid, if (geoTag) detail.stamp else emptyList())
                    photoUrls.add(ref)
                    photoDetails[ref] = detail
                } catch (e: Exception) {
                    attachFailed(e)
                }
            }
            importing--
        }
    }

    // A path, not a File, so it survives in the saved state while the camera app is open.
    var pendingCameraPath by rememberSaveable { mutableStateOf<String?>(null) }
    val cameraLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.TakePicture()
    ) { saved ->
        val file = pendingCameraPath?.let { java.io.File(it) } ?: return@rememberLauncherForActivityResult
        pendingCameraPath = null
        if (!saved) {
            file.delete()
            return@rememberLauncherForActivityResult
        }
        importing++
        photoScope.launch {
            try {
                val fix = if (geoTag) com.example.data.files.PhotoDetails.currentLocation(context) else null
                if (geoTag && fix == null) android.widget.Toast.makeText(context, "No GPS fix yet: photo saved without location", android.widget.Toast.LENGTH_LONG).show()
                val detail = com.example.data.files.PhotoDetail(takenAt = com.example.data.files.PhotoDetails.now(), lat = fix?.latitude, lng = fix?.longitude)
                val ref = Attachments.importCameraPhoto(context, file, projectUuid, stamp = if (geoTag) detail.stamp else emptyList())
                photoUrls.add(ref)
                photoDetails[ref] = detail
            } catch (e: Exception) {
                attachFailed(e)
            } finally {
                importing--
            }
        }
    }

    val locationPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        geoTag = granted.values.any { it }
        if (!geoTag) android.widget.Toast.makeText(context, "Location permission is needed to geo-tag photos", android.widget.Toast.LENGTH_LONG).show()
    }

    // Daily Weather State for 7 Days of the Week (24 Hours per Day)
    val daysOfWeek = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
    // Every hour starts Fair; an edited report opens with its saved weather, and a draft's wins over both.
    val dailyHourlyWeather = remember {
        mutableStateMapOf(*daysOfWeek.map { it to mutableStateListOf(*Array(24) { "FAIR" }) }.toTypedArray()).apply {
            (savedWeather(weatherLogs) + draft?.weather.orEmpty()).forEach { (day, hours) ->
                if (day in keys && hours.size == 24) put(day, mutableStateListOf(*hours.toTypedArray()))
            }
        }
    }

    var selectedWeatherDayName by remember(daysOfWeekWithDates) { mutableStateOf(daysOfWeekWithDates.first().first) }
    var selectedHourIndex by remember { mutableStateOf(12) }

    // A new report's crew starts as the latest report's, so only the changes are typed.
    val crewSeed = seed ?: com.example.util.BillingAbstract.latestWeekly(reports)
    // Manpower Table State: the usual designations with zero counts, so no sample
    // headcount is ever submitted as if it were real.
    var manpowerItems by remember {
        mutableStateOf(
            crewSeed?.let { parseManpowerList(it.manpowerJson) }?.takeIf { it.isNotEmpty() }
                ?: listOf(
                    ManpowerItem("Project Engineer", 0),
                    ManpowerItem("Foreman", 0),
                    ManpowerItem("Masons / Carpenters", 0),
                    ManpowerItem("Laborers", 0)
                )
        )
    }

    // Equipment Summary Table State
    var equipmentItems by remember {
        mutableStateOf(crewSeed?.let { parseEquipmentList(it.equipmentJson) } ?: emptyList())
    }

    // Issues Encountered / Action Taken Table State
    var issuesItems by remember {
        mutableStateOf(seed?.let { parseIssuesList(it.issuesJson) } ?: emptyList())
    }

    val grandTotalManpower = remember(manpowerItems) { manpowerItems.sumOf { it.count } }

    // Saveable: back from the camera after a rotation on the Photos step, not step 1.
    var step by rememberSaveable { mutableStateOf(WeeklyStep.WEEK) }
    // The figures as the boxes show them: a typed one that the chart or the abstract replaced is not checked.
    val errors = weeklyErrors(scopeItems.associate { it.name to Pair(targetText(it.name), actualText(it.name)) }, scopeItems.map { it.name })
    fun snapshot() = listOf(
        reportingWeek, accomplishmentMap.toMap(), activityItems, photoUrls.toList(), photoDetails.toMap(),
        dailyHourlyWeather.mapValues { it.value.toList() }, manpowerItems, equipmentItems, issuesItems
    )
    val initial = remember { snapshot() }
    val current = snapshot()
    val dirty = current != initial || draft != null
    // A saved report stores the Actual % the boxes show (the abstract's when the week has one). A draft keeps what was
    // [typed] under them, so the boxes go back to it when the week is moved to one without an abstract, as on the website.
    fun accItemsJson(typed: Boolean = false) = JSONArray(scopeItems.map { item ->
        JSONObject().put("itemDescription", item.name)
            .put("targetPct", targetText(item.name).toDoubleOrNull() ?: 0.0)
            .put("actualPct", (if (typed) accomplishmentMap[item.name]?.second else actualText(item.name))?.toDoubleOrNull() ?: 0.0)
            .put("weightPct", item.weightPct)
    }).toString()
    // Saved or discarded: no more draft writes, even one already waiting.
    var closed by remember { mutableStateOf(false) }
    if (existingReport == null) LaunchedEffect(current) {
        if (current == initial) return@LaunchedEffect
        kotlinx.coroutines.delay(500)
        if (closed) return@LaunchedEffect
        WeeklyDrafts.save(context, projectId, WeeklyDraft(
            savedAt = System.currentTimeMillis(),
            report = com.example.data.model.WeeklyReport(
                projectId = projectId, reportingWeek = reportingWeek, daysElapsed = 0, remainingDays = 0,
                targetAccomplishmentPct = overallTarget, actualAccomplishmentPct = overallActual,
                manpowerJson = encodeManpowerList(manpowerItems), equipmentJson = encodeEquipmentList(equipmentItems),
                activitiesJson = encodeActivitiesList(activityItems), issuesJson = encodeIssuesList(issuesItems),
                accomplishmentItemsJson = accItemsJson(typed = true), documentsIssuedReceivedJson = "[]",
                attachedPhotoUrlsJson = JSONArray(photoUrls.toList()).toString(),
                photoDetailsJson = com.example.data.files.PhotoDetails.toJson(photoDetails.filterKeys { it in photoUrls }),
                submittedByStaff = ""
            ),
            weather = dailyHourlyWeather.mapValues { it.value.toList() }
        ))
    }
    fun dropDraft() { closed = true; if (existingReport == null) WeeklyDrafts.clear(context, projectId) }

    LongForm(
        title = if (existingReport == null) "New weekly report" else "Edit weekly report",
        dirty = dirty,
        saveEnabled = errors.isEmpty() && importing == 0,
        onDismiss = { dropDraft(); onDismiss() },
        saveTag = "submit_weekly_report_button",
        topContent = {
            // Fixed tabs: a scrolling row cut the first steps off on a phone ("nd issues").
            TabRow(selectedTabIndex = step.ordinal) {
                WeeklyStep.entries.forEach { s ->
                    Tab(selected = s == step, onClick = { step = s }, text = { Text(s.short, maxLines = 1) })
                }
            }
            Text(
                "Step ${step.ordinal + 1} of ${WeeklyStep.entries.size}: ${step.label}",
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp)
            )
        },
        bottomStart = {
            TextButton(onClick = { step = WeeklyStep.entries[step.ordinal - 1] }, enabled = step.ordinal > 0) { Text("Back") }
            TextButton(onClick = { step = WeeklyStep.entries[step.ordinal + 1] }, enabled = step != WeeklyStep.REVIEW) { Text("Next") }
            if (importing > 0) Text("Adding photo…", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        },
        onSave = {
            dropDraft()
            val target = overallTarget
            val actual = overallActual

            val manpowerJson = encodeManpowerList(manpowerItems)
            val equipmentJson = encodeEquipmentList(equipmentItems)
            val issuesJson = encodeIssuesList(issuesItems)
            val activitiesJson = encodeActivitiesList(activityItems)

            val weatherCsvMap = daysOfWeek.associateWith { dayName ->
                dailyHourlyWeather[dayName]?.joinToString(",") ?: List(24) { "FAIR" }.joinToString(",")
            }
            
            val dailyWeatherDates = daysOfWeekWithDates.associate { it.first to it.third }

            val accItemsJson = accItemsJson()

            onSubmit(
                reportingWeek,
                target,
                actual,
                activitiesJson,
                JSONArray(photoUrls).toString(),
                weatherCsvMap,
                dailyWeatherDates,
                manpowerJson,
                equipmentJson,
                issuesJson,
                accItemsJson,
                com.example.data.files.PhotoDetails.toJson(photoDetails.filterKeys { it in photoUrls })
            )
        }
    ) {
        when (step) {
            WeeklyStep.WEEK -> {
                Box(modifier = Modifier.fillMaxWidth().clickable { showDateRangePicker = true }) {
                    OutlinedTextField(
                        value = reportingWeek,
                        onValueChange = {},
                        readOnly = true,
                        label = { Text("Reporting Week Date Range") },
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("input_weekly_reporting_week"),
                        singleLine = true
                    )
                    // Transparent overlay to intercept clicks
                    Box(modifier = Modifier.matchParentSize().clickable { showDateRangePicker = true })
                }

                if (showDateRangePicker) {
                    DateRangePickerDialog(
                        onDismiss = { showDateRangePicker = false },
                        onDateRangeSelected = { rangeStr ->
                            reportingWeek = rangeStr
                            showDateRangePicker = false
                        }
                    )
                }
                Text("ACCOMPLISHMENT STATUS", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface))
                if (chartTargets != null) Text(
                    "Target % is from the approved bar chart as of ${com.example.util.ProjectSchedule.displayDate(chartAsOf.orEmpty())}.",
                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                )
                if (weekAbstract != null && scopeItems.any { abstractActuals?.containsKey(it.name) == true }) Text(
                    "Actual % is from the abstract as of ${com.example.util.ProjectSchedule.displayDate(weekAbstract.asOf)} (Actual Accomplishment tab).",
                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant),
                    modifier = Modifier.testTag("abstract_note")
                )

                // A figure that is automatic has no field (the chart's target, the abstract's actual); with both, the lines are left out and the grand total shows what is saved.
                val typesTarget = chartTargets == null
                val typesActual = abstractActuals == null || scopeItems.any { it.name !in abstractActuals }

                // Header
                if (typesTarget || typesActual) Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Item", modifier = Modifier.weight(2f), style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                    if (typesTarget) Text("Target %", modifier = Modifier.weight(1f), style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                    if (typesActual) Text("Actual %", modifier = Modifier.weight(1f), style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                    Text("Var", modifier = Modifier.weight(1f), style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.End))
                }

                // Scope Items Rows
                if (typesTarget || typesActual) scopeItems.forEach { item ->
                    val vals = accomplishmentMap[item.name] ?: Pair("0.00", "0.00")
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(2f)) {
                            Text(item.name, style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold), maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                            Text("Wt: ${"%.2f".format(item.weightPct)}%", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                        }
                        if (typesTarget) OutlinedTextField(
                            value = targetText(item.name),
                            onValueChange = { accomplishmentMap[item.name] = Pair(it, vals.second) },
                            modifier = Modifier.weight(1f).testTag("weekly_target_${item.name}"),
                            isError = FormValidation.percentError(targetText(item.name)) != null,
                            supportingText = FormValidation.percentError(targetText(item.name))?.let { { Text(it) } },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal)
                        )
                        // In a facility's mixed list, an item the abstract has a part for shows that figure instead of a field.
                        if (typesActual && abstractActuals?.containsKey(item.name) == true) Text(actualText(item.name), modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface))
                        else if (typesActual) OutlinedTextField(
                            value = actualText(item.name),
                            onValueChange = { accomplishmentMap[item.name] = Pair(vals.first, it) },
                            modifier = Modifier.weight(1f).testTag("weekly_actual_${item.name}"),
                            isError = FormValidation.percentError(actualText(item.name)) != null,
                            supportingText = FormValidation.percentError(actualText(item.name))?.let { { Text(it) } },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal)
                        )
                        val targetVal = targetText(item.name).toDoubleOrNull() ?: 0.0
                        val actualVal = actualText(item.name).toDoubleOrNull() ?: 0.0
                        val variance = actualVal - targetVal
                        val varColor = varianceColor(variance, LocalNHAColors.current)
                        Text(
                            text = "${if(variance>0) "+" else ""}${"%.2f".format(variance)}",
                            modifier = Modifier.weight(1f),
                            style = MaterialTheme.typography.bodySmall.copy(color = varColor, fontWeight = FontWeight.SemiBold, textAlign = androidx.compose.ui.text.style.TextAlign.End)
                        )
                    }
                }

                // Grand Total Row
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.padding(vertical = 8.dp))
                Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("GRAND TOTAL:", style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Target: ${"%.2f".format(overallTarget)}%", style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface))
                        Text("Actual: ${"%.2f".format(overallActual)}%", style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface))
                        val ovColor = varianceColor(overallVariance, LocalNHAColors.current)
                        Text("Var: ${if(overallVariance>0) "+" else ""}${"%.2f".format(overallVariance)}%", style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = ovColor))
                    }
                }
                // 4. DAILY WEATHER LOG BY DAY OF WEEK (INTERACTIVE 24-SLICE PIE GRAPH)
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text(
                                    "DAILY WEATHER LOG (24-HR PIE GRAPH)",
                                    style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                                )
                                Text(
                                    "Click pie slice to cycle: Fair (Grn) → Cloudy (Yel) → Showers (Cyan) → Rainy (Blu) → Stormy (Red) → Reset",
                                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(8.dp))
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Spacer(modifier = Modifier.height(8.dp))

                        // Day Selector Tabs
                        LazyRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            items(daysOfWeekWithDates) { (dayName, dateStr, _) ->
                                val isSelected = dayName == selectedWeatherDayName
                                FilterChip(
                                    selected = isSelected,
                                    onClick = { selectedWeatherDayName = dayName },
                                    label = {
                                        Text(
                                            text = "$dayName - $dateStr",
                                            fontSize = 12.sp,
                                            fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal
                                        )
                                    },
                                    shape = RoundedCornerShape(50.dp),
                                    border = BorderStroke(1.dp, if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = MaterialTheme.colorScheme.primary,
                                        selectedLabelColor = MaterialTheme.colorScheme.onPrimary,
                                        containerColor = MaterialTheme.colorScheme.surface,
                                        labelColor = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        // 24-Slice Interactive Pie Chart Canvas
                        val currentDayHours = dailyHourlyWeather[selectedWeatherDayName] ?: remember { mutableStateListOf(*Array(24) { "FAIR" }) }
                        val activeDateStr = daysOfWeekWithDates.find { it.first == selectedWeatherDayName }?.second ?: "July 24, 2026"
                        val holeSurfaceVariant = MaterialTheme.colorScheme.surfaceVariant
                        val holeBorder = MaterialTheme.colorScheme.outlineVariant
                        val sliceLine = MaterialTheme.colorScheme.scrim.copy(alpha = 0.5f)
                        val selectedRing = MaterialTheme.colorScheme.onSurface

                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(270.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Canvas(
                                modifier = Modifier
                                    .size(250.dp)
                                    .pointerInput(selectedWeatherDayName) {
                                        detectTapGestures { tapOffset ->
                                            val centerX = size.width / 2f
                                            val centerY = size.height / 2f
                                            val dx = tapOffset.x - centerX
                                            val dy = tapOffset.y - centerY
                                            val distance = Math.sqrt((dx * dx + dy * dy).toDouble()).toFloat()
                                            val minDim = minOf(size.width, size.height).toFloat()
                                            val radius = (minDim - 20f) / 2f

                                            if (distance in (radius * 0.45f)..radius) {
                                                var angle = Math.toDegrees(Math.atan2(dy.toDouble(), dx.toDouble())).toFloat()
                                                if (angle < 0) angle += 360f
                                                val adjustedAngle = (angle + 90f) % 360f
                                                val tappedHour = ((adjustedAngle / 360f) * 24).toInt().coerceIn(0, 23)
                                                selectedHourIndex = tappedHour

                                                val curCond = currentDayHours[tappedHour]
                                                val nextCond = when (curCond) {
                                                    "FAIR" -> "CLOUDY"          // 1 click -> 2 clicks
                                                    "CLOUDY" -> "RAIN_SHOWERS"  // 2 clicks -> 3 clicks
                                                    "RAIN_SHOWERS" -> "RAINY"   // 3 clicks -> 4 clicks
                                                    "RAINY" -> "STORMY"        // 4 clicks -> 5 clicks
                                                    else -> "FAIR"             // 5 clicks -> reset to Fair
                                                }
                                                currentDayHours[tappedHour] = nextCond
                                            }
                                        }
                                    }
                            ) {
                                val minDim = minOf(size.width, size.height)
                                val radius = (minDim - 20f) / 2f
                                val canvasSize = radius * 2f
                                val center = Offset(size.width / 2f, size.height / 2f)
                                val sliceAngle = 360f / 24f

                                for (i in 0 until 24) {
                                    val startAngle = -90f + (i * sliceAngle)
                                    val conditionStr = currentDayHours.getOrElse(i) { "FAIR" }
                                    val color = when (conditionStr.uppercase()) {
                                        "FAIR" -> WeatherFairGreen
                                        "CLOUDY" -> WeatherCloudyYellow
                                        "RAIN SHOWERS", "RAIN_SHOWERS" -> WeatherRainShowersCyan
                                        "RAINY" -> WeatherRainyBlue
                                        "STORMY" -> WeatherStormyRed
                                        else -> WeatherFairGreen
                                    }

                                    drawArc(
                                        color = color,
                                        startAngle = startAngle,
                                        sweepAngle = sliceAngle - 1f,
                                        useCenter = true,
                                        size = Size(canvasSize, canvasSize),
                                        topLeft = Offset((size.width - canvasSize) / 2f, (size.height - canvasSize) / 2f)
                                    )
                                }

                                for (i in 0 until 24) {
                                    val angleRad = Math.toRadians((-90.0 + (i * sliceAngle).toDouble()))
                                    val endX = center.x + radius * Math.cos(angleRad).toFloat()
                                    val endY = center.y + radius * Math.sin(angleRad).toFloat()
                                    drawLine(
                                        color = sliceLine,
                                        start = center,
                                        end = Offset(endX, endY),
                                        strokeWidth = 1.5f
                                    )
                                }

                                // Selected Hour Highlight Ring
                                val selStartAngle = -90f + (selectedHourIndex * sliceAngle)
                                drawArc(
                                    color = selectedRing,
                                    startAngle = selStartAngle,
                                    sweepAngle = sliceAngle,
                                    useCenter = false,
                                    style = Stroke(width = 4f),
                                    size = Size(canvasSize, canvasSize),
                                    topLeft = Offset((size.width - canvasSize) / 2f, (size.height - canvasSize) / 2f)
                                )

                                // Cutout Center Hole
                                drawCircle(
                                    color = holeSurfaceVariant,
                                    radius = radius * 0.45f,
                                    center = center
                                )
                                drawCircle(
                                    color = holeBorder,
                                    radius = radius * 0.45f,
                                    center = center,
                                    style = Stroke(width = 2f)
                                )
                            }

                            // Center Info Text
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(
                                    text = "$selectedWeatherDayName",
                                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                                )
                                Text(
                                    text = "$activeDateStr",
                                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                                )
                                Text(
                                    text = "Tap slice to log",
                                    style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                )
                            }
                        }

                        // Selected Hour Status Readout
                        val activeHourCond = currentDayHours.getOrElse(selectedHourIndex) { "FAIR" }
                        val formattedHourText = if (selectedHourIndex == 0) "12:00 AM (00:00)"
                        else if (selectedHourIndex < 12) "$selectedHourIndex:00 AM"
                        else if (selectedHourIndex == 12) "12:00 PM (12:00)"
                        else "${selectedHourIndex - 12}:00 PM (${selectedHourIndex}:00)"

                        Surface(
                            color = MaterialTheme.colorScheme.surface,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Box(
                                        modifier = Modifier
                                            .size(12.dp)
                                            .clip(RoundedCornerShape(50.dp))
                                            .background(
                                                when (activeHourCond) {
                                                    "FAIR" -> WeatherFairGreen
                                                    "CLOUDY" -> WeatherCloudyYellow
                                                    "RAIN_SHOWERS" -> WeatherRainShowersCyan
                                                    "RAINY" -> WeatherRainyBlue
                                                    "STORMY" -> WeatherStormyRed
                                                    else -> WeatherFairGreen
                                                }
                                            )
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(
                                        text = "Hour $formattedHourText:",
                                        style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = when (activeHourCond) {
                                            "RAIN_SHOWERS" -> "RAIN SHOWERS"
                                            else -> activeHourCond
                                        },
                                        style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface, fontSize = 12.sp)
                                    )
                                }

                                Spacer(modifier = Modifier.height(2.dp))

                                Text(
                                    text = "(Tap slice again to cycle)",
                                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.primary, fontSize = 12.sp)
                                )
                            }
                        }

                        // Preset buttons: a whole day in one tap, three to a row.
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            com.example.data.model.WEATHER_PRESETS.chunked(3).forEach { row ->
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    row.forEach { (label, hours) ->
                                        OutlinedButton(shape = MaterialTheme.shapes.small,
                                            onClick = { hours.forEachIndexed { i, condition -> currentDayHours[i] = condition } },
                                            modifier = Modifier.weight(1f).heightIn(min = 36.dp),
                                            contentPadding = PaddingValues(horizontal = 4.dp, vertical = 2.dp)
                                        ) {
                                            Text(label, fontSize = 12.sp, lineHeight = 14.sp, maxLines = 2, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            WeeklyStep.CREW -> {
                // 1. MANPOWER TABLE
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                "MANPOWER SUMMARY TABLE",
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                            )
                            TextButton(
                                onClick = {
                                    manpowerItems = manpowerItems + ManpowerItem("", 1)
                                },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Add", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                            }
                        }

                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Spacer(modifier = Modifier.height(4.dp))

                        manpowerItems.forEachIndexed { idx, item ->
                            key(idx) {
                                ManpowerInputRow(
                                    item = item,
                                    onUpdate = { updated ->
                                        manpowerItems = manpowerItems.toMutableList().also { it[idx] = updated }
                                    },
                                    onDelete = {
                                        if (manpowerItems.size > 1) {
                                            manpowerItems = manpowerItems.toMutableList().also { it.removeAt(idx) }
                                        }
                                    }
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(4.dp))
                        Surface(
                            color = MaterialTheme.colorScheme.surface,
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("GRAND TOTAL WEEKLY", style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant))
                                Text("$grandTotalManpower Personnel", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary))
                            }
                        }
                    }
                }
                // 2. EQUIPMENT TABLE
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                "EQUIPMENT SUMMARY TABLE",
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                            )
                            TextButton(
                                onClick = {
                                    equipmentItems = equipmentItems + EquipmentItem("", 1, "Operational")
                                },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Add", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                            }
                        }

                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Spacer(modifier = Modifier.height(4.dp))

                        equipmentItems.forEachIndexed { idx, item ->
                            key(idx) {
                                EquipmentInputRow(
                                    item = item,
                                    onUpdate = { updated ->
                                        equipmentItems = equipmentItems.toMutableList().also { it[idx] = updated }
                                    },
                                    onDelete = {
                                        if (equipmentItems.size > 1) {
                                            equipmentItems = equipmentItems.toMutableList().also { it.removeAt(idx) }
                                        }
                                    }
                                )
                            }
                        }
                    }
                }
            }
            WeeklyStep.WORK -> {
                // ACTIVITIES OF THE WEEK TABLE
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                "ACTIVITIES OF THE WEEK TABLE",
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                            )
                            TextButton(
                                onClick = {
                                    activityItems = activityItems + DailyActivity("Monday", "", "")
                                },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Add Row", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                            }
                        }

                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Spacer(modifier = Modifier.height(4.dp))

                        activityItems.forEachIndexed { idx, item ->
                            key(idx) {
                                ActivityInputRow(
                                    activity = item,
                                    onUpdate = { updated ->
                                        activityItems = activityItems.toMutableList().also { it[idx] = updated }
                                    },
                                    onDelete = {
                                        if (activityItems.size > 1) {
                                            activityItems = activityItems.toMutableList().also { it.removeAt(idx) }
                                        }
                                    }
                                )
                            }
                        }
                    }
                }
                // 3. ISSUES TABLE
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Text(
                            "ISSUES ENCOUNTERED / ACTION TAKEN",
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                        )

                        Spacer(modifier = Modifier.height(6.dp))

                        // Add issue button directly below the title header
                        OutlinedButton(
                            onClick = {
                                issuesItems = issuesItems + WeeklyIssue("New issue encountered", "Action taken")
                            },
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.primary),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                            shape = RoundedCornerShape(6.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("add_issue_button")
                        ) {
                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Add Issue / Action Taken", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }

                        Spacer(modifier = Modifier.height(6.dp))
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Spacer(modifier = Modifier.height(4.dp))

                        if (issuesItems.isEmpty()) {
                            Text("No issues added yet.", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                        } else {
                            issuesItems.forEachIndexed { idx, issue ->
                                key(idx) {
                                    IssueInputRow(
                                        issue = issue,
                                        onUpdate = { updated ->
                                            issuesItems = issuesItems.toMutableList().also { it[idx] = updated }
                                        },
                                        onDelete = {
                                            issuesItems = issuesItems.toMutableList().also { it.removeAt(idx) }
                                        }
                                    )
                                }
                            }
                        }
                    }
                }
            }
            WeeklyStep.PHOTOS -> {
                // SITE PROGRESS PHOTO CARD (CAMERA / GALLERY ACCESS)
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Default.PhotoCamera, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                "ATTACH SITE PROGRESS PHOTO",
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                            )
                        }

                        Spacer(modifier = Modifier.height(6.dp))

                        // Add Photos Button placed directly below header title
                        OutlinedButton(
                            onClick = { showPhotoSourceDialog = true },
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.primary),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                            shape = RoundedCornerShape(6.dp),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("add_photo_button")
                        ) {
                            Icon(
                                imageVector = Icons.Default.AddPhotoAlternate,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("Add Photos", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }

                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) {
                            Column(Modifier.weight(1f)) {
                                Text("Geo-tag new photos", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold))
                                Text("Prints the date, time and GPS location on each photo", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                            }
                            Switch(
                                checked = geoTag,
                                onCheckedChange = { on ->
                                    if (on && !com.example.data.files.PhotoDetails.hasLocationPermission(context)) {
                                        locationPermission.launch(arrayOf(android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION))
                                    } else geoTag = on
                                },
                                modifier = Modifier.testTag("geotag_switch")
                            )
                        }

                        Spacer(modifier = Modifier.height(8.dp))

                        if (photoUrls.isNotEmpty()) {
                            LazyRow(
                                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                items(photoUrls) { url ->
                                    Box(
                                        modifier = Modifier
                                            .size(120.dp)
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(MaterialTheme.colorScheme.surface)
                                            .clickable { captionFor = url }
                                    ) {
                                        AsyncImage(
                                            model = url,
                                            contentDescription = "Attached site photo",
                                            contentScale = ContentScale.Crop,
                                            modifier = Modifier.fillMaxSize()
                                        )
                                        Text(
                                            photoDetails[url]?.title?.ifBlank { null } ?: "Tap to add title",
                                            style = MaterialTheme.typography.labelSmall.copy(color = Color.White),
                                            maxLines = 2,
                                            modifier = Modifier.align(Alignment.BottomStart).fillMaxWidth().background(Color.Black.copy(alpha = 0.6f)).padding(4.dp)
                                        )

                                        IconButton(
                                            onClick = { photoUrls.remove(url); photoDetails.remove(url) },
                                            modifier = Modifier
                                                .align(Alignment.TopEnd)
                                                .padding(6.dp)
                                        ) {
                                            Icon(Icons.Default.Close, contentDescription = "Remove Photo", tint = Color.White, modifier = Modifier.background(Color.Black.copy(alpha = 0.6f), shape = CircleShape).padding(6.dp).size(16.dp))
                                        }
                                    }
                                }
                            }
                        } else {
                            Surface(
                                color = MaterialTheme.colorScheme.surface,
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { showPhotoSourceDialog = true }
                                    .padding(vertical = 16.dp)
                            ) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.Center
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.AddAPhoto,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.size(32.dp)
                                    )
                                    Spacer(modifier = Modifier.height(6.dp))
                                    Text(
                                        "Tap to attach site photo (Camera or Gallery)",
                                        style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.Normal)
                                    )
                                }
                            }
                        }
                    }
                }
            }
            WeeklyStep.REVIEW -> {
                listOf(
                    "Reporting week" to reportingWeek,
                    "Overall target" to "%.2f%%".format(overallTarget),
                    "Overall actual" to "%.2f%%".format(overallActual),
                    "Variance" to "${if (overallVariance > 0) "+" else ""}${"%.2f".format(overallVariance)}%",
                    "Manpower" to "$grandTotalManpower personnel",
                    "Equipment" to "${equipmentItems.size}",
                    "Activities" to "${activityItems.size}",
                    "Issues" to "${issuesItems.size}",
                    "Photos" to "${photoUrls.size}"
                ).forEach { (label, value) ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(value, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold))
                    }
                }
                errors.forEach { (errStep, message) ->
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { step = errStep },
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.Error, contentDescription = null, tint = MaterialTheme.colorScheme.error)
                        Spacer(Modifier.width(8.dp))
                        Text(message, color = MaterialTheme.colorScheme.error, modifier = Modifier.weight(1f))
                        Text("Go to ${errStep.short}", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    }
                }
            }
        }
    }

    captionFor?.let { ref ->
        val detail = photoDetails[ref] ?: com.example.data.files.PhotoDetail()
        var title by remember(ref) { mutableStateOf(detail.title) }
        AlertDialog(
            onDismissRequest = { captionFor = null },
            title = { Text("Photo title") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = title, onValueChange = { title = it },
                        label = { Text("What the photo shows") },
                        modifier = Modifier.fillMaxWidth().testTag("photo_title_input")
                    )
                    if (detail.takenAt.isNotBlank()) Text("Taken: ${detail.takenAt}", style = MaterialTheme.typography.bodySmall)
                    if (detail.location.isNotBlank()) Text("Location: ${detail.location}", style = MaterialTheme.typography.bodySmall)
                }
            },
            confirmButton = {
                Button(shape = MaterialTheme.shapes.small, onClick = { photoDetails[ref] = detail.copy(title = title.trim()); captionFor = null }, modifier = Modifier.testTag("photo_title_save")) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { captionFor = null }) { Text("Cancel") } }
        )
    }

    if (showPhotoSourceDialog) {
        AlertDialog(
        modifier = Modifier.fillMaxWidth().padding(16.dp).imePadding(),
        properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
            onDismissRequest = { showPhotoSourceDialog = false },
            containerColor = MaterialTheme.colorScheme.surface,
            title = {
                Text(
                    "SELECT SITE PHOTO SOURCE",
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                showPhotoSourceDialog = false
                                try {
                                    val (file, uri) = Attachments.newCameraFile(context)
                                    pendingCameraPath = file.path
                                    cameraLauncher.launch(uri)
                                } catch (e: Exception) {
                                    attachFailed(e)
                                }
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.PhotoCamera, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                            Spacer(modifier = Modifier.width(10.dp))
                            Column {
                                Text("Take Photo with Camera", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface))
                                Text("Capture real-time construction site photo", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp))
                            }
                        }
                    }

                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                showPhotoSourceDialog = false
                                try {
                                    galleryLauncher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                                } catch (e: Exception) {
                                    attachFailed(e)
                                }
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.PhotoLibrary, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                            Spacer(modifier = Modifier.width(10.dp))
                            Column {
                                Text("Choose from Phone Gallery", style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface))
                                Text("Select an existing picture from your device gallery", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp))
                            }
                        }
                    }
                }
            },
            confirmButton = {},
            dismissButton = {
                TextButton(onClick = { showPhotoSourceDialog = false }) {
                    Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        )
    }
}

@Composable
private fun ManpowerInputRow(
    item: ManpowerItem,
    onUpdate: (ManpowerItem) -> Unit,
    onDelete: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        PickOrTypeField(item.designation, "Designation", com.example.data.model.MANPOWER_DESIGNATIONS, Modifier.weight(2f)) {
            onUpdate(item.copy(designation = it))
        }

        CountStepper(item.count, { onUpdate(item.copy(count = it)) })

        IconButton(onClick = onDelete) {
            Icon(Icons.Default.Delete, contentDescription = "Delete", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
        }
    }
}

@Composable
private fun EquipmentInputRow(
    item: EquipmentItem,
    onUpdate: (EquipmentItem) -> Unit,
    onDelete: () -> Unit
) {
    var showRemarksDropdown by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            PickOrTypeField(item.description, "Name of Equipment", com.example.data.model.EQUIPMENT_NAMES, Modifier.weight(2f)) {
                onUpdate(item.copy(description = it))
            }

            CountStepper(item.count, { onUpdate(item.copy(count = it)) })

            IconButton(onClick = onDelete) {
                Icon(Icons.Default.Delete, contentDescription = "Delete", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
            }
        }

        Spacer(modifier = Modifier.height(2.dp))

        Box(modifier = Modifier.fillMaxWidth()) {
            OutlinedButton(
                onClick = { showRemarksDropdown = true },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(6.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                colors = ButtonDefaults.outlinedButtonColors(containerColor = MaterialTheme.colorScheme.surface, contentColor = MaterialTheme.colorScheme.onSurface)
            ) {
                Text("Remarks / Status: ${item.status}", color = MaterialTheme.colorScheme.onSurface)
                Spacer(modifier = Modifier.weight(1f))
                Icon(Icons.Default.ArrowDropDown, contentDescription = null, tint = MaterialTheme.colorScheme.onSurface)
            }

            DropdownMenu(
                expanded = showRemarksDropdown,
                onDismissRequest = { showRemarksDropdown = false },
                modifier = Modifier.background(MaterialTheme.colorScheme.surface)
            ) {
                listOf("Operational", "Idle", "For Repair").forEach { opt ->
                    DropdownMenuItem(
                        text = { Text(opt, color = MaterialTheme.colorScheme.onSurface) },
                        onClick = {
                            onUpdate(item.copy(status = opt))
                            showRemarksDropdown = false
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun IssueInputRow(
    issue: WeeklyIssue,
    onUpdate: (WeeklyIssue) -> Unit,
    onDelete: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = issue.description,
                onValueChange = { newDesc -> onUpdate(issue.copy(description = newDesc)) },
                label = { Text("Issue Encountered") },
                modifier = Modifier.weight(1f)
            )

            IconButton(onClick = onDelete) {
                Icon(Icons.Default.Delete, contentDescription = "Delete", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
            }
        }

        OutlinedTextField(
            value = issue.actionTaken,
            onValueChange = { newAction -> onUpdate(issue.copy(actionTaken = newAction)) },
            label = { Text("Action Taken") },
            modifier = Modifier.fillMaxWidth()
        )
        // Who took the action, as on the Issues tab.
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Action by", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            com.example.data.model.ISSUE_ACTION_BY.forEach { who ->
                FilterChip(
                    selected = issue.actionBy == who, onClick = { onUpdate(issue.copy(actionBy = if (issue.actionBy == who) "" else who)) },
                    label = { Text(who) }, modifier = Modifier.testTag("weekly_issue_by_$who")
                )
            }
        }
    }
}

/** A saved report's weather logs as the form's day to 24 hours; a missing or unknown hour reads Fair, as on the Weather tab and the website. */
internal fun savedWeather(logs: List<com.example.data.model.DailyHourlyWeather>): Map<String, List<String>> {
    val known = com.example.data.model.WeatherCondition.entries.map { it.name }.toSet()
    return logs.associate { log ->
        val parts = log.hourlyConditionsCsv.split(",").map { it.trim().uppercase().replace(' ', '_') } // as web/logic.js weatherKey
        log.dayOfWeek to List(24) { h -> parts.getOrNull(h)?.takeIf { it in known } ?: "FAIR" }
    }
}

private fun twoDecimals(value: Double) = "%.2f".format(java.util.Locale.US, value)

/** A text field to type in, with a list to pick the usual entries from. */
@Composable
private fun PickOrTypeField(value: String, label: String, options: List<String>, modifier: Modifier, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        OutlinedTextField(
            value = value,
            onValueChange = onChange,
            label = { Text(label) },
            placeholder = { Text("Pick or type") },
            trailingIcon = {
                IconButton(onClick = { open = true }, modifier = Modifier.testTag("pick_$label")) {
                    Icon(Icons.Default.ArrowDropDown, contentDescription = "Choose $label")
                }
            },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true
        )
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { option ->
                DropdownMenuItem(text = { Text(option) }, onClick = { onChange(option); open = false })
            }
        }
    }
}

private fun encodeManpowerList(list: List<ManpowerItem>): String {
    val array = JSONArray()
    list.forEach { item ->
        val obj = JSONObject()
        obj.put("designation", item.designation)
        obj.put("count", item.count)
        obj.put("remarks", item.remarks)
        array.put(obj)
    }
    return array.toString()
}

private fun encodeEquipmentList(list: List<EquipmentItem>): String {
    val array = JSONArray()
    list.forEach { item ->
        val obj = JSONObject()
        obj.put("description", item.description)
        obj.put("count", item.count)
        obj.put("status", item.status)
        obj.put("remarks", item.remarks)
        array.put(obj)
    }
    return array.toString()
}

private fun encodeIssuesList(list: List<WeeklyIssue>): String {
    val array = JSONArray()
    list.forEach { item ->
        val obj = JSONObject()
        obj.put("description", item.description)
        obj.put("actionTaken", item.actionTaken)
        obj.put("remarks", item.remarks)
        obj.put("actionBy", item.actionBy)
        array.put(obj)
    }
    return array.toString()
}

private fun encodeActivitiesList(list: List<DailyActivity>): String {
    val array = JSONArray()
    list.forEach { item ->
        val obj = JSONObject()
        obj.put("day", item.day)
        obj.put("description", item.description)
        obj.put("remarks", item.remarks)
        array.put(obj)
    }
    return array.toString()
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ActivityInputRow(
    activity: DailyActivity,
    onUpdate: (DailyActivity) -> Unit,
    onDelete: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            val (from, to) = ActivityDays.split(activity.day)
            DayDropdown("From", from, ActivityDays.DAYS, Modifier.weight(1f)) { onUpdate(activity.copy(day = ActivityDays.label(it, to))) }
            Spacer(Modifier.width(6.dp))
            DayDropdown("To (optional)", to ?: SAME_DAY, listOf(SAME_DAY) + ActivityDays.DAYS, Modifier.weight(1f)) {
                onUpdate(activity.copy(day = ActivityDays.label(from, it.takeUnless { it == SAME_DAY })))
            }

            IconButton(onClick = onDelete) {
                Icon(Icons.Default.Delete, contentDescription = "Delete", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            OutlinedTextField(
                value = activity.description,
                onValueChange = { newDesc -> onUpdate(activity.copy(description = newDesc)) },
                label = { Text("Activities") },
                modifier = Modifier.weight(1.8f)
            )

            OutlinedTextField(
                value = activity.remarks,
                onValueChange = { newRem -> onUpdate(activity.copy(remarks = newRem)) },
                label = { Text("Remarks") },
                modifier = Modifier.weight(1f),
                singleLine = true
            )
        }
    }
}


private const val SAME_DAY = "Same day"

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DayDropdown(label: String, value: String, options: List<String>, modifier: Modifier, onPick: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = !expanded }, modifier = modifier) {
        OutlinedTextField(
            value = value,
            onValueChange = {},
            readOnly = true,
            label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier.menuAnchor().fillMaxWidth(),
            singleLine = true
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { day ->
                DropdownMenuItem(text = { Text(day) }, onClick = { onPick(day); expanded = false })
            }
        }
    }
}

/** − / + buttons around the number, which can still be typed for large crews. */
@Composable
private fun CountStepper(count: Int, onChange: (Int) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        FilledTonalIconButton(onClick = { onChange((count - 1).coerceAtLeast(0)) }, enabled = count > 0, modifier = Modifier.size(40.dp)) {
            Icon(Icons.Default.Remove, contentDescription = "One less")
        }
        OutlinedTextField(
            value = count.toString(),
            onValueChange = { text -> onChange(text.filter(Char::isDigit).take(4).toIntOrNull() ?: 0) },
            label = { Text("No.") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            textStyle = MaterialTheme.typography.bodyLarge.copy(textAlign = androidx.compose.ui.text.style.TextAlign.Center),
            modifier = Modifier.width(72.dp).padding(horizontal = 4.dp),
            singleLine = true
        )
        FilledTonalIconButton(onClick = { onChange(count + 1) }, modifier = Modifier.size(40.dp)) {
            Icon(Icons.Default.Add, contentDescription = "One more")
        }
    }
}
