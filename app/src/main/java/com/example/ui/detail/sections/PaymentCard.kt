package com.example.ui.detail.sections

import com.example.ui.theme.CardLift
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.data.model.ProjectPayment
import com.example.data.model.billedUnits
import com.example.data.model.isAdvance
import com.example.data.model.billingUnitName
import com.example.data.model.unitsText
import com.example.data.model.netAmount
import com.example.data.model.paidAmount
import com.example.ui.theme.LocalNHAColors
import com.example.util.ProjectSchedule
import com.example.utils.CurrencyFormatter

/** One billing (disbursement voucher); replaces a row of the old 820dp payments table. */
@Composable
fun PaymentCard(
    payment: ProjectPayment,
    onViewScan: () -> Unit,
    onAttachScan: () -> Unit,
    onDelete: () -> Unit,
    modifier: Modifier = Modifier,
    canEdit: Boolean = true,
    onEdit: () -> Unit = {},
    // For a community facility's advance payment: what is still to recoup of it.
    advanceLeft: Double? = null,
    // The memo recommending it for payment (the Super Admin only; null hides it).
    onMemo: (() -> Unit)? = null,
    // Its requirements checklist (ChecklistDialog); null hides it.
    onChecklist: (() -> Unit)? = null
) {
    val scheme = MaterialTheme.colorScheme
    val hasScan = payment.fileUrl.isNotBlank()
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = scheme.surface,
        border = BorderStroke(1.dp, scheme.outlineVariant),
        shadowElevation = CardLift,
        modifier = modifier.fillMaxWidth().testTag("payment_card_${payment.id}")
    ) {
        Column(modifier = Modifier.padding(start = 16.dp, top = 4.dp, bottom = 12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f).padding(top = 8.dp)) {
                    Text(
                        payment.name,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = scheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        "DV ${payment.dvNo.ifBlank { "N/A" }}",
                        // A reference number, not a measured figure: it stays in the text face.
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant
                    )
                    com.example.ui.components.PendingUploadMark(payment.uuid, Modifier.padding(top = 2.dp))
                }
                if (hasScan) {
                    IconButton(onClick = onViewScan) {
                        Icon(Icons.Default.AttachFile, contentDescription = "View scanned DV", tint = scheme.primary)
                    }
                }
                if (onChecklist != null) {
                    IconButton(onClick = onChecklist, modifier = Modifier.testTag("payment_checklist_${payment.id}")) {
                        Icon(Icons.Default.Checklist, contentDescription = "Checklist", tint = scheme.primary)
                    }
                }
                if (onMemo != null) {
                    IconButton(onClick = onMemo, modifier = Modifier.testTag("payment_memo_${payment.id}")) {
                        Icon(Icons.Default.Description, contentDescription = "Billing memo", tint = scheme.primary)
                    }
                }
                if (canEdit) PaymentMenu(hasScan, onEdit, onAttachScan, onDelete)
            }
            Column(modifier = Modifier.padding(end = 16.dp)) {
                Text(
                    "${ProjectSchedule.displayDate(payment.date.ifBlank { "-" })} · ${payment.periodCovered.ifBlank { "-" }}",
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 6.dp)
                )
                if (payment.isAdvance) {
                    val left = advanceLeft ?: 0.0
                    Field("Net amount", CurrencyFormatter.formatPhp(payment.grossAmount))
                    Field("Recouped so far", CurrencyFormatter.formatPhp(Math.round((payment.grossAmount - left) * 100) / 100.0))
                    Field("Left to recoup", if (left > 0) CurrencyFormatter.formatPhp(left) else "Fully recouped ✓")
                    return@Column
                }
                if (payment.billingType.isNotBlank()) Text(
                    "${payment.billingType} · ${unitsText(payment.billedUnits)} ${billingUnitName(payment.billingType)}${if (payment.billedUnits == 1.0) "" else "s"} × ${CurrencyFormatter.formatPhp(payment.unitPrice)}",
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 6.dp)
                )
                Field("Net amount", CurrencyFormatter.formatPhp(payment.paidAmount))
                if (payment.retentionPct > 0 || payment.paidAmount != payment.netAmount) Field("Gross amount", CurrencyFormatter.formatPhp(payment.grossAmount))
                if (payment.retentionPct > 0) Field("Retention (${payment.retentionPct.toInt()}%)", CurrencyFormatter.formatPhp(payment.grossAmount - payment.netAmount))
                listOf("Recoupment" to payment.recoupmentAmount, "VAT" to payment.vatAmount, "Withholding tax" to payment.withholdingAmount)
                    .forEach { (label, v) -> if (v != 0.0) Field(label, CurrencyFormatter.formatPhp(v)) }
                Field("Share of contract", "%.2f%%".format(payment.percentage))
                Field("Balance after", CurrencyFormatter.formatPhp(payment.balanceAmount))
                Field("Balance share", "%.2f%%".format(payment.balancePercentage))
            }
        }
    }
}

@Composable
private fun PaymentMenu(hasScan: Boolean, onEdit: () -> Unit, onAttachScan: () -> Unit, onDelete: () -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { open = true }) {
            Icon(Icons.Default.MoreVert, contentDescription = "More actions", tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(
                text = { Text("Edit") },
                leadingIcon = { Icon(Icons.Default.Edit, contentDescription = null) },
                onClick = { open = false; onEdit() }
            )
            DropdownMenuItem(
                text = { Text(if (hasScan) "Replace scan" else "Attach scan") },
                leadingIcon = { Icon(Icons.Default.UploadFile, contentDescription = null) },
                onClick = { open = false; onAttachScan() }
            )
            val red = LocalNHAColors.current.behind
            DropdownMenuItem(
                text = { Text("Delete", color = red) },
                leadingIcon = { Icon(Icons.Default.Delete, contentDescription = null, tint = red) },
                onClick = { open = false; onDelete() }
            )
        }
    }
}
