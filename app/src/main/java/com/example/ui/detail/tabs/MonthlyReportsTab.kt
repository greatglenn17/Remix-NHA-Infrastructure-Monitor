package com.example.ui.detail.tabs

import com.example.ui.theme.LocalNHAColors
import com.example.ui.dashboard.containerOf
import com.example.ui.dashboard.varianceColor
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.model.*
import com.example.ui.theme.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MonthlyReportsTab(
    project: Project,
    monthlyReports: List<MonthlyReport>,
    weeklyReports: List<WeeklyReport>,
    currentUser: UserAccount,
    onAddMonthlyReportClick: () -> Unit,
    onEditMonthlyReportClick: (MonthlyReport) -> Unit,
    onDeleteMonthlyReportClick: (MonthlyReport) -> Unit,
    onSignOffClick: (MonthlyReport, String, String, String) -> Unit,
    onPrintMonthClick: (String, List<WeeklyReport>) -> Unit = { _, _ -> },
    onPrintInspectionClick: (String) -> Unit = {},
    onSaveInspection: (String, MonthlyReport?, List<WeeklyReport>, MonthlyInspection) -> Unit = { _, _, _, _ -> }
) {
    // With no reports yet, start on the current month rather than a fixed one.
    val currentMonth = remember {
        val today = java.time.LocalDate.now()
        today.month.getDisplayName(java.time.format.TextStyle.FULL, java.util.Locale.ENGLISH) + " " + today.year
    }
    val availableMonths = remember(monthlyReports, weeklyReports) {
        val monthsFromMonthly = monthlyReports.map { it.reportingMonth }
        val monthsFromWeekly = weeklyReports.mapNotNull { rep ->
            // The month its week starts in; a label written another way gives the first month it names, with the first year.
            com.example.util.BlueBookForms.weekMonths(rep.reportingWeek)?.let { return@mapNotNull it.first() }
            val clean = rep.reportingWeek.replace(Regex("Week \\d+: "), "")
            val yearMatch = Regex("\\b(20\\d{2})\\b").find(clean)?.value ?: currentMonth.substringAfter(" ")
            val monthNames = listOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
            val shortMonthNames = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
            var foundMonth: String? = null
            for (i in monthNames.indices) {
                if (clean.contains(monthNames[i], ignoreCase = true) || clean.contains(shortMonthNames[i], ignoreCase = true)) {
                    foundMonth = "${monthNames[i]} $yearMatch"
                    break
                }
            }
            foundMonth
        }
        (monthsFromMonthly + monthsFromWeekly).distinct().filter { it.isNotBlank() }.ifEmpty { listOf(currentMonth) }
    }

    var selectedMonth by remember(availableMonths) {
        mutableStateOf(availableMonths.firstOrNull() ?: currentMonth)
    }
    var dropdownExpanded by remember { mutableStateOf(false) }

    val monthWeeklyReports = remember(selectedMonth, weeklyReports) {
        weeklyReports.filter { com.example.util.BlueBookForms.weekInMonth(it.reportingWeek, selectedMonth) }
            .sortedWith(com.example.ui.dialogs.WeekRange.byWeek)
    }

    // Weekly figures are cumulative (as of the week), so the month stands at its last week, not their sum.
    val sumTarget = remember(monthWeeklyReports) { monthWeeklyReports.lastOrNull()?.targetAccomplishmentPct ?: 0.0 }
    val sumActual = remember(monthWeeklyReports) { monthWeeklyReports.lastOrNull()?.actualAccomplishmentPct ?: 0.0 }
    val sumVariance = sumActual - sumTarget

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        contentPadding = PaddingValues(bottom = 80.dp)
    ) {
        item {
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "NHA MONTHLY PROJECT ENGINEER'S REPORTS",
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                )
                Spacer(modifier = Modifier.height(10.dp))
                ExposedDropdownMenuBox(
                    expanded = dropdownExpanded,
                    onExpandedChange = { dropdownExpanded = it },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    OutlinedTextField(
                        value = selectedMonth,
                        onValueChange = {},
                        readOnly = true,
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = dropdownExpanded) },
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = MaterialTheme.colorScheme.primary,
                            unfocusedBorderColor = MaterialTheme.colorScheme.outline,
                            focusedTextColor = MaterialTheme.colorScheme.onSurface,
                            unfocusedTextColor = MaterialTheme.colorScheme.onSurface,
                            focusedContainerColor = MaterialTheme.colorScheme.surfaceVariant,
                            unfocusedContainerColor = MaterialTheme.colorScheme.surfaceVariant
                        ),
                        modifier = Modifier.menuAnchor().fillMaxWidth(),
                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold)
                    )
                    ExposedDropdownMenu(
                        expanded = dropdownExpanded,
                        onDismissRequest = { dropdownExpanded = false },
                        modifier = Modifier.background(MaterialTheme.colorScheme.surfaceVariant)
                    ) {
                        availableMonths.forEach { month ->
                            DropdownMenuItem(
                                text = { Text(month, color = MaterialTheme.colorScheme.onSurface) },
                                onClick = {
                                    selectedMonth = month
                                    dropdownExpanded = false
                                }
                            )
                        }
                    }
                }
                Spacer(modifier = Modifier.height(8.dp))
                OutlinedButton(shape = MaterialTheme.shapes.small, onClick = { onPrintMonthClick(selectedMonth, monthWeeklyReports) }, modifier = Modifier.testTag("print_monthly_report_button")) {
                    Icon(Icons.Default.Print, contentDescription = null)
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Print Blue Book form")
                }
            }
        }

        item {
            MonthlyReportSingleTableCard(
                selectedMonth = selectedMonth,
                monthWeeklyReports = monthWeeklyReports,
                sumTarget = sumTarget,
                sumActual = sumActual,
                sumVariance = sumVariance
            )
        }

        item {
            val saved = monthlyReports.firstOrNull { it.reportingMonth.trim().equals(selectedMonth.trim(), ignoreCase = true) }
            val inspection = remember(saved?.inspectionJson) { MonthlyInspection.parse(saved?.inspectionJson.orEmpty()) }
            var editing by remember { mutableStateOf(false) }
            val canEdit = currentUser.role.hasPermission(Permission.SUBMIT_REPORT) || currentUser.role.hasPermission(Permission.EDIT_REPORT)
            if (editing) com.example.ui.dialogs.MonthlyInspectionDialog(selectedMonth, inspection, monthWeeklyReports, onDismiss = { editing = false }) {
                editing = false
                onSaveInspection(selectedMonth, saved, monthWeeklyReports, it)
            }
            MonthlyInspectionCard(selectedMonth, inspection, canEdit, onPrint = { onPrintInspectionClick(selectedMonth) }, onEdit = { editing = true })
        }
    }
}

/**
 * The month's Monthly Inspection Report: Create (for those who may) until it is saved once, then what it holds with its
 * Print and Edit. Print waits for Create, so it never goes out with no photos chosen.
 */
@Composable
private fun MonthlyInspectionCard(month: String, inspection: MonthlyInspection, canEdit: Boolean, onPrint: () -> Unit, onEdit: () -> Unit) {
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth().testTag("monthly_inspection_card")
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Monthly inspection report – $month", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold))
            if (!inspection.created) {
                if (canEdit) Button(shape = MaterialTheme.shapes.small, onClick = onEdit, modifier = Modifier.testTag("create_inspection_button")) {
                    Icon(Icons.Default.Add, contentDescription = null)
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Create inspection report")
                } else Text("Not created yet.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                return@Column
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(shape = MaterialTheme.shapes.small, onClick = onPrint, modifier = Modifier.testTag("print_inspection_button")) {
                    Icon(Icons.Default.Print, contentDescription = null)
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Print inspection report")
                }
                if (canEdit) OutlinedButton(shape = MaterialTheme.shapes.small, onClick = onEdit, modifier = Modifier.testTag("edit_inspection_button")) {
                    Icon(Icons.Default.Edit, contentDescription = null)
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Edit")
                }
            }
            Text("Planned activities for next month", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (inspection.planned.isEmpty()) Text("None yet", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            inspection.planned.forEachIndexed { i, row ->
                Column {
                    Text("${i + 1}. ${row.description}", style = MaterialTheme.typography.bodyMedium)
                    if (row.target.isNotBlank()) Text(row.target, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Text("Safety", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                "Accidents / incidents: ${inspection.accidents.ifBlank { "–" }} · Lost-time: ${inspection.lostTime.ifBlank { "–" }}",
                style = MaterialTheme.typography.bodyMedium
            )
            Text("Photos", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(if (inspection.photos.isEmpty()) "None chosen" else "${inspection.photos.size} chosen", style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun MonthlyReportSingleTableCard(
    selectedMonth: String,
    monthWeeklyReports: List<WeeklyReport>,
    sumTarget: Double,
    sumActual: Double,
    sumVariance: Double
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth().testTag("monthly_report_single_table_card")
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            // Header with Slippage / Advance right below title
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "Monthly Accomplishment Report - $selectedMonth",
                    style = MaterialTheme.typography.titleMedium.copy(
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                )
                Spacer(modifier = Modifier.height(6.dp))

                val isAhead = sumVariance >= 0
                Surface(
                    color = containerOf(varianceColor(sumVariance, LocalNHAColors.current), LocalNHAColors.current),
                    shape = RoundedCornerShape(8.dp)
                ) {
                    Text(
                        text = if (isAhead) "AHEAD (+${"%.2f".format(sumVariance)}%)" else "SLIPPAGE (${"%.2f".format(sumVariance)}%)",
                        style = MaterialTheme.typography.labelSmall.copy(
                            color = varianceColor(sumVariance, LocalNHAColors.current),
                            fontWeight = FontWeight.SemiBold
                        ),
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(16.dp))

            // Single Table synced with weekly reports
            Surface(
                color = MaterialTheme.colorScheme.surfaceVariant,
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(12.dp)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(IntrinsicSize.Min),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Reporting Week", modifier = Modifier.weight(2.2f).padding(horizontal = 6.dp, vertical = 4.dp), style = MaterialTheme.typography.labelMedium.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.SemiBold))
                        VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.fillMaxHeight())
                        Text("Target %", modifier = Modifier.weight(1f).padding(horizontal = 6.dp, vertical = 4.dp), style = MaterialTheme.typography.labelMedium.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.SemiBold))
                        VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.fillMaxHeight())
                        Text("Actual %", modifier = Modifier.weight(1f).padding(horizontal = 6.dp, vertical = 4.dp), style = MaterialTheme.typography.labelMedium.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.SemiBold))
                        VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.fillMaxHeight())
                        Text("Variance %", modifier = Modifier.weight(1f).padding(horizontal = 6.dp, vertical = 4.dp), style = MaterialTheme.typography.labelMedium.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.SemiBold))
                    }

                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.padding(vertical = 4.dp))

                    if (monthWeeklyReports.isEmpty()) {
                        Text(
                            text = "No weekly reports found for $selectedMonth.",
                            style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant),
                            modifier = Modifier.padding(vertical = 8.dp, horizontal = 6.dp)
                        )
                    } else {
                        monthWeeklyReports.forEachIndexed { idx, rep ->
                            val target = rep.targetAccomplishmentPct
                            val actual = rep.actualAccomplishmentPct
                            val varVal = actual - target
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(IntrinsicSize.Min)
                                    .padding(vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = rep.reportingWeek,
                                    modifier = Modifier.weight(2.2f).padding(horizontal = 6.dp, vertical = 4.dp),
                                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Normal)
                                )
                                VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.fillMaxHeight())
                                Text(
                                    text = "${"%.2f".format(target)}%",
                                    modifier = Modifier.weight(1f).padding(horizontal = 6.dp, vertical = 4.dp),
                                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface)
                                )
                                VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.fillMaxHeight())
                                Text(
                                    text = "${"%.2f".format(actual)}%",
                                    modifier = Modifier.weight(1f).padding(horizontal = 6.dp, vertical = 4.dp),
                                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface)
                                )
                                VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.fillMaxHeight())
                                Text(
                                    text = "${if (varVal >= 0) "+" else ""}${"%.2f".format(varVal)}%",
                                    modifier = Modifier.weight(1f).padding(horizontal = 6.dp, vertical = 4.dp),
                                    style = MaterialTheme.typography.bodySmall.copy(
                                        color = varianceColor(varVal, LocalNHAColors.current),
                                        fontWeight = FontWeight.SemiBold
                                    )
                                )
                            }
                            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.padding(vertical = 2.dp))
                        }

                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(IntrinsicSize.Min)
                                .padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "AS OF MONTH END",
                                modifier = Modifier.weight(2.2f).padding(horizontal = 6.dp),
                                style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                            )
                            VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.fillMaxHeight())
                            Text(
                                text = "${"%.2f".format(sumTarget)}%",
                                modifier = Modifier.weight(1f).padding(horizontal = 6.dp),
                                style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                            )
                            VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.fillMaxHeight())
                            Text(
                                text = "${"%.2f".format(sumActual)}%",
                                modifier = Modifier.weight(1f).padding(horizontal = 6.dp),
                                style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                            )
                            VerticalDivider(color = MaterialTheme.colorScheme.outlineVariant, modifier = Modifier.fillMaxHeight())
                            Text(
                                text = "${if (sumVariance >= 0) "+" else ""}${"%.2f".format(sumVariance)}%",
                                modifier = Modifier.weight(1f).padding(horizontal = 6.dp),
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = varianceColor(sumVariance, LocalNHAColors.current),
                                    fontWeight = FontWeight.SemiBold
                                )
                            )
                        }
                    }
                }
            }
        }
    }
}
