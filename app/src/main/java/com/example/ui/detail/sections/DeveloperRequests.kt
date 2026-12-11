package com.example.ui.detail.sections

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.MoveToInbox
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.example.data.model.DeveloperRequest
import com.example.data.model.HOUSING_BILLING_TYPES
import com.example.data.model.ProjectPayment
import com.example.data.model.billingText
import com.example.data.model.billingUnitName
import com.example.data.model.requestBillingTypes
import com.example.ui.components.DateField
import com.example.ui.theme.LocalNHAColors
import com.example.util.ProjectAttention
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import com.example.ui.components.TextButton

/** Developer requests that lead to orders; the ones not yet packaged stand out. */
@Composable
fun DeveloperRequestsCard(
    requests: List<DeveloperRequest>,
    today: LocalDate,
    onAdd: (() -> Unit)?,
    onOpen: ((DeveloperRequest) -> Unit)?,
    modifier: Modifier,
    // The billings, to say whether a request for billing is billed yet.
    payments: List<ProjectPayment> = emptyList(),
    // The requirements checklist for packaging a request (anyone), and its memo (the Super Admin; null hides it).
    onChecklist: ((DeveloperRequest) -> Unit)? = null,
    onMemo: ((DeveloperRequest) -> Unit)? = null
) {
    val openFile = com.example.ui.components.rememberAttachmentOpener()
    SectionCard(
        "Developer requests",
        Icons.Default.MoveToInbox,
        modifier,
        action = onAdd?.let { add ->
            {
                TextButton(onClick = add, modifier = Modifier.testTag("add_developer_request_button")) {
                    Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Add request")
                }
            }
        }
    ) {
        if (requests.isEmpty()) EmptyLine("No requests from the developer.")
        requests.forEach { r ->
            val packaged = r.datePackaged.isNotBlank()
            val waiting = runCatching { ChronoUnit.DAYS.between(LocalDate.parse(r.dateReceived), today) }.getOrNull()
            LogEntry(
                r.requestType,
                if (packaged) MaterialTheme.colorScheme.onSurface else LocalNHAColors.current.watch,
                listOfNotNull(
                    if (r.requestType != ProjectAttention.BILLING_REQUEST) null
                    else r.billingText + " · " + (payments.firstOrNull { it.uuid == r.paymentUuid }?.let { "Billed, DV ${it.dvNo}" } ?: "Not yet billed (under Payments)"),
                    "Requested: ${r.dateRequested.ifBlank { "-" }}  ·  Received: ${r.dateReceived.ifBlank { "-" }}",
                    if (packaged) "Packaged: ${r.datePackaged}" else "NOT YET PACKAGED" + (waiting?.let { " · $it days since received" } ?: ""),
                    r.details
                ),
                onClick = onOpen?.let { open -> { open(r) } },
                trailing = {
                    Row {
                        onChecklist?.let { open ->
                            IconButton(onClick = { open(r) }, modifier = Modifier.testTag("developer_request_checklist_${r.id}")) {
                                Icon(Icons.Default.Checklist, contentDescription = "Checklist for packaging", tint = MaterialTheme.colorScheme.primary)
                            }
                        }
                        // A billing request's memo is its billing's, so it waits until a billing is saved from it.
                        val billed = r.requestType != ProjectAttention.BILLING_REQUEST || payments.any { it.uuid == r.paymentUuid }
                        if (onMemo != null && billed) {
                            IconButton(onClick = { onMemo(r) }, modifier = Modifier.testTag("developer_request_memo_${r.id}")) {
                                Icon(Icons.Default.Description, contentDescription = "Memo", tint = MaterialTheme.colorScheme.primary)
                            }
                        }
                        if (r.requestFileUrl.isNotBlank()) {
                            IconButton(onClick = { openFile(r.requestFileUrl) }, modifier = Modifier.testTag("developer_request_file_${r.id}")) {
                                Icon(Icons.Default.AttachFile, contentDescription = "Open the request letter", tint = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }
            )
        }
    }
}

/**
 * Adds or edits a developer request; [existing] null adds one. A new request also takes the details of the order it
 * asks for, and [onSave] gets that order's document name and remarks so it goes to Documents as Pending.
 * [documents] are the project's, for numbering a continuance.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun DeveloperRequestDialog(
    projectId: Long,
    existing: DeveloperRequest?,
    onDismiss: () -> Unit,
    onSave: (DeveloperRequest, order: Pair<String, String>?) -> Unit,
    onDelete: ((DeveloperRequest) -> Unit)?,
    documents: List<com.example.data.model.PendingDocument> = emptyList(),
    today: LocalDate = LocalDate.now(),
    workItems: List<String> = emptyList(),
    // A housing project bills its four types by lots or units; any other project its advance or a progress billing.
    isHousing: Boolean = true
) {
    val billedFor = requestBillingTypes(isHousing).let { if (existing == null || existing.billingType.isBlank() || existing.billingType in it) it else listOf(existing.billingType) + it }
    var type by remember { mutableStateOf(existing?.requestType ?: ProjectAttention.REQUEST_TYPES.first()) }
    var details by remember { mutableStateOf(existing?.details ?: "") }
    var requested by remember { mutableStateOf(existing?.dateRequested ?: "") }
    var received by remember { mutableStateOf(existing?.dateReceived ?: today.toString()) }
    var packaged by remember { mutableStateOf(existing?.datePackaged ?: "") }
    var requestFile by remember { mutableStateOf(existing?.requestFileUrl ?: "") }
    var billingType by remember { mutableStateOf(existing?.billingType?.ifBlank { null } ?: billedFor.first()) }
    var unitsText by remember { mutableStateOf(existing?.units?.takeIf { it > 0 }?.toString() ?: "") }
    var expanded by remember { mutableStateOf(false) }
    val order = remember { com.example.ui.dialogs.OrderFields() }
    // A request for billing asks for its date, what is billed and how many, and files no order.
    val billing = type == ProjectAttention.BILLING_REQUEST
    val units = unitsText.trim().takeIf { Regex("[1-9]\\d*").matches(it) }?.toIntOrNull()
    val byUnits = billingType in HOUSING_BILLING_TYPES
    val snapshot = listOf(type, details, requested, received, packaged, requestFile, billingType, unitsText) + order.snapshot()
    val initial = remember { snapshot }
    val close = com.example.ui.components.rememberDiscardGuard(snapshot != initial, onDismiss)
    AlertDialog(
        onDismissRequest = close,
        title = { Text(if (existing == null) "New developer request" else "Developer request") },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
                    OutlinedTextField(
                        value = type, onValueChange = {}, readOnly = true, label = { Text("Request for") },
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
                        modifier = Modifier.menuAnchor().fillMaxWidth()
                    )
                    ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                        ProjectAttention.REQUEST_TYPES.forEach { option ->
                            DropdownMenuItem(text = { Text(option) }, onClick = { type = option; expanded = false }, contentPadding = ExposedDropdownMenuDefaults.ItemContentPadding)
                        }
                    }
                }
                OutlinedTextField(value = details, onValueChange = { details = it }, label = { Text("Details (letter no., reason)") }, modifier = Modifier.fillMaxWidth())
                DateField(label = "Date of developer's request", value = requested, onValueChange = { requested = it }, clearable = true)
                DateField(label = "Date received by NHA", value = received, onValueChange = { received = it })
                DateField(label = "Date packaged (blank: not yet)", value = packaged, onValueChange = { packaged = it }, clearable = true)
                if (billing) {
                    Text("Billed for", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        billedFor.forEach { t ->
                            FilterChip(selected = t == billingType, onClick = { billingType = t }, label = { Text(t) }, modifier = Modifier.testTag("request_billing_type_$t"))
                        }
                    }
                    if (byUnits) OutlinedTextField(
                        value = unitsText, onValueChange = { unitsText = it }, label = { Text("Number of ${billingUnitName(billingType)}s") }, singleLine = true,
                        isError = unitsText.isNotBlank() && units == null, supportingText = { if (unitsText.isNotBlank() && units == null) Text("Enter a whole number") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth().testTag("request_billing_units")
                    )
                }
                Text("Developer's request letter", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
                LetterFileField("request", requestFile, "developer_request_file") { requestFile = it }
                if (existing == null && !billing) {
                    Text("Order requested", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
                    Text("Saved to Documents › $type as Pending.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    com.example.ui.dialogs.OrderFieldInputs(type, order, documents, workItems)
                }
                if (existing != null && onDelete != null) {
                    TextButton(onClick = { onDelete(existing) }) { Text("Delete request", color = LocalNHAColors.current.behind) }
                }
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, 
                enabled = received.isNotBlank() && if (billing) requested.isNotBlank() && (units != null || !byUnits) else existing != null || order.valid(type, documents),
                onClick = {
                    val base = existing ?: DeveloperRequest(projectId = projectId, requestType = type)
                    onSave(
                        base.copy(
                            requestType = type, details = details.trim(), dateRequested = requested, dateReceived = received, datePackaged = packaged, requestFileUrl = requestFile,
                            billingType = if (billing) billingType else "", units = if (billing && byUnits) units ?: 0 else 0
                        ),
                        if (existing == null && !billing) order.name(type, documents) to order.remarks(type) else null
                    )
                },
                modifier = Modifier.testTag("save_developer_request_button")
            ) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = close) { Text("Cancel") } }
    )
}
