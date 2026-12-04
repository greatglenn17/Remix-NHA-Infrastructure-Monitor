package com.example.ui.detail.tabs

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.EventBusy
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.example.data.model.DailyHourlyWeather
import com.example.data.model.PendingDocument
import com.example.data.model.Project
import com.example.data.model.UnworkableDeclaration
import com.example.util.BlueBookForms
import com.example.util.UnworkableDays
import com.example.util.UnworkableDays.Reason
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The Weather tab's month: the days the contractor declared unworkable (by letter or only by telling the engineer, for
 * rain or heat index), with the approved bar chart's planned work on them; a day is unworkable only when declared. With
 * [onSave], a tap on a day cycles it rain, heat index, none; Save keeps the month's declaration. The website's
 * unworkableBlock shows the same.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun UnworkableDaysCard(
    project: Project,
    documents: List<PendingDocument>,
    weather: List<DailyHourlyWeather>,
    declarations: List<UnworkableDeclaration>,
    month: YearMonth,
    onSave: ((List<UnworkableDays.Day>, String) -> Unit)?
) {
    val saved = UnworkableDays.declarationOf(declarations, month)
    val savedDays = remember(saved?.declaredDaysJson, month) { UnworkableDays.days(saved?.declaredDaysJson ?: "[]").filter { YearMonth.from(it.date) == month } }
    // The marks being made; they follow the saved declaration again once it changes (a save here, or one from another device).
    var days by remember(month, saved?.uuid, saved?.revision) { mutableStateOf(savedDays) }
    var notice by remember(month, saved?.uuid, saved?.revision) { mutableStateOf(saved?.notice.orEmpty()) }
    val dirty = days != savedDays || notice != saved?.notice.orEmpty()
    val m = remember(project, documents, days, month) {
        UnworkableDays.month(project, documents, UnworkableDeclaration(projectId = project.id, month = month.toString(), declaredDaysJson = UnworkableDays.daysJson(days)), month)
    }
    fun f2(v: Double?) = v?.let(UnworkableDays::pct2) ?: "-"

    OutlinedCard(modifier = Modifier.fillMaxWidth().padding(bottom = 16.dp)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.EventBusy, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(8.dp))
                Text("Unworkable days, ${UnworkableDays.monthLabel(month)}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            }
            Surface(
                color = MaterialTheme.colorScheme.surfaceVariant, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth()
            ) {
                Text(m.note, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(10.dp))
            }

            // The summary: days, their planned work, their share of the contract time.
            Column {
                SummaryRow("", "Days", "Planned work", "Contract time", head = true)
                SummaryRow("Declared by contractor", "${m.declared.days}", f2(m.declared.pct), f2(m.declared.time))
                SummaryRow("   for rain", "${m.rain.days}", f2(m.rain.pct), f2(m.rain.time))
                SummaryRow("   for heat index", "${m.heat.days}", f2(m.heat.pct), f2(m.heat.time))
                SummaryRow("Workable days", "${m.workable}", "", "")
            }
            if (m.items.isNotEmpty()) Column {
                Text("Planned work on the declared days", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                m.items.forEach { (name, p) -> SummaryRow(name, "", "", f2(p)) }
            }
            Text(
                "A day is unworkable only when the contractor declares it. " +
                    (if (m.declared.days > 0 && m.declared.pct == null) "No approved bar chart covers this month, so planned work is not shown." else "Its planned work is what the approved bar chart in force that day spreads over it.") +
                    (if (m.duration > 0) " Contract time: ${m.duration} c.d." else ""),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            if (onSave != null) Text(
                "Tap each day the contractor declared unworkable, by letter or by telling you: once for rain (✓), again for heat index (HI), again to clear.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            val log = remember(weather, month) { weather.filter { it.date.trim().startsWith("$month-") }.associateBy { it.date.trim() } }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for (n in 1..month.lengthOfMonth()) {
                    val date = month.atDay(n)
                    val reason = days.firstOrNull { it.date == date }?.reason
                    DayCell(
                        date, log[date.toString()]?.let(BlueBookForms::dayCode).orEmpty(), reason = reason,
                        onClick = onSave?.let {
                            {
                                val next = when (reason) { null -> Reason.RAIN; Reason.RAIN -> Reason.HEAT; Reason.HEAT -> null }
                                days = (days.filter { it.date != date } + listOfNotNull(next?.let { UnworkableDays.Day(date, it) })).sortedBy { it.date }
                            }
                        }
                    )
                }
            }
            Text(
                "F Fair · C Cloudy · RS Rain showers · R Rainy · S Stormy · ✓ declared for rain · HI declared for heat index",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            if (onSave != null) {
                OutlinedTextField(
                    value = notice, onValueChange = { notice = it }, singleLine = true,
                    label = { Text("How the contractor told you") },
                    placeholder = { Text("e.g. a letter, or a text to the PE") },
                    modifier = Modifier.fillMaxWidth()
                )
                Button(onClick = { onSave(days, notice.trim()) }, enabled = dirty, modifier = Modifier.align(Alignment.End)) { Text("Save declaration") }
            } else if (notice.isNotBlank()) {
                Text("How the contractor told us: $notice", style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun SummaryRow(label: String, days: String, planned: String, time: String, head: Boolean = false) {
    val color = if (head) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface
    val weight = if (head) FontWeight.SemiBold else FontWeight.Normal
    val style = MaterialTheme.typography.bodySmall
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = style, color = color, fontWeight = weight, modifier = Modifier.weight(2.2f))
        Text(days, style = style, color = color, fontWeight = weight, textAlign = TextAlign.End, modifier = Modifier.weight(0.7f))
        Text(planned, style = style, color = color, fontWeight = weight, textAlign = TextAlign.End, modifier = Modifier.weight(1.2f))
        Text(time, style = style, color = color, fontWeight = weight, textAlign = TextAlign.End, modifier = Modifier.weight(1.2f))
    }
}

private val SHORT = DateTimeFormatter.ofPattern("MMM d", Locale.US)

/** One day: its number, the weather of its work hours, and what was declared. */
@Composable
private fun DayCell(date: LocalDate, code: String, reason: Reason?, onClick: (() -> Unit)?) {
    val (bg, fg) = if (reason != null) MaterialTheme.colorScheme.primaryContainer to MaterialTheme.colorScheme.onPrimaryContainer
    else MaterialTheme.colorScheme.surfaceVariant to MaterialTheme.colorScheme.onSurfaceVariant
    val said = listOfNotNull(
        date.format(SHORT), code.takeIf { it.isNotEmpty() }?.let { "weather $it" },
        reason?.let { "declared for ${it.label.lowercase(Locale.US)}" } ?: "not declared"
    ).joinToString(", ")
    Surface(
        color = bg, contentColor = fg, shape = RoundedCornerShape(8.dp),
        modifier = Modifier
            .size(width = 44.dp, height = 56.dp)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .semantics(mergeDescendants = true) { contentDescription = said }
    ) {
        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            Text("${date.dayOfMonth}", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
            Text(code, style = MaterialTheme.typography.labelSmall)
            Text(when (reason) { Reason.RAIN -> "✓"; Reason.HEAT -> "HI"; null -> "" }, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
        }
    }
}
