package com.example.ui.dialogs

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.model.MonthlyInspection
import com.example.data.model.PlannedActivity
import com.example.ui.components.LongForm

/** The Monthly Inspection Report's typed parts for [month]: next month's planned activities and the month's accident counts. */
@Composable
fun MonthlyInspectionDialog(month: String, initial: MonthlyInspection, onDismiss: () -> Unit, onSave: (MonthlyInspection) -> Unit) {
    // Always one empty row to type in, as on the website's sheet.
    val rows = remember { mutableStateListOf<PlannedActivity>().apply { addAll(initial.planned); add(PlannedActivity("", "")) } }
    var accidents by remember { mutableStateOf(initial.accidents) }
    var lostTime by remember { mutableStateOf(initial.lostTime) }
    val current = MonthlyInspection(rows.filter { it.description.isNotBlank() || it.target.isNotBlank() }.map { PlannedActivity(it.description.trim(), it.target.trim()) }, accidents.trim(), lostTime.trim())
    LongForm(
        title = "Inspection report – $month",
        dirty = current != initial,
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
    }
}
