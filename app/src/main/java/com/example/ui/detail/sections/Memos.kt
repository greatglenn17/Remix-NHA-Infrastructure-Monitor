package com.example.ui.detail.sections

import android.content.Context
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.model.DeveloperRequest
import com.example.data.model.PendingDocument
import com.example.data.model.Project
import com.example.data.model.ProjectPayment
import com.example.data.model.UserAccount
import com.example.data.model.isAdvance
import com.example.ui.components.DateField
import com.example.util.BlueBookPrint
import com.example.util.MemoEngine
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentReference
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.google.firebase.functions.FirebaseFunctions
import com.google.firebase.functions.FirebaseFunctionsException
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.util.concurrent.TimeUnit

// The website's memos on the phone (web/memo.js through MemoEngine): the same Word files, the same signatories,
// saved per person in users/{uid}/memo, and the same AI draft (Cloud Function draftMemoJustification, Super Admin only).

private const val DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
private const val XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

/** The signed-in user's own document [name] under users/{uid}/[folder], or null when signed out. */
private fun userDoc(folder: String, name: String): DocumentReference? =
    FirebaseAuth.getInstance().currentUser?.uid?.let { FirebaseFirestore.getInstance().collection("users").document(it).collection(folder).document(name) }

private suspend fun DocumentReference?.read(): Map<String, Any?> = runCatching { this?.get()?.await()?.data }.getOrNull().orEmpty()

/** Saves [data] into the document, merged; the memo is made either way, so a failure is only logged by Firestore. */
private fun DocumentReference?.keep(data: Map<String, Any?>) { this?.set(data, SetOptions.merge()) }

/** A JSON string value as the engine returns it, e.g. "\"text\"". */
private fun jsonText(json: String): String = JSONArray("[$json]").optString(0)

/** Asks where to save a Word file (or, with [excel], an Excel file), then writes it there. */
@Composable
private fun rememberDocxSaver(excel: Boolean = false): (name: String, bytes: ByteArray) -> Unit {
    val context = LocalContext.current
    var pending by remember { mutableStateOf<ByteArray?>(null) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(if (excel) XLSX else DOCX)) { uri ->
        val bytes = pending
        pending = null
        if (uri != null) BlueBookPrint.save(context, uri, bytes, if (excel) "Excel file" else "Word file")
    }
    return { name, bytes -> pending = bytes; launcher.launch(BlueBookPrint.fileName(name, if (excel) "xlsx" else "docx")) }
}

/** The contract modes as (key, label) from the engine (memo.js CONTRACT_MODES). */
private fun contractModes(json: String): List<Pair<String, String>> = JSONArray(json).let { a -> (0 until a.length()).map { a.getJSONArray(it).let { p -> p.getString(0) to p.getString(1) } } }

/** How the project was contracted, kept for it with its memo settings: it picks the law a memo cites and the checklists. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ContractModeChips(modes: List<Pair<String, String>>, mode: String, onPick: (String) -> Unit) {
    Text("Contract mode (kept for this project)", style = MaterialTheme.typography.labelMedium)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        modes.forEach { (key, label) -> FilterChip(selected = mode == key, onClick = { if (mode != key) onPick(key) }, label = { Text(label) }, modifier = Modifier.testTag("contract_mode_$key")) }
    }
}

/** One signatory's name, position and office; the General Manager prints with no office (GLENN, 2026-12-09). */
private class Signer(val role: String, val label: String, name: String, position: String, office: String) {
    var name by mutableStateOf(name)
    var position by mutableStateOf(position)
    var office by mutableStateOf(office)
    fun json() = JSONObject().put("name", name.trim()).put("position", position.trim()).put("office", if (role == "gm") "" else office.trim())
    fun saved() = mapOf("name" to name.trim(), "position" to position.trim(), "office" to if (role == "gm") "" else office.trim())
}

/** The signers of a memo from the engine's [rows] ([role, label, position, office]), filled from what this person kept. */
private fun signers(rows: JSONArray, kept: Map<String, Any?>, project: Project): List<Signer> = (0 until rows.length()).map { i ->
    val row = rows.getJSONArray(i)
    val role = row.getString(0)
    val saved = kept[role] as? Map<*, *>
    fun field(key: String, start: String) = (saved?.get(key) as? String)?.takeIf { it.isNotBlank() } ?: start
    Signer(role, row.getString(1), field("name", ""), field("position", row.optString(2)), field("office", row.optString(3).ifBlank { project.implementingOffice }))
}

@Composable
private fun SignerFields(s: Signer) {
    Text(s.label, style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 8.dp))
    OutlinedTextField(s.name, { s.name = it }, label = { Text("Name") }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("memo_signer_${s.role}_name"))
    OutlinedTextField(s.position, { s.position = it }, label = { Text("Position") }, singleLine = true, modifier = Modifier.fillMaxWidth())
    if (s.role != "gm") OutlinedTextField(s.office, { s.office = it }, label = { Text("Office") }, singleLine = true, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun Loading(text: String) = Row(verticalAlignment = Alignment.CenterVertically) {
    CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
    Spacer(Modifier.width(12.dp))
    Text(text, style = MaterialTheme.typography.bodyMedium)
}

/** The requirements checklist of developer request [request]: [ChecklistDialog]. */
@Composable
fun RequestChecklistDialog(project: Project, documents: List<PendingDocument>, payments: List<ProjectPayment>, request: DeveloperRequest, onDismiss: () -> Unit) =
    ChecklistDialog(project, documents, payments, request, request.requestType, onDismiss)

/**
 * The requirements checklist for [subject], a [DeveloperRequest] or a [ProjectPayment] (a billing), as a guide for
 * packaging it (GLENN, 2026-12-09: never listed in the memo): MC 2022-083 Annex G for an order, the office's CBIA,
 * bid-out or infrastructure / community facility checklists for a billing (web/checklists.js checklistsFor). The
 * ticks are the person's own, in users/{uid}/checklists/{uuid}, as on the website.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChecklistDialog(project: Project, documents: List<PendingDocument>, payments: List<ProjectPayment>, subject: Any, title: String, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var printing by remember { mutableStateOf(false) }
    val uuid = (subject as? ProjectPayment)?.uuid ?: (subject as DeveloperRequest).uuid
    val kept = remember(uuid) { userDoc("checklists", uuid) }
    var record by remember { mutableStateOf<JSONObject?>(null) }
    var lists by remember { mutableStateOf<JSONArray?>(null) }
    var failed by remember { mutableStateOf(false) }
    var listId by remember { mutableStateOf("") }
    val ticks = remember { mutableStateListOf<String>() }
    // The names typed for the printed form's signers, kept per person for each set of signers, as on the website.
    val namesDoc = remember { userDoc("memo", "checklist-names") }
    val typed = remember { mutableStateMapOf<String, List<String>>() }
    LaunchedEffect(uuid) {
        runCatching {
            val r = if (subject is ProjectPayment) JSONObject(MemoEngine.call(context, "billingAsRequest", MemoEngine.web(subject))) else MemoEngine.web(subject)
            // A housing billing's checklists follow the project's contract mode: CBIA's, or the bid-out ones.
            val webProject = MemoEngine.web(project)
            val mode = jsonText(MemoEngine.call(context, "contractMode", JSONObject(userDoc("memo", "contractor-${project.projectUuid}").read()), webProject))
            val found = JSONObject(MemoEngine.call(context, "checklists", r, webProject, mode == "CBIA", MemoEngine.web(payments), MemoEngine.web(documents)))
            record = r
            namesDoc.read().forEach { (k, v) -> typed[k] = (v as? List<*>).orEmpty().map { it?.toString().orEmpty() } }
            val saved = kept.read()
            val all = found.getJSONArray("lists")
            val ids = (0 until all.length()).map { all.getJSONObject(it).getString("id") }
            listId = (saved["list"] as? String)?.takeIf { it in ids } ?: found.getString("first")
            ticks.addAll((saved["ticks"] as? List<*>).orEmpty().filterIsInstance<String>())
            lists = all
        }.onFailure { failed = true }
    }
    val list = lists?.let { all -> (0 until all.length()).map { all.getJSONObject(it) }.firstOrNull { it.getString("id") == listId } }
    val items = list?.getJSONArray("items")?.let { a -> (0 until a.length()).map { a.getJSONArray(it) } }.orEmpty()
    val signerKind = list?.optJSONObject("signers")?.optString("kind").orEmpty()
    val signerLabels = list?.optJSONObject("signers")?.optJSONArray("labels")?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty()
    fun keepAll() {
        kept.keep(mapOf("list" to listId, "ticks" to ticks.toList()))
        namesDoc.keep(typed.toMap())
    }
    var expanded by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Checklist: $title") },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
                when {
                    failed -> Text("The checklist could not be opened. Try again.")
                    lists == null -> Loading("Opening the checklist…")
                    else -> {
                        val all = lists!!
                        if (all.length() > 1) {
                            ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
                                OutlinedTextField(
                                    value = list?.getString("title").orEmpty(), onValueChange = {}, readOnly = true, label = { Text("Checklist") },
                                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
                                    modifier = Modifier.menuAnchor().fillMaxWidth()
                                )
                                ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                                    (0 until all.length()).map { all.getJSONObject(it) }.forEach { c ->
                                        DropdownMenuItem(text = { Text(c.getString("title")) }, onClick = { listId = c.getString("id"); expanded = false })
                                    }
                                }
                            }
                        } else Text(list?.getString("title").orEmpty(), fontWeight = FontWeight.SemiBold)
                        Text(
                            "${items.count { it.getString(0) in ticks }} of ${items.size} ticked. A guide for packaging it; it is not listed in the memo. Print gives the checklist's own form.",
                            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(vertical = 8.dp)
                        )
                        var group = ""
                        items.forEach { item ->
                            val key = item.getString(0)
                            if (item.getString(1) != group) {
                                group = item.getString(1)
                                Text(group, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 10.dp, bottom = 2.dp))
                            }
                            Row(verticalAlignment = Alignment.Top, modifier = Modifier.fillMaxWidth()) {
                                Checkbox(checked = key in ticks, onCheckedChange = { on -> if (on) ticks.add(key) else ticks.remove(key) }, modifier = Modifier.testTag("checklist_item_$key"))
                                Text(item.getString(2), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 12.dp))
                            }
                        }
                        Text("Names on the printed form", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 12.dp))
                        signerLabels.forEachIndexed { i, label ->
                            val now = typed[signerKind].orEmpty()
                            OutlinedTextField(
                                value = now.getOrNull(i).orEmpty(), singleLine = true, label = { Text(label) },
                                onValueChange = { v -> typed[signerKind] = List(maxOf(now.size, signerLabels.size)) { j -> if (j == i) v else now.getOrNull(j).orEmpty() } },
                                modifier = Modifier.fillMaxWidth().testTag("checklist_name_$i")
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, enabled = lists != null, onClick = {
                keepAll()
                onDismiss()
            }, modifier = Modifier.testTag("save_checklist_button")) { Text("Save ticks") }
        },
        dismissButton = {
            Row {
                TextButton(onClick = onDismiss) { Text("Close") }
                // GLENN: the checklist prints on its circular's form, the ticks marked; Prepared by is the memos' preparer.
                TextButton(enabled = lists != null && !printing, onClick = {
                    keepAll()
                    printing = true
                    scope.launch {
                        runCatching {
                            val preparer = ((userDoc("memo", "signatories").read()["prepared"] as? Map<*, *>)?.get("name") as? String)?.ifBlank { null }
                                ?: FirebaseAuth.getInstance().currentUser?.displayName.orEmpty()
                            val html = jsonText(MemoEngine.call(context, "checklistPage", record, MemoEngine.web(project), MemoEngine.web(documents),
                                listId, JSONArray(ticks.toList()), preparer, JSONArray(typed[signerKind].orEmpty().map { it.trim() })))
                            BlueBookPrint.print(context, "Checklist - $title", html)
                        }.onFailure { Toast.makeText(context, "The checklist could not be printed. Try again.", Toast.LENGTH_LONG).show() }
                        printing = false
                    }
                }, modifier = Modifier.testTag("print_checklist_button")) { Text("Print") }
            }
        }
    )
}

/**
 * The memo recommending the order [request] asks for (a WSO, CWSO, WRO, CTE or VO in [documents]) for approval, and
 * for a CTE or VO the letter to the contractor: the website's memo form (web/app.js memoForm) on the phone.
 */
@Composable
fun OrderMemoDialog(project: Project, documents: List<PendingDocument>, request: DeveloperRequest, user: UserAccount, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val save = rememberDocxSaver()
    val saveExcel = rememberDocxSaver(excel = true)
    val prefs = remember { context.getSharedPreferences("memo", Context.MODE_PRIVATE) }
    val webProject = remember(project) { MemoEngine.web(project) }
    val docs = remember(documents) { MemoEngine.web(documents) }
    val names = remember { userDoc("memo", "signatories") }
    val addresseeDoc = remember(project.projectUuid) { userDoc("memo", "contractor-${project.projectUuid}") }

    var state by remember { mutableStateOf("loading") } // loading, none, failed, ready
    var order by remember { mutableStateOf<JSONObject?>(null) }
    var memo by remember { mutableStateOf<JSONObject?>(null) }
    var people by remember { mutableStateOf<List<Signer>>(emptyList()) }
    var letterRef by remember { mutableStateOf("") }
    var date by remember { mutableStateOf(LocalDate.now().toString()) }
    var letterDate by remember { mutableStateOf(request.dateRequested) }
    var notes by remember { mutableStateOf("") }
    var justification by remember { mutableStateOf("") }
    var affected by remember { mutableStateOf("") }
    var recommendation by remember { mutableStateOf("") }
    var toName by remember { mutableStateOf("") }
    var toPosition by remember { mutableStateOf("") }
    var toSalutation by remember { mutableStateOf("Dear Sir/Madam:") }
    var toAddress by remember { mutableStateOf("") }
    var mode by remember { mutableStateOf("") }
    var modes by remember { mutableStateOf<List<Pair<String, String>>>(emptyList()) }
    var model by remember { mutableStateOf(prefs.getString("model", null) ?: "claude-sonnet-5-5") }
    var effort by remember { mutableStateOf(prefs.getString("effort", null) ?: "medium") }
    var aiNote by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    suspend fun draft(letter: String) = JSONObject(MemoEngine.call(context, "orderMemo", webProject, docs, order, letter, mode))
    // A new letter date or contract mode redrafts the justification, unless it was already edited.
    fun redraft() = scope.launch { runCatching { draft(letterDate) }.getOrNull()?.let { next -> if (justification == memo?.optString("justification")) justification = next.optString("justification"); memo = next } }
    LaunchedEffect(request.uuid) {
        runCatching {
            val found = MemoEngine.call(context, "orderOfRequest", MemoEngine.web(request), docs)
            if (found == "null") { state = "none"; return@runCatching }
            order = JSONObject(found)
            val to = addresseeDoc.read()
            modes = contractModes(MemoEngine.call(context, "contractModes"))
            mode = jsonText(MemoEngine.call(context, "contractMode", JSONObject(to), webProject))
            val m = draft(letterDate)
            val kept = names.read()
            val prepared = (kept["prepared"] as? Map<*, *>)
            people = listOf(Signer("prepared", "Prepared by", (prepared?.get("name") as? String)?.ifBlank { null } ?: user.name,
                (prepared?.get("position") as? String)?.ifBlank { null } ?: user.title, (prepared?.get("office") as? String)?.ifBlank { null } ?: user.office)) +
                signers(m.getJSONArray("signers"), kept, project)
            toName = to["name"] as? String ?: ""
            toPosition = to["position"] as? String ?: ""
            toSalutation = (to["salutation"] as? String)?.ifBlank { null } ?: toSalutation
            toAddress = to["address"] as? String ?: ""
            letterRef = request.requestFileUrl.takeIf { it.isNotBlank() && MemoEngine.call(context, "uploaded", it) == "true" }.orEmpty()
            justification = m.optString("justification")
            affected = m.optString("affected")
            recommendation = m.optString("recommendation")
            aiNote = if (letterRef.isNotBlank()) "Reads the contractor's letter attached to this request, and the records."
                else "No uploaded letter on this request: the AI works from the records only."
            memo = m
            state = "ready"
        }.onFailure { state = "failed" }
    }
    val m = memo
    val hasLetter = m?.has("letter") == true
    // A suspension, continuance or resumption has a notice to the contractor (Excel), with the memo's signatories.
    val hasNotice = m?.optJSONObject("notice") != null

    /** Makes and saves [what]: "memo", "letter" or "notice". */
    fun download(what: String) {
        if (m == null) return
        if (what != "memo" && toName.isBlank()) { error = "Type who the $what is addressed to."; return }
        busy = true; error = ""
        scope.launch {
            runCatching {
                val edited = JSONObject(m.toString()).put("justification", justification).put("affected", affected).put("recommendation", recommendation)
                val sig = JSONObject().apply { people.forEach { put(it.role, it.json()) } }
                val to = JSONObject().put("name", toName.trim()).put("position", toPosition.trim()).put("salutation", toSalutation.trim()).put("address", toAddress.trim())
                val base64 = jsonText(when (what) {
                    "letter" -> MemoEngine.call(context, "letterDocx", edited, date, to, sig, project.contractor)
                    "notice" -> MemoEngine.call(context, "noticeXlsx", edited, date, to, sig, project.contractor, webProject)
                    else -> MemoEngine.call(context, "memoDocx", edited, date, sig)
                })
                val bytes = android.util.Base64.decode(base64, android.util.Base64.DEFAULT)
                if (what == "notice") saveExcel("Notice - ${m.getString("fileName")}", bytes)
                else save("${if (what == "letter") "Letter - " else ""}${m.getString("fileName")}", bytes)
                names.keep(people.associate { it.role to it.saved() })
                addresseeDoc.keep(mapOf("contractMode" to mode) + if (hasLetter || hasNotice) mapOf("name" to toName.trim(), "position" to toPosition.trim(), "salutation" to toSalutation.trim(), "address" to toAddress.trim()) else emptyMap())
            }.onFailure { error = if (what == "notice") "The Excel file could not be made. Try again." else "The Word file could not be made. Try again." }
            busy = false
        }
    }

    fun draftWithAi() {
        val m0 = memo ?: return
        busy = true; aiNote = "Drafting… this takes up to a minute."
        scope.launch {
            try {
                val facts = jsonText(MemoEngine.call(context, "facts", webProject, docs, order, letterDate))
                val data = hashMapOf<String, Any>("kind" to m0.getString("kind"), "facts" to facts, "model" to model, "effort" to effort, "notes" to notes.trim())
                if (letterRef.isNotBlank()) data["letterRef"] = letterRef
                val result = FirebaseFunctions.getInstance("asia-southeast1").getHttpsCallable("draftMemoJustification")
                    .apply { setTimeout(130, TimeUnit.SECONDS) }.call(data).await().getData() as? Map<*, *>
                justification = result?.get("justification") as? String ?: justification
                val unconfirmed = (result?.get("unconfirmed") as? List<*>).orEmpty().map { it.toString() }
                aiNote = if (unconfirmed.isNotEmpty()) "Check these before you sign: ${unconfirmed.joinToString("; ")}" else "Drafted by AI from the letter and the records. Check it before you sign."
            } catch (e: Exception) {
                aiNote = if (e is FirebaseFunctionsException && e.code != FirebaseFunctionsException.Code.INTERNAL && !e.message.isNullOrBlank()) e.message!!
                    else "The AI draft could not be made. The draft from the records is still there."
            } finally {
                busy = false
            }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(m?.optString("long")?.let { "Memo: $it" } ?: "Memo") },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                when (state) {
                    "loading" -> Loading("Drafting the memo from the records…")
                    "none" -> Text("The order this request asks for is not in Documents yet. Add it there, then make the memo.")
                    "failed" -> Text("The memo could not be drafted. Try again.")
                    else -> if (m != null) {
                        Text(m.optString("note"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        DateField(label = "Date of the memo", value = date, onValueChange = { date = it })
                        DateField(label = "Date of the contractor's letter", value = letterDate, clearable = true, onValueChange = { new -> letterDate = new; redraft() })
                        ContractModeChips(modes, mode) { mode = it; redraft() }
                        OutlinedTextField(
                            notes, { notes = it.take(4000) }, minLines = 2,
                            label = { Text("Project Engineer's Insight (optional): what the letter does not say") },
                            modifier = Modifier.fillMaxWidth().testTag("memo_insight")
                        )
                        Text("AI model", style = MaterialTheme.typography.labelMedium)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("claude-sonnet-5-5" to "Sonnet 5.5", "claude-opus-5-5" to "Opus 5.5").forEach { (id, label) ->
                                FilterChip(selected = model == id, onClick = { model = id; prefs.edit().putString("model", id).apply() }, label = { Text(label) })
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("medium" to "Medium effort", "high" to "High effort").forEach { (id, label) ->
                                FilterChip(selected = effort == id, onClick = { effort = id; prefs.edit().putString("effort", id).apply() }, label = { Text(label) })
                            }
                        }
                        OutlinedButton(onClick = { draftWithAi() }, enabled = !busy, shape = MaterialTheme.shapes.small, modifier = Modifier.testTag("memo_ai_button")) { Text("Draft with AI") }
                        Text(aiNote, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        OutlinedTextField(justification, { justification = it }, minLines = 6, label = { Text("Justification: check and complete it") }, modifier = Modifier.fillMaxWidth().testTag("memo_justification"))
                        if (m.optString("affected").isNotBlank()) OutlinedTextField(affected, { affected = it }, minLines = 2, label = { Text("Number of affected housing units") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(recommendation, { recommendation = it }, minLines = 3, label = { Text("Recommendation") }, modifier = Modifier.fillMaxWidth())
                        Text("Signatories", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 8.dp))
                        people.forEach { SignerFields(it) }
                        if (hasLetter || hasNotice) {
                            Text(if (hasLetter) "Letter to the contractor (signed by the approver)" else "Notice to the contractor (with the memo's signatories)", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 8.dp))
                            OutlinedTextField(toName, { toName = it }, label = { Text("Addressed to") }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("memo_to_name"))
                            OutlinedTextField(toPosition, { toPosition = it }, label = { Text("Position") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            if (hasLetter) OutlinedTextField(toSalutation, { toSalutation = it }, label = { Text("Salutation") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            OutlinedTextField(toAddress, { toAddress = it }, minLines = 2, label = { Text("Address of ${project.contractor.ifBlank { "the contractor" }}") }, modifier = Modifier.fillMaxWidth())
                            if (hasLetter) OutlinedButton(onClick = { download("letter") }, enabled = !busy, shape = MaterialTheme.shapes.small, modifier = Modifier.fillMaxWidth()) { Text("Download letter") }
                            if (hasNotice) OutlinedButton(onClick = { download("notice") }, enabled = !busy, shape = MaterialTheme.shapes.small, modifier = Modifier.fillMaxWidth().testTag("download_notice_button")) { Text("Download notice (Excel)") }
                        }
                        if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        },
        confirmButton = {
            if (m != null) Button(onClick = { download("memo") }, enabled = !busy, shape = MaterialTheme.shapes.small, modifier = Modifier.testTag("download_memo_button")) { Text("Download memo") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Close") } }
    )
}

/**
 * The memo recommending [payment] (a saved billing) for payment: the website's billing memo form (web/app.js
 * billingMemoForm). The contract mode and the notarized date are kept per project, as on the website.
 */
@Composable
fun BillingMemoDialog(project: Project, documents: List<PendingDocument>, payment: ProjectPayment, payments: List<ProjectPayment>, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val save = rememberDocxSaver()
    val webProject = remember(project) { MemoEngine.web(project) }
    val docs = remember(documents) { MemoEngine.web(documents) }
    val webPayments = remember(payments) { MemoEngine.web(payments) }
    val webPayment = remember(payment) { MemoEngine.web(payment) }
    val names = remember { userDoc("memo", "signatories") }
    val projectDoc = remember(project.projectUuid) { userDoc("memo", "contractor-${project.projectUuid}") }

    var state by remember { mutableStateOf("loading") }
    var memo by remember { mutableStateOf<JSONObject?>(null) }
    var people by remember { mutableStateOf<List<Signer>>(emptyList()) }
    var date by remember { mutableStateOf(LocalDate.now().toString()) }
    // The project's contract mode: CBIA bills on its MOA, a bid contract under its law (R.A. 9184 or R.A. 12009).
    var mode by remember { mutableStateOf("R.A. 9184") }
    var modes by remember { mutableStateOf<List<Pair<String, String>>>(emptyList()) }
    val cbia = mode == "CBIA"
    val law = if (cbia) "R.A. 9184" else mode
    var notarized by remember { mutableStateOf("") }
    var subject by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    var keptNotarized by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    suspend fun notarizedFor(on: Boolean) = jsonText(MemoEngine.call(context, "notarizedOf", docs, on)).ifBlank { keptNotarized }
    suspend fun draft() = JSONObject(MemoEngine.call(context, "billingMemo", JSONObject()
        .put("project", webProject).put("docs", docs).put("payment", webPayment).put("payments", webPayments)
        .put("cbia", mode == "CBIA").put("notarized", notarized).put("law", if (mode == "CBIA") "R.A. 9184" else mode)))
    // A new contract mode or date redrafts the subject and body, unless they were edited.
    fun redraft() = scope.launch {
        runCatching { draft() }.getOrNull()?.let { next ->
            if (subject == memo?.optString("subject")) subject = next.optString("subject")
            if (body == memo?.optString("body")) body = next.optString("body")
            memo = next
        }
    }
    LaunchedEffect(payment.uuid) {
        runCatching {
            val kept = projectDoc.read()
            keptNotarized = kept["notarized"] as? String ?: ""
            modes = contractModes(MemoEngine.call(context, "contractModes"))
            // An advance is never CBIA's: one with no mode picked yet starts as a bid contract.
            val picked = kept["contractMode"] != null || kept["billingCbia"] != null
            mode = if (!picked && payment.isAdvance) "R.A. 9184" else jsonText(MemoEngine.call(context, "contractMode", JSONObject(kept), webProject))
            notarized = notarizedFor(mode == "CBIA")
            val m = draft()
            people = signers(m.getJSONArray("signers"), names.read(), project)
            subject = m.optString("subject")
            body = m.optString("body")
            memo = m
            state = "ready"
        }.onFailure { state = "failed" }
    }
    val m = memo

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Billing memo: ${payment.name.ifBlank { payment.billingType.ifBlank { "Billing" } }}") },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                when {
                    state == "loading" -> Loading("Drafting the memo from the billing…")
                    state == "failed" || m == null -> Text("The memo could not be drafted. Try again.")
                    else -> {
                        Text(m.optString("note"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        DateField(label = "Date of the memo", value = date, onValueChange = { date = it })
                        ContractModeChips(modes, mode) { next ->
                            scope.launch {
                                // CBIA's MOA or a contract: the other document's date, unless the date was typed over.
                                val was = mode == "CBIA"
                                val on = next == "CBIA"
                                if (on != was && notarized == notarizedFor(was)) notarized = notarizedFor(on)
                                mode = next
                                redraft()
                            }
                        }
                        DateField(label = if (cbia) "Date of the notarized MOA" else "Date the contract was notarized", value = notarized, clearable = true, onValueChange = { notarized = it; redraft() })
                        OutlinedTextField(subject, { subject = it }, minLines = 2, label = { Text("Subject") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(body, { body = it }, minLines = 8, label = { Text("Body: a blank line starts a paragraph; text between ** prints in bold") }, modifier = Modifier.fillMaxWidth().testTag("billing_memo_body"))
                        Text("Signatories", style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(top = 8.dp))
                        people.forEach { SignerFields(it) }
                        if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        },
        confirmButton = {
            if (m != null) Button(enabled = !busy, shape = MaterialTheme.shapes.small, modifier = Modifier.testTag("download_billing_memo_button"), onClick = {
                busy = true; error = ""
                scope.launch {
                    runCatching {
                        val edited = JSONObject(m.toString()).put("subject", subject.trim()).put("body", body)
                        val sig = JSONObject().apply { people.forEach { put(it.role, it.json()) } }
                        val base64 = jsonText(MemoEngine.call(context, "memoDocx", edited, date, sig))
                        save(m.getString("fileName"), android.util.Base64.decode(base64, android.util.Base64.DEFAULT))
                        names.keep(people.associate { it.role to it.saved() })
                        // billingCbia and billingLaw too, for an app before the contract mode.
                        projectDoc.keep(mapOf("contractMode" to mode, "billingCbia" to cbia, "notarized" to notarized, "billingLaw" to law))
                    }.onFailure { error = "The Word file could not be made. Try again." }
                    busy = false
                }
            }) { Text("Download memo") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Close") } }
    )
}
