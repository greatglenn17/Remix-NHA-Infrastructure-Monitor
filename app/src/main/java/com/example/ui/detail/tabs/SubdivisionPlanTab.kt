package com.example.ui.detail.tabs

import com.example.ui.theme.NHAColors
import com.example.ui.theme.LocalNHAColors
import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.ui.platform.testTag
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.KeyboardType
import com.example.util.BlockNumbering
import androidx.compose.runtime.*
import androidx.compose.animation.core.Animatable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.model.Project
import com.example.data.model.SdpLot
import com.example.data.model.SdpLotInspection
import com.example.data.model.SdpLotProgress
import com.example.data.model.SdpPlan
import com.example.data.model.SdpRoad
import com.example.data.model.UserRole
import com.example.data.model.LOT_USES
import com.example.data.model.NUMBERED_LOT_BLOCKS
import com.example.data.model.anyBilled
import com.example.data.model.billingLabel
import com.example.data.model.isUnassigned
import com.example.data.model.label
import com.example.data.model.m1Billed
import com.example.data.model.m2Billed
import com.example.data.model.isRoadLot
import com.example.data.model.isSaleable
import com.example.data.model.use
import com.example.data.model.hasPermission
import com.example.ui.components.LongForm
import com.example.ui.theme.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.io.File
import java.text.SimpleDateFormat
import java.util.Locale
import com.example.ui.components.TextButton

private data class NormalizedRect(
    val minX: Float,
    val minY: Float,
    val maxX: Float,
    val maxY: Float
) {
    fun intersects(other: NormalizedRect): Boolean {
        return minX <= other.maxX && maxX >= other.minX && minY <= other.maxY && maxY >= other.minY
    }
    fun contains(pt: Offset): Boolean {
        return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY
    }
}

private data class ParsedSdpLot(
    val lot: SdpLot,
    val polygon: List<Offset>,
    val bounds: NormalizedRect,
    val centroid: Offset
)

private data class ParsedSdpRoad(
    val road: SdpRoad,
    val polyline: List<Offset>,
    val bounds: NormalizedRect
)

enum class SdpInteractionMode {
    MONITORING,
    DIGITIZING_LOT,
    DIGITIZING_ROAD,
    // Tap inside a lot the detector missed; the app traces its outline from the PDF.
    TAP_ADD_LOT,
    EDITING_LOT,
    EDITING_ROAD
}
/** Same bands as [lotProgressFill]. */
val LOT_PROGRESS_FILTERS = listOf("ALL") + com.example.util.SdpSummary.BANDS

fun isLotMatchingFilter(
    lot: SdpLot,
    query: String,
    progressFilter: String,
    billingFilter: String,
    completionFilter: String,
    progressMap: Map<Long, SdpLotProgress>
): Boolean {
    val progress = progressMap[lot.id]
    
    if (query.isNotBlank()) {
        val q = query.trim().lowercase()
        val key = "b${lot.blockNumber}-l${lot.lotNumber}".lowercase()
        val keyNoDash = "b${lot.blockNumber}l${lot.lotNumber}".lowercase()
        val block = "block ${lot.blockNumber}".lowercase()
        val lotStr = "lot ${lot.lotNumber}".lowercase()
        val unit = lot.housingUnitNumber.lowercase()
        val matchesQuery = if (lot.isUnassigned) lot.label.lowercase().contains(q) || unit.contains(q)
            else key.contains(q) || keyNoDash.contains(q) || block.contains(q) || lotStr.contains(q) || unit.contains(q)
        if (!matchesQuery) return false
    }

    when (billingFilter) {
        "M1 BILLED" -> if (!progress.m1Billed) return false
        "M2 BILLED" -> if (!progress.m2Billed) return false
        "NOT BILLED" -> if (progress.anyBilled) return false
    }

    if (completionFilter != "ALL") {
        val isComp = (progress?.physicalProgress ?: 0) >= 100
        if (completionFilter == "COMPLETED" && !isComp) return false
        if (completionFilter == "INCOMPLETE" && isComp) return false
    }

    if (progressFilter != "ALL") {
        if (com.example.util.SdpSummary.BANDS.indexOf(progressFilter) != com.example.util.SdpSummary.band(progress?.physicalProgress ?: 0)) return false
    }

    return true
}

/** Not yet started (0%) red, 1-25% pink, 26-50% orange, 51-75% yellow, 76-99% blue, 100% (RFO) green. */
fun lotProgressFill(progress: Int, nha: NHAColors): Color =
    listOf(nha.behind, nha.progressQuarter1, nha.progressQuarter2, nha.progressQuarter3, nha.progressQuarter4, nha.onTrack)[com.example.util.SdpSummary.band(progress)]

/** Road lots: red not completed, yellow concreting, green completed. */
fun roadLotFill(progress: Int, nha: NHAColors): Color = listOf(nha.behind, nha.progressQuarter3, nha.onTrack)[com.example.util.SdpSummary.roadState(progress)]

/** A lot's colour on the plan; lots that are not built on stay neutral. */
fun lotFill(lot: SdpLot, progress: Int, nha: NHAColors): Color = when {
    lot.isRoadLot -> roadLotFill(progress, nha)
    lot.isSaleable -> lotProgressFill(progress, nha)
    else -> nha.neutral
}

@Composable
fun getLotProgressFillColor(progress: Int): Color = lotProgressFill(progress, LocalNHAColors.current)

// --- GEOMETRY & MATH UTILITIES ---
fun normalizedToJson(points: List<Offset>): String {
    val array = JSONArray()
    for (pt in points) {
        val ptArray = JSONArray()
        ptArray.put(pt.x.toDouble())
        ptArray.put(pt.y.toDouble())
        array.put(ptArray)
    }
    return array.toString()
}

fun jsonToNormalized(json: String): List<Offset> {
    val result = mutableListOf<Offset>()
    try {
        val array = JSONArray(json)
        for (i in 0 until array.length()) {
            val ptArray = array.getJSONArray(i)
            val x = ptArray.getDouble(0).toFloat()
            val y = ptArray.getDouble(1).toFloat()
            result.add(Offset(x, y))
        }
    } catch (e: Exception) {
        e.printStackTrace()
    }
    return result
}

fun distToSegment(p: Offset, v: Offset, w: Offset): Float {
    val l2 = (v.x - w.x) * (v.x - w.x) + (v.y - w.y) * (v.y - w.y)
    if (l2 == 0f) return kotlin.math.sqrt((p.x - v.x) * (p.x - v.x) + (p.y - v.y) * (p.y - v.y))
    var t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2
    t = t.coerceIn(0f, 1f)
    val projX = v.x + t * (w.x - v.x)
    val projY = v.y + t * (w.y - v.y)
    return kotlin.math.sqrt((p.x - projX) * (p.x - projX) + (p.y - projY) * (p.y - projY))
}

fun pointInPolygon(pt: Offset, polygon: List<Offset>): Boolean {
    if (polygon.size < 3) return false
    var inside = false
    var j = polygon.size - 1
    for (i in polygon.indices) {
        val xi = polygon[i].x
        val yi = polygon[i].y
        val xj = polygon[j].x
        val yj = polygon[j].y

        val intersect = ((yi > pt.y) != (yj > pt.y)) && (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi)
        if (intersect) inside = !inside
        j = i
    }
    return inside
}

fun nearPolyline(pt: Offset, polyline: List<Offset>, threshold: Float): Boolean {
    if (polyline.size < 2) return false
    for (i in 0 until polyline.size - 1) {
        val p1 = polyline[i]
        val p2 = polyline[i + 1]
        val dist = distToSegment(pt, p1, p2)
        if (dist <= threshold) return true
    }
    return false
}

fun calculateCentroid(polygon: List<Offset>): Offset {
    if (polygon.isEmpty()) return Offset.Zero
    var sumX = 0f
    var sumY = 0f
    for (pt in polygon) {
        sumX += pt.x
        sumY += pt.y
    }
    return Offset(sumX / polygon.size, sumY / polygon.size)
}

@Composable
fun SubdivisionPlanTab(
    project: Project,
    sdpPlans: List<SdpPlan>,
    activeSdpPlan: SdpPlan?,
    activeLots: List<SdpLot>,
    activeRoads: List<SdpRoad>,
    lotProgressMap: Map<Long, SdpLotProgress>,
    currentUserRole: UserRole,
    // The billings under Payments as billing references, latest first; the billing dialogs offer them.
    billingRefs: List<String> = emptyList(),
    onUploadSdpPlan: (planName: String, pdfUrl: String, description: String) -> Unit,
    onSelectActiveVersion: (sdpPlanId: Long) -> Unit,
    onAddLot: (use: String, block: String, lot: String, unit: String, area: Double, json: String, desc: String) -> Unit,
    onUpdateLot: (SdpLot) -> Unit,
    onDeactivateLot: (SdpLot) -> Unit,
    onAddRoad: (name: String, type: String, json: String) -> Unit,
    onUpdateRoad: (SdpRoad) -> Unit,
    onDeactivateRoad: (SdpRoad) -> Unit,
    onUpdateLotProgress: (
        sdpLotId: Long,
        physicalProgress: Int,
        status: String,
        activity: String,
        startDate: String,
        targetDate: String,
        contractor: String,
        remarks: String,
        // Null keeps the lot's photos.
        photos: List<String>?,
        // Road lots only; null keeps the saved value.
        drainage: Int?
    ) -> Unit,
    onUpdateLotBillingStatus: (
        sdpLotId: Long,
        // 1: M1 (80%), 2: M2 (20%).
        milestone: Int,
        isBilled: Boolean,
        reference: String,
        remarks: String
    ) -> Unit,
    onRecordInspection: (
        sdpLotId: Long,
        physicalProgress: Int,
        status: String,
        activity: String,
        contractor: String,
        remarks: String,
        billingStatus: String,
        billingRef: String
    ) -> Unit,
    onGetInspectionsForLot: (sdpLotId: Long) -> Flow<List<SdpLotInspection>>,
    auditLogs: List<com.example.data.model.AuditLog> = emptyList(),
    onDetectLots: (SdpPlan, (List<com.example.util.LotDetector.Area>?) -> Unit) -> Unit = { _, done -> done(null) },
    onAddDetectedLots: (SdpPlan, List<com.example.util.LotDetector.Area>) -> Unit = { _, _ -> },
    onTraceLot: (SdpPlan, Float, Float, (List<Pair<Float, Float>>?) -> Unit) -> Unit = { _, _, _, done -> done(null) },
    onRemoveDetectedLots: (SdpPlan) -> Unit = {},
    onRenumberLots: (renumbered: List<SdpLot>, oldBlock: String) -> Unit = { _, _ -> },
    onSetPlanScale: (SdpPlan, Int) -> Unit = { _, _ -> },
    onLotArea: (SdpPlan, List<Pair<Float, Float>>, (Double?) -> Unit) -> Unit = { _, _, done -> done(null) },
    onSetLotUse: (List<SdpLot>, String) -> Unit = { _, _ -> },
    onRenameLot: (SdpLot, block: String, lot: String) -> Unit = { _, _, _ -> },
    // Null: the whole page.
    onSetPlanFrame: (SdpPlan, List<Float>?) -> Unit = { _, _ -> },
    onPrintPlan: (allSites: Boolean, landscape: Boolean) -> Unit = { _, _ -> },
    onRotatePlan: (SdpPlan) -> Unit = {},
    onDeletePlan: (SdpPlan) -> Unit = {},
    // Another site under the same contract, with its first plan; currentSiteName names the site on screen when it has no name.
    onAddSite: (newSite: String, currentSiteName: String, planName: String, pdfUrl: String, description: String) -> Unit = { _, _, _, _, _ -> },
    onSelectSite: (String) -> Unit = {},
    // A plan uploaded as a revision that is really another site; currentSiteName as in onAddSite.
    onMoveToNewSite: (plan: SdpPlan, newSite: String, currentSiteName: String) -> Unit = { _, _, _ -> },
    onUndoMoveToNewSite: (before: SdpPlan, newSite: String, currentSiteName: String) -> Unit = { _, _, _ -> },
    // In-use plans' lots of every site and their progress, for the all-sites table.
    allSitesLots: List<SdpLot> = activeLots,
    allSitesProgress: Map<Long, SdpLotProgress> = lotProgressMap
) {
    var showScaleDialog by remember { mutableStateOf(false) }
    var showMoveSiteDialog by remember { mutableStateOf(false) }
    var showPrintDialog by remember { mutableStateOf(false) }
    // The last move, (plan before, new site, first site's new name), until undone or closed.
    var lastMove by remember { mutableStateOf<Triple<SdpPlan, String, String>?>(null) }
    val sites = remember(sdpPlans) { com.example.data.model.SdpSites.current(sdpPlans).map { it.siteName } }
    // Versions of the site on screen; other sites keep their own.
    val sitePlans = sdpPlans.filter { it.siteName == activeSdpPlan?.siteName }
    // Area worked out from the plan scale for the lot being added; null until known.
    var draftArea by remember { mutableStateOf<Double?>(null) }
    val context = LocalContext.current

    // Lot detection: runs by itself right after a PDF upload, or from "Find lots".
    var detectAfterUpload by remember { mutableStateOf(false) }
    var isDetecting by remember { mutableStateOf(false) }
    var detectedAreas by remember { mutableStateOf<List<com.example.util.LotDetector.Area>?>(null) }
    var detectFailed by remember { mutableStateOf(false) }
    var isTracing by remember { mutableStateOf(false) }
    var tapAddMessage by remember { mutableStateOf<String?>(null) }
    var confirmRemoveDetected by remember { mutableStateOf(false) }
    var confirmDeletePlan by remember { mutableStateOf(false) }
    // Lots, roads and the print frame are kept on the unturned page; the plan on screen may be turned.
    val rotation = activeSdpPlan?.rotation ?: 0
    fun Offset.toView() = com.example.util.PlanRotation.toView(x, y, rotation).let { (a, b) -> Offset(a, b) }
    fun Offset.toPage() = com.example.util.PlanRotation.toPage(x, y, rotation).let { (a, b) -> Offset(a, b) }
    val runDetection = { plan: SdpPlan ->
        isDetecting = true
        onDetectLots(plan) { areas ->
            isDetecting = false
            if (areas.isNullOrEmpty()) detectFailed = true else detectedAreas = areas
        }
    }
    LaunchedEffect(activeSdpPlan?.id) {
        val plan = activeSdpPlan ?: return@LaunchedEffect
        if (detectAfterUpload && com.example.data.files.Attachments.isRef(plan.pdfFileUrl)) {
            detectAfterUpload = false
            runDetection(plan)
        }
    }

    // PDF Renderer States
    var renderedBitmap by remember(activeSdpPlan?.id) { mutableStateOf<Bitmap?>(null) }
    var selectedPage by remember(activeSdpPlan?.id) { mutableIntStateOf(0) }
    var pageCount by remember(activeSdpPlan?.id) { mutableIntStateOf(0) }
    var isLoadingPdf by remember(activeSdpPlan?.id, selectedPage) { mutableStateOf(false) }
    var pdfError by remember(activeSdpPlan?.id) { mutableStateOf<String?>(null) }

    // Canvas Pan & Zoom State
    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }

    // Interaction & Selection State
    var interactionMode by remember { mutableStateOf(SdpInteractionMode.MONITORING) }
    val isDrawMode = interactionMode != SdpInteractionMode.MONITORING && interactionMode != SdpInteractionMode.TAP_ADD_LOT
    var selectedLot by remember { mutableStateOf<SdpLot?>(null) }
    // Keeps the selected lot's name and use current after a rename or use change.
    LaunchedEffect(activeLots) { selectedLot = selectedLot?.let { s -> activeLots.find { it.id == s.id } ?: s } }
    var selectedRoad by remember { mutableStateOf<SdpRoad?>(null) }
    // Group select: lots that get the same progress in one save (null: off).
    var groupIds by remember { mutableStateOf<Set<Long>?>(null) }
    var showGroupProgress by remember { mutableStateOf(false) }
    var showGroupBilling by remember { mutableStateOf(false) }
    var showGroupUse by remember { mutableStateOf(false) }
    // Setting the plan frame: two taps mark opposite corners of the plan area.
    var framing by remember { mutableStateOf(false) }
    var frameCorner by remember { mutableStateOf<Offset?>(null) }

    // Renumbering one block: a panel replaces the lot card and the plan shows the new numbers.
    // renumberBlock is the block the lots came from (null: panel closed); renumberIds the lots
    // being numbered, which taps add to or take out of (empty: pick the next block).
    var renumberBlock by remember { mutableStateOf<String?>(null) }
    var renumberIds by remember { mutableStateOf<Set<Long>>(emptySet()) }
    var renumberTo by remember { mutableStateOf("") }
    var renumberFirst by remember { mutableStateOf("1") }
    var renumberPattern by remember { mutableStateOf(BlockNumbering.Pattern.ODD_EVEN) }
    var renumberOtherEnd by remember { mutableStateOf(false) }
    var renumberOtherRow by remember { mutableStateOf(false) }
    val startRenumber = { lot: SdpLot ->
        renumberBlock = lot.blockNumber
        // Unnamed lots aren't grouped into blocks yet, so the engineer taps the rest of this block.
        renumberIds = if (lot.isUnassigned) setOf(lot.id) else activeLots.filter { it.blockNumber == lot.blockNumber }.map { it.id }.toSet()
        renumberTo = lot.blockNumber
        renumberFirst = "1"
        renumberPattern = BlockNumbering.Pattern.ODD_EVEN
        renumberOtherEnd = false
        renumberOtherRow = false
        selectedLot = null
        selectedRoad = null
    }

    // Draft Geometry Points (Normalized 0.0 to 1.0)
    val draftPoints = remember { mutableStateListOf<Offset>() }

    // SEARCH & FILTER STATES
    var searchQuery by remember { mutableStateOf("") }
    var selectedProgressFilter by remember { mutableStateOf("ALL") }
    var selectedBillingFilter by remember { mutableStateOf("ALL") }
    var selectedCompletionFilter by remember { mutableStateOf("ALL") }
    var showLegendDialog by remember { mutableStateOf(false) }
    var showFilterPanel by remember { mutableStateOf(false) }

    // Modal Sheet / Dialog States
    var showUploadDialog by remember { mutableStateOf(false) }
    var showAddLotDialog by remember { mutableStateOf(false) }
    var showAddRoadDialog by remember { mutableStateOf(false) }
    var showProgressDialogLot by remember { mutableStateOf<SdpLot?>(null) }
    var showLotInfoDialog by remember { mutableStateOf<SdpLot?>(null) }
    var showRecordInspectionDialogLot by remember { mutableStateOf<SdpLot?>(null) }
    var showLotAuditTrailDialogLot by remember { mutableStateOf<SdpLot?>(null) }
    var lotToDeactivate by remember { mutableStateOf<SdpLot?>(null) }
    var roadToDeactivate by remember { mutableStateOf<SdpRoad?>(null) }
    // Lot, milestone (1: M1, 2: M2), mark as billed.
    var lotToToggleBilling by remember { mutableStateOf<Triple<SdpLot, Int, Boolean>?>(null) }

    val canManageSdp = currentUserRole.hasPermission(com.example.data.model.Permission.MANAGE_SDP_PLANS)
    val canDigitize = currentUserRole.hasPermission(com.example.data.model.Permission.EDIT_PROJECT)

    val textMeasurer = rememberTextMeasurer()

    // --- REACTIVE KPI COMPUTATIONS ---
    val stats = LotStats(activeLots, lotProgressMap)
    val totalLots = stats.total
    val m1BilledCount = stats.m1
    val m2BilledCount = stats.m2
    val notBilledLotsCount = stats.notBilled
    val completedLotsCount = stats.completed
    val avgPhysicalProgress = stats.avgProgress
    // Each site's plan in use with its counts, then the total; only shown with more than one site.
    val siteStats = remember(sdpPlans, allSitesLots, allSitesProgress) {
        val current = com.example.data.model.SdpSites.current(sdpPlans)
        current.map { plan -> plan.siteName to LotStats(allSitesLots.filter { it.sdpPlanId == plan.id }, allSitesProgress) } +
            (null to LotStats(allSitesLots.filter { lot -> current.any { it.id == lot.sdpPlanId } }, allSitesProgress))
    }
    val planFrame = remember(activeSdpPlan?.frame, activeLots, rotation) {
        (com.example.util.SdpSummary.parseFrame(activeSdpPlan?.frame ?: "")
            ?: com.example.util.SdpSummary.frameAround(activeLots.map { l -> jsonToNormalized(l.polygonNormalizedJson).map { it.x to it.y } }))
            ?.let { com.example.util.PlanRotation.frameToView(it, rotation) }
    }

    // Filter active check & matching lot calculation
    val isFilterActive = searchQuery.isNotBlank() ||
            selectedProgressFilter != "ALL" ||
            selectedBillingFilter != "ALL" ||
            selectedCompletionFilter != "ALL"

    val matchingLots = remember(activeLots, lotProgressMap, searchQuery, selectedProgressFilter, selectedBillingFilter, selectedCompletionFilter) {
        activeLots.filter { lot ->
            isLotMatchingFilter(lot, searchQuery, selectedProgressFilter, selectedBillingFilter, selectedCompletionFilter, lotProgressMap)
        }
    }

    // PRE-PARSE GEOMETRY & CALCULATE BOUNDING BOXES FOR FAST VIEWPORT CULLING AND SPATIAL HIT-TESTING
    val parsedLots = remember(activeLots, rotation) {
        activeLots.mapNotNull { lot ->
            val polygon = jsonToNormalized(lot.polygonNormalizedJson).map { it.toView() }
            if (polygon.size >= 3) {
                var minX = Float.MAX_VALUE
                var minY = Float.MAX_VALUE
                var maxX = -Float.MAX_VALUE
                var maxY = -Float.MAX_VALUE
                polygon.forEach { pt ->
                    if (pt.x < minX) minX = pt.x
                    if (pt.y < minY) minY = pt.y
                    if (pt.x > maxX) maxX = pt.x
                    if (pt.y > maxY) maxY = pt.y
                }
                val bounds = NormalizedRect(minX, minY, maxX, maxY)
                val centroid = calculateCentroid(polygon)
                ParsedSdpLot(lot, polygon, bounds, centroid)
            } else null
        }
    }

    // New lot numbers of the block being renumbered, by lot id.
    val renumberPreview = remember(renumberIds, renumberFirst, renumberPattern, renumberOtherEnd, renumberOtherRow, parsedLots, renderedBitmap) {
        val lots = parsedLots.filter { it.lot.id in renumberIds }
        if (lots.isEmpty()) return@remember emptyMap<Long, Int>()
        val w = (renderedBitmap?.width ?: 1600).toDouble(); val h = (renderedBitmap?.height ?: 1200).toDouble()
        val numbers = BlockNumbering.number(
            lots.map { it.centroid.x * w to it.centroid.y * h },
            renumberFirst.toIntOrNull() ?: 1, renumberPattern, renumberOtherEnd, renumberOtherRow
        )
        lots.zip(numbers).associate { (p, n) -> p.lot.id to n }
    }

    val parsedRoads = remember(activeRoads, rotation) {
        activeRoads.mapNotNull { road ->
            val polyline = jsonToNormalized(road.polylineNormalizedJson).map { it.toView() }
            if (polyline.size >= 2) {
                var minX = Float.MAX_VALUE
                var minY = Float.MAX_VALUE
                var maxX = -Float.MAX_VALUE
                var maxY = -Float.MAX_VALUE
                polyline.forEach { pt ->
                    if (pt.x < minX) minX = pt.x
                    if (pt.y < minY) minY = pt.y
                    if (pt.x > maxX) maxX = pt.x
                    if (pt.y > maxY) maxY = pt.y
                }
                val bounds = NormalizedRect(minX, minY, maxX, maxY)
                ParsedSdpRoad(road, polyline, bounds)
            } else null
        }
    }

    // Render PDF page to Bitmap asynchronously with memory recycling
    LaunchedEffect(activeSdpPlan, selectedPage) {
        val currentPlan = activeSdpPlan ?: return@LaunchedEffect
        if (currentPlan.pdfFileUrl.isBlank()) {
            renderedBitmap?.recycle()
            renderedBitmap = null
            pageCount = 0
            return@LaunchedEffect
        }

        isLoadingPdf = true
        pdfError = null

        withContext(Dispatchers.IO) {
            try {
                val pdfUri = Uri.parse(currentPlan.pdfFileUrl)
                var pfd: ParcelFileDescriptor? = null

                if (com.example.data.files.Attachments.isRef(currentPlan.pdfFileUrl)) {
                    // Downloaded the first time when another phone uploaded the plan.
                    val local = com.example.data.files.Attachments.ensureLocal(context, currentPlan.pdfFileUrl)
                    if (local != null) pfd = ParcelFileDescriptor.open(local, ParcelFileDescriptor.MODE_READ_ONLY)
                } else if (pdfUri.scheme == "content" || pdfUri.scheme == "file") {
                    pfd = context.contentResolver.openFileDescriptor(pdfUri, "r")
                } else {
                    val file = File(pdfUri.path ?: "")
                    if (file.exists()) {
                        pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
                    }
                }

                if (pfd != null) {
                    val renderer = PdfRenderer(pfd)
                    pageCount = renderer.pageCount

                    val safePage = selectedPage.coerceIn(0, (pageCount - 1).coerceAtLeast(0))
                    if (renderer.pageCount > safePage) {
                        val page = renderer.openPage(safePage)
                        // One scale for both sides, so the page keeps its shape.
                        val pageScale = minOf(2f, 2400f / page.width, 2400f / page.height)
                        val renderWidth = (page.width * pageScale).toInt().coerceAtLeast(1)
                        val renderHeight = (page.height * pageScale).toInt().coerceAtLeast(1)
                        val bitmap = Bitmap.createBitmap(renderWidth, renderHeight, Bitmap.Config.ARGB_8888)
                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                        page.close()
                        renderer.close()
                        pfd.close()
                        val turned = if (currentPlan.rotation.mod(360) == 0) bitmap else Bitmap.createBitmap(
                            bitmap, 0, 0, renderWidth, renderHeight, android.graphics.Matrix().apply { postRotate(currentPlan.rotation.toFloat()) }, true
                        ).also { bitmap.recycle() }

                        val oldBitmap = renderedBitmap
                        renderedBitmap = turned
                        oldBitmap?.recycle()
                    } else {
                        renderer.close()
                        pfd.close()
                    }
                } else {
                    pdfError = if (com.example.data.files.Attachments.isRef(currentPlan.pdfFileUrl)) {
                        "The plan PDF is not on this phone yet. It may still be uploading from the other phone; check the internet and open Lots again."
                    } else {
                        "This plan was saved by an older version and its PDF can no longer be opened. Upload the plan again."
                    }
                }
            } catch (e: Exception) {
                e.printStackTrace()
                pdfError = "Error loading PDF: ${e.localizedMessage}"
            } finally {
                isLoadingPdf = false
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .padding(12.dp)
    ) {
        // --- TOP TOOLBAR & HEADER ---
        Surface(
            color = MaterialTheme.colorScheme.surfaceVariant,
            shape = RoundedCornerShape(8.dp),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 8.dp)
        ) {
            Column(modifier = Modifier.padding(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "SUBDIVISION PLAN",
                            style = MaterialTheme.typography.titleSmall.copy(
                                color = MaterialTheme.colorScheme.onSurface,
                                fontWeight = FontWeight.SemiBold
                            )
                        )
                        Text(
                            text = if (activeSdpPlan != null) {
                                "${project.name} • " + (if (sites.size > 1) com.example.data.model.SdpSites.label(activeSdpPlan.siteName) + " • " else "") + "v${activeSdpPlan.version}"
                            } else {
                                "No Approved Site Development Plan Uploaded"
                            },
                            style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.primary)
                        )
                        if (activeSdpPlan != null && (canDigitize || activeSdpPlan.scaleDenominator > 0)) {
                            Text(
                                text = if (activeSdpPlan.scaleDenominator > 0) "Scale 1:${activeSdpPlan.scaleDenominator}" + if (canDigitize) " (change)" else ""
                                    else "Set the plan scale to work out lot areas",
                                style = MaterialTheme.typography.labelSmall.copy(
                                    color = if (activeSdpPlan.scaleDenominator > 0) MaterialTheme.colorScheme.onSurfaceVariant else LocalNHAColors.current.watch,
                                    fontWeight = FontWeight.SemiBold
                                ),
                                modifier = Modifier
                                    .padding(top = 2.dp)
                                    .then(if (canDigitize) Modifier.clickable { showScaleDialog = true } else Modifier)
                                    .testTag("plan_scale")
                            )
                        }
                    }

                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        IconButton(
                            onClick = { showLegendDialog = true },
                            modifier = Modifier.size(32.dp)
                        ) {
                            Icon(Icons.Default.Palette, contentDescription = "Legend", tint = LocalNHAColors.current.watch, modifier = Modifier.size(18.dp))
                        }

                        if (activeSdpPlan != null && renderedBitmap != null && canDigitize) {
                            IconButton(
                                onClick = { framing = true; frameCorner = null; selectedLot = null; selectedRoad = null; groupIds = null },
                                modifier = Modifier.size(32.dp).testTag("plan_frame_button")
                            ) {
                                Icon(Icons.Default.Crop, contentDescription = "Plan area for printing", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                            }
                        }
                        if (activeSdpPlan != null && renderedBitmap != null && activeLots.isNotEmpty()) {
                            IconButton(
                                onClick = { showPrintDialog = true },
                                modifier = Modifier.size(32.dp).testTag("print_plan_button")
                            ) {
                                Icon(Icons.Default.Print, contentDescription = "Print plan with progress", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                            }
                        }

                        if (canManageSdp && activeSdpPlan != null && com.example.data.files.Attachments.isRef(activeSdpPlan.pdfFileUrl)) {
                            OutlinedButton(
                                onClick = { runDetection(activeSdpPlan) },
                                enabled = !isDetecting,
                                shape = RoundedCornerShape(6.dp),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                modifier = Modifier.height(32.dp).testTag("find_lots_button")
                            ) {
                                if (isDetecting) {
                                    LoadingLogo(14.dp)
                                } else {
                                    Icon(Icons.Default.AutoFixHigh, contentDescription = null, modifier = Modifier.size(14.dp))
                                }
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(if (isDetecting) "Finding…" else "Find lots", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }

                        if (canManageSdp) {
                            Button(
                                onClick = { showUploadDialog = true },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = MaterialTheme.colorScheme.primary,
                                    contentColor = MaterialTheme.colorScheme.onPrimary
                                ),
                                shape = RoundedCornerShape(6.dp),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                modifier = Modifier.height(32.dp)
                            ) {
                                Icon(Icons.Default.PictureAsPdf, contentDescription = "Upload", modifier = Modifier.size(14.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = if (sdpPlans.isEmpty()) "Upload SDP" else "Upload Revised",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                        }

                        if (activeSdpPlan != null && (canDigitize || canManageSdp)) {
                            var planMenu by remember { mutableStateOf(false) }
                            Box {
                                IconButton(onClick = { planMenu = true }, modifier = Modifier.size(32.dp).testTag("plan_menu_button")) {
                                    Icon(Icons.Default.MoreVert, contentDescription = "Plan options", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
                                }
                                DropdownMenu(expanded = planMenu, onDismissRequest = { planMenu = false }) {
                                    if (canDigitize) {
                                        DropdownMenuItem(
                                            text = { Text("Rotate plan") },
                                            leadingIcon = { Icon(Icons.Default.Rotate90DegreesCw, contentDescription = null) },
                                            onClick = {
                                                planMenu = false
                                                scale = 1f
                                                offset = Offset.Zero
                                                // Unsaved taps are on the old turn.
                                                draftPoints.clear()
                                                frameCorner = null
                                                onRotatePlan(activeSdpPlan)
                                            },
                                            modifier = Modifier.testTag("rotate_plan")
                                        )
                                    }
                                    if (canManageSdp) {
                                        DropdownMenuItem(
                                            text = { Text("Delete plan", color = LocalNHAColors.current.behind) },
                                            leadingIcon = { Icon(Icons.Default.Delete, contentDescription = null, tint = LocalNHAColors.current.behind) },
                                            onClick = { planMenu = false; confirmDeletePlan = true },
                                            modifier = Modifier.testTag("delete_plan")
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                if (activeSdpPlan != null && sites.size > 1) {
                    val labels = sites.map(com.example.data.model.SdpSites::label)
                    com.example.ui.detail.sections.ChipRow(labels, com.example.data.model.SdpSites.label(activeSdpPlan.siteName), contentPadding = PaddingValues(0.dp)) { label ->
                        onSelectSite(sites[labels.indexOf(label)])
                    }
                }

                lastMove?.let { (before, newSite, currentSiteName) ->
                    Snackbar(
                        action = {
                            TextButton(onClick = { onUndoMoveToNewSite(before, newSite, currentSiteName); lastMove = null }) { Text("Undo") }
                        },
                        dismissAction = {
                            IconButton(onClick = { lastMove = null }) { Icon(Icons.Default.Close, contentDescription = "Close") }
                        },
                        modifier = Modifier.padding(top = 8.dp)
                    ) { Text("v${before.version} is now $newSite.") }
                }

                if (activeSdpPlan != null && sites.size > 1) {
                    Spacer(modifier = Modifier.height(8.dp))
                    AllSitesTable(siteStats, activeSdpPlan.siteName, onSelectSite)
                }

                // COMPACT KPI MONITORING ROW: the all-sites table above holds these counts when there are sites.
                if (activeSdpPlan != null && sites.size <= 1) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        KpiChip(label = "SALEABLE LOTS", value = "$totalLots", color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
                        KpiChip(label = "M1 BILLED", value = "$m1BilledCount", color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                        KpiChip(label = "M2 BILLED", value = "$m2BilledCount", color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                        KpiChip(label = "NOT BILLED", value = "$notBilledLotsCount", color = LocalNHAColors.current.neutral, modifier = Modifier.weight(1f))
                        KpiChip(label = "COMPLETED", value = "$completedLotsCount", color = LocalNHAColors.current.onTrack, modifier = Modifier.weight(1f))
                        KpiChip(label = "AVG PROGRESS", value = String.format("%.1f%%", avgPhysicalProgress), color = LocalNHAColors.current.watch, modifier = Modifier.weight(1.2f))
                    }
                }

                // Version Dropdown & Digitization Mode Toggle
                if (activeSdpPlan != null) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        // Version Selector
                        if (sitePlans.size > 1) {
                            var dropdownExpanded by remember { mutableStateOf(false) }
                            Surface(
                                color = MaterialTheme.colorScheme.surface,
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier
                                    .weight(1f)
                                    .clickable { dropdownExpanded = true }
                                    .padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Icons.Default.History, contentDescription = "Version", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(12.dp))
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = "v${activeSdpPlan.version}",
                                        style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurface)
                                    )
                                    Icon(Icons.Default.ArrowDropDown, contentDescription = "Dropdown", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                }

                                DropdownMenu(
                                    expanded = dropdownExpanded,
                                    onDismissRequest = { dropdownExpanded = false },
                                    modifier = Modifier.background(MaterialTheme.colorScheme.surfaceVariant)
                                ) {
                                    sitePlans.forEach { plan ->
                                        DropdownMenuItem(
                                            text = {
                                                Text(
                                                    text = "v${plan.version} - ${plan.planName} ${if (plan.isActive) "(Active)" else ""}",
                                                    style = MaterialTheme.typography.bodySmall.copy(
                                                        color = if (plan.isActive) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface
                                                    )
                                                )
                                            },
                                            onClick = {
                                                onSelectActiveVersion(plan.id)
                                                dropdownExpanded = false
                                            }
                                        )
                                    }
                                    if (canManageSdp) {
                                        HorizontalDivider()
                                        DropdownMenuItem(
                                            text = { Text("Make v${activeSdpPlan.version} its own site…", style = MaterialTheme.typography.bodySmall) },
                                            onClick = {
                                                showMoveSiteDialog = true
                                                dropdownExpanded = false
                                            }
                                        )
                                    }
                                }
                            }
                        }

                        // Mode Segmented Buttons
                        Surface(
                            color = MaterialTheme.colorScheme.surface,
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(modifier = Modifier.padding(2.dp)) {
                                Button(
                                    onClick = {
                                        interactionMode = SdpInteractionMode.MONITORING
                                        draftPoints.clear()
                                    },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = if (interactionMode == SdpInteractionMode.MONITORING) MaterialTheme.colorScheme.surfaceVariant else Color.Transparent,
                                        contentColor = if (interactionMode == SdpInteractionMode.MONITORING) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                                    ),
                                    shape = RoundedCornerShape(6.dp),
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                                    modifier = Modifier.height(28.dp)
                                ) {
                                    Icon(Icons.Default.Visibility, contentDescription = "Monitor", modifier = Modifier.size(12.dp))
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text("MONITORING", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                }

                                if (canDigitize) {
                                    Button(
                                        onClick = {
                                            interactionMode = SdpInteractionMode.DIGITIZING_LOT
                                            draftPoints.clear()
                                        },
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = if (isDrawMode) LocalNHAColors.current.watch else Color.Transparent,
                                            contentColor = if (isDrawMode) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.onSurfaceVariant
                                        ),
                                        shape = RoundedCornerShape(6.dp),
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                                        modifier = Modifier.height(28.dp)
                                    ) {
                                        Icon(Icons.Default.Edit, contentDescription = "Digitize", modifier = Modifier.size(12.dp))
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text("EDIT SDP", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }

                                    if (com.example.data.files.Attachments.isRef(activeSdpPlan.pdfFileUrl)) {
                                        val tapMode = interactionMode == SdpInteractionMode.TAP_ADD_LOT
                                        Button(
                                            onClick = {
                                                interactionMode = SdpInteractionMode.TAP_ADD_LOT
                                                draftPoints.clear()
                                                tapAddMessage = null
                                            },
                                            colors = ButtonDefaults.buttonColors(
                                                containerColor = if (tapMode) LocalNHAColors.current.watch else Color.Transparent,
                                                contentColor = if (tapMode) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.onSurfaceVariant
                                            ),
                                            shape = RoundedCornerShape(6.dp),
                                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                                            modifier = Modifier.height(28.dp).testTag("tap_add_lot_mode")
                                        ) {
                                            Icon(Icons.Default.TouchApp, contentDescription = null, modifier = Modifier.size(12.dp))
                                            Spacer(modifier = Modifier.width(4.dp))
                                            Text("TAP TO ADD", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Lot tools: what a tap does now, and removing the lots the app found.
                    if (canDigitize && interactionMode != SdpInteractionMode.MONITORING) {
                        val removableCount = activeLots.count { it.description.startsWith("Auto-detected") && !lotProgressMap.containsKey(it.id) }
                        Spacer(modifier = Modifier.height(6.dp))
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().heightIn(min = ButtonDefaults.MinHeight)) {  // fixed height: buttons appearing must not shift the plan under the finger
                            Text(
                                text = tapAddMessage ?: if (interactionMode == SdpInteractionMode.TAP_ADD_LOT) {
                                    if (isTracing) "Tracing the lot…" else "Tap inside a lot the app missed to add it."
                                } else "Tap each corner of the lot, then save it.",
                                style = MaterialTheme.typography.bodySmall,
                                color = if (tapAddMessage != null) LocalNHAColors.current.behind else MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.weight(1f)
                            )
                            if (removableCount > 0) {
                                TextButton(onClick = { confirmRemoveDetected = true }, modifier = Modifier.testTag("remove_found_lots")) {
                                    Text("Remove found lots ($removableCount)", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
                                }
                            }
                            if (interactionMode == SdpInteractionMode.DIGITIZING_LOT && draftPoints.isNotEmpty()) {
                                TextButton(onClick = { draftPoints.clear() }) { Text("Clear", fontSize = 12.sp) }
                                if (draftPoints.size >= 3) {
                                    Button(shape = MaterialTheme.shapes.small, onClick = { showAddLotDialog = true }, modifier = Modifier.testTag("save_drawn_lot")) {
                                        Text("Save lot", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }
                    }
                }

                // SEARCH & FILTER BAR
                if (activeSdpPlan != null) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Surface(
                            color = MaterialTheme.colorScheme.surface,
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, if (searchQuery.isNotEmpty()) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .weight(1f)
                                .height(42.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(horizontal = 10.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Search,
                                    contentDescription = "Search",
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Box(
                                    modifier = Modifier.weight(1f),
                                    contentAlignment = Alignment.CenterStart
                                ) {
                                    if (searchQuery.isEmpty()) {
                                        Text(
                                            text = "Search Block / Lot / Unit...",
                                            style = MaterialTheme.typography.bodyMedium.copy(
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                fontSize = 12.sp
                                            )
                                        )
                                    }
                                    BasicTextField(
                                        value = searchQuery,
                                        onValueChange = { searchQuery = it },
                                        singleLine = true,
                                        textStyle = MaterialTheme.typography.bodyMedium.copy(
                                            color = MaterialTheme.colorScheme.onSurface,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.SemiBold
                                        ),
                                        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                                if (searchQuery.isNotEmpty()) {
                                    IconButton(
                                        onClick = { searchQuery = "" },
                                        modifier = Modifier.size(24.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Default.Close,
                                            contentDescription = "Clear",
                                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                            modifier = Modifier.size(14.dp)
                                        )
                                    }
                                }
                            }
                        }

                        // Filter Toggle Button
                        OutlinedButton(
                            onClick = { showFilterPanel = !showFilterPanel },
                            border = BorderStroke(1.dp, if (isFilterActive) LocalNHAColors.current.watch else MaterialTheme.colorScheme.outlineVariant),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = if (isFilterActive) LocalNHAColors.current.watch.copy(alpha = 0.15f) else MaterialTheme.colorScheme.surface
                            ),
                            shape = RoundedCornerShape(6.dp),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
                            modifier = Modifier.height(42.dp)
                        ) {
                            Icon(Icons.Default.FilterList, contentDescription = "Filter", tint = if (isFilterActive) LocalNHAColors.current.watch else MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(14.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("FILTER", fontSize = 12.sp, color = if (isFilterActive) LocalNHAColors.current.watch else MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                        }
                    }

                    // FILTER CHIPS & DROPDOWN PANEL
                    if (showFilterPanel) {
                        Spacer(modifier = Modifier.height(6.dp))
                        Surface(
                            color = MaterialTheme.colorScheme.surface,
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("FILTER SUBDIVISION LOTS", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold))

                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    // Progress Filter Dropdown
                                    var progExpanded by remember { mutableStateOf(false) }
                                    FilterDropdownChip(
                                        label = "Progress: $selectedProgressFilter",
                                        isSelected = selectedProgressFilter != "ALL",
                                        onClick = { progExpanded = true },
                                        modifier = Modifier.weight(1f)
                                    )
                                    DropdownMenu(expanded = progExpanded, onDismissRequest = { progExpanded = false }) {
                                        LOT_PROGRESS_FILTERS.forEach { opt ->
                                            DropdownMenuItem(text = { Text(opt) }, onClick = { selectedProgressFilter = opt; progExpanded = false })
                                        }
                                    }

                                    // Billing Filter Dropdown
                                    var billExpanded by remember { mutableStateOf(false) }
                                    FilterDropdownChip(
                                        label = "Billing: $selectedBillingFilter",
                                        isSelected = selectedBillingFilter != "ALL",
                                        onClick = { billExpanded = true },
                                        modifier = Modifier.weight(1f)
                                    )
                                    DropdownMenu(expanded = billExpanded, onDismissRequest = { billExpanded = false }) {
                                        listOf("ALL", "M1 BILLED", "M2 BILLED", "NOT BILLED").forEach { opt ->
                                            DropdownMenuItem(text = { Text(opt) }, onClick = { selectedBillingFilter = opt; billExpanded = false })
                                        }
                                    }

                                    // Completion Filter Dropdown
                                    var compExpanded by remember { mutableStateOf(false) }
                                    FilterDropdownChip(
                                        label = "Status: $selectedCompletionFilter",
                                        isSelected = selectedCompletionFilter != "ALL",
                                        onClick = { compExpanded = true },
                                        modifier = Modifier.weight(1f)
                                    )
                                    DropdownMenu(expanded = compExpanded, onDismissRequest = { compExpanded = false }) {
                                        listOf("ALL", "COMPLETED", "INCOMPLETE").forEach { opt ->
                                            DropdownMenuItem(text = { Text(opt) }, onClick = { selectedCompletionFilter = opt; compExpanded = false })
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // ACTIVE FILTER READOUT CHIP & RESET BUTTON
                    if (isFilterActive) {
                        Spacer(modifier = Modifier.height(4.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                color = LocalNHAColors.current.watch.copy(alpha = 0.20f),
                                shape = RoundedCornerShape(4.dp),
                                border = BorderStroke(1.dp, LocalNHAColors.current.watch)
                            ) {
                                Text(
                                    text = "● FILTER ACTIVE: ${matchingLots.size} OF $totalLots LOTS MATCHING",
                                    style = MaterialTheme.typography.labelSmall.copy(color = LocalNHAColors.current.watch, fontWeight = FontWeight.SemiBold),
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                )
                            }

                            TextButton(
                                onClick = {
                                    searchQuery = ""
                                    selectedProgressFilter = "ALL"
                                    selectedBillingFilter = "ALL"
                                    selectedCompletionFilter = "ALL"
                                },
                                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp)
                            ) {
                                Text("CLEAR FILTERS", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }

        // --- PDF & VECTOR OVERLAY CANVAS ---
        if (activeSdpPlan == null) {
            // EMPTY STATE WITH INSTANT INTERACTIVE DEMO INITIALIZATION
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .clip(RoundedCornerShape(8.dp))
                    .background(MaterialTheme.colorScheme.surfaceVariant)
                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp)),
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(32.dp)) {
                    Icon(Icons.Default.PictureAsPdf, contentDescription = "PDF Plan", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(48.dp))
                    Spacer(modifier = Modifier.height(16.dp))
                    Text("No Approved Subdivision Plan Loaded", style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold))
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        "Upload the official Approved Subdivision Plan (SDP) PDF or launch the interactive CAD blueprint demo workspace.",
                        style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant),
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(20.dp))
                    Button(shape = MaterialTheme.shapes.small, 
                        onClick = {
                            onUploadSdpPlan(
                                "Approved Subdivision Layout Plan (Ph. 3)",
                                "",
                                "Interactive CAD Blueprint Demo Layout initialized for testing vector lot monitoring"
                            )
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary)
                    ) {
                        Icon(Icons.Default.Map, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Launch Interactive Blueprint Demo Workspace", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        } else {
            // INTERACTIVE VIEWPORT WITH BOX CONSTRAINTS FOR PRECISE CENTERING
            BoxWithConstraints(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .clip(RoundedCornerShape(8.dp))
                    .background(MaterialTheme.colorScheme.surface)
                    .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp))
                    .clipToBounds()
            ) {
                val viewportWidth = constraints.maxWidth.toFloat()
                val viewportHeight = constraints.maxHeight.toFloat()
                val nhaMap = LocalNHAColors.current
                val primaryMap = MaterialTheme.colorScheme.primary
                // Labels sit on the PDF page (light paper in both themes) or on the themed backdrop.
                val onSurfaceMap = if (renderedBitmap != null) Color.Black else MaterialTheme.colorScheme.onSurface
                val surfaceColor = MaterialTheme.colorScheme.surface
                val gridColor = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f)

                // Lot colours fade to their new band after a progress save instead of jumping.
                val lotTargets = parsedLots.associate { it.lot.id to lotFill(it.lot, lotProgressMap[it.lot.id]?.physicalProgress ?: 0, nhaMap) }
                var lotFrom by remember { mutableStateOf(lotTargets) }
                var lotTo by remember { mutableStateOf(lotTargets) }
                val lotFade = remember { Animatable(1f) }
                LaunchedEffect(lotTargets) {
                    lotFrom = lotTo.mapValues { (id, c) -> lerp(lotFrom[id] ?: c, c, lotFade.value) }
                    lotTo = lotTargets
                    lotFade.snapTo(0f)
                    lotFade.animateTo(1f, com.example.ui.theme.Motion.medium())
                }

                if (isLoadingPdf) {
                    // The loading picture (crane, house, NHA sign) while the PDF is fetched and drawn, as on the website.
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingPicture("Drawing the plan…") }
                } else if (pdfError != null) {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text(pdfError!!, color = LocalNHAColors.current.behind)
                    }
                } else {
                    // The page fitted to the viewer is the frame the image, lots, roads and taps all share.
                    val pageFit = renderedBitmap?.let { minOf(viewportWidth / it.width, viewportHeight / it.height) } ?: 1f
                    val bitmapWidth = renderedBitmap?.let { it.width * pageFit } ?: 1600f
                    val bitmapHeight = renderedBitmap?.let { it.height * pageFit } ?: 1200f
                    val density = androidx.compose.ui.platform.LocalDensity.current

                    // Auto-center viewport when a single lot matches search query
                    LaunchedEffect(matchingLots, searchQuery) {
                        if (searchQuery.isNotBlank() && matchingLots.size == 1) {
                            val targetLot = matchingLots[0]
                            val polygon = jsonToNormalized(targetLot.polygonNormalizedJson).map { it.toView() }
                            if (polygon.isNotEmpty()) {
                                val centroid = calculateCentroid(polygon)
                                val targetPx = centroid.x * bitmapWidth
                                val targetPy = centroid.y * bitmapHeight
                                scale = 2.0f
                                offset = Offset(
                                    x = -targetPx * scale + (viewportWidth / 2f),
                                    y = -targetPy * scale + (viewportHeight / 2f)
                                )
                                selectedLot = targetLot
                            }
                        }
                    }

                    // TRANSFORMABLE CONTAINER (SHARED PDF + VECTOR LAYER)
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .pointerInput(interactionMode, parsedLots, bitmapWidth, bitmapHeight, activeSdpPlan) {
                                detectTapGestures(
                                    onDoubleTap = {
                                        scale = if (scale > 1.2f) 1f else 2.5f
                                        if (scale == 1f) offset = Offset.Zero
                                    },
                                    onTap = { tapOffset ->
                                        val normX = ((tapOffset.x - offset.x) / (bitmapWidth * scale)).coerceIn(0f, 1f)
                                        val normY = ((tapOffset.y - offset.y) / (bitmapHeight * scale)).coerceIn(0f, 1f)
                                        val tappedNorm = Offset(normX, normY)

                                        if (framing && activeSdpPlan != null) {
                                            val a = frameCorner
                                            if (a == null) frameCorner = tappedNorm
                                            else {
                                                onSetPlanFrame(activeSdpPlan, com.example.util.PlanRotation.frameToPage(listOf(a.x, a.y, normX, normY), rotation))
                                                frameCorner = null
                                                framing = false
                                            }
                                        } else if (renumberBlock != null) {
                                            // While renumbering, a tap adds a lot to the block or takes it out;
                                            // after a save, it picks the next block.
                                            parsedLots.firstOrNull { it.bounds.contains(tappedNorm) && pointInPolygon(tappedNorm, it.polygon) }?.let { hit ->
                                                val id = hit.lot.id
                                                if (renumberIds.isEmpty()) startRenumber(hit.lot)
                                                else if (id !in renumberIds) renumberIds = renumberIds + id
                                                else if (renumberIds.size > 1) renumberIds = renumberIds - id
                                            }
                                        } else if (interactionMode == SdpInteractionMode.DIGITIZING_LOT ||
                                            interactionMode == SdpInteractionMode.DIGITIZING_ROAD) {
                                            draftPoints.add(tappedNorm)
                                        } else if (interactionMode == SdpInteractionMode.TAP_ADD_LOT && activeSdpPlan != null && !isTracing) {
                                            val existing = parsedLots.firstOrNull { it.bounds.contains(tappedNorm) && pointInPolygon(tappedNorm, it.polygon) }
                                            if (existing != null) {
                                                tapAddMessage = "${existing.lot.label} is already a lot. Tap a lot that is not shaded."
                                            } else {
                                                isTracing = true
                                                tapAddMessage = null
                                                val onPage = tappedNorm.toPage()
                                                onTraceLot(activeSdpPlan, onPage.x, onPage.y) { outline ->
                                                    isTracing = false
                                                    if (outline == null) {
                                                        tapAddMessage = "No closed lot outline there. Zoom in and tap inside the lot, or use Edit SDP to tap its corners."
                                                    } else {
                                                        draftPoints.clear()
                                                        draftPoints.addAll(outline.map { (x, y) -> Offset(x, y).toView() })
                                                        showAddLotDialog = true
                                                    }
                                                }
                                            }
                                        } else if (interactionMode == SdpInteractionMode.MONITORING) {
                                            // FAST SPATIAL HIT-TESTING FOR LOTS & ROADS
                                            var hitLot: SdpLot? = null
                                            for (parsedLot in parsedLots) {
                                                if (parsedLot.bounds.contains(tappedNorm)) {
                                                    if (pointInPolygon(tappedNorm, parsedLot.polygon)) {
                                                        hitLot = parsedLot.lot
                                                        break
                                                    }
                                                }
                                            }

                                            if (hitLot != null) {
                                                val group = groupIds
                                                if (group != null) {
                                                    val id = hitLot.id
                                                    groupIds = if (id in group) group - id else group + id
                                                } else {
                                                    selectedLot = hitLot
                                                    selectedRoad = null
                                                    // NORMAL TAP -> OPEN CONSTRUCTION PROGRESS MODAL (viewers only see the lot card)
                                                    if (canDigitize) showProgressDialogLot = hitLot
                                                }
                                            } else {
                                                // Test roads
                                                var hitRoad: SdpRoad? = null
                                                for (parsedRoad in parsedRoads) {
                                                    if (parsedRoad.bounds.contains(tappedNorm)) {
                                                        if (nearPolyline(tappedNorm, parsedRoad.polyline, threshold = 0.03f)) {
                                                            hitRoad = parsedRoad.road
                                                            break
                                                        }
                                                    }
                                                }
                                                selectedRoad = hitRoad
                                                selectedLot = null
                                            }
                                        }
                                    },
                                    onLongPress = { tapOffset ->
                                        if (interactionMode == SdpInteractionMode.MONITORING && renumberBlock == null) {
                                            val normX = ((tapOffset.x - offset.x) / (bitmapWidth * scale)).coerceIn(0f, 1f)
                                            val normY = ((tapOffset.y - offset.y) / (bitmapHeight * scale)).coerceIn(0f, 1f)
                                            val tappedNorm = Offset(normX, normY)

                                            for (parsedLot in parsedLots) {
                                                if (parsedLot.bounds.contains(tappedNorm)) {
                                                    if (pointInPolygon(tappedNorm, parsedLot.polygon)) {
                                                        selectedLot = parsedLot.lot
                                                        selectedRoad = null
                                                        // LONG PRESS -> OPEN DETAILED LOT INFO MODAL
                                                        showLotInfoDialog = parsedLot.lot
                                                        break
                                                    }
                                                }
                                            }
                                        }
                                    }
                                )
                            }
                            .pointerInput(Unit) {
                                detectTransformGestures { _, pan, zoom, _ ->
                                    scale = (scale * zoom).coerceIn(0.2f, 5.0f)
                                    offset += pan
                                }
                            },
                        contentAlignment = Alignment.TopStart
                    ) {
                        // Calculate normalized viewport bounds for spatial culling
                        val visMinX = ((-offset.x) / (bitmapWidth * scale)).coerceIn(0f, 1f)
                        val visMinY = ((-offset.y) / (bitmapHeight * scale)).coerceIn(0f, 1f)
                        val visMaxX = ((-offset.x + viewportWidth) / (bitmapWidth * scale)).coerceIn(0f, 1f)
                        val visMaxY = ((-offset.y + viewportHeight) / (bitmapHeight * scale)).coerceIn(0f, 1f)
                        val viewportBounds = NormalizedRect(visMinX, visMinY, visMaxX, visMaxY)

                        // 1. PDF IMAGE BACKGROUND OR CAD BLUEPRINT GRID BACKDROP
                        if (renderedBitmap != null) {
                            Image(
                                bitmap = renderedBitmap!!.asImageBitmap(),
                                contentDescription = "SDP PDF",
                                contentScale = androidx.compose.ui.layout.ContentScale.FillBounds,
                                modifier = Modifier
                                    .requiredSize(with(density) { bitmapWidth.toDp() }, with(density) { bitmapHeight.toDp() })
                                    .graphicsLayer(
                                        scaleX = scale,
                                        scaleY = scale,
                                        translationX = offset.x,
                                        translationY = offset.y,
                                        transformOrigin = TransformOrigin(0f, 0f)
                                    )
                            )
                        } else {
                            // CAD BLUEPRINT BACKDROP CANVAS
                            Canvas(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .graphicsLayer(
                                        scaleX = scale,
                                        scaleY = scale,
                                        translationX = offset.x,
                                        translationY = offset.y,
                                        transformOrigin = TransformOrigin(0f, 0f)
                                    )
                            ) {
                                drawRect(color = surfaceColor)

                                val gridStep = 80f
                                var x = 0f
                                while (x < bitmapWidth) {
                                    drawLine(
                                        color = gridColor,
                                        start = Offset(x, 0f),
                                        end = Offset(x, bitmapHeight),
                                        strokeWidth = 1f
                                    )
                                    x += gridStep
                                }
                                var y = 0f
                                while (y < bitmapHeight) {
                                    drawLine(
                                        color = gridColor,
                                        start = Offset(0f, y),
                                        end = Offset(bitmapWidth, y),
                                        strokeWidth = 1f
                                    )
                                    y += gridStep
                                }

                                drawRect(
                                    color = primaryMap.copy(alpha = 0.35f),
                                    topLeft = Offset(16f, 16f),
                                    size = androidx.compose.ui.geometry.Size(bitmapWidth - 32f, bitmapHeight - 32f),
                                    style = Stroke(width = 2.5f)
                                )
                            }
                        }

                        // 2. INTERACTIVE VECTOR LAYER (ROADS, LOTS WITH SPATIAL VIEWPORT CULLING)
                        Canvas(
                            modifier = Modifier
                                .fillMaxSize()
                                .graphicsLayer(
                                    scaleX = scale,
                                    scaleY = scale,
                                    translationX = offset.x,
                                    translationY = offset.y,
                                    transformOrigin = TransformOrigin(0f, 0f)
                                )
                        ) {
                            // A. RENDER ROADS
                            for (parsedRoad in parsedRoads) {
                                if (!viewportBounds.intersects(parsedRoad.bounds)) continue

                                val road = parsedRoad.road
                                val polyline = parsedRoad.polyline
                                val path = Path().apply {
                                    moveTo(polyline[0].x * bitmapWidth, polyline[0].y * bitmapHeight)
                                    for (i in 1 until polyline.size) {
                                        lineTo(polyline[i].x * bitmapWidth, polyline[i].y * bitmapHeight)
                                    }
                                }
                                val isSelected = selectedRoad?.id == road.id
                                drawPath(
                                    path = path,
                                    color = if (isSelected) nhaMap.watch else nhaMap.onTrack,
                                    style = Stroke(width = if (isSelected) 8f else 4f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 6f), 0f))
                                )
                            }

                            // B. RENDER LOTS WITH SPATIAL VIEWPORT CULLING
                            // This layer is zoomed, so outline widths are divided by the zoom to stay thin on screen.
                            val px = 1f / scale
                            for (parsedLot in parsedLots) {
                                // Spatial Viewport Culling: Skip lots completely outside visible viewport
                                if (!viewportBounds.intersects(parsedLot.bounds)) continue

                                val lot = parsedLot.lot
                                val polygon = parsedLot.polygon
                                val isMatching = !isFilterActive || matchingLots.any { it.id == lot.id }
                                val path = Path().apply {
                                    moveTo(polygon[0].x * bitmapWidth, polygon[0].y * bitmapHeight)
                                    for (i in 1 until polygon.size) {
                                        lineTo(polygon[i].x * bitmapWidth, polygon[i].y * bitmapHeight)
                                    }
                                    close()
                                }
                                val previewNumber = renumberPreview[lot.id]
                                val isSelected = selectedLot?.id == lot.id || previewNumber != null || groupIds?.contains(lot.id) == true
                                val progressRecord = lotProgressMap[lot.id]
                                val progressValue = progressRecord?.physicalProgress ?: 0
                                val isBilled = progressRecord.anyBilled

                                // DERIVED FILL COLOR FROM PROGRESS % (0-100%)
                                val baseProgressColor = lotTo[lot.id]?.let { lerp(lotFrom[lot.id] ?: it, it, lotFade.value) }
                                    ?: lotFill(lot, progressValue, nhaMap)

                                val fillAlpha = when {
                                    isSelected -> 0.65f
                                    isMatching -> 0.40f
                                    else -> 0.08f // Dimmed non-matching lot fill
                                }

                                    val strokeColor = when {
                                        isSelected -> nhaMap.watch
                                        isMatching -> baseProgressColor
                                        else -> nhaMap.neutral.copy(alpha = 0.25f)
                                    }

                                    // Fill Layer
                                    drawPath(
                                        path = path,
                                        color = if (isSelected) nhaMap.watch.copy(alpha = fillAlpha) else baseProgressColor.copy(alpha = fillAlpha)
                                    )

                                    // Normal Lot Border Stroke Layer
                                    drawPath(
                                        path = path,
                                        color = strokeColor,
                                        style = Stroke(width = (if (isSelected) 3f else (if (isMatching) 1.5f else 0.75f)) * px)
                                    )

                                    // While renumbering, a dashed outline marks lots that still have the app's numbers.
                                    if (renumberBlock != null && previewNumber == null && (lot.isUnassigned && lot.isSaleable || lot.description.startsWith("Auto-detected") && lot.blockNumber != "OS")) {
                                        drawPath(
                                            path = path,
                                            color = nhaMap.watch,
                                            style = Stroke(width = 2f * px, pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f * px, 6f * px), 0f))
                                        )
                                    }

                                    // DISTINCT THICK BILLING BORDER (IF BILLED)
                                    if (isBilled && isMatching) {
                                        drawPath(
                                            path = path,
                                            color = primaryMap,
                                            style = Stroke(
                                                width = 3.5f * px,
                                                pathEffect = PathEffect.dashPathEffect(floatArrayOf(14f * px, 7f * px), 0f)
                                            )
                                        )
                                    }

                                    // The fill colour already shows progress, so only the renumber preview labels lots (with the new number).
                                    if (previewNumber != null) {
                                        val centroid = parsedLot.centroid
                                        val textLayoutResult = textMeasurer.measure(
                                            text = "$previewNumber",
                                            style = TextStyle(
                                                color = if (isMatching) onSurfaceMap else nhaMap.neutral.copy(alpha = 0.5f),
                                                // Same size on screen at any zoom; the layer scales everything else.
                                                fontSize = 9.sp / scale,
                                                fontWeight = FontWeight.SemiBold
                                            )
                                        )
                                        // A plan of hundreds of lots: label only the lots wide enough to hold one.
                                        val lotWidth = (parsedLot.bounds.maxX - parsedLot.bounds.minX) * bitmapWidth
                                        if (textLayoutResult.size.width <= lotWidth * 1.2f || isSelected) drawText(
                                            textLayoutResult = textLayoutResult,
                                            topLeft = Offset(
                                                x = centroid.x * bitmapWidth - (textLayoutResult.size.width / 2f),
                                                y = centroid.y * bitmapHeight - (textLayoutResult.size.height / 2f)
                                            )
                                        )
                                    }
                                }

                            // The plan area that prints, and the first corner once tapped.
                            if (framing) {
                                planFrame?.let { f ->
                                    drawRect(
                                        color = nhaMap.watch,
                                        topLeft = Offset(f[0] * bitmapWidth, f[1] * bitmapHeight),
                                        size = androidx.compose.ui.geometry.Size((f[2] - f[0]) * bitmapWidth, (f[3] - f[1]) * bitmapHeight),
                                        style = Stroke(width = 2f * px, pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f * px, 6f * px), 0f))
                                    )
                                }
                                frameCorner?.let { drawCircle(color = nhaMap.watch, radius = 6f * px, center = Offset(it.x * bitmapWidth, it.y * bitmapHeight)) }
                            }

                            // C. RENDER DRAFT DIGITIZATION POINTS & LINES
                            if (draftPoints.isNotEmpty()) {
                                val draftPath = Path().apply {
                                    moveTo(draftPoints[0].x * bitmapWidth, draftPoints[0].y * bitmapHeight)
                                    for (i in 1 until draftPoints.size) {
                                        lineTo(draftPoints[i].x * bitmapWidth, draftPoints[i].y * bitmapHeight)
                                    }
                                    if ((interactionMode == SdpInteractionMode.DIGITIZING_LOT || interactionMode == SdpInteractionMode.TAP_ADD_LOT) && draftPoints.size >= 3) {
                                        close()
                                    }
                                }

                                drawPath(
                                    path = draftPath,
                                    color = nhaMap.watch,
                                    style = Stroke(width = 3.5f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 4f), 0f))
                                )

                                for (pt in draftPoints) {
                                    drawCircle(
                                        color = nhaMap.watch,
                                        radius = 6f,
                                        center = Offset(pt.x * bitmapWidth, pt.y * bitmapHeight)
                                    )
                                }
                            }
                        }

                        // FLOATING INTERACTIVE ZOOM CONTROLS TOOLBAR (TOP-RIGHT OVERLAY)
                        Surface(
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.95f),
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(10.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                // Scrolls sideways on a narrow phone instead of squeezing RESET into a column of letters.
                                modifier = Modifier.horizontalScroll(rememberScrollState()).padding(4.dp)
                            ) {
                                // Zoom Presets: 25%, 50%, 100%, 250%
                                listOf(
                                    0.25f to "25%",
                                    0.50f to "50%",
                                    1.00f to "100%",
                                    2.50f to "250%"
                                ).forEach { (targetScale, label) ->
                                    val isSelected = kotlin.math.abs(scale - targetScale) < 0.08f
                                    Surface(
                                        color = if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface,
                                        shape = RoundedCornerShape(6.dp),
                                        border = BorderStroke(1.dp, if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                                        modifier = Modifier.clickable {
                                            scale = targetScale
                                            if (targetScale == 1.00f) {
                                                offset = Offset.Zero
                                            }
                                        }
                                    ) {
                                        Text(
                                            text = label,
                                            style = MaterialTheme.typography.labelSmall.copy(
                                                color = if (isSelected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
                                                fontWeight = FontWeight.SemiBold,
                                                fontSize = 12.sp
                                            ),
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                                        )
                                    }
                                }

                                Spacer(modifier = Modifier.width(2.dp))

                                // Zoom Out (-) Button
                                IconButton(
                                    onClick = { scale = (scale / 1.25f).coerceIn(0.2f, 5.0f) },
                                    modifier = Modifier.size(30.dp)
                                ) {
                                    Icon(Icons.Default.Remove, contentDescription = "Zoom Out", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(16.dp))
                                }

                                // Live Percentage Readout
                                Text(
                                    text = "${(scale * 100).toInt()}%",
                                    style = MaterialTheme.typography.labelSmall.copy(
                                        color = MaterialTheme.colorScheme.primary,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 12.sp
                                    ),
                                    modifier = Modifier.padding(horizontal = 2.dp)
                                )

                                // Zoom In (+) Button
                                IconButton(
                                    onClick = { scale = (scale * 1.25f).coerceIn(0.2f, 5.0f) },
                                    modifier = Modifier.size(30.dp)
                                ) {
                                    Icon(Icons.Default.Add, contentDescription = "Zoom In", tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(16.dp))
                                }

                                // Recenter View / Reset Target Button
                                Surface(
                                    color = MaterialTheme.colorScheme.surface,
                                    shape = RoundedCornerShape(6.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.clickable {
                                        scale = 1.00f
                                        offset = Offset.Zero
                                    }
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
                                    ) {
                                        Icon(Icons.Default.CenterFocusWeak, contentDescription = "Recenter View", tint = LocalNHAColors.current.watch, modifier = Modifier.size(14.dp))
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text("RESET", fontSize = 12.sp, color = LocalNHAColors.current.watch, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }

                // RENUMBER BLOCK PANEL: the plan above previews the numbers as they are set.
                if (renumberBlock != null) {
                    val block = renumberBlock!!
                    val blockLots = activeLots.filter { it.id in renumberIds }
                    val target = renumberTo.trim()
                    val first = renumberFirst.trim().toIntOrNull()
                    val othersInTarget = activeLots.count { it.blockNumber == target && it.id !in renumberIds }
                    // Blocks with lots nobody has renumbered yet, and numbers two lots share.
                    val blocksToDo = activeLots.filter { !it.isUnassigned && it.description.startsWith("Auto-detected") && it.blockNumber != "OS" }.map { it.blockNumber }.distinct().size
                    val unnamed = activeLots.count { it.isUnassigned && it.isSaleable }
                    val duplicates = activeLots.filter { !it.isUnassigned }.groupBy { it.blockNumber to it.lotNumber }.filter { it.value.size > 1 }.keys.map { (b, l) -> "B$b-L$l" }
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.97f),
                        shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                if (blockLots.isEmpty()) "Renumber blocks" else if (block.isBlank()) "Number lots (${blockLots.size} lots)" else "Renumber Block $block (${blockLots.size} lots)",
                                style = MaterialTheme.typography.titleSmall.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                            )
                            Text(
                                if (blockLots.isEmpty()) "Saved. Tap a lot to renumber its block."
                                else if (block.isBlank()) "Tap the other lots of this block to add them, then type the block on the plan and its first lot."
                                else "Check the numbers on the shaded lots against the plan. Tap a lot to add it to this block or take it out.",
                                style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                            )
                            Text(
                                if (unnamed > 0) "$unnamed ${if (unnamed == 1) "lot has" else "lots have"} no block and lot yet (dashed outline)."
                                else if (blocksToDo == 0) "Every found block is renumbered."
                                else "$blocksToDo ${if (blocksToDo == 1) "block still has" else "blocks still have"} the app's numbers (dashed outline).",
                                style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.primary),
                                modifier = Modifier.testTag("renumber_blocks_to_do")
                            )
                            if (duplicates.isNotEmpty()) {
                                Text(
                                    "Used twice: " + duplicates.take(4).joinToString(", ") + if (duplicates.size > 4) " and ${duplicates.size - 4} more" else "",
                                    style = MaterialTheme.typography.bodySmall.copy(color = LocalNHAColors.current.behind),
                                    modifier = Modifier.testTag("renumber_duplicates")
                                )
                            }
                            if (blockLots.isNotEmpty()) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = renumberTo,
                                        onValueChange = { renumberTo = it.take(10) },
                                        label = { Text("Block on plan") },
                                        singleLine = true,
                                        modifier = Modifier.weight(1f).testTag("renumber_block_field")
                                    )
                                    OutlinedTextField(
                                        value = renumberFirst,
                                        onValueChange = { v -> renumberFirst = v.filter { it.isDigit() }.take(4) },
                                        label = { Text("First lot") },
                                        singleLine = true,
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                        modifier = Modifier.weight(1f).testTag("renumber_first_field")
                                    )
                                }
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    modifier = Modifier.horizontalScroll(rememberScrollState())
                                ) {
                                    FilterChip(
                                        selected = renumberPattern == BlockNumbering.Pattern.ODD_EVEN,
                                        onClick = { renumberPattern = BlockNumbering.Pattern.ODD_EVEN },
                                        label = { Text("Odd / even rows") }
                                    )
                                    FilterChip(
                                        selected = renumberPattern == BlockNumbering.Pattern.CONSECUTIVE,
                                        onClick = { renumberPattern = BlockNumbering.Pattern.CONSECUTIVE },
                                        label = { Text("Consecutive") }
                                    )
                                    FilterChip(selected = renumberOtherEnd, onClick = { renumberOtherEnd = !renumberOtherEnd }, label = { Text("Start from other end") })
                                    FilterChip(selected = renumberOtherRow, onClick = { renumberOtherRow = !renumberOtherRow }, label = { Text("Start on other row") })
                                }
                                if (othersInTarget > 0) {
                                    Text(
                                        "Block $target already has $othersInTarget other ${if (othersInTarget == 1) "lot" else "lots"}. They keep their numbers until you renumber them.",
                                        style = MaterialTheme.typography.bodySmall.copy(color = LocalNHAColors.current.watch)
                                    )
                                }
                            }
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                TextButton(onClick = { renumberBlock = null; renumberIds = emptySet() }) {
                                    Text(if (blockLots.isEmpty()) "Done" else "Close", color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                if (blockLots.isNotEmpty()) {
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Button(shape = MaterialTheme.shapes.small, 
                                        enabled = target.isNotEmpty() && first != null,
                                        onClick = {
                                            onRenumberLots(
                                                blockLots.mapNotNull { lot -> renumberPreview[lot.id]?.let { lot.copy(blockNumber = target, lotNumber = it.toString()) } },
                                                block
                                            )
                                            // Stay open so the next tap picks the next block.
                                            renumberIds = emptySet()
                                        },
                                        modifier = Modifier.testTag("renumber_save_button")
                                    ) { Text("Save numbers") }
                                }
                            }
                        }
                    }
                }

                if (framing && activeSdpPlan != null) {
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.95f),
                        shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text("Plan area for printing", style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold))
                            Text(
                                if (frameCorner == null) "The dashed box is what prints. Tap one corner of the plan area, then the opposite corner."
                                else "Now tap the opposite corner.",
                                style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                            )
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                                TextButton(onClick = { framing = false; frameCorner = null }) { Text("Close", color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                TextButton(onClick = { onSetPlanFrame(activeSdpPlan, listOf(0f, 0f, 1f, 1f)); framing = false; frameCorner = null }) { Text("Whole page") }
                                TextButton(
                                    onClick = { onSetPlanFrame(activeSdpPlan, null); framing = false; frameCorner = null },
                                    modifier = Modifier.testTag("frame_fit_lots")
                                ) { Text("Fit to lots") }
                            }
                        }
                    }
                }

                groupIds?.let { group ->
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.95f),
                        shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text(
                                "${group.size} lot${if (group.size == 1) "" else "s"} selected",
                                style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                            )
                            Text("Tap lots on the plan to add or remove them.", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                                TextButton(onClick = { groupIds = null }) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                Box {
                                    TextButton(enabled = group.isNotEmpty(), onClick = { showGroupUse = true }, modifier = Modifier.testTag("group_use_button")) { Text("Set use") }
                                    DropdownMenu(expanded = showGroupUse, onDismissRequest = { showGroupUse = false }) {
                                        LOT_USES.forEach { use ->
                                            DropdownMenuItem(text = { Text(use) }, onClick = {
                                                onSetLotUse(activeLots.filter { it.id in group }, use)
                                                showGroupUse = false
                                                groupIds = null
                                            })
                                        }
                                    }
                                }
                                TextButton(enabled = group.isNotEmpty(), onClick = { showGroupBilling = true }, modifier = Modifier.testTag("group_billing_button")) { Text("Billing") }
                                Spacer(modifier = Modifier.width(8.dp))
                                Button(shape = MaterialTheme.shapes.small, 
                                    enabled = group.isNotEmpty(),
                                    onClick = { showGroupProgress = true },
                                    modifier = Modifier.testTag("group_update_button")
                                ) { Text("Update progress") }
                            }
                        }
                    }
                }

                // BOTTOM SELECTION INFO CARD (WITH PHASE 7 RECORD INSPECTION & HISTORY ACTIONS)
                if (renumberBlock == null && groupIds == null && (selectedLot != null || selectedRoad != null)) {
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.95f),
                        shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                if (selectedLot != null) {
                                    val progressRecord = lotProgressMap[selectedLot!!.id]
                                    val progressVal = progressRecord?.physicalProgress ?: 0
                                    val isBilled = progressRecord.anyBilled

                                    Column(modifier = Modifier.weight(1f)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Icon(Icons.Default.HomeWork, contentDescription = "Lot", tint = getLotProgressFillColor(progressVal), modifier = Modifier.size(18.dp))
                                            Spacer(modifier = Modifier.width(6.dp))
                                            Text(
                                                text = selectedLot!!.label,
                                                style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                                            )
                                            Spacer(modifier = Modifier.width(8.dp))
                                            Surface(
                                                color = if (isBilled) LocalNHAColors.current.onTrack else MaterialTheme.colorScheme.surface,
                                                shape = RoundedCornerShape(4.dp),
                                                border = BorderStroke(1.dp, if (isBilled) LocalNHAColors.current.onTrack else MaterialTheme.colorScheme.outlineVariant)
                                            ) {
                                                Text(
                                                    text = if (isBilled) "● ${progressRecord.billingLabel}" else "NOT BILLED",
                                                    style = MaterialTheme.typography.labelSmall.copy(
                                                        color = if (isBilled) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.onSurfaceVariant,
                                                        fontWeight = FontWeight.SemiBold
                                                    ),
                                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                                )
                                            }
                                        }
                                        Text(
                                            text = (if (selectedLot!!.isRoadLot) "Road: ${com.example.util.SdpSummary.ROAD_STATES[com.example.util.SdpSummary.roadState(progressVal)]} • Drainage: ${if ((progressRecord?.drainageProgress ?: 0) >= 100) "Completed" else "Not completed"}"
                                                else "Progress: ${progressVal}% (${progressRecord?.constructionStatus ?: "Not Started"})") + " • Area: ${selectedLot!!.lotAreaSqM} sq.m • Unit: ${selectedLot!!.housingUnitNumber.ifBlank { "N/A" }}",
                                            style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        )
                                        if (progressRecord?.lastModifiedBy?.isNotBlank() == true) {
                                            Text(
                                                text = "Last Updated: ${progressRecord.lastModifiedDate} by ${progressRecord.lastModifiedBy}",
                                                style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.primary)
                                            )
                                        }
                                    }
                                } else if (selectedRoad != null) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Icon(Icons.Default.Timeline, contentDescription = "Road", tint = LocalNHAColors.current.onTrack, modifier = Modifier.size(18.dp))
                                            Spacer(modifier = Modifier.width(6.dp))
                                            Text(
                                                text = selectedRoad!!.roadName,
                                                style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                                            )
                                        }
                                        Text(
                                            text = "Type: ${selectedRoad!!.roadType} • Internal ID: ${selectedRoad!!.id}",
                                            style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        )
                                    }
                                }

                                IconButton(onClick = {
                                    selectedLot = null
                                    selectedRoad = null
                                }) {
                                    Icon(Icons.Default.Close, contentDescription = "Close", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }

                            // Action Bar inside info sheet
                            if (selectedLot != null) {
                                Spacer(modifier = Modifier.height(10.dp))
                                // Two buttons per row: four in one row can't fit 12sp labels on a phone.
                                @OptIn(ExperimentalLayoutApi::class)
                                FlowRow(
                                    modifier = Modifier.fillMaxWidth(),
                                    maxItemsInEachRow = 2,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    if (canDigitize) Button(
                                        onClick = { showProgressDialogLot = selectedLot },
                                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary),
                                        shape = RoundedCornerShape(6.dp),
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                        modifier = Modifier.weight(1f).height(32.dp)
                                    ) {
                                        Text("UPDATE PROGRESS", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }

                                    if (canDigitize) Button(
                                        onClick = { showRecordInspectionDialogLot = selectedLot },
                                        colors = ButtonDefaults.buttonColors(containerColor = LocalNHAColors.current.onTrack, contentColor = MaterialTheme.colorScheme.surface),
                                        shape = RoundedCornerShape(6.dp),
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                        modifier = Modifier.weight(1f).height(32.dp)
                                    ) {
                                        Icon(Icons.Default.FactCheck, contentDescription = "Record", modifier = Modifier.size(12.dp))
                                        Spacer(modifier = Modifier.width(2.dp))
                                        Text("RECORD INSPECTION", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }

                                    Button(
                                        onClick = { showLotInfoDialog = selectedLot },
                                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.surface, contentColor = MaterialTheme.colorScheme.onSurface),
                                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                        shape = RoundedCornerShape(6.dp),
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                        modifier = Modifier.weight(1f).height(32.dp)
                                    ) {
                                        Text("HISTORY & DETAILS", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }

                                    if (canDigitize) {
                                        Button(
                                            onClick = { lotToDeactivate = selectedLot },
                                            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.surface, contentColor = MaterialTheme.colorScheme.onSurfaceVariant),
                                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                            shape = RoundedCornerShape(6.dp),
                                            contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                            modifier = Modifier.weight(1f).height(32.dp).testTag("remove_lot_button")
                                        ) {
                                            Text("REMOVE", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                        }
                                    }
                                }
                                if (canDigitize && selectedLot != null) {
                                    Spacer(modifier = Modifier.height(6.dp))
                                    OutlinedButton(
                                        onClick = { startRenumber(selectedLot!!) },
                                        shape = RoundedCornerShape(6.dp),
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                        modifier = Modifier.fillMaxWidth().height(32.dp).testTag("renumber_block_button")
                                    ) {
                                        Text(if (selectedLot!!.isUnassigned) "NUMBER LOTS" else "RENUMBER BLOCK ${selectedLot!!.blockNumber}", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                    Spacer(modifier = Modifier.height(6.dp))
                                    OutlinedButton(
                                        onClick = { groupIds = setOf(selectedLot!!.id); selectedLot = null },
                                        shape = RoundedCornerShape(6.dp),
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                        modifier = Modifier.fillMaxWidth().height(32.dp).testTag("group_select_button")
                                    ) {
                                        Text("SELECT MORE LOTS (SAME PROGRESS)", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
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

    // --- MODAL DIALOGS ---

    // 1. PROGRESS LEGEND MODAL
    if (showLegendDialog) {
        SdpLegendDialog(onDismiss = { showLegendDialog = false })
    }

    // 2. RECORD FORMAL INSPECTION SNAPSHOT MODAL (PHASE 7)
    if (showRecordInspectionDialogLot != null && activeSdpPlan != null) {
        val targetLot = showRecordInspectionDialogLot!!
        val currentProgress = lotProgressMap[targetLot.id]
        RecordInspectionSnapshotDialog(
            lot = targetLot,
            currentProgress = currentProgress,
            defaultContractor = project.contractor,
            onDismiss = { showRecordInspectionDialogLot = null },
            onSubmitInspection = { progressVal: Int, status: String, activity: String, contractor: String, remarks: String, billingStatus: String, billingRef: String ->
                onRecordInspection(
                    targetLot.id,
                    progressVal,
                    status,
                    activity,
                    contractor,
                    remarks,
                    billingStatus,
                    billingRef
                )
                showRecordInspectionDialogLot = null
            }
        )
    }

    // 3. UPDATE LOT CONSTRUCTION PROGRESS & BILLING MODAL (NORMAL TAP)
    if (showProgressDialogLot != null && activeSdpPlan != null) {
        val targetLot = showProgressDialogLot!!
        val currentProgress = lotProgressMap[targetLot.id]
        var pendingRename: Pair<String, String>? = null
        UpdateLotProgressDialog(
            lot = targetLot,
            currentProgress = currentProgress,
            defaultContractor = project.contractor,
            canManageBilling = canDigitize,
            onDismiss = { showProgressDialogLot = null },
            onSubmitProgress = { progressVal: Int, status: String, activity: String, startDate: String, targetDate: String, contractor: String, remarks: String, photos: List<String>, use: String, drainage: Int? ->
                // Both writes carry the new name and use, so neither undoes the other.
                val name = pendingRename
                if (use != targetLot.use) onSetLotUse(listOf(name?.let { targetLot.copy(blockNumber = it.first, lotNumber = it.second) } ?: targetLot), use)
                if (name != null) onRenameLot(targetLot.copy(lotUse = use), name.first, name.second)
                onUpdateLotProgress(
                    targetLot.id,
                    progressVal,
                    status,
                    activity,
                    startDate,
                    targetDate,
                    contractor,
                    remarks,
                    photos,
                    drainage
                )
                showProgressDialogLot = null
            },
            onToggleBillingRequested = { milestone: Int, shouldBeBilled: Boolean ->
                lotToToggleBilling = Triple(targetLot, milestone, shouldBeBilled)
            },
            takenNames = activeLots.filter { it.id != targetLot.id && !it.isUnassigned }.map { it.blockNumber to it.lotNumber }.toSet(),
            // Called right before onSubmitProgress on Save.
            onRename = { block, lotNo -> pendingRename = block to lotNo }
        )
    }

    if (showGroupProgress) {
        val group = groupIds.orEmpty()
        GroupProgressDialog(
            count = group.size,
            onDismiss = { showGroupProgress = false },
            onSubmit = { progressVal, status, activity, remarks ->
                // Each lot keeps its own dates, contractor and photos.
                group.forEach { id ->
                    val existing = lotProgressMap[id]
                    onUpdateLotProgress(
                        id, progressVal, status, activity,
                        existing?.startDate ?: "", existing?.targetCompletionDate ?: "",
                        existing?.contractor?.ifBlank { project.contractor } ?: project.contractor,
                        remarks, null, null
                    )
                }
                showGroupProgress = false
                groupIds = null
            }
        )
    }

    if (showGroupBilling) {
        val group = groupIds.orEmpty().toList()
        GroupBillingDialog(
            progress = group.map { lotProgressMap[it] },
            onDismiss = { showGroupBilling = false },
            billingRefs = billingRefs,
            onSubmit = { milestone, billed, reference, remarks, picks ->
                group.filterIndexed { i, _ -> picks[i] }.forEach { onUpdateLotBillingStatus(it, milestone, billed, reference, remarks) }
                showGroupBilling = false
                groupIds = null
            }
        )
    }

    // 4. DEVELOPER BILLING CONFIRMATION DIALOG
    if (lotToToggleBilling != null) {
        val (targetLot, milestone, markAsBilled) = lotToToggleBilling!!
        val share = if (milestone == 1) "M1 (80%)" else "M2 (20%)"
        var billingRef by remember { mutableStateOf("") }
        var billingRemarks by remember { mutableStateOf("") }

        AlertDialog(
            onDismissRequest = { lotToToggleBilling = null },
            containerColor = MaterialTheme.colorScheme.surfaceVariant,
            title = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.ReceiptLong, contentDescription = "Billing", tint = if (markAsBilled) LocalNHAColors.current.onTrack else LocalNHAColors.current.behind)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = if (markAsBilled) "Mark $share of ${targetLot.label} as BILLED?" else "Mark $share of ${targetLot.label} as NOT BILLED?",
                        style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                    )
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = if (markAsBilled)
                            "This lot will be highlighted with a distinct cyan billing border on the Interactive SDP."
                        else
                            "The $share billing will be removed from this lot.",
                        style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                    )
                    if (markAsBilled) {
                        BillingRefField(billingRef, billingRefs) { billingRef = it }
                        OutlinedTextField(
                            value = billingRemarks,
                            onValueChange = { billingRemarks = it },
                            label = { Text("Billing Remarks (Optional)") },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            },
            confirmButton = {
                Button(shape = MaterialTheme.shapes.small, 
                    onClick = {
                        onUpdateLotBillingStatus(targetLot.id, milestone, markAsBilled, billingRef.trim(), billingRemarks.trim())
                        lotToToggleBilling = null
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (markAsBilled) LocalNHAColors.current.onTrack else LocalNHAColors.current.behind,
                        contentColor = MaterialTheme.colorScheme.surface
                    )
                ) {
                    Text(if (markAsBilled) "CONFIRM M$milestone BILLED" else "CONFIRM M$milestone UNBILL", fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = { lotToToggleBilling = null }) {
                    Text("CANCEL", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        )
    }

    // 5. DETAILED LOT INFORMATION & HISTORICAL TIMELINE MODAL (PHASE 7)
    if (showLotInfoDialog != null) {
        val targetLot = showLotInfoDialog!!
        val currentProgress = lotProgressMap[targetLot.id]
        LotInfoDialog(
            lot = targetLot,
            currentProgress = currentProgress,
            sdpVersion = activeSdpPlan?.version ?: 1,
            canEdit = canDigitize,
            onGetInspections = { onGetInspectionsForLot(targetLot.id) },
            onDismiss = { showLotInfoDialog = null },
            onRecordInspectionRequested = {
                showRecordInspectionDialogLot = targetLot
                showLotInfoDialog = null
            },
            onViewAuditTrailRequested = {
                showLotAuditTrailDialogLot = targetLot
                showLotInfoDialog = null
            },
            onEditGeometry = {
                interactionMode = SdpInteractionMode.DIGITIZING_LOT
                showLotInfoDialog = null
            },
            onDeactivate = {
                lotToDeactivate = targetLot
                showLotInfoDialog = null
            }
        )
    }

    // 5b. LOT AUDIT HISTORY MODAL (PHASE 8)
    if (showLotAuditTrailDialogLot != null) {
        val targetLot = showLotAuditTrailDialogLot!!
        LotAuditHistoryDialog(
            lot = targetLot,
            auditLogs = auditLogs,
            onDismiss = { showLotAuditTrailDialogLot = null }
        )
    }

    // 6. ADD LOT DIALOG
    if (showAddLotDialog && activeSdpPlan != null) {
        LaunchedEffect(Unit) {
            draftArea = null
            onLotArea(activeSdpPlan, draftPoints.map { it.toPage() }.map { it.x to it.y }) { draftArea = it }
        }
        AddLotDialog(
            suggestedArea = draftArea,
            onDismiss = {
                showAddLotDialog = false
                // A traced outline is thrown away on cancel; tapped corners stay for more tapping.
                if (interactionMode == SdpInteractionMode.TAP_ADD_LOT) draftPoints.clear()
            },
            onSubmit = { use: String, block: String, lot: String, unit: String, area: Double, desc: String ->
                val json = normalizedToJson(draftPoints.map { it.toPage() })
                onAddLot(use, block, lot, unit, area, json, desc)
                draftPoints.clear()
                showAddLotDialog = false
            }
        )
    }

    // 6b. PLAN SCALE
    if (showScaleDialog && activeSdpPlan != null) {
        var scaleText by remember { mutableStateOf(activeSdpPlan.scaleDenominator.takeIf { it > 0 }?.toString() ?: "") }
        val scale = scaleText.toIntOrNull()?.takeIf { it in 10..100000 }
        AlertDialog(
            onDismissRequest = { showScaleDialog = false },
            containerColor = MaterialTheme.colorScheme.surface,
            title = { Text("Plan scale", fontWeight = FontWeight.SemiBold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Type the scale printed on the plan, e.g. SCALE 1:1000. Lot areas are worked out from it; areas someone typed in stay.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("1 : ", style = MaterialTheme.typography.titleMedium)
                        OutlinedTextField(
                            value = scaleText,
                            onValueChange = { v -> scaleText = v.filter { it.isDigit() }.take(6) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.weight(1f).testTag("plan_scale_field")
                        )
                    }
                }
            },
            confirmButton = {
                Button(shape = MaterialTheme.shapes.small, 
                    enabled = scale != null,
                    onClick = {
                        onSetPlanScale(activeSdpPlan, scale!!)
                        showScaleDialog = false
                    },
                    modifier = Modifier.testTag("plan_scale_save")
                ) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showScaleDialog = false }) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
        )
    }

    // 7. ADD ROAD DIALOG
    if (showAddRoadDialog && activeSdpPlan != null) {
        AddRoadDialog(
            onDismiss = { showAddRoadDialog = false },
            onSubmit = { name: String, type: String ->
                val json = normalizedToJson(draftPoints.map { it.toPage() })
                onAddRoad(name, type, json)
                draftPoints.clear()
                showAddRoadDialog = false
            }
        )
    }

    // 8. DEACTIVATE LOT CONFIRMATION
    if (lotToDeactivate != null) {
        AlertDialog(
            onDismissRequest = { lotToDeactivate = null },
            containerColor = MaterialTheme.colorScheme.surfaceVariant,
            title = { Text("Remove ${lotToDeactivate!!.label}?", color = MaterialTheme.colorScheme.onSurface) },
            text = { Text("The lot is taken off the plan on every phone. Its progress and billing history stay in the audit log.", color = MaterialTheme.colorScheme.onSurfaceVariant) },
            confirmButton = {
                Button(shape = MaterialTheme.shapes.small, 
                    onClick = {
                        onDeactivateLot(lotToDeactivate!!)
                        selectedLot = null
                        lotToDeactivate = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = LocalNHAColors.current.behind, contentColor = MaterialTheme.colorScheme.surface)
                ) { Text("Remove") }
            },
            dismissButton = { TextButton(onClick = { lotToDeactivate = null }) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
        )
    }

    // 8b. REMOVE ALL FOUND LOTS CONFIRMATION
    if (confirmRemoveDetected && activeSdpPlan != null) {
        val removable = activeLots.count { it.description.startsWith("Auto-detected") && !lotProgressMap.containsKey(it.id) }
        val kept = activeLots.count { it.description.startsWith("Auto-detected") && lotProgressMap.containsKey(it.id) }
        AlertDialog(
            onDismissRequest = { confirmRemoveDetected = false },
            containerColor = MaterialTheme.colorScheme.surface,
            title = { Text("Remove $removable found ${if (removable == 1) "lot" else "lots"}?", fontWeight = FontWeight.SemiBold) },
            text = {
                Text(
                    "Lots the app found that have no progress yet are taken off the plan on every phone. " +
                        "Lots you added yourself or renumbered stay" + (if (kept > 0) ", and so do the $kept found ${if (kept == 1) "lot that already has" else "lots that already have"} progress." else ".") +
                        " Find lots can add them again.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            },
            confirmButton = {
                Button(shape = MaterialTheme.shapes.small, 
                    onClick = {
                        onRemoveDetectedLots(activeSdpPlan)
                        selectedLot = null
                        confirmRemoveDetected = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = LocalNHAColors.current.behind, contentColor = MaterialTheme.colorScheme.surface),
                    modifier = Modifier.testTag("confirm_remove_found_lots")
                ) { Text("Remove") }
            },
            dismissButton = { TextButton(onClick = { confirmRemoveDetected = false }) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
        )
    }

    // 9. DEACTIVATE ROAD CONFIRMATION
    if (roadToDeactivate != null) {
        AlertDialog(
            onDismissRequest = { roadToDeactivate = null },
            containerColor = MaterialTheme.colorScheme.surfaceVariant,
            title = { Text("Deactivate Road '${roadToDeactivate!!.roadName}'?", color = MaterialTheme.colorScheme.onSurface) },
            text = { Text("Deactivated roads will be hidden from monitoring mode but preserved in history.", color = MaterialTheme.colorScheme.onSurfaceVariant) },
            confirmButton = {
                Button(shape = MaterialTheme.shapes.small, 
                    onClick = {
                        onDeactivateRoad(roadToDeactivate!!)
                        selectedRoad = null
                        roadToDeactivate = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = LocalNHAColors.current.behind, contentColor = MaterialTheme.colorScheme.surface)
                ) { Text("Deactivate") }
            },
            dismissButton = { TextButton(onClick = { roadToDeactivate = null }) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
        )
    }

    if (confirmDeletePlan && activeSdpPlan != null) {
        val site = if (sites.size > 1) " of ${com.example.data.model.SdpSites.label(activeSdpPlan.siteName)}" else ""
        AlertDialog(
            onDismissRequest = { confirmDeletePlan = false },
            containerColor = MaterialTheme.colorScheme.surface,
            title = { Text("Delete SDP v${activeSdpPlan.version}$site?", fontWeight = FontWeight.SemiBold) },
            text = {
                Text(
                    "This removes the plan PDF and its ${activeLots.size} lots, with their progress, billing and inspection records, " +
                        "from every phone and the website. This cannot be undone.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            },
            confirmButton = {
                Button(
                    onClick = { onDeletePlan(activeSdpPlan); confirmDeletePlan = false },
                    shape = MaterialTheme.shapes.small,
                    colors = ButtonDefaults.buttonColors(containerColor = LocalNHAColors.current.behind, contentColor = MaterialTheme.colorScheme.surface),
                    modifier = Modifier.testTag("confirm_delete_plan")
                ) { Text("Delete") }
            },
            dismissButton = { TextButton(onClick = { confirmDeletePlan = false }) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
        )
    }

    // 10. UPLOAD SDP DIALOG
    if (showUploadDialog) {
        AddSdpPlanDialog(
            currentVersion = (sitePlans.maxOfOrNull { it.version } ?: 0) + 1,
            onDismiss = { showUploadDialog = false },
            onSubmit = { planName: String, pdfUriString: String, desc: String ->
                detectAfterUpload = pdfUriString.isNotBlank()
                onUploadSdpPlan(planName, pdfUriString, desc)
                showUploadDialog = false
            },
            currentSite = activeSdpPlan?.siteName,
            takenSites = sites,
            onSubmitNewSite = { newSite, currentSiteName, planName, pdfUriString, desc ->
                detectAfterUpload = true
                onAddSite(newSite, currentSiteName, planName, pdfUriString, desc)
                showUploadDialog = false
            }
        )
    }

    if (showPrintDialog && activeSdpPlan != null) {
        PrintPlanDialog(
            currentSite = activeSdpPlan.siteName,
            siteCount = sites.size,
            onDismiss = { showPrintDialog = false },
            onPrint = { allSites, landscape ->
                showPrintDialog = false
                onPrintPlan(allSites, landscape)
            }
        )
    }

    if (showMoveSiteDialog && activeSdpPlan != null) {
        MoveToSiteDialog(
            plan = activeSdpPlan,
            takenSites = sites,
            onDismiss = { showMoveSiteDialog = false },
            onConfirm = { newSite, currentSiteName ->
                onMoveToNewSite(activeSdpPlan, newSite, currentSiteName)
                lastMove = Triple(activeSdpPlan, newSite, currentSiteName)
                showMoveSiteDialog = false
            }
        )
    }

    // 11. DETECTED LOTS REVIEW
    detectedAreas?.let { areas ->
        val plan = activeSdpPlan
        val lotCount = areas.count { it.isLot }
        val blockCount = areas.filter { it.isLot }.map { it.block }.distinct().size
        val largeCount = areas.count { !it.isLot }
        val namedCount = areas.count { it.isLot && it.lotName.isNotBlank() }
        val updatedDetected = activeLots.count { it.description.startsWith("Auto-detected") && lotProgressMap.containsKey(it.id) }
        AlertDialog(
            onDismissRequest = { detectedAreas = null },
            containerColor = MaterialTheme.colorScheme.surface,
            icon = { Icon(Icons.Default.AutoFixHigh, contentDescription = null, tint = MaterialTheme.colorScheme.primary) },
            title = { Text("Lots found in the plan", fontWeight = FontWeight.SemiBold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Found $lotCount lots in $blockCount blocks" + if (largeCount > 0) ", and $largeCount larger areas (open spaces or facilities)." else ".")
                    Text(
                        when (namedCount) {
                            lotCount -> "Each lot takes the block and lot printed on the plan. Check them, and use Number lots to fix a block. "
                            0 -> "The plan's block and lot numbers could not be read, so the lots come in without them. Tap a lot and set its Block and Lot in Update Progress, or use Number lots to number a block at once. "
                            else -> "$namedCount lots take the block and lot printed on the plan; the other ${lotCount - namedCount} come in without them. Tap a lot and set its Block and Lot in Update Progress, or use Number lots to number a block at once. "
                        } +
                            "Earlier found lots with no progress yet are replaced; renumbered lots stay" +
                            if (updatedDetected > 0) "; the $updatedDetected with progress stay." else ".",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            },
            confirmButton = {
                Button(shape = MaterialTheme.shapes.small, 
                    onClick = { if (plan != null) onAddDetectedLots(plan, areas.filter { it.isLot }); detectedAreas = null },
                    modifier = Modifier.testTag("add_detected_lots")
                ) { Text("Add lots") }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (largeCount > 0) {
                        TextButton(onClick = { if (plan != null) onAddDetectedLots(plan, areas); detectedAreas = null }) {
                            Text("Add lots and larger areas")
                        }
                    }
                    TextButton(onClick = { detectedAreas = null }) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            }
        )
    }
    if (detectFailed) {
        AlertDialog(
            onDismissRequest = { detectFailed = false },
            containerColor = MaterialTheme.colorScheme.surface,
            title = { Text("No lots found", fontWeight = FontWeight.SemiBold) },
            text = {
                Text(
                    "The app finds lots in a plan PDF exported from CAD, where each lot is a closed outline. " +
                        "A scanned plan or a photo has no clear outlines; add its lots by hand in Digitize mode.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            },
            confirmButton = { TextButton(onClick = { detectFailed = false }) { Text("OK") } }
        )
    }
}
}

// --- PHASE 7 RECORD INSPECTION SNAPSHOT DIALOG ---
@Composable
fun RecordInspectionSnapshotDialog(
    lot: SdpLot,
    currentProgress: SdpLotProgress?,
    defaultContractor: String,
    onDismiss: () -> Unit,
    onSubmitInspection: (
        progress: Int,
        status: String,
        activity: String,
        contractor: String,
        remarks: String,
        billingStatus: String,
        billingRef: String
    ) -> Unit
) {
    var progressSlider by remember { mutableFloatStateOf(currentProgress?.physicalProgress?.toFloat() ?: 0f) }
    var constructionStatus by remember { mutableStateOf(currentProgress?.constructionStatus ?: "Not Started") }
    var currentActivity by remember { mutableStateOf(currentProgress?.currentActivity ?: "") }
    var contractor by remember { mutableStateOf(currentProgress?.contractor?.ifBlank { defaultContractor } ?: defaultContractor) }
    var remarks by remember { mutableStateOf("") }
    // The snapshot keeps both billings, e.g. "M1 BILLED (80%)".
    var billingStatus by remember { mutableStateOf(currentProgress.billingLabel) }
    var billingRef by remember { mutableStateOf(currentProgress?.billingReference ?: "") }

    val intProgress = progressSlider.toInt().coerceIn(0, 100)
    val derivedColor = getLotProgressFillColor(intProgress)

    val cs = MaterialTheme.colorScheme
    fun snapshot() = listOf(progressSlider, constructionStatus, currentActivity, contractor, remarks, billingStatus, billingRef)
    val initial = remember { snapshot() }
    val dirty = snapshot() != initial

    LongForm(
        title = "Record inspection: ${lot.label}",
        dirty = dirty,
        saveEnabled = true,
        saveTag = "submit_lot_inspection",
        onDismiss = onDismiss,
        onSave = {
            onSubmitInspection(
                intProgress,
                constructionStatus,
                currentActivity,
                contractor,
                remarks,
                billingStatus,
                billingRef
            )
        }
    ) {
        Text(
            text = "This will capture an immutable snapshot of the lot's condition for inspection history and velocity analytics.",
            style = MaterialTheme.typography.bodySmall.copy(color = cs.onSurfaceVariant)
        )

        // Physical Progress Slider
        Surface(
            color = cs.surfaceVariant,
            shape = RoundedCornerShape(6.dp),
            border = BorderStroke(1.dp, derivedColor.copy(alpha = 0.5f)),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Inspected Progress", style = MaterialTheme.typography.bodySmall.copy(color = cs.onSurfaceVariant))
                    Surface(color = derivedColor, shape = RoundedCornerShape(4.dp)) {
                        Text(
                            text = com.example.util.SdpSummary.BANDS[com.example.util.SdpSummary.band(intProgress)],
                            style = MaterialTheme.typography.labelSmall.copy(color = cs.surface, fontWeight = FontWeight.SemiBold),
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }

                ProgressPicker(progressSlider, derivedColor) {
                    progressSlider = it
                    constructionStatus = statusForProgress(it.toInt())
                }
            }
        }

        OutlinedTextField(value = constructionStatus, onValueChange = { constructionStatus = it }, label = { Text("Construction Status") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = currentActivity, onValueChange = { currentActivity = it }, label = { Text("Current Activity") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = contractor, onValueChange = { contractor = it }, label = { Text("Contractor") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = remarks, onValueChange = { remarks = it }, label = { Text("Inspection Field Remarks") }, modifier = Modifier.fillMaxWidth())
    }
}

// --- DETAILED LOT INFO & HISTORICAL TIMELINE DIALOG (PHASE 7) ---
@Composable
fun LotInfoDialog(
    lot: SdpLot,
    currentProgress: SdpLotProgress?,
    sdpVersion: Int,
    canEdit: Boolean,
    onGetInspections: () -> Flow<List<SdpLotInspection>>,
    onDismiss: () -> Unit,
    onRecordInspectionRequested: () -> Unit,
    onViewAuditTrailRequested: () -> Unit,
    onEditGeometry: () -> Unit,
    onDeactivate: () -> Unit
) {
    val progressVal = currentProgress?.physicalProgress ?: 0
    val derivedColor = getLotProgressFillColor(progressVal)
    val isBilled = currentProgress.anyBilled

    val inspectionsList by onGetInspections().collectAsState(initial = emptyList())

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Info, contentDescription = "Info", tint = MaterialTheme.colorScheme.primary)
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "${lot.label} Metadata & History",
                    style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                )
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                // CURRENT STATUS CARD
                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, derivedColor),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("CURRENT LOT STATUS", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Physical Progress", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                            Text("${progressVal}% (${currentProgress?.constructionStatus ?: "Not Started"})", style = MaterialTheme.typography.bodySmall.copy(color = derivedColor, fontWeight = FontWeight.SemiBold))
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Developer Billing", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                            Text(if (isBilled) "● ${currentProgress.billingLabel}" else "NOT BILLED", style = MaterialTheme.typography.bodySmall.copy(color = if (isBilled) LocalNHAColors.current.onTrack else MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.SemiBold))
                        }
                        Text(if (lot.isUnassigned) "Block and lot not assigned yet" else if (NUMBERED_LOT_BLOCKS[lot.use] == lot.blockNumber) "${lot.use} Number: ${lot.lotNumber}" else "Block Number: ${lot.blockNumber} • Lot Number: ${lot.lotNumber}", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface))
                        Text("Housing Unit: ${lot.housingUnitNumber.ifBlank { "N/A" }} • Area: ${lot.lotAreaSqM} sq.m", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface))
                        Text("SDP Plan Version: v$sdpVersion • Internal ID: ${lot.id}", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                    }
                }

                // PHASE 7 HISTORICAL TIMELINE SECTION
                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("INSPECTION HISTORY & TIMELINE", style = MaterialTheme.typography.labelSmall.copy(color = LocalNHAColors.current.onTrack, fontWeight = FontWeight.SemiBold))

                            if (canEdit) {
                                Button(
                                    onClick = onRecordInspectionRequested,
                                    colors = ButtonDefaults.buttonColors(containerColor = LocalNHAColors.current.onTrack, contentColor = MaterialTheme.colorScheme.surface),
                                    shape = RoundedCornerShape(4.dp),
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                                    modifier = Modifier.height(26.dp)
                                ) {
                                    Icon(Icons.Default.Add, contentDescription = "Record", modifier = Modifier.size(12.dp))
                                    Spacer(modifier = Modifier.width(2.dp))
                                    Text("RECORD SNAPSHOT", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }

                        if (inspectionsList.isEmpty()) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 12.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                    Icon(Icons.Default.History, contentDescription = "No History", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(28.dp))
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text("NO INSPECTION HISTORY", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.SemiBold))
                                    Text(if (canEdit) "Tap RECORD SNAPSHOT above to log an official inspection point." else "No inspection snapshots recorded yet.", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant), fontSize = 12.sp)
                                }
                            }
                        } else {
                            // Timeline progression string
                            val chronological = inspectionsList.reversed()
                            val timelineStr = chronological.joinToString(" → ") { "${it.physicalProgress}%" }

                            Surface(
                                color = MaterialTheme.colorScheme.surfaceVariant,
                                shape = RoundedCornerShape(6.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "Timeline: $timelineStr",
                                    style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold),
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }

                            // Reverse Chronological List
                            inspectionsList.forEachIndexed { index, inspection ->
                                val color = getLotProgressFillColor(inspection.physicalProgress)

                                // Velocity / Change calculation relative to previous chronological inspection
                                var changeText = ""
                                if (index < inspectionsList.size - 1) {
                                    val prevInspection = inspectionsList[index + 1]
                                    val diff = inspection.physicalProgress - prevInspection.physicalProgress
                                    val sign = if (diff >= 0) "+" else ""

                                    // Calculate days elapsed
                                    val daysElapsed = try {
                                        val sdf = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US)
                                        val d1 = sdf.parse(inspection.inspectionDate)
                                        val d2 = sdf.parse(prevInspection.inspectionDate)
                                        if (d1 != null && d2 != null) {
                                            val diffMs = d1.time - d2.time
                                            (diffMs / (1000 * 60 * 60 * 24)).coerceAtLeast(0)
                                        } else 0
                                    } catch (e: Exception) { 0 }

                                    changeText = " ($sign$diff percentage points / $daysElapsed days)"
                                } else if (inspectionsList.size == 1) {
                                    changeText = " (First inspection recorded)"
                                }

                                Surface(
                                    color = MaterialTheme.colorScheme.surfaceVariant,
                                    shape = RoundedCornerShape(6.dp),
                                    border = BorderStroke(1.dp, color),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Row(
                                        modifier = Modifier.padding(8.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(10.dp)
                                                .clip(RoundedCornerShape(5.dp))
                                                .background(color)
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Column(modifier = Modifier.weight(1f)) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween
                                            ) {
                                                Text(
                                                    text = "${inspection.physicalProgress}% • ${inspection.constructionStatus}",
                                                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                                                )
                                                Text(
                                                    text = inspection.billingStatus,
                                                    style = MaterialTheme.typography.labelSmall.copy(
                                                        color = if (inspection.billingStatus != "NOT BILLED") LocalNHAColors.current.onTrack else MaterialTheme.colorScheme.onSurfaceVariant,
                                                        fontWeight = FontWeight.SemiBold
                                                    )
                                                )
                                            }
                                            Text(
                                                text = "${inspection.inspectionDate} by ${inspection.inspectedBy}$changeText",
                                                style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                                            )
                                            if (inspection.remarks.isNotBlank()) {
                                                Text(
                                                    text = "Remarks: ${inspection.remarks}",
                                                    style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.primary, fontSize = 12.sp)
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(shape = MaterialTheme.shapes.small, 
                    onClick = onViewAuditTrailRequested,
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary)
                ) {
                    Icon(Icons.Default.Shield, contentDescription = "Audit Trail", modifier = Modifier.size(14.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("AUDIT TRAIL", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                }

                if (canEdit) {
                    Button(shape = MaterialTheme.shapes.small, 
                        onClick = onEditGeometry,
                        colors = ButtonDefaults.buttonColors(containerColor = LocalNHAColors.current.watch, contentColor = MaterialTheme.colorScheme.surface)
                    ) {
                        Icon(Icons.Default.Edit, contentDescription = "Edit Geometry", modifier = Modifier.size(14.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("EDIT GEOMETRY", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                    }
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("CLOSE", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    )
}

// --- READ-ONLY LOT AUDIT HISTORY DIALOG (PHASE 8) ---
@Composable
fun LotAuditHistoryDialog(
    lot: SdpLot,
    auditLogs: List<com.example.data.model.AuditLog>,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Shield, contentDescription = "Audit", tint = MaterialTheme.colorScheme.primary)
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Audit History — ${lot.label}",
                    style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                )
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text(
                    text = "Read-only system audit log entries for ${lot.label}.",
                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                )

                val lotAuditLogs = remember(auditLogs, lot.id) {
                    auditLogs.filter { log ->
                        log.details.contains("Lot ID: ${lot.id}") ||
                        log.details.contains("Lot ID ${lot.id}") ||
                        (!lot.isUnassigned && log.details.contains("Lot B${lot.blockNumber}-L${lot.lotNumber}"))
                    }.sortedByDescending { it.timestamp }
                }

                if (lotAuditLogs.isEmpty()) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 16.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("No audit log records found for this lot.", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                    }
                } else {
                    lotAuditLogs.forEach { log ->
                        Surface(
                            color = MaterialTheme.colorScheme.surface,
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(8.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(log.actionType, style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold))
                                    val dateStr = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(java.util.Date(log.timestamp))
                                    Text(dateStr, style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp))
                                }
                                Text("By: ${log.user} (${log.device})", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp))
                                Text(log.details, style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface))
                                if (log.oldValue.isNotBlank() || log.newValue.isNotBlank()) {
                                    Spacer(modifier = Modifier.height(4.dp))
                                    if (log.oldValue.isNotBlank()) {
                                        Text("Previous: ${log.oldValue}", style = MaterialTheme.typography.labelSmall.copy(color = LocalNHAColors.current.neutral, fontSize = 12.sp))
                                    }
                                    if (log.newValue.isNotBlank()) {
                                        Text("New: ${log.newValue}", style = MaterialTheme.typography.labelSmall.copy(color = LocalNHAColors.current.onTrack, fontSize = 12.sp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, 
                onClick = onDismiss,
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary)
            ) {
                Text("CLOSE", fontWeight = FontWeight.SemiBold)
            }
        }
    )
}

// --- HELPER DIALOGS ---
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddLotDialog(
    onDismiss: () -> Unit,
    onSubmit: (use: String, block: String, lot: String, unit: String, area: Double, desc: String) -> Unit,
    suggestedArea: Double? = null
) {
    var lotUse by remember { mutableStateOf(LOT_USES.first()) }
    var useMenu by remember { mutableStateOf(false) }
    // Road lots and easements have one number and no block of their own.
    val fixedBlock = NUMBERED_LOT_BLOCKS[lotUse]
    var blockNumber by remember { mutableStateOf("") }
    var lotNumber by remember { mutableStateOf("") }
    var unitNumber by remember { mutableStateOf("") }
    var areaSqM by remember { mutableStateOf("50.0") }
    // The worked-out area arrives a moment after the dialog opens; it replaces the default only.
    LaunchedEffect(suggestedArea) { if (suggestedArea != null && areaSqM == "50.0") areaSqM = suggestedArea.toString() }
    var description by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = { Text("Save Digitized Lot Geometry", style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                ExposedDropdownMenuBox(expanded = useMenu, onExpandedChange = { useMenu = it }) {
                    OutlinedTextField(
                        value = lotUse, onValueChange = {}, readOnly = true, label = { Text("Lot Use") },
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = useMenu) },
                        modifier = Modifier.menuAnchor().fillMaxWidth().testTag("add_lot_use")
                    )
                    ExposedDropdownMenu(expanded = useMenu, onDismissRequest = { useMenu = false }) {
                        LOT_USES.forEach { use ->
                            DropdownMenuItem(text = { Text(use) }, onClick = { lotUse = use; useMenu = false }, contentPadding = ExposedDropdownMenuDefaults.ItemContentPadding)
                        }
                    }
                }
                if (fixedBlock == null) {
                    OutlinedTextField(value = blockNumber, onValueChange = { blockNumber = it }, label = { Text("Block Number (e.g., 3)") }, modifier = Modifier.fillMaxWidth().testTag("add_lot_block"))
                }
                OutlinedTextField(
                    value = lotNumber, onValueChange = { lotNumber = it },
                    label = { Text(if (fixedBlock == null) "Lot Number (e.g., 25)" else "$lotUse Number (e.g., 3)") },
                    modifier = Modifier.fillMaxWidth().testTag("add_lot_number")
                )
                if (lotUse == "Saleable") {
                    OutlinedTextField(value = unitNumber, onValueChange = { unitNumber = it }, label = { Text("Housing Unit (Optional)") }, modifier = Modifier.fillMaxWidth())
                }
                OutlinedTextField(value = areaSqM, onValueChange = { areaSqM = it }, label = { Text("Lot Area (sq.m)") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = description, onValueChange = { description = it }, label = { Text("Description / Remarks") }, modifier = Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, 
                onClick = {
                    val area = areaSqM.toDoubleOrNull() ?: 50.0
                    val block = fixedBlock ?: blockNumber.trim()
                    if (block.isNotBlank() && lotNumber.isNotBlank()) {
                        onSubmit(lotUse, block, lotNumber.trim(), if (lotUse == "Saleable") unitNumber.trim() else "", area, description.trim())
                    }
                },
                enabled = (fixedBlock != null || blockNumber.isNotBlank()) && lotNumber.isNotBlank(),
                modifier = Modifier.testTag("add_lot_save"),
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary)
            ) { Text("Save Lot", fontWeight = FontWeight.SemiBold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
    )
}

@Composable
fun AddRoadDialog(
    onDismiss: () -> Unit,
    onSubmit: (name: String, type: String) -> Unit
) {
    var roadName by remember { mutableStateOf("") }
    var roadType by remember { mutableStateOf("Main Road") }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = { Text("Save Digitized Road Geometry", style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(value = roadName, onValueChange = { roadName = it }, label = { Text("Road Name (e.g., Main Avenue)") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = roadType, onValueChange = { roadType = it }, label = { Text("Road Type (Main Road / Secondary / Alley)") }, modifier = Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, 
                onClick = {
                    if (roadName.isNotBlank()) {
                        onSubmit(roadName.trim(), roadType.trim())
                    }
                },
                enabled = roadName.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = LocalNHAColors.current.onTrack, contentColor = MaterialTheme.colorScheme.surface)
            ) { Text("Save Road", fontWeight = FontWeight.SemiBold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
    )
}

@Composable
fun AddSdpPlanDialog(
    currentVersion: Int,
    onDismiss: () -> Unit,
    onSubmit: (planName: String, pdfUrl: String, description: String) -> Unit,
    // The site on screen; null on the project's first plan, when there is nothing to revise.
    currentSite: String? = null,
    takenSites: List<String> = emptyList(),
    onSubmitNewSite: (newSite: String, currentSiteName: String, planName: String, pdfUrl: String, description: String) -> Unit = { _, _, _, _, _ -> }
) {
    var addingSite by remember { mutableStateOf(false) }
    var newSiteName by remember { mutableStateOf("Phase ${takenSites.size + 1}") }
    // Only asked when the site already uploaded has no name, so the two can be told apart.
    val namingCurrent = currentSite?.isBlank() == true
    var currentSiteName by remember { mutableStateOf("Phase 1") }
    val siteError = if (addingSite) siteNameError(newSiteName, namingCurrent, currentSiteName, takenSites) else null
    var planName by remember { mutableStateOf("Approved Subdivision Plan Layout") }
    var description by remember { mutableStateOf("Official Approved SDP PDF Reference Document") }
    // The pick is copied into the app and uploaded like any attachment, so every phone can open it.
    var pdfRef by remember { mutableStateOf<String?>(null) }
    val pdfPicker = com.example.ui.components.rememberAttachmentPicker(com.example.data.files.Attachments.Kind.SCAN) { ref ->
        if (com.example.data.files.Attachments.isPdf(ref)) pdfRef = ref
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.PictureAsPdf, contentDescription = "SDP", tint = MaterialTheme.colorScheme.primary)
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "Upload Approved SDP (Version ${if (addingSite) 1 else currentVersion})",
                    style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                )
            }
        },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
            ) {
                if (currentSite != null) {
                    Column(Modifier.selectableGroup()) {
                        listOf(false to "Revised plan for ${com.example.data.model.SdpSites.label(currentSite)}", true to "Another site under this contract").forEach { (site, text) ->
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth()
                                    .selectable(selected = addingSite == site, onClick = { addingSite = site }, role = Role.RadioButton)
                                    .padding(vertical = 4.dp)
                            ) {
                                RadioButton(selected = addingSite == site, onClick = null)
                                Spacer(Modifier.width(8.dp))
                                Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
                            }
                        }
                    }
                    if (addingSite) {
                        if (namingCurrent) {
                            OutlinedTextField(
                                value = currentSiteName,
                                onValueChange = { currentSiteName = it },
                                label = { Text("Name of the site already uploaded") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth().testTag("current_site_name")
                            )
                        }
                        OutlinedTextField(
                            value = newSiteName,
                            onValueChange = { newSiteName = it },
                            label = { Text("Name of the new site") },
                            singleLine = true,
                            isError = siteError != null,
                            supportingText = { Text(siteError ?: "Each site keeps its own lots, progress and revisions.") },
                            modifier = Modifier.fillMaxWidth().testTag("new_site_name")
                        )
                    }
                }
                OutlinedTextField(
                    value = planName,
                    onValueChange = { planName = it },
                    label = { Text("Plan Document Name") },
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = MaterialTheme.colorScheme.primary,
                        unfocusedBorderColor = MaterialTheme.colorScheme.outline,
                        focusedLabelColor = MaterialTheme.colorScheme.primary,
                        unfocusedLabelColor = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                )

                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it },
                    label = { Text("Description / Remarks") },
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = MaterialTheme.colorScheme.primary,
                        unfocusedBorderColor = MaterialTheme.colorScheme.outline,
                        focusedLabelColor = MaterialTheme.colorScheme.primary,
                        unfocusedLabelColor = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                )

                // Select PDF File Button
                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, if (pdfRef != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { pdfPicker.launch("application/pdf") }
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = if (pdfRef != null) Icons.Default.CheckCircle else Icons.Default.FileUpload,
                            contentDescription = "PDF",
                            tint = if (pdfRef != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (pdfRef != null) "PDF Selected" else "Select Approved SDP PDF",
                                style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                            )
                            Text(
                                text = "Lots are found automatically when the plan is a PDF exported from CAD.",
                                style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, 
                onClick = {
                    pdfRef?.let {
                        if (addingSite) onSubmitNewSite(newSiteName.trim(), if (namingCurrent) currentSiteName.trim() else "", planName, it, description)
                        else onSubmit(planName, it, description)
                    }
                },
                enabled = pdfRef != null && siteError == null,
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary)
            ) {
                Text("Save SDP Plan", fontWeight = FontWeight.SemiBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    )
}

private fun siteNameError(newSite: String, namingCurrent: Boolean, currentSiteName: String, takenSites: List<String>) = when {
    newSite.isBlank() -> "Name the new site"
    namingCurrent && currentSiteName.isBlank() -> "Name the site already uploaded"
    namingCurrent && newSite.trim().equals(currentSiteName.trim(), ignoreCase = true) -> "The two sites need different names"
    takenSites.any { it.equals(newSite.trim(), ignoreCase = true) } -> "${newSite.trim()} is already a site of this project"
    else -> null
}

/** Moves one version of a site, with its lots and progress, into a site of its own. */
@Composable
fun MoveToSiteDialog(
    plan: SdpPlan,
    takenSites: List<String>,
    onDismiss: () -> Unit,
    onConfirm: (newSite: String, currentSiteName: String) -> Unit
) {
    var newSiteName by remember { mutableStateOf("Phase ${takenSites.size + 1}") }
    val namingCurrent = plan.siteName.isBlank()
    var currentSiteName by remember { mutableStateOf("Phase 1") }
    val siteError = siteNameError(newSiteName, namingCurrent, currentSiteName, takenSites)
    val oldSite = com.example.data.model.SdpSites.label(plan.siteName)
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = { Text("Make v${plan.version} its own site", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold)) },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState())
            ) {
                Text(
                    "Use this when v${plan.version} (${plan.planName}) is another site under this contract, not a revision of $oldSite. " +
                        "Its lots, progress and inspections move with it. The other versions stay in ${if (namingCurrent) "the first site" else oldSite}.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (namingCurrent) {
                    OutlinedTextField(
                        value = currentSiteName,
                        onValueChange = { currentSiteName = it },
                        label = { Text("Name of the first site") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("current_site_name")
                    )
                }
                OutlinedTextField(
                    value = newSiteName,
                    onValueChange = { newSiteName = it },
                    label = { Text("Name of the new site") },
                    singleLine = true,
                    isError = siteError != null,
                    supportingText = { Text(siteError ?: "v${plan.version} becomes version 1 of this site.") },
                    modifier = Modifier.fillMaxWidth().testTag("new_site_name")
                )
            }
        },
        confirmButton = {
            Button(
                shape = MaterialTheme.shapes.small,
                onClick = { onConfirm(newSiteName.trim(), if (namingCurrent) currentSiteName.trim() else "") },
                enabled = siteError == null
            ) { Text("Make site", fontWeight = FontWeight.SemiBold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
    )
}

/** Which sites go on the SDP print, and which way the page turns. All sites start on landscape, so the plans sit side by side. */
@Composable
fun PrintPlanDialog(currentSite: String, siteCount: Int, onDismiss: () -> Unit, onPrint: (allSites: Boolean, landscape: Boolean) -> Unit) {
    var allSites by remember { mutableStateOf(siteCount > 1) }
    var landscape by remember { mutableStateOf(siteCount > 1) }
    @Composable
    fun Choice(text: String, selected: Boolean, onClick: () -> Unit) = Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.fillMaxWidth().selectable(selected = selected, onClick = onClick, role = Role.RadioButton).padding(vertical = 4.dp)
    ) {
        RadioButton(selected = selected, onClick = null)
        Spacer(Modifier.width(8.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = { Text("Print SDP", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
                if (siteCount > 1) {
                    Text("Sites", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Column(Modifier.selectableGroup()) {
                        Choice("All $siteCount sites on one page", allSites) { allSites = true; landscape = true }
                        Choice("${com.example.data.model.SdpSites.label(currentSite)} only", !allSites) { allSites = false }
                    }
                }
                Text("Page", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Column(Modifier.selectableGroup()) {
                    Choice(if (allSites && siteCount > 1) "Landscape: sites side by side" else "Landscape", landscape) { landscape = true }
                    Choice(if (allSites && siteCount > 1) "Portrait: sites one above the other" else "Portrait", !landscape) { landscape = false }
                }
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, onClick = { onPrint(allSites && siteCount > 1, landscape) }) { Text("Preview", fontWeight = FontWeight.SemiBold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
    )
}

/** The KPI counts, over saleable lots: open spaces, road lots and the like are not housing units. */
class LotStats(lots: List<SdpLot>, progress: Map<Long, SdpLotProgress>) {
    private val saleable = lots.filter { it.isSaleable }
    val total = saleable.size
    val m1 = saleable.count { progress[it.id].m1Billed }
    val m2 = saleable.count { progress[it.id].m2Billed }
    val notBilled = saleable.count { !progress[it.id].anyBilled }
    val completed = saleable.count { (progress[it.id]?.physicalProgress ?: 0) >= 100 }
    val avgProgress = if (total > 0) saleable.sumOf { progress[it.id]?.physicalProgress ?: 0 }.toDouble() / total else 0.0
}

/** One row per site, the one on screen in bold, then the total of all sites. A site row picks that site. */
@Composable
fun AllSitesTable(rows: List<Pair<String?, LotStats>>, currentSite: String, onSelectSite: (String) -> Unit) {
    val nha = LocalNHAColors.current
    val columns = listOf(
        "LOTS" to MaterialTheme.colorScheme.onSurface, "M1" to MaterialTheme.colorScheme.primary, "M2" to MaterialTheme.colorScheme.primary,
        "NOT BILLED" to nha.neutral, "DONE" to nha.onTrack, "AVG" to nha.watch
    )
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(6.dp),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(vertical = 4.dp)) {
            @Composable
            fun Line(name: String, cells: List<String>, header: Boolean, bold: Boolean, modifier: Modifier = Modifier) {
                Row(modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                    val style = if (header) MaterialTheme.typography.labelSmall.copy(fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    else MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, fontWeight = if (bold) FontWeight.SemiBold else FontWeight.Normal)
                    Text(name, style = style.copy(color = if (header) style.color else MaterialTheme.colorScheme.onSurface), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1.6f))
                    cells.forEachIndexed { i, cell ->
                        Text(
                            cell, maxLines = if (header) 2 else 1, textAlign = TextAlign.End, // "NOT BILLED" wraps at 12sp
                            style = if (header) style else style.copy(color = columns[i].second),
                            modifier = Modifier.weight(if (i == 3) 1.3f else 1f)
                        )
                    }
                }
            }
            Line("SITE", columns.map { it.first }, header = true, bold = false)
            rows.forEach { (site, s) ->
                val cells = listOf("${s.total}", "${s.m1}", "${s.m2}", "${s.notBilled}", "${s.completed}", String.format("%.0f%%", s.avgProgress))
                if (site == null) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Line("All sites", cells, header = false, bold = true)
                } else {
                    Line(
                        com.example.data.model.SdpSites.label(site), cells, header = false, bold = site == currentSite,
                        modifier = Modifier.clickable { onSelectSite(site) }
                            .then(if (site == currentSite) Modifier.background(MaterialTheme.colorScheme.primary.copy(alpha = 0.08f)) else Modifier)
                    )
                }
            }
        }
    }
}

// --- KPI CHIP COMPOSABLE ---
@Composable
fun KpiChip(
    label: String,
    value: String,
    color: Color,
    modifier: Modifier = Modifier
) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = RoundedCornerShape(6.dp),
        border = BorderStroke(1.dp, color.copy(alpha = 0.4f)),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(text = label, style = MaterialTheme.typography.labelSmall.copy(fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant))
            Text(text = value, style = MaterialTheme.typography.bodySmall.copy(fontSize = 12.sp, color = color, fontWeight = FontWeight.SemiBold))
        }
    }
}

// --- FILTER DROPDOWN CHIP ---
@Composable
fun FilterDropdownChip(
    label: String,
    isSelected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        color = if (isSelected) LocalNHAColors.current.watch.copy(alpha = 0.2f) else MaterialTheme.colorScheme.surfaceVariant,
        shape = RoundedCornerShape(6.dp),
        border = BorderStroke(1.dp, if (isSelected) LocalNHAColors.current.watch else MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall.copy(
                    color = if (isSelected) LocalNHAColors.current.watch else MaterialTheme.colorScheme.onSurface,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold
                ),
                maxLines = 1
            )
            Icon(Icons.Default.ArrowDropDown, contentDescription = "Dropdown", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(12.dp))
        }
    }
}

@Composable
fun LegendRow(color: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            modifier = Modifier
                .size(18.dp)
                .clip(RoundedCornerShape(4.dp))
                .background(color)
        )
        Spacer(modifier = Modifier.width(10.dp))
        Text(label, style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface))
    }
}

// --- PROGRESS & BILLING LEGEND DIALOG ---
@Composable
fun SdpLegendDialog(onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Palette, contentDescription = "Legend", tint = LocalNHAColors.current.watch)
                Spacer(modifier = Modifier.width(8.dp))
                Text("SDP Color & Billing Legend", style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold))
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("CONSTRUCTION PHYSICAL PROGRESS (LOT FILL):", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold))

                com.example.util.SdpSummary.BANDS.forEachIndexed { i, band ->
                    LegendRow(color = getLotProgressFillColor(com.example.util.SdpSummary.BAND_VALUES[i]), label = band)
                }
                LegendRow(color = roadLotFill(0, LocalNHAColors.current), label = "Road lot: not completed")
                LegendRow(color = roadLotFill(com.example.util.SdpSummary.ROAD_CONCRETING, LocalNHAColors.current), label = "Road lot: concreting")
                LegendRow(color = roadLotFill(100, LocalNHAColors.current), label = "Road lot: completed")
                LegendRow(color = LocalNHAColors.current.neutral, label = "Non-saleable (open space, breaker, easement, facility)")

                Spacer(modifier = Modifier.height(6.dp))
                Text("DEVELOPER BILLING STATUS (LOT BORDER):", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(24.dp)
                            .background(Color.Transparent)
                            .border(BorderStroke(3.dp, MaterialTheme.colorScheme.primary), shape = RoundedCornerShape(4.dp))
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                    Text("BILLED = Thick Cyan Dashed Outer Border", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface))
                }
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, onClick = onDismiss, colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary)) {
                Text("CLOSE", fontWeight = FontWeight.SemiBold)
            }
        }
    )
}

// --- LOT PROGRESS UPDATE DIALOG (NORMAL TAP WORKFLOW) ---
@Composable
fun UpdateLotProgressDialog(
    lot: SdpLot,
    currentProgress: SdpLotProgress?,
    defaultContractor: String,
    canManageBilling: Boolean,
    onDismiss: () -> Unit,
    onSubmitProgress: (
        progress: Int,
        status: String,
        activity: String,
        startDate: String,
        targetDate: String,
        contractor: String,
        remarks: String,
        photos: List<String>,
        use: String,
        // Road lots only.
        drainage: Int?
    ) -> Unit,
    // milestone 1: M1 (80%), 2: M2 (20%).
    onToggleBillingRequested: (milestone: Int, shouldBeBilled: Boolean) -> Unit,
    // Block and lot names other lots already use; a lot can't take one of them.
    takenNames: Set<Pair<String, String>> = emptySet(),
    onRename: (block: String, lot: String) -> Unit = { _, _ -> }
) {
    var lotUse by remember { mutableStateOf(lot.use) }
    var blockName by remember { mutableStateOf(lot.blockNumber) }
    var lotName by remember { mutableStateOf(lot.lotNumber) }
    // "2-b" and "2-B" are the same lot on the plan.
    val nameTaken = takenNames.any { (b, l) -> b.equals(blockName.trim(), ignoreCase = true) && l.equals(lotName.trim(), ignoreCase = true) }
    val nameError = when {
        // An unnamed lot can still get progress; it stays unassigned until both are filled in.
        lot.isUnassigned && blockName.isBlank() && lotName.isBlank() -> null
        blockName.isBlank() || lotName.isBlank() -> "Block and lot can't be blank"
        nameTaken -> "Block ${blockName.trim()} Lot ${lotName.trim()} already exists"
        else -> null
    }
    var drainageSlider by remember { mutableFloatStateOf(currentProgress?.drainageProgress?.toFloat() ?: 0f) }
    val isRoad = lotUse == "Road Lot"
    var progressSlider by remember { mutableFloatStateOf(currentProgress?.physicalProgress?.toFloat() ?: 0f) }
    var constructionStatus by remember { mutableStateOf(currentProgress?.constructionStatus ?: "Not Started") }
    var currentActivity by remember { mutableStateOf(currentProgress?.currentActivity ?: "") }
    // Not asked for any more; what a lot already has is kept.
    val startDate = currentProgress?.startDate ?: ""
    val targetCompletionDate = currentProgress?.targetCompletionDate ?: ""
    val contractor = currentProgress?.contractor?.ifBlank { defaultContractor } ?: defaultContractor
    var remarks by remember { mutableStateOf(currentProgress?.remarks ?: "") }
    var photos by remember { mutableStateOf(com.example.data.files.Attachments.parseList(currentProgress?.photosJson ?: "[]")) }

    val intProgress = progressSlider.toInt().coerceIn(0, 100)
    val derivedColor = getLotProgressFillColor(intProgress)
    val isBilled = currentProgress.anyBilled

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.HomeWork, contentDescription = "Lot", tint = derivedColor)
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "${lot.label} Construction & Billing",
                    style = MaterialTheme.typography.titleMedium.copy(color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold)
                )
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (canManageBilling) {
                    // The lot's name as the team calls it, e.g. Block 12 Lot 5-A.
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = blockName, onValueChange = { blockName = it }, label = { Text("Block") }, singleLine = true,
                            isError = nameError != null, modifier = Modifier.weight(1f).testTag("lot_block_name")
                        )
                        OutlinedTextField(
                            value = lotName, onValueChange = { lotName = it }, label = { Text("Lot") }, singleLine = true,
                            isError = nameError != null, modifier = Modifier.weight(1f).testTag("lot_lot_name")
                        )
                    }
                    nameError?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
                    Text("Lot use", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                        LOT_USES.forEach { use ->
                            FilterChip(selected = lotUse == use, onClick = { lotUse = use }, label = { Text(use) }, modifier = Modifier.testTag("lot_use_$use"))
                        }
                    }
                }

                if (isRoad) {
                    // Road lots are tagged instead of tracked by %: concreting is saved as 50%, done as 100%.
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.horizontalScroll(rememberScrollState())) {
                        FilterChip(
                            selected = intProgress in 1..99,
                            onClick = {
                                progressSlider = if (intProgress in 1..99) 0f else com.example.util.SdpSummary.ROAD_CONCRETING.toFloat()
                                constructionStatus = statusForProgress(progressSlider.toInt())
                            },
                            label = { Text("Concreting") },
                            modifier = Modifier.testTag("road_concreting")
                        )
                        FilterChip(
                            selected = intProgress == 100,
                            onClick = {
                                progressSlider = if (intProgress == 100) 0f else 100f
                                constructionStatus = statusForProgress(progressSlider.toInt())
                            },
                            label = { Text("Road completed") },
                            modifier = Modifier.testTag("road_done")
                        )
                        FilterChip(
                            selected = drainageSlider >= 100f,
                            onClick = { drainageSlider = if (drainageSlider >= 100f) 0f else 100f },
                            label = { Text("Drainage completed") },
                            modifier = Modifier.testTag("drainage_done")
                        )
                    }
                } else Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, derivedColor),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Physical Progress", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                            Surface(
                                color = derivedColor,
                                shape = RoundedCornerShape(4.dp)
                            ) {
                                Text(
                                    text = com.example.util.SdpSummary.BANDS[com.example.util.SdpSummary.band(intProgress)],
                                    style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.surface, fontWeight = FontWeight.SemiBold),
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                                )
                            }
                        }

                        ProgressPicker(progressSlider, derivedColor) {
                            progressSlider = it
                            constructionStatus = statusForProgress(it.toInt())
                        }
                    }
                }

                OutlinedTextField(
                    value = constructionStatus,
                    onValueChange = { constructionStatus = it },
                    label = { Text("Construction Status") },
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = currentActivity,
                    onValueChange = { currentActivity = it },
                    label = { Text("Current Activity (e.g., Rebar / Concreting)") },
                    modifier = Modifier.fillMaxWidth()
                )

                OutlinedTextField(
                    value = remarks,
                    onValueChange = { remarks = it },
                    label = { Text("Remarks") },
                    modifier = Modifier.fillMaxWidth()
                )

                LotPhotos(lot, photos) { photos = it }

                // DEVELOPER BILLING CONTROL SECTION
                Surface(
                    color = MaterialTheme.colorScheme.surface,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, if (isBilled) LocalNHAColors.current.onTrack else MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("DEVELOPER BILLING STATUS", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                        Text(
                            text = if (isBilled) "● ${currentProgress.billingLabel}" else "NOT BILLED",
                            style = MaterialTheme.typography.titleSmall.copy(
                                color = if (isBilled) LocalNHAColors.current.onTrack else MaterialTheme.colorScheme.onSurfaceVariant,
                                fontWeight = FontWeight.SemiBold
                            )
                        )
                        // A lot is billed twice: M1 for 80%, then M2 for the last 20%.
                        val m1 = currentProgress.m1Billed
                        val m2 = currentProgress.m2Billed
                        listOf(
                            Triple(1, m1, listOf(currentProgress?.billingDate, currentProgress?.billedBy, currentProgress?.billingReference)),
                            Triple(2, m2, listOf(currentProgress?.m2BillingDate, currentProgress?.m2BilledBy, currentProgress?.m2BillingReference))
                        ).forEach { (milestone, billed, info) ->
                            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = (if (milestone == 1) "M1 · 80%" else "M2 · 20%") + if (billed) " · BILLED" else " · NOT BILLED",
                                        style = MaterialTheme.typography.bodySmall.copy(
                                            color = if (billed) LocalNHAColors.current.onTrack else MaterialTheme.colorScheme.onSurfaceVariant,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    )
                                    if (billed) {
                                        val (date, by, ref) = info
                                        Text(
                                            text = "${date?.ifBlank { null } ?: "N/A"} • By: ${by?.ifBlank { null } ?: "N/A"}" + (ref?.takeIf { it.isNotBlank() }?.let { " • Ref No: $it" } ?: ""),
                                            style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        )
                                    }
                                }
                                if (canManageBilling) {
                                    // M2 follows M1: it is billed after M1 and unbilled before M1.
                                    val enabled = if (milestone == 1) !(billed && m2) else billed || m1
                                    Button(
                                        onClick = { onToggleBillingRequested(milestone, !billed) },
                                        enabled = enabled,
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = if (billed) LocalNHAColors.current.neutral else LocalNHAColors.current.onTrack,
                                            contentColor = MaterialTheme.colorScheme.surface
                                        ),
                                        shape = RoundedCornerShape(6.dp),
                                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                        modifier = Modifier.height(32.dp).testTag("bill_m$milestone")
                                    ) {
                                        Text(
                                            text = if (billed) "MARK M$milestone NOT BILLED" else "MARK M$milestone BILLED",
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    }
                                }
                            }
                        }
                        if (canManageBilling && !m1) {
                            Text("M2 can be marked once M1 is billed.", style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, 
                enabled = !canManageBilling || nameError == null,
                onClick = {
                    if (canManageBilling) onRename(blockName.trim(), lotName.trim())
                    onSubmitProgress(
                        intProgress,
                        constructionStatus,
                        currentActivity,
                        startDate,
                        targetCompletionDate,
                        contractor,
                        remarks,
                        photos,
                        lotUse,
                        if (isRoad) drainageSlider.toInt().coerceIn(0, 100) else null
                    )
                },
                colors = ButtonDefaults.buttonColors(containerColor = derivedColor, contentColor = MaterialTheme.colorScheme.surface)
            ) {
                Text("SAVE PROGRESS", fontWeight = FontWeight.SemiBold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("CANCEL", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    )
}

/** One progress update saved to every lot picked with group select. */
@Composable
private fun GroupProgressDialog(count: Int, onDismiss: () -> Unit, onSubmit: (progress: Int, status: String, activity: String, remarks: String) -> Unit) {
    var progress by remember { mutableFloatStateOf(0f) }
    var status by remember { mutableStateOf(statusForProgress(0)) }
    var activity by remember { mutableStateOf("") }
    var remarks by remember { mutableStateOf("") }
    val intProgress = progress.toInt().coerceIn(0, 100)
    val color = getLotProgressFillColor(intProgress)
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = { Text("Update $count lots", fontWeight = FontWeight.SemiBold) },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Physical Progress", style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant))
                ProgressPicker(progress, color) { progress = it; status = statusForProgress(it.toInt()) }
                OutlinedTextField(value = status, onValueChange = { status = it }, label = { Text("Construction Status") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = activity, onValueChange = { activity = it }, label = { Text("Current Activity") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = remarks, onValueChange = { remarks = it }, label = { Text("Remarks") }, modifier = Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, onClick = { onSubmit(intProgress, status, activity, remarks) }, modifier = Modifier.testTag("group_save_button")) {
                Text("SAVE TO $count LOTS", fontWeight = FontWeight.SemiBold)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("CANCEL", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
    )
}

/**
 * Which lots a group billing mark changes: not the ones that already have it, and not the ones the M1-then-M2 order
 * rules out (M2 is billed after M1; M1 is unbilled after M2). Same rule as the website's lotsBillingSave.
 */
internal fun groupBillingPicks(progress: List<SdpLotProgress?>, milestone: Int, billed: Boolean): List<Boolean> = progress.map { p ->
    val m1 = p.m1Billed; val m2 = p.m2Billed
    (if (milestone == 2) m2 else m1) != billed && !(if (milestone == 2) billed && !m1 else !billed && m2)
}

/** One billing mark (M1 or M2, billed or not) saved to every lot picked with group select that it applies to. */
@Composable
private fun GroupBillingDialog(
    progress: List<SdpLotProgress?>,
    billingRefs: List<String>,
    onDismiss: () -> Unit,
    onSubmit: (milestone: Int, billed: Boolean, reference: String, remarks: String, picks: List<Boolean>) -> Unit
) {
    var milestone by remember { mutableStateOf(1) }
    var billed by remember { mutableStateOf(true) }
    var reference by remember { mutableStateOf("") }
    var remarks by remember { mutableStateOf("") }
    val picks = groupBillingPicks(progress, milestone, billed)
    val count = picks.count { it }
    val skipped = progress.indices.count { i -> !picks[i] && (if (milestone == 2) progress[i].m2Billed else progress[i].m1Billed) != billed }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceVariant,
        title = { Text("Billing for ${progress.size} lots", fontWeight = FontWeight.SemiBold) },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = milestone == 1, onClick = { milestone = 1 }, label = { Text("M1 · 80%") })
                    FilterChip(selected = milestone == 2, onClick = { milestone = 2 }, label = { Text("M2 · 20%") })
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = billed, onClick = { billed = true }, label = { Text("Billed") })
                    FilterChip(selected = !billed, onClick = { billed = false }, label = { Text("Not billed") })
                }
                if (billed) {
                    BillingRefField(reference, billingRefs) { reference = it }
                    OutlinedTextField(value = remarks, onValueChange = { remarks = it }, label = { Text("Billing Remarks (Optional)") }, modifier = Modifier.fillMaxWidth())
                }
                Text(
                    buildString {
                        append("$count lot${if (count == 1) "" else "s"} will be marked M$milestone ${if (billed) "billed" else "not billed"}.")
                        if (skipped > 0) append(" $skipped left as they are: ${if (milestone == 2) "M2 can be marked once M1 is billed" else "M1 can be unbilled once M2 is not billed"}.")
                    },
                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                )
            }
        },
        confirmButton = {
            Button(shape = MaterialTheme.shapes.small, enabled = count > 0, onClick = { onSubmit(milestone, billed, if (billed) reference.trim() else "", if (billed) remarks.trim() else "", picks) }, modifier = Modifier.testTag("group_billing_save")) {
                Text("SAVE TO $count LOTS", fontWeight = FontWeight.SemiBold)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("CANCEL", color = MaterialTheme.colorScheme.onSurfaceVariant) } }
    )
}

/** The billing reference box: typed, or picked from the billings under Payments ([refs]). */
@Composable
@OptIn(ExperimentalMaterial3Api::class)
private fun BillingRefField(value: String, refs: List<String>, onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = open && refs.isNotEmpty(), onExpandedChange = { open = it }) {
        OutlinedTextField(
            value = value, onValueChange = onChange,
            label = { Text("Billing Reference / Voucher No. (Optional)") },
            supportingText = if (refs.isEmpty()) null else { { Text("Type it, or pick a billing under Payments") } },
            trailingIcon = { if (refs.isNotEmpty()) ExposedDropdownMenuDefaults.TrailingIcon(expanded = open) },
            // Editable: the box takes typing and still opens the list.
            modifier = Modifier.menuAnchor(MenuAnchorType.PrimaryEditable).fillMaxWidth().testTag("billing_ref_input")
        )
        ExposedDropdownMenu(expanded = open && refs.isNotEmpty(), onDismissRequest = { open = false }) {
            refs.forEach { ref ->
                DropdownMenuItem(text = { Text(ref) }, onClick = { onChange(ref); open = false }, contentPadding = ExposedDropdownMenuDefaults.ItemContentPadding)
            }
        }
    }
}

/** Construction status that goes with a progress %, as the progress slider sets it. */
fun statusForProgress(progress: Int): String = when (progress) {
    0 -> "Not Started"
    in 1..20 -> "Layout / Excavation Started"
    in 21..80 -> "Under Construction"
    in 81..99 -> "Substantially Completed"
    else -> "Completed"
}

/** Physical progress as one of the bands; a lot saved with an exact % shows the band it falls in. */
@Composable
@OptIn(ExperimentalMaterial3Api::class)
private fun ProgressPicker(value: Float, color: Color, onChange: (Float) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val bands = com.example.util.SdpSummary.BANDS
    ExposedDropdownMenuBox(expanded = open, onExpandedChange = { open = it }) {
        OutlinedTextField(
            value = bands[com.example.util.SdpSummary.band(value.toInt())], onValueChange = {}, readOnly = true,
            label = { Text("Physical progress") },
            leadingIcon = { Box(Modifier.size(14.dp).background(color, androidx.compose.foundation.shape.CircleShape)) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = open) },
            modifier = Modifier.menuAnchor().fillMaxWidth().testTag("lot_progress_input")
        )
        ExposedDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            bands.forEachIndexed { i, band ->
                DropdownMenuItem(
                    text = { Text(band) },
                    onClick = { onChange(com.example.util.SdpSummary.BAND_VALUES[i].toFloat()); open = false },
                    contentPadding = ExposedDropdownMenuDefaults.ItemContentPadding,
                    modifier = Modifier.testTag("lot_progress_$i")
                )
            }
        }
    }
}

/** Photos of a lot. Each new one is stamped "Block X Lot Y" with the date, so the picture says which lot it shows. */
@Composable
private fun LotPhotos(lot: SdpLot, photos: List<String>, onChange: (List<String>) -> Unit) {
    // Built when the photo comes in, so the time is when it was taken.
    val stamp = { listOf(lot.label, java.time.LocalDateTime.now().format(java.time.format.DateTimeFormatter.ofPattern("MMM d, yyyy h:mm a", java.util.Locale.ENGLISH))) }
    val latest by rememberUpdatedState(photos)
    val camera = com.example.ui.components.rememberAttachmentCamera(com.example.data.files.Attachments.Kind.PHOTO, stamp) { onChange(latest + it) }
    val picker = com.example.ui.components.rememberAttachmentPicker(com.example.data.files.Attachments.Kind.PHOTO, stamp) { onChange(latest + it) }
    val open = com.example.ui.components.rememberAttachmentOpener()
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Lot photos (${photos.size})", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (photos.isNotEmpty()) {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                photos.forEach { ref ->
                    Box {
                        coil.compose.AsyncImage(
                            model = ref, contentDescription = "Photo of ${lot.label}",
                            contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                            modifier = Modifier.size(96.dp).clip(RoundedCornerShape(6.dp)).clickable { open(ref) }
                        )
                        IconButton(onClick = { onChange(photos - ref) }, modifier = Modifier.align(Alignment.TopEnd).size(32.dp)) {
                            Icon(Icons.Default.Close, contentDescription = "Remove photo", tint = MaterialTheme.colorScheme.surface)
                        }
                    }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(shape = MaterialTheme.shapes.small, onClick = camera, modifier = Modifier.weight(1f)) {
                Icon(Icons.Default.CameraAlt, contentDescription = null, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(4.dp)); Text("Take photo")
            }
            OutlinedButton(shape = MaterialTheme.shapes.small, onClick = { picker.launch("image/*") }, modifier = Modifier.weight(1f)) {
                Icon(Icons.Default.PhotoLibrary, contentDescription = null, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(4.dp)); Text("Gallery")
            }
        }
    }
}
