package com.example.data.local

import androidx.room.*
import com.example.data.model.*
import kotlinx.coroutines.flow.Flow

@Dao
interface ProjectDao {
    @Query("SELECT * FROM projects ORDER BY id ASC")
    fun getAllProjects(): Flow<List<Project>>

    @Query("SELECT * FROM projects ORDER BY id ASC")
    suspend fun getAllProjectsList(): List<Project>

    @Query("SELECT * FROM projects WHERE id = :id")
    fun getProjectById(id: Long): Flow<Project?>

    @Query("SELECT * FROM projects WHERE id = :id LIMIT 1")
    suspend fun getProjectByIdOnce(id: Long): Project?

    @Query("SELECT * FROM projects WHERE projectUuid = :projectUuid LIMIT 1")
    suspend fun getProjectByUuid(projectUuid: String): Project?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertProject(project: Project): Long

    @Update
    suspend fun updateProject(project: Project)

    @Query("UPDATE projects SET projectUuid = :projectUuid WHERE id = :id")
    suspend fun updateProjectUuid(id: Long, projectUuid: String)

    @Query("DELETE FROM projects WHERE id = :id")
    suspend fun deleteProjectById(id: Long)

    @Query("DELETE FROM projects")
    suspend fun deleteAllProjects()

    @Transaction
    @Query("SELECT * FROM projects WHERE id = :id")
    fun getProjectWithDetails(id: Long): Flow<ProjectWithDetails?>

    @Transaction
    @Query("SELECT * FROM projects ORDER BY id ASC")
    fun getAllProjectsWithDetails(): Flow<List<ProjectWithDetails>>

    // Inspections
    @Query("SELECT * FROM project_inspections WHERE projectId = :projectId ORDER BY inspectionDate DESC")
    fun getInspectionsForProject(projectId: Long): Flow<List<ProjectInspection>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertInspection(inspection: ProjectInspection)

    // Images
    @Query("SELECT * FROM project_images WHERE projectId = :projectId ORDER BY id DESC")
    fun getImagesForProject(projectId: Long): Flow<List<ProjectImage>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertImage(image: ProjectImage)

    // Sub logs
    @Query("SELECT * FROM time_extensions WHERE projectId = :projectId ORDER BY extensionNo ASC")
    fun getTimeExtensionsForProject(projectId: Long): Flow<List<TimeExtension>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertTimeExtension(timeExtension: TimeExtension)

    @Query("SELECT * FROM variation_orders WHERE projectId = :projectId ORDER BY voNo ASC")
    fun getVariationOrdersForProject(projectId: Long): Flow<List<VariationOrder>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertVariationOrder(variationOrder: VariationOrder)

    @Query("SELECT * FROM work_suspensions WHERE projectId = :projectId ORDER BY id ASC")
    fun getWorkSuspensionOrdersForProject(projectId: Long): Flow<List<WorkSuspensionOrder>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertWorkSuspensionOrder(workSuspensionOrder: WorkSuspensionOrder)

    @Query("SELECT * FROM work_resumptions WHERE projectId = :projectId ORDER BY id ASC")
    fun getWorkResumptionLogsForProject(projectId: Long): Flow<List<WorkResumptionLog>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertWorkResumptionLog(workResumptionLog: WorkResumptionLog)

    @Query("SELECT * FROM pending_documents WHERE projectId = :projectId ORDER BY isCoreChecklist DESC, id ASC")
    fun getPendingDocumentsForProject(projectId: Long): Flow<List<PendingDocument>>
    @Query("SELECT * FROM pending_documents")
    fun getAllPendingDocuments(): Flow<List<PendingDocument>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertPendingDocument(pendingDocument: PendingDocument)

    @Update
    suspend fun updatePendingDocument(pendingDocument: PendingDocument)

    @Query("DELETE FROM pending_documents WHERE id = :id")
    suspend fun deletePendingDocument(id: Long)

    @Query("SELECT * FROM developer_requests WHERE projectId = :projectId ORDER BY dateReceived DESC, id DESC")
    fun getDeveloperRequestsForProject(projectId: Long): Flow<List<DeveloperRequest>>
    @Query("SELECT * FROM developer_requests")
    fun getAllDeveloperRequests(): Flow<List<DeveloperRequest>>

    @Insert
    suspend fun insertDeveloperRequest(request: DeveloperRequest)

    @Update
    suspend fun updateDeveloperRequest(request: DeveloperRequest)

    @Query("DELETE FROM developer_requests WHERE id = :id")
    suspend fun deleteDeveloperRequest(id: Long)

    @Query("SELECT * FROM contractor_letters WHERE projectId = :projectId ORDER BY dateSent DESC, id DESC")
    fun getContractorLettersForProject(projectId: Long): Flow<List<ContractorLetter>>

    @Insert
    suspend fun insertContractorLetter(letter: ContractorLetter)

    @Update
    suspend fun updateContractorLetter(letter: ContractorLetter)

    @Query("DELETE FROM contractor_letters WHERE id = :id")
    suspend fun deleteContractorLetter(id: Long)

    @Query("SELECT * FROM project_abstracts WHERE projectId = :projectId ORDER BY asOf DESC, updatedAt DESC")
    fun getProjectAbstractsForProject(projectId: Long): Flow<List<ProjectAbstract>>

    @Insert
    suspend fun insertProjectAbstract(record: ProjectAbstract)

    @Update
    suspend fun updateProjectAbstract(record: ProjectAbstract)

    @Query("DELETE FROM project_abstracts WHERE id = :id")
    suspend fun deleteProjectAbstract(id: Long)

    @Query("SELECT * FROM unworkable_declarations WHERE projectId = :projectId ORDER BY month DESC, updatedAt DESC")
    fun getUnworkableDeclarationsForProject(projectId: Long): Flow<List<UnworkableDeclaration>>

    @Insert
    suspend fun insertUnworkableDeclaration(record: UnworkableDeclaration)

    @Update
    suspend fun updateUnworkableDeclaration(record: UnworkableDeclaration)

    // By billing date, as the website lists them and as netBillings works out balances, so the balances run down the list.
    // Same date: by the number the name starts with ("3rd" before "4th", "Final ..." last), then by uuid, which an edit
    // never changes, so an edited billing keeps its place (byBillingDate on the website).
    // A community facility's advance payment is not work billed: it is left out here and read with getAdvancePayments.
    @Query("SELECT * FROM project_payments WHERE projectId = :projectId AND billingType != 'Advance payment' ORDER BY date ASC, CASE WHEN LTRIM(name) LIKE 'final%' THEN 1000000000 ELSE CAST(name AS INTEGER) END ASC, uuid ASC")
    fun getProjectPaymentsForProject(projectId: Long): Flow<List<ProjectPayment>>

    @Query("SELECT * FROM project_payments WHERE projectId = :projectId AND billingType = 'Advance payment' ORDER BY date ASC, uuid ASC")
    fun getAdvancePayments(projectId: Long): Flow<List<ProjectPayment>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertProjectPayment(payment: ProjectPayment)

    @Update
    suspend fun updateProjectPayment(payment: ProjectPayment)

    @Query("DELETE FROM project_payments WHERE id = :id")
    suspend fun deleteProjectPayment(id: Long)

    @Query("SELECT * FROM project_issues WHERE projectId = :projectId ORDER BY timestamp DESC")
    fun getProjectIssuesForProject(projectId: Long): Flow<List<ProjectIssue>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertProjectIssue(issue: ProjectIssue)

    @Update
    suspend fun updateProjectIssue(issue: ProjectIssue)

    @Query("DELETE FROM project_issues WHERE id = :id")
    suspend fun deleteProjectIssue(id: Long)

    @Query("SELECT * FROM audit_logs WHERE projectId = :projectId ORDER BY timestamp DESC")
    fun getAuditLogsForProject(projectId: Long): Flow<List<AuditLog>>

    @Query("SELECT * FROM audit_logs ORDER BY timestamp DESC")
    fun getAllAuditLogs(): Flow<List<AuditLog>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAuditLog(log: AuditLog)

    // Cloud Backup Queries
    @Query("SELECT * FROM time_extensions")
    fun getAllTimeExtensions(): Flow<List<TimeExtension>>

    @Query("SELECT * FROM variation_orders")
    fun getAllVariationOrders(): Flow<List<VariationOrder>>

    @Query("SELECT * FROM work_suspensions")
    fun getAllWorkSuspensions(): Flow<List<WorkSuspensionOrder>>

    @Query("SELECT * FROM work_resumptions")
    fun getAllWorkResumptions(): Flow<List<WorkResumptionLog>>

    @Query("SELECT * FROM project_inspections")
    fun getAllInspections(): Flow<List<ProjectInspection>>

    @Query("SELECT * FROM project_images")
    fun getAllImages(): Flow<List<ProjectImage>>

    @Query("SELECT * FROM project_payments WHERE billingType != 'Advance payment'")
    fun getAllPayments(): Flow<List<ProjectPayment>>

    @Query("SELECT * FROM project_issues")
    fun getAllIssues(): Flow<List<ProjectIssue>>

    @Query("SELECT * FROM sdp_plans")
    fun getAllSdpPlans(): Flow<List<SdpPlan>>

    @Query("SELECT * FROM sdp_lots")
    fun getAllSdpLots(): Flow<List<SdpLot>>

    @Query("SELECT * FROM sdp_roads")
    fun getAllSdpRoads(): Flow<List<SdpRoad>>

    @Query("SELECT * FROM sdp_lot_progress")
    fun getAllSdpLotProgress(): Flow<List<SdpLotProgress>>

    @Query("SELECT * FROM sdp_lot_inspections")
    fun getAllSdpLotInspections(): Flow<List<SdpLotInspection>>

    // SDP Plans
    @Query("SELECT * FROM sdp_plans WHERE projectId = :projectId ORDER BY version DESC")
    fun getSdpPlansForProject(projectId: Long): Flow<List<SdpPlan>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertSdpPlan(sdpPlan: SdpPlan): Long

    @Update
    suspend fun updateSdpPlan(sdpPlan: SdpPlan)

    // A hard delete: the sync trigger sends the cloud tombstone, and its lots, roads, progress and inspections cascade (each tombstoned too).
    @Query("DELETE FROM sdp_plans WHERE id = :sdpPlanId")
    suspend fun deleteSdpPlan(sdpPlanId: Long)

    // Sites of one contract keep their own plan in use (see SdpSites).
    @Query("UPDATE sdp_plans SET isActive = 0 WHERE projectId = :projectId AND siteName = :siteName")
    suspend fun deactivateSdpPlansForSite(projectId: Long, siteName: String)

    @Query("UPDATE sdp_plans SET isActive = CASE WHEN id = :sdpPlanId THEN 1 ELSE 0 END WHERE projectId = :projectId AND siteName = (SELECT siteName FROM sdp_plans WHERE id = :sdpPlanId)")
    suspend fun setActiveSdpPlan(projectId: Long, sdpPlanId: Long)

    @Query("UPDATE sdp_plans SET siteName = :newName WHERE projectId = :projectId AND siteName = :oldName")
    suspend fun renameSdpSite(projectId: Long, oldName: String, newName: String)

    // Its lots, progress and inspections follow by sdpPlanId.
    @Query("UPDATE sdp_plans SET siteName = :siteName, version = :version, isActive = :isActive WHERE id = :sdpPlanId")
    suspend fun setSdpPlanSite(sdpPlanId: Long, siteName: String, version: Int, isActive: Boolean)

    @Query("SELECT * FROM sdp_lots WHERE projectId = :projectId AND isActive = 1")
    fun getActiveLotsForProject(projectId: Long): Flow<List<SdpLot>>

    @Query("SELECT * FROM sdp_lot_progress WHERE projectId = :projectId")
    fun getLotProgressForProject(projectId: Long): Flow<List<SdpLotProgress>>

    // SDP Lots
    @Query("SELECT * FROM sdp_lots WHERE sdpPlanId = :sdpPlanId AND isActive = 1 ORDER BY id ASC")
    fun getActiveLotsForPlan(sdpPlanId: Long): Flow<List<SdpLot>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertSdpLot(lot: SdpLot): Long

    @Update
    suspend fun updateSdpLot(lot: SdpLot)

    @Update
    suspend fun updateSdpLots(lots: List<SdpLot>)

    @Query("UPDATE sdp_lots SET isActive = 0, lastModifiedBy = :modifiedBy, lastModifiedDate = :modifiedDate WHERE id = :lotId")
    suspend fun deactivateSdpLot(lotId: Long, modifiedBy: String, modifiedDate: String)

    // SDP Roads
    @Query("SELECT * FROM sdp_roads WHERE sdpPlanId = :sdpPlanId AND isActive = 1 ORDER BY id ASC")
    fun getActiveRoadsForPlan(sdpPlanId: Long): Flow<List<SdpRoad>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertSdpRoad(road: SdpRoad): Long

    @Update
    suspend fun updateSdpRoad(road: SdpRoad)

    @Query("UPDATE sdp_roads SET isActive = 0, lastModifiedBy = :modifiedBy, lastModifiedDate = :modifiedDate WHERE id = :roadId")
    suspend fun deactivateSdpRoad(roadId: Long, modifiedBy: String, modifiedDate: String)

    // SDP Lot Progress
    @Query("SELECT * FROM sdp_lot_progress WHERE sdpPlanId = :sdpPlanId")
    fun getLotProgressForPlan(sdpPlanId: Long): Flow<List<SdpLotProgress>>

    @Query("SELECT * FROM sdp_lot_progress WHERE sdpLotId = :sdpLotId LIMIT 1")
    suspend fun getLotProgressByLotId(sdpLotId: Long): SdpLotProgress?

    // Upsert, not REPLACE: REPLACE deletes the row first, which the sync would send as a delete.
    @Upsert
    suspend fun insertOrUpdateLotProgress(progress: SdpLotProgress): Long

    /** Detected lots in one transaction, so the plan never shows half of them. */
    @Insert
    suspend fun insertSdpLots(lots: List<SdpLot>): List<Long>

    @Query("SELECT id FROM sdp_lots WHERE sdpPlanId = :sdpPlanId AND isActive = 1 AND description LIKE :marker || '%' AND id NOT IN (SELECT sdpLotId FROM sdp_lot_progress)")
    suspend fun untouchedDetectedLotIds(sdpPlanId: Long, marker: String): List<Long>

    @Query("UPDATE sdp_lots SET isActive = 0, lastModifiedBy = :modifiedBy, lastModifiedDate = :modifiedDate WHERE id IN (:lotIds)")
    suspend fun deactivateSdpLots(lotIds: List<Long>, modifiedBy: String, modifiedDate: String)

    // SDP Lot Inspection History
    @Query("SELECT * FROM sdp_lot_inspections WHERE sdpLotId = :sdpLotId ORDER BY inspectionTimestamp DESC")
    fun getInspectionsForLot(sdpLotId: Long): Flow<List<SdpLotInspection>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertSdpLotInspection(inspection: SdpLotInspection): Long
}
