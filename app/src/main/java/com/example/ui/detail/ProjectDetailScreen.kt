package com.example.ui.detail

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.example.data.model.netAmount
import com.example.data.model.Permission
import com.example.data.model.use
import com.example.data.model.Project
import com.example.data.model.hasPermission
import com.example.data.model.isResolved
import com.example.ui.components.TopAppBarHeader
import com.example.ui.theme.Motion
import kotlinx.coroutines.launch
import com.example.ui.detail.sections.ChipRow
import com.example.ui.detail.sections.ProjectHeader
import com.example.ui.detail.sections.RelatedFilesList
import com.example.ui.detail.sections.SummarySection
import com.example.ui.detail.sections.MoneySection
import com.example.ui.detail.tabs.*
import com.example.ui.dialogs.SignatoriesKind
import com.example.ui.viewmodel.ProjectViewModel
import com.example.util.ContractCost
import com.example.util.ProjectAttention
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProjectDetailScreen(
    viewModel: ProjectViewModel,
    onBackClick: () -> Unit,
    onAddWeeklyReportClick: () -> Unit,
    onAddMonthlyReportClick: () -> Unit,
    onAddTimeExtensionClick: () -> Unit,
    onAddOrderClick: (type: String) -> Unit,
    onAddWorkSuspensionClick: () -> Unit,
    onAddWorkResumptionClick: () -> Unit,
    onAddDocumentClick: () -> Unit,
    onAddIssueClick: () -> Unit,
    // Two panes: the portfolio top bar spans both panes, so this screen shows none.
    embedded: Boolean = false
) {
    val account by viewModel.currentUserAccount.collectAsState()
    val registeredUsers by viewModel.registeredUsers.collectAsState()
    val registeredUsersLoaded by viewModel.registeredUsersLoaded.collectAsState()
    val syncChip by viewModel.syncChip.collectAsState()
    val lastSyncedAt by viewModel.lastSyncedAt.collectAsState()
    val liveProject by viewModel.selectedProject.collectAsState()
    val selectedId by viewModel.selectedProjectId.collectAsState()
    // After Back the project clears at once; keep the last one on screen while the detail animates away.
    val kept = remember { arrayOfNulls<Project>(1) }
    val project = (liveProject ?: kept[0]?.takeIf { selectedId == null }).also { kept[0] = it }
    // On a project not assigned to this account every tab shows as for a Viewer.
    val currentUser = viewModel.accountFor(project, account)
    // A Super Viewer is read-only everywhere, so "not assigned to you" would only be noise for them.
    val viewOnly = currentUser.role != account.role && account.role != com.example.data.model.UserRole.SUPER_VIEWER
    val pendingDocuments by viewModel.pendingDocuments.collectAsState()
    val developerRequests by viewModel.developerRequests.collectAsState()
    val contractorLetters by viewModel.contractorLetters.collectAsState()
    val projectAbstracts by viewModel.projectAbstracts.collectAsState()
    val unworkableDeclarations by viewModel.unworkableDeclarations.collectAsState()
    val weeklyReports by viewModel.weeklyReports.collectAsState()
    val monthlyReports by viewModel.monthlyReports.collectAsState()
    val projectIssues by viewModel.projectIssues.collectAsState()
    val projectPayments by viewModel.projectPayments.collectAsState()
    val projectAdvances by viewModel.projectAdvances.collectAsState()
    val auditLogs by viewModel.auditLogs.collectAsState()
    val dailyWeatherLogs by viewModel.dailyWeatherLogs.collectAsState()
    val section by viewModel.selectedSection.collectAsState()

    val sdpPlans by viewModel.sdpPlans.collectAsState()
    val activeSdpPlan by viewModel.activeSdpPlan.collectAsState()
    val activeSdpLots by viewModel.activeSdpLots.collectAsState()
    val activeSdpRoads by viewModel.activeSdpRoads.collectAsState()
    val activeSdpLotProgressMap by viewModel.activeSdpLotProgressMap.collectAsState()
    val allSitesSdpItems by viewModel.allSitesSdpItems.collectAsState()
    val allSitesSdpLots by viewModel.allSitesSdpLots.collectAsState()

    var projectToEdit by remember { mutableStateOf<Project?>(null) }
    var showEditProfileDialog by remember { mutableStateOf(false) }
    val canViewAuditLogs = currentUser.role.hasPermission(Permission.VIEW_AUDIT_LOGS)

    val isHousingProject = remember(project) {
        project?.projectType?.equals(com.example.data.model.ProjectType.HOUSING_PROJECT.label, ignoreCase = true) == true ||
        project?.projectType?.equals("Housing Project", ignoreCase = true) == true
    }

    if (project == null) {
        Box(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background), contentAlignment = Alignment.Center) {
            com.example.ui.theme.LoadingPicture("Loading project…")
        }
        return
    }

    val currentProject = project!!

    val context = androidx.compose.ui.platform.LocalContext.current
    val printScope = rememberCoroutineScope()
    // Blue Book forms open in a zoomable preview first; its Print button opens the system print screen (A4),
    // where "Save as PDF" is one of the printers, its Email button attaches the same pages as a PDF, and Download
    // saves them as a PDF or as the form's [editable] file (Excel for the abstracts, Word for the reports).
    var preview by remember { mutableStateOf<Triple<String, String, com.example.util.BlueBookPrint.SheetFile?>?>(null) }
    fun printForm(jobName: String, editable: com.example.util.BlueBookPrint.SheetFile? = null, build: suspend () -> String?) {
        printScope.launch { build()?.let { preview = Triple(jobName, it, editable) } }
    }
    preview?.let { (jobName, html, editable) ->
        com.example.ui.components.PrintPreview(
            title = jobName, html = html, editable = editable,
            onPrint = { preview = null; com.example.util.BlueBookPrint.print(context, jobName, html) },
            onDismiss = { preview = null },
            onEmail = { preview = null; com.example.util.BlueBookPrint.email(context, jobName, html) }
        )
    }
    // Weekly and monthly reports and the billing abstract ask for their signatories first; set while that dialog is open.
    // (kind, print): the weekly and monthly reports keep separate checkers and noters, the billing abstract its own four.
    var printWithSignatories by remember { mutableStateOf<Pair<SignatoriesKind, (com.example.util.Signatories) -> Unit>?>(null) }
    printWithSignatories?.let { (kind, print) ->
        val billing = kind == SignatoriesKind.BILLING
        com.example.ui.dialogs.SignatoriesDialog(
            initial = if (billing) viewModel.billingSignatoriesFor(currentProject) else viewModel.signatoriesFor(currentProject, kind == SignatoriesKind.WEEKLY),
            kind = kind,
            onDismiss = { printWithSignatories = null },
            onPrint = { s ->
                printWithSignatories = null
                if (billing) viewModel.saveBillingSignatories(currentProject, s) else viewModel.saveSignatories(currentProject, s, kind == SignatoriesKind.WEEKLY)
                print(s)
            }
        )
    }

    LaunchedEffect(currentProject.id) {
        viewModel.selectProject(currentProject.id)
    }

    val notifications by viewModel.notifications.collectAsState()
    val unreadCount by viewModel.unreadNotificationCount.collectAsState()
    val appThemeMode by viewModel.appThemeMode.collectAsState()
    var showNotificationsDialog by remember { mutableStateOf(false) }

    val contractCost = ContractCost.current(currentProject.scopeOfWork, currentProject.contractCostOriginal, pendingDocuments)
    val billedTotal = projectPayments.sumOf { it.netAmount }

    // The header folds to one line while the section scrolls up and opens again at the top.
    var headerCollapsed by remember(currentProject.id, section) { mutableStateOf(false) }
    val collapseOnScroll = remember(currentProject.id, section) {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (available.y < -1f) headerCollapsed = true
                return Offset.Zero
            }

            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                if (available.y > 1f) headerCollapsed = false
                return Offset.Zero
            }
        }
    }
    var progressChip by rememberSaveable(currentProject.id) { mutableStateOf<String?>(null) }
    var documentsChip by rememberSaveable(currentProject.id) { mutableStateOf<String?>(null) }

    CompositionLocalProvider(com.example.ui.components.LocalProjectUuid provides currentProject.projectUuid) {
    Scaffold(
        topBar = {
            if (!embedded) TopAppBarHeader(
                currentUser = account,
                onSwitchUser = { viewModel.switchUserAccount(it) },
                onBackClick = onBackClick,
                sync = syncChip,
                lastSyncedAt = lastSyncedAt,
                onRetrySync = { viewModel.retrySync() },
                onEditProfileClick = { showEditProfileDialog = true },
                profile = viewModel.profileExtras.collectAsState().value,
                onSignOut = { viewModel.signOutUser() },
                unreadNotificationCount = unreadCount,
                onOpenNotifications = { showNotificationsDialog = true },
                appThemeMode = appThemeMode,
                onSetThemeMode = { viewModel.setAppThemeMode(it) }
            )
        },
        containerColor = MaterialTheme.colorScheme.background,
        // Embedded, the portfolio's Scaffold has already padded for the system bars.
        contentWindowInsets = if (embedded) WindowInsets(0, 0, 0, 0) else ScaffoldDefaults.contentWindowInsets
    ) { paddingValues ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(paddingValues)
        ) {
            ProjectHeader(
                project = currentProject,
                billedTotal = billedTotal,
                contractCost = contractCost,
                collapsed = headerCollapsed,
                // Two panes have no top bar back arrow.
                onClose = if (embedded) onBackClick else null
            )
            if (viewOnly) {
                Surface(color = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth().testTag("view_only_banner")) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) {
                        Icon(Icons.Default.Visibility, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(
                            "View only: this project is not assigned to you.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            ProjectSectionTabs(section, viewModel::setSection)
            // The website's memos (Super Admin only): a billing's from Payments or its billing request, an order's from its request.
            val superAdmin = currentUser.role == com.example.data.model.UserRole.SUPER_ADMIN
            val allBillings = projectPayments + projectAdvances
            val billingMemo: (@Composable (com.example.data.model.ProjectPayment, () -> Unit) -> Unit)? = if (!superAdmin) null else ({ payment, close ->
                com.example.ui.detail.sections.BillingMemoDialog(currentProject, pendingDocuments, payment, allBillings, close)
            })
            val billingChecklist: @Composable (com.example.data.model.ProjectPayment, () -> Unit) -> Unit = { payment, close ->
                com.example.ui.detail.sections.ChecklistDialog(currentProject, pendingDocuments, allBillings, payment, payment.name.ifBlank { payment.billingType.ifBlank { "Billing" } }, close)
            }
            val requestMemo: (@Composable (com.example.data.model.DeveloperRequest, () -> Unit) -> Unit)? = if (!superAdmin) null else ({ request, close ->
                val billed = allBillings.firstOrNull { request.paymentUuid.isNotBlank() && it.uuid == request.paymentUuid }
                if (request.requestType == ProjectAttention.BILLING_REQUEST && billed != null) {
                    com.example.ui.detail.sections.BillingMemoDialog(currentProject, pendingDocuments, billed, allBillings, close)
                } else {
                    com.example.ui.detail.sections.OrderMemoDialog(currentProject, pendingDocuments, request, currentUser, close)
                }
            })

            Box(modifier = Modifier.weight(1f).nestedScroll(collapseOnScroll)) {
                AnimatedContent(section, Modifier.fillMaxSize(), transitionSpec = { Motion.fadeThrough() }, label = "section") { section ->
                when (section) {
                    ProjectSection.SUMMARY -> {
                        val latestReport = weeklyReports.maxByOrNull { it.createdAtTimestamp }
                        val today = LocalDate.now()
                        SummarySection(
                            project = currentProject,
                            flags = ProjectAttention.flags(
                                currentProject, pendingDocuments, billedTotal,
                                latestReport?.let { Instant.ofEpochMilli(it.createdAtTimestamp).atZone(ZoneId.systemDefault()).toLocalDate() },
                                today,
                                developerRequests,
                                projectIssues
                            ),
                            documents = pendingDocuments,
                            latestReport = latestReport,
                            // Same rule as the Issues tab's "Resolved" filter.
                            openIssues = projectIssues.count { !it.isResolved },
                            canEditProject = currentUser.role.hasPermission(Permission.EDIT_PROJECT),
                            onEditProject = { projectToEdit = currentProject },
                            currentUserRole = currentUser.role,
                            onAddOrder = onAddDocumentClick,
                            onUpdateOrderStatus = { doc, status, remarks -> viewModel.updatePendingDocumentStatus(doc, status, remarks) },
                            onDeleteOrder = { viewModel.deletePendingDocument(it) },
                            onAddContinuance = { name, remarks -> viewModel.addPendingDocument(currentProject.id, name, remarks) },
                            requests = developerRequests,
                            onSaveRequest = viewModel::saveDeveloperRequest,
                            onDeleteRequest = viewModel::deleteDeveloperRequest,
                            letters = contractorLetters,
                            onSaveLetter = viewModel::saveContractorLetter,
                            onDeleteLetter = viewModel::deleteContractorLetter,
                            payments = projectPayments,
                            advances = projectAdvances,
                            onPrintProfile = { printForm("Project Profile - ${currentProject.name}", com.example.util.BlueBookPrint.SheetFile.WORD) { viewModel.projectProfileForm(currentProject) } },
                            onPrintBarChart = { printForm("Bar Chart - ${currentProject.name}", com.example.util.BlueBookPrint.SheetFile.EXCEL) { viewModel.barChartForm(currentProject) } },
                            today = today,
                            weeklyReports = weeklyReports,
                            onAddWeeklyReport = onAddWeeklyReportClick.takeIf { currentUser.role.hasPermission(Permission.SUBMIT_REPORT) },
                            construction = remember(isHousingProject, allSitesSdpItems) {
                                com.example.util.SdpSummary.of(allSitesSdpItems).takeIf { isHousingProject && it.saleable.count > 0 }
                            },
                            onSaveBarChart = { json: String -> viewModel.saveBarChart(currentProject.id, json) }
                                .takeIf { currentUser.role.hasPermission(Permission.MANAGE_BAR_CHART) },
                            requestMemo = requestMemo,
                            onAttachOrderFile = { doc, file -> viewModel.updatePendingDocumentFileUrl(doc, file) }
                        )
                    }
                    ProjectSection.PROGRESS -> Column {
                        val chips = SectionChips.progress(isHousingProject)
                        val chip = SectionChips.chipOrFirst(chips, progressChip)
                        // A new chip may not scroll, so open the header again.
                        ChipRow(chips, chip) { progressChip = it; headerCollapsed = false }
                        Box(modifier = Modifier.weight(1f)) {
                            AnimatedContent(chip, Modifier.fillMaxSize(), transitionSpec = { Motion.fadeThrough() }, label = "chip") { chip ->
                            when (chip) {
                                "Weekly" -> WeeklyReportsTab(
                                    weeklyReports = weeklyReports,
                                    facility = com.example.data.model.isCommunityFacility(currentProject.projectType),
                                    currentUserRole = currentUser.role,
                                    onAddWeeklyReportClick = onAddWeeklyReportClick,
                                    onEditWeeklyReportClick = { viewModel.weeklyReportToEdit.value = it; onAddWeeklyReportClick() },
                                    onDeleteWeeklyReportClick = { viewModel.deleteWeeklyReport(it) },
                                    onPrintWeeklyReportClick = { report -> printWithSignatories = SignatoriesKind.WEEKLY to { s: com.example.util.Signatories -> printForm("Weekly Report - ${report.reportingWeek}", com.example.util.BlueBookPrint.SheetFile.WORD) { viewModel.weeklyReportForm(currentProject, report, s) } } }
                                )
                                "Monthly" -> MonthlyReportsTab(project = currentProject,
                                    monthlyReports = monthlyReports,
                                    weeklyReports = weeklyReports,
                                    currentUser = currentUser,
                                    onAddMonthlyReportClick = onAddMonthlyReportClick,
                                    onEditMonthlyReportClick = { viewModel.monthlyReportToEdit.value = it; onAddMonthlyReportClick() },
                                    onDeleteMonthlyReportClick = { viewModel.deleteMonthlyReport(it) },
                                    onSignOffClick = { report, roleType, status, notes ->
                                        viewModel.updateMonthlySignoff(report, roleType, status, notes)
                                    },
                                    onPrintMonthClick = { month, weeks -> printWithSignatories = SignatoriesKind.MONTHLY to { s: com.example.util.Signatories -> printForm("Monthly Report - $month", com.example.util.BlueBookPrint.SheetFile.WORD) { viewModel.monthlyReportForm(currentProject, month, weeks, s) } } },
                                    // The monthly report's signatories: Prepared by and Noted by print on the inspection report.
                                    onPrintInspectionClick = { month -> printWithSignatories = SignatoriesKind.MONTHLY to { s: com.example.util.Signatories -> printForm("Monthly Inspection Report - $month", com.example.util.BlueBookPrint.SheetFile.WORD) { viewModel.monthlyInspectionForm(currentProject, month, s) } } },
                                    onSaveInspection = { month, saved, weeks, inspection -> viewModel.saveMonthlyInspection(currentProject.id, month, saved, weeks, inspection) }
                                )
                            "Lots" -> SubdivisionPlanTab(
                                project = currentProject,
                                sdpPlans = sdpPlans,
                                activeSdpPlan = activeSdpPlan,
                                activeLots = activeSdpLots,
                                activeRoads = activeSdpRoads,
                                lotProgressMap = activeSdpLotProgressMap,
                                currentUserRole = currentUser.role,
                                billingRefs = projectPayments.asReversed().map { p -> p.name.ifBlank { p.billingType.ifBlank { "Billing" } }.trim() + p.dvNo.trim().let { if (it.isEmpty()) "" else " (DV $it)" } },
                                onUploadSdpPlan = { planName: String, pdfUrl: String, desc: String ->
                                    viewModel.addSdpPlan(currentProject.id, planName, pdfUrl, desc)
                                },
                                onAddSite = { newSite, currentSiteName, planName, pdfUrl, desc ->
                                    viewModel.addSdpPlan(currentProject.id, planName, pdfUrl, desc, newSite, currentSiteName)
                                },
                                onSelectSite = { site -> viewModel.selectSdpSite(currentProject.id, site) },
                                onMoveToNewSite = viewModel::moveSdpPlanToNewSite,
                                onUndoMoveToNewSite = viewModel::undoMoveSdpPlanToNewSite,
                                allSitesLots = allSitesSdpLots.first,
                                allSitesProgress = allSitesSdpLots.second,
                                onDetectLots = viewModel::detectSdpLots,
                                onAddDetectedLots = viewModel::addDetectedSdpLots,
                                onTraceLot = viewModel::traceSdpLot,
                                onRemoveDetectedLots = viewModel::removeDetectedSdpLots,
                                onRenumberLots = viewModel::renumberSdpLots,
                                onSetPlanScale = viewModel::setSdpPlanScale,
                                onLotArea = viewModel::sdpLotArea,
                                onSetLotUse = viewModel::setSdpLotUse,
                                onRenameLot = viewModel::renameSdpLot,
                                onSetPlanFrame = viewModel::setSdpPlanFrame,
                                onRotatePlan = viewModel::rotateSdpPlan,
                                onDeletePlan = viewModel::deleteSdpPlan,
                                onPrintPlan = { allSites, landscape ->
                                    activeSdpPlan?.let { plan ->
                                        val plans = if (allSites) com.example.data.model.SdpSites.current(sdpPlans) else listOf(plan)
                                        printForm("SDP Progress - ${currentProject.name}") {
                                            viewModel.sdpPlanForm(currentProject, plans, landscape)
                                        }
                                    }
                                },
                                onSelectActiveVersion = { planId: Long ->
                                    viewModel.setActiveSdpPlan(currentProject.id, planId)
                                },
                                onAddLot = { use: String, block: String, lot: String, unit: String, area: Double, json: String, desc: String ->
                                    activeSdpPlan?.let { plan ->
                                        viewModel.addSdpLot(currentProject.id, plan.id, block, lot, unit, area, json, desc, use)
                                    }
                                },
                                onUpdateLot = { lot: com.example.data.model.SdpLot ->
                                    viewModel.updateSdpLot(lot)
                                },
                                onDeactivateLot = { lot: com.example.data.model.SdpLot ->
                                    viewModel.deactivateSdpLot(lot)
                                },
                                onAddRoad = { name: String, type: String, json: String ->
                                    activeSdpPlan?.let { plan ->
                                        viewModel.addSdpRoad(currentProject.id, plan.id, name, type, json)
                                    }
                                },
                                onUpdateRoad = { road: com.example.data.model.SdpRoad ->
                                    viewModel.updateSdpRoad(road)
                                },
                                onDeactivateRoad = { road: com.example.data.model.SdpRoad ->
                                    viewModel.deactivateSdpRoad(road)
                                },
                                onUpdateLotProgress = { lotId: Long, progress: Int, status: String, activity: String, startDate: String, targetDate: String, contractor: String, remarks: String, photos: List<String>?, drainage: Int? ->
                                    activeSdpPlan?.let { plan ->
                                        viewModel.updateLotProgress(
                                            projectId = currentProject.id,
                                            sdpPlanId = plan.id,
                                            sdpLotId = lotId,
                                            physicalProgress = progress,
                                            constructionStatus = status,
                                            currentActivity = activity,
                                            startDate = startDate,
                                            targetCompletionDate = targetDate,
                                            contractor = contractor,
                                            remarks = remarks,
                                            photos = photos,
                                            drainageProgress = drainage
                                        )
                                    }
                                },
                                onUpdateLotBillingStatus = { lotId: Long, milestone: Int, isBilled: Boolean, reference: String, remarks: String ->
                                    activeSdpPlan?.let { plan ->
                                        viewModel.updateLotBillingStatus(
                                            projectId = currentProject.id,
                                            sdpPlanId = plan.id,
                                            sdpLotId = lotId,
                                            milestone = milestone,
                                            isBilled = isBilled,
                                            billingReference = reference,
                                            billingRemarks = remarks
                                        )
                                    }
                                },
                                onRecordInspection = { lotId: Long, progress: Int, status: String, activity: String, contractor: String, remarks: String, billingStatus: String, billingRef: String ->
                                    activeSdpPlan?.let { plan ->
                                        viewModel.recordLotInspection(
                                            projectId = currentProject.id,
                                            sdpPlanId = plan.id,
                                            sdpLotId = lotId,
                                            physicalProgress = progress,
                                            constructionStatus = status,
                                            currentActivity = activity,
                                            contractor = contractor,
                                            remarks = remarks,
                                            billingStatus = billingStatus,
                                            billingReference = billingRef
                                        )
                                    }
                                },
                                onGetInspectionsForLot = { lotId: Long ->
                                    viewModel.getInspectionsForLot(lotId)
                                },
                                auditLogs = auditLogs
                            )
                                "Photos" -> PhotoGalleryTab(
                                    weeklyReports = weeklyReports,
                                    onDeletePhoto = if (currentUser.role.hasPermission(Permission.EDIT_REPORT)) viewModel::deleteWeeklyReportPhoto else null
                                )
                                "Weather" -> WeatherChartTab(
                                    dailyWeatherLogs = dailyWeatherLogs,
                                    weeklyReports = weeklyReports,
                                    project = project,
                                    documents = pendingDocuments,
                                    declarations = unworkableDeclarations,
                                    onSaveDeclaration = if (currentUser.role.hasPermission(Permission.EDIT_REPORT)) { month, days, notice -> viewModel.saveUnworkableDeclaration(project.id, month, days, notice) } else null
                                )
                                "Issues" -> IssuesTab(
                                    issues = projectIssues,
                                    currentUserRole = currentUser.role,
                                    onAddClick = onAddIssueClick,
                                    onEditClick = { issue -> viewModel.projectIssueToEdit.value = issue; onAddIssueClick() },
                                    onDeleteClick = { issue -> viewModel.deleteProjectIssue(issue) }
                                )
                            }
                            }
                        }
                    }
                    ProjectSection.CHART -> com.example.ui.detail.sections.BarChartSection(
                        currentProject, pendingDocuments, LocalDate.now(),
                        onSave = { json: String -> viewModel.saveBarChart(currentProject.id, json) }
                            .takeIf { currentUser.role.hasPermission(Permission.MANAGE_BAR_CHART) }
                    )
                    ProjectSection.ACTUAL -> {
                        val canUpload = currentUser.role.hasPermission(Permission.SUBMIT_REPORT)
                        com.example.ui.detail.sections.ActualAccomplishmentSection(
                            project = currentProject,
                            documents = pendingDocuments,
                            abstracts = projectAbstracts,
                            uploadedBy = account.name,
                            onSave = (viewModel::saveAbstract).takeIf { canUpload },
                            onDelete = (viewModel::deleteAbstract).takeIf { canUpload },
                            onPrintAbstract = { abstract ->
                                printWithSignatories = SignatoriesKind.MONTHLY to { s: com.example.util.Signatories ->
                                    printForm("Abstract of Physical Accomplishment - As of ${com.example.util.ProjectSchedule.displayDate(abstract.asOf)}", com.example.util.BlueBookPrint.SheetFile.EXCEL) {
                                        viewModel.actualAbstractForm(currentProject, abstract, s)
                                    }
                                }
                            },
                            onPrintBilling = { abstract, period ->
                                val saleable = com.example.util.SdpSummary.of(allSitesSdpItems).saleable.count
                                printWithSignatories = SignatoriesKind.BILLING to { s: com.example.util.Signatories ->
                                    // Not the detailed abstract's name, so the two PDFs do not replace each other.
                                    printForm("Billing Abstract - As of ${com.example.util.ProjectSchedule.displayDate(abstract.asOf)}", com.example.util.BlueBookPrint.SheetFile.EXCEL) {
                                        viewModel.billingAbstractForm(currentProject, abstract, period, saleable, s)
                                    }
                                }
                            },
                            payments = projectPayments,
                            units = com.example.util.BillingAbstract.units(currentProject, com.example.util.SdpSummary.of(allSitesSdpItems).saleable.count)
                        )
                    }
                    ProjectSection.MONEY -> MoneySection(
                        payments = projectPayments,
                        contractCost = contractCost,
                        actualPercent = currentProject.actualAccomplishment,
                        currentUserRole = currentUser.role,
                        isHousing = isHousingProject,
                        isFacility = com.example.data.model.isCommunityFacility(currentProject.projectType),
                        advances = projectAdvances,
                        advanceAmount = com.example.data.model.advanceAmount(currentProject.contractCostOriginal),
                        landPerLot = { date ->
                            com.example.util.BillingAbstract.partAmounts(currentProject, pendingDocuments, runCatching { java.time.LocalDate.parse(date) }.getOrNull())[1] /
                                com.example.util.BillingAbstract.units(currentProject, com.example.util.SdpSummary.of(allSitesSdpItems).saleable.count)
                        },
                        billingCheck = { new, old ->
                            com.example.util.BillingAbstract.aheadErrors(currentProject, pendingDocuments, projectPayments, weeklyReports, new, old, projectAbstracts)
                                .let { errors -> if (errors.isEmpty()) errors else errors + com.example.util.BillingAbstract.aheadHint(projectAbstracts) }
                        },
                        onAddPayment = { viewModel.addProjectPayment(it.copy(projectId = currentProject.id)) },
                        onUpdatePayment = { payment ->
                            viewModel.updateProjectPayment(payment)
                        },
                        onDeletePayment = { viewModel.deleteProjectPayment(it) },
                        billingRequests = com.example.data.model.pendingBillingRequests(developerRequests, projectPayments + projectAdvances),
                        onBilledRequest = viewModel::saveDeveloperRequest,
                        billingMemo = billingMemo,
                        billingChecklist = billingChecklist
                    )
                    ProjectSection.DOCUMENTS -> Column {
                        val chips = SectionChips.documents(canViewAuditLogs)
                        val chip = SectionChips.chipOrFirst(chips, documentsChip)
                        ChipRow(chips, chip) { documentsChip = it; headerCollapsed = false }
                        Box(modifier = Modifier.weight(1f)) {
                            AnimatedContent(chip, Modifier.fillMaxSize(), transitionSpec = { Motion.fadeThrough() }, label = "chip") { chip ->
                            when (chip) {
                                in SectionChips.ORDER_CHIPS -> com.example.ui.detail.sections.OrdersList(
                                    chip = chip,
                                    documents = pendingDocuments,
                                    currentUserRole = currentUser.role,
                                    onAddOrder = onAddOrderClick,
                                    onAddDocument = { name, remarks -> viewModel.addPendingDocument(currentProject.id, name, remarks) },
                                    onUpdateStatus = { doc, status, remarks -> viewModel.updatePendingDocumentStatus(doc, status, remarks) },
                                    onDelete = { viewModel.deletePendingDocument(it) },
                                    projectId = currentProject.id,
                                    letters = contractorLetters,
                                    onSaveLetter = viewModel::saveContractorLetter,
                                    onDeleteLetter = viewModel::deleteContractorLetter,
                                    onAttachFile = { doc, file -> viewModel.updatePendingDocumentFileUrl(doc, file) }
                                )
                                "Related Files" -> RelatedFilesList(
                                    documents = pendingDocuments,
                                    currentUserRole = currentUser.role,
                                    onAddRelatedDocument = { name, status, remarks, fileUrl ->
                                        viewModel.addRelatedDocument(currentProject.id, name, status, remarks, fileUrl)
                                    },
                                    onUpdateDocumentFileUrl = { doc, fileUrl ->
                                        viewModel.updatePendingDocumentFileUrl(doc, fileUrl)
                                    },
                                    onDeleteDocument = { id ->
                                        viewModel.deletePendingDocument(id)
                                    }
                                )
                                "Audit log" -> AuditLogTab(auditLogs = auditLogs)
                            }
                            }
                        }
                    }
                }
                }
            }
        }
    }

    }


    if (projectToEdit != null) {
        LaunchedEffect(Unit) {
            if (currentUser.role == com.example.data.model.UserRole.SUPER_ADMIN && !registeredUsersLoaded) viewModel.refreshRegisteredUsers()
        }
        com.example.ui.dialogs.EditProjectDialog(
            project = projectToEdit!!,
            canAssign = currentUser.role == com.example.data.model.UserRole.SUPER_ADMIN,
            registeredUsers = registeredUsers,
            registeredUsersLoaded = registeredUsersLoaded,
            onDismiss = { projectToEdit = null },
            onEdit = { name, location, implementingOffice, contractor, scopeOfWork, projectType, landArea, numberOfUnits, cost, duration, dateStarted, completionDateOriginal, assignedStaff, assignedUsers, projectedBeneficiaries, boardResolution, noticeOfAward, noticeToProceed, completedOn, finalAccomplishment ->
                val updated = projectToEdit!!.copy(
                    name = name,
                    location = location,
                    implementingOffice = implementingOffice,
                    contractor = contractor,
                    scopeOfWork = scopeOfWork,
                    projectType = projectType,
                    landArea = landArea,
                    numberOfUnits = numberOfUnits,
                    projectedBeneficiaries = projectedBeneficiaries,
                    boardResolution = boardResolution,
                    noticeOfAward = noticeOfAward,
                    noticeToProceed = noticeToProceed,
                    contractCostOriginal = cost,
                    contractDurationDays = duration,
                    dateStarted = dateStarted,
                    completionDateOriginal = completionDateOriginal,
                    assignedStaff = assignedStaff
                ).markedCompleted(completedOn, finalAccomplishment)
                viewModel.updateProjectMaster(updated, assignedUsers, newCompletion = completedOn != null)
                projectToEdit = null
            }
        )
    }

    if (showEditProfileDialog) {
        com.example.ui.dialogs.EditProfileDialog(
            currentUser = account,
            extras = viewModel.profileExtras.collectAsState().value,
            onDismiss = { showEditProfileDialog = false },
            onSave = { name, position, office, extras ->
                viewModel.updateUserProfile(name, position, office, extras)
                showEditProfileDialog = false
            }
        )
    }

    if (showNotificationsDialog) {
        com.example.ui.dialogs.NotificationsDialog(
            notifications = notifications,
            onDismiss = { showNotificationsDialog = false },
            onMarkAsRead = { viewModel.markNotificationAsRead(it) },
            onMarkAllAsRead = { viewModel.markAllNotificationsAsRead() },
            onClearAll = { viewModel.clearAllNotifications() },
            onSelectProject = null
        )
    }
}
