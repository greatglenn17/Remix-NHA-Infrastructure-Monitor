package com.example.ui.dialogs

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.model.MonthlyInspection
import com.example.data.model.PlannedActivity
import com.example.data.model.WeeklyReport
import com.example.data.files.Attachments
import com.example.data.files.PhotoDetails
import coil.compose.AsyncImage
import com.example.ui.components.LongForm

/**
 * Creates or edits the Monthly Inspection Report for [month]: next month's planned activities, the month's accident counts
 * and the photos to print, chosen from the month's weekly reports ([weeks], in week order; none chosen to start).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MonthlyInspectionDialog(month: String, initial: MonthlyInspection, weeks: List<WeeklyReport>, onDismiss: () -> Unit, onSave: (MonthlyInspection) -> Unit) {
    // Always one empty row to type in, as on the website's sheet.
    val rows = remember { mutableStateListOf<PlannedActivity>().apply { addAll(initial.planned); add(PlannedActivity("", "")) } }
    var accidents by remember { mutableStateOf(initial.accidents) }
    var lostTime by remember { mutableStateOf(initial.lostTime) }
    val chosen = remember { mutableStateListOf<String>().apply { addAll(initial.photos) } }
    val weekPhotos = remember(weeks) { weeks.map { w -> w to Attachments.parseList(w.attachedPhotoUrlsJson).filterNot(Attachments::isPdf) } }
    val current = MonthlyInspection(
        rows.filter { it.description.isNotBlank() || it.target.isNotBlank() }.map { PlannedActivity(it.description.trim(), it.target.trim()) }, accidents.trim(), lostTime.trim(),
        // Week order, whatever order they were tapped in.
        weekPhotos.flatMap { it.second }.filter { it in chosen }.distinct()
    )
    LongForm(
        title = "Inspection report – $month",
        dirty = current != initial.copy(created = false),
        saveEnabled = true,
        saveTag = "save_monthly_inspection",
        onDismiss = onDismiss,
        onSave = { onSave(current) }
    ) {
        Text("Planned activities for next month", style = MaterialTheme.typography.titleSmall)
        rows.forEachIndexed { i, row ->
            OutlinedTextField(
                value = row.description, onValueChange = { rows[i] = row.copy(description = it); if (i == rows.lastIndex && it.isNotBlank()) rows.add(PlannedActivity("", "")) },
                label = { Text("${i + 1}. Description") }, modifier = Modifier.fillMaxWidth()
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = row.target, onValueChange = { rows[i] = row.copy(target = it) },
                    label = { Text("Target date / remarks") }, modifier = Modifier.weight(1f)
                )
                if (i < rows.lastIndex) IconButton(onClick = { rows.removeAt(i) }) { Icon(Icons.Default.Delete, contentDescription = "Remove activity ${i + 1}") }
            }
        }
        TextButton(onClick = { rows.add(PlannedActivity("", "")) }) {
            Icon(Icons.Default.Add, contentDescription = null)
            Text("Add activity")
        }
        Text("Safety / accident report", style = MaterialTheme.typography.titleSmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = accidents, onValueChange = { v -> accidents = v.filter(Char::isDigit) }, label = { Text("Accidents / incidents") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f)
            )
            OutlinedTextField(
                value = lostTime, onValueChange = { v -> lostTime = v.filter(Char::isDigit) }, label = { Text("Lost-time incidents") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f)
            )
        }
        Text("Left blank, the printed form leaves a line to write on.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text("Photos · ${current.photos.size} chosen", style = MaterialTheme.typography.titleSmall)
        if (weekPhotos.none { it.second.isNotEmpty() }) Text("No photos in this month's weekly reports.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        weekPhotos.filter { it.second.isNotEmpty() }.forEach { (week, refs) ->
            val details = remember(week.photoDetailsJson) { PhotoDetails.parse(week.photoDetailsJson) }
            Text("${week.reportingWeek} · ${refs.count { it in chosen }} of ${refs.size}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                refs.forEachIndexed { i, ref ->
                    val on = ref in chosen
                    val title = details[ref]?.title.orEmpty()
                    Box(
                        Modifier.size(96.dp).clip(RoundedCornerShape(8.dp))
                            .border(if (on) BorderStroke(3.dp, MaterialTheme.colorScheme.primary) else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), RoundedCornerShape(8.dp))
                            .background(MaterialTheme.colorScheme.surfaceVariant)
                            .toggleable(value = on, role = Role.Checkbox) { if (it) chosen.add(ref) else chosen.remove(ref) }
                            .semantics { contentDescription = title.ifBlank { "Photo ${i + 1}" } + ", " + week.reportingWeek }
                    ) {
                        AsyncImage(model = ref, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                        if (on) Icon(
                            Icons.Default.CheckCircle, contentDescription = null, tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.align(Alignment.TopStart).padding(4.dp).background(MaterialTheme.colorScheme.surface, RoundedCornerShape(50))
                        )
                    }
                }
            }
        }
    }
}
