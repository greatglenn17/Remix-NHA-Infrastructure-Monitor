package com.example.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import com.example.data.model.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch


@Database(
    entities = [
        Project::class,
        TimeExtension::class,
        VariationOrder::class,
        WorkSuspensionOrder::class,
        WorkResumptionLog::class,
        PendingDocument::class,
        WeeklyReport::class,
        DailyHourlyWeather::class,
        MonthlyReport::class,
        ProjectIssue::class,
        ProjectPayment::class,
        AuditLog::class,
        ProjectInspection::class,
        ProjectImage::class,
        AppNotification::class,
        SdpPlan::class,
        SdpLot::class,
        SdpRoad::class,
        SdpLotProgress::class,
        SdpLotInspection::class,
        DeveloperRequest::class,
        ContractorLetter::class,
        ProjectAbstract::class,
        UnworkableDeclaration::class,
        SyncOutboxEvent::class
    ],
    version = 46,
    exportSchema = false
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun projectDao(): ProjectDao
    abstract fun reportDao(): ReportDao
    abstract fun notificationDao(): NotificationDao
    abstract fun syncOutboxDao(): SyncOutboxDao

    companion object {
        @Volatile
        private var INSTANCE: AppDatabase? = null

        private val MIGRATION_11_12 = object : Migration(11, 12) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `audit_logs` (" +
                            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                            "`timestamp` INTEGER NOT NULL, " +
                            "`userEmail` TEXT NOT NULL, " +
                            "`userName` TEXT NOT NULL, " +
                            "`userRole` TEXT NOT NULL, " +
                            "`actionType` TEXT NOT NULL, " +
                            "`details` TEXT NOT NULL, " +
                            "`oldValue` TEXT NOT NULL, " +
                            "`newValue` TEXT NOT NULL, " +
                            "`projectId` INTEGER)"
                )
            }
        }

        private val MIGRATION_12_13 = object : Migration(12, 13) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `project_inspections` (" +
                            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                            "`projectId` INTEGER NOT NULL, " +
                            "`inspectionDate` TEXT NOT NULL, " +
                            "`inspectorName` TEXT NOT NULL, " +
                            "`status` TEXT NOT NULL, " +
                            "`findings` TEXT NOT NULL, " +
                            "`recommendations` TEXT NOT NULL, " +
                            "`photoUri` TEXT NOT NULL, " +
                            "`createdDate` TEXT NOT NULL, " +
                            "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON DELETE CASCADE)"
                )
            }
        }

        private val MIGRATION_13_14 = object : Migration(13, 14) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `project_images` (" +
                            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                            "`projectId` INTEGER NOT NULL, " +
                            "`imageUri` TEXT NOT NULL, " +
                            "`caption` TEXT NOT NULL, " +
                            "`category` TEXT NOT NULL, " +
                            "`uploadedBy` TEXT NOT NULL, " +
                            "`uploadDate` TEXT NOT NULL, " +
                            "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON DELETE CASCADE)"
                )
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `app_notifications` (" +
                            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                            "`title` TEXT NOT NULL, " +
                            "`message` TEXT NOT NULL, " +
                            "`type` TEXT NOT NULL, " +
                            "`timestamp` INTEGER NOT NULL, " +
                            "`isRead` INTEGER NOT NULL, " +
                            "`projectId` INTEGER, " +
                            "`actionUrl` TEXT NOT NULL)"
                )
            }
        }

        private val MIGRATION_16_17 = object : Migration(16, 17) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `sdp_plans` (" +
                            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                            "`projectId` INTEGER NOT NULL, " +
                            "`version` INTEGER NOT NULL, " +
                            "`planName` TEXT NOT NULL, " +
                            "`pdfFileUrl` TEXT NOT NULL, " +
                            "`description` TEXT NOT NULL, " +
                            "`isActive` INTEGER NOT NULL, " +
                            "`uploadedBy` TEXT NOT NULL, " +
                            "`uploadedDate` TEXT NOT NULL, " +
                            "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON DELETE CASCADE)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_plans_projectId` ON `sdp_plans` (`projectId`)")
            }
        }

        private val MIGRATION_17_18 = object : Migration(17, 18) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `sdp_lots` (" +
                            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                            "`projectId` INTEGER NOT NULL, " +
                            "`sdpPlanId` INTEGER NOT NULL, " +
                            "`blockNumber` TEXT NOT NULL, " +
                            "`lotNumber` TEXT NOT NULL, " +
                            "`housingUnitNumber` TEXT NOT NULL, " +
                            "`lotAreaSqM` REAL NOT NULL, " +
                            "`polygonNormalizedJson` TEXT NOT NULL, " +
                            "`description` TEXT NOT NULL, " +
                            "`isActive` INTEGER NOT NULL, " +
                            "`createdBy` TEXT NOT NULL, " +
                            "`createdDate` TEXT NOT NULL, " +
                            "`lastModifiedBy` TEXT NOT NULL, " +
                            "`lastModifiedDate` TEXT NOT NULL, " +
                            "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON DELETE CASCADE, " +
                            "FOREIGN KEY(`sdpPlanId`) REFERENCES `sdp_plans`(`id`) ON DELETE CASCADE)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_lots_projectId` ON `sdp_lots` (`projectId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_lots_sdpPlanId` ON `sdp_lots` (`sdpPlanId`)")

                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `sdp_roads` (" +
                            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                            "`projectId` INTEGER NOT NULL, " +
                            "`sdpPlanId` INTEGER NOT NULL, " +
                            "`roadName` TEXT NOT NULL, " +
                            "`roadType` TEXT NOT NULL, " +
                            "`polylineNormalizedJson` TEXT NOT NULL, " +
                            "`isActive` INTEGER NOT NULL, " +
                            "`createdBy` TEXT NOT NULL, " +
                            "`createdDate` TEXT NOT NULL, " +
                            "`lastModifiedBy` TEXT NOT NULL, " +
                            "`lastModifiedDate` TEXT NOT NULL, " +
                            "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON DELETE CASCADE, " +
                            "FOREIGN KEY(`sdpPlanId`) REFERENCES `sdp_plans`(`id`) ON DELETE CASCADE)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_roads_projectId` ON `sdp_roads` (`projectId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_roads_sdpPlanId` ON `sdp_roads` (`sdpPlanId`)")
            }
        }

        private val MIGRATION_18_19 = object : Migration(18, 19) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `sdp_lot_progress` (" +
                            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                            "`projectId` INTEGER NOT NULL, " +
                            "`sdpPlanId` INTEGER NOT NULL, " +
                            "`sdpLotId` INTEGER NOT NULL, " +
                            "`physicalProgress` INTEGER NOT NULL, " +
                            "`constructionStatus` TEXT NOT NULL, " +
                            "`currentActivity` TEXT NOT NULL, " +
                            "`startDate` TEXT NOT NULL, " +
                            "`targetCompletionDate` TEXT NOT NULL, " +
                            "`contractor` TEXT NOT NULL, " +
                            "`remarks` TEXT NOT NULL, " +
                            "`billingStatus` TEXT NOT NULL, " +
                            "`billingDate` TEXT NOT NULL, " +
                            "`billedBy` TEXT NOT NULL, " +
                            "`billingReference` TEXT NOT NULL, " +
                            "`billingRemarks` TEXT NOT NULL, " +
                            "`createdBy` TEXT NOT NULL, " +
                            "`createdDate` TEXT NOT NULL, " +
                            "`lastModifiedBy` TEXT NOT NULL, " +
                            "`lastModifiedDate` TEXT NOT NULL, " +
                            "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON DELETE CASCADE, " +
                            "FOREIGN KEY(`sdpPlanId`) REFERENCES `sdp_plans`(`id`) ON DELETE CASCADE, " +
                            "FOREIGN KEY(`sdpLotId`) REFERENCES `sdp_lots`(`id`) ON DELETE CASCADE)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_lot_progress_projectId` ON `sdp_lot_progress` (`projectId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_lot_progress_sdpPlanId` ON `sdp_lot_progress` (`sdpPlanId`)")
                db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_sdp_lot_progress_sdpLotId` ON `sdp_lot_progress` (`sdpLotId`)")
            }
        }

        private val MIGRATION_19_20 = object : Migration(19, 20) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `sdp_lot_inspections` (" +
                            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                            "`projectId` INTEGER NOT NULL, " +
                            "`sdpPlanId` INTEGER NOT NULL, " +
                            "`sdpLotId` INTEGER NOT NULL, " +
                            "`inspectionTimestamp` INTEGER NOT NULL, " +
                            "`inspectionDate` TEXT NOT NULL, " +
                            "`inspectedBy` TEXT NOT NULL, " +
                            "`physicalProgress` INTEGER NOT NULL, " +
                            "`constructionStatus` TEXT NOT NULL, " +
                            "`currentActivity` TEXT NOT NULL, " +
                            "`contractor` TEXT NOT NULL, " +
                            "`remarks` TEXT NOT NULL, " +
                            "`billingStatus` TEXT NOT NULL, " +
                            "`billingReference` TEXT NOT NULL, " +
                            "`createdDate` TEXT NOT NULL, " +
                            "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON DELETE CASCADE, " +
                            "FOREIGN KEY(`sdpPlanId`) REFERENCES `sdp_plans`(`id`) ON DELETE CASCADE, " +
                            "FOREIGN KEY(`sdpLotId`) REFERENCES `sdp_lots`(`id`) ON DELETE CASCADE)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_lot_inspections_projectId` ON `sdp_lot_inspections` (`projectId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_lot_inspections_sdpPlanId` ON `sdp_lot_inspections` (`sdpPlanId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_sdp_lot_inspections_sdpLotId` ON `sdp_lot_inspections` (`sdpLotId`)")
            }
        }

        private val MIGRATION_20_21 = object : Migration(20, 21) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE projects ADD COLUMN projectUuid TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE projects ADD COLUMN createdAt INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE projects ADD COLUMN updatedAt INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE projects ADD COLUMN createdByUid TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE projects ADD COLUMN updatedByUid TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE projects ADD COLUMN revision INTEGER NOT NULL DEFAULT 1")
                db.execSQL("ALTER TABLE projects ADD COLUMN isDeleted INTEGER NOT NULL DEFAULT 0")

                val timestamp = System.currentTimeMillis()
                db.query("SELECT id FROM projects WHERE projectUuid = ''").use { cursor ->
                    while (cursor.moveToNext()) {
                        val localId = cursor.getLong(0)
                        val uuid = java.util.UUID.randomUUID().toString()
                        db.execSQL(
                            "UPDATE projects SET projectUuid = ?, createdAt = ?, updatedAt = ? WHERE id = ?",
                            arrayOf(uuid, timestamp, timestamp, localId)
                        )
                    }
                }
                db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS index_projects_projectUuid ON projects(projectUuid)")
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS sync_outbox (" +
                        "eventId TEXT NOT NULL PRIMARY KEY, entityType TEXT NOT NULL, entityUuid TEXT NOT NULL, " +
                        "operation TEXT NOT NULL, revision INTEGER NOT NULL, payloadJson TEXT NOT NULL, " +
                        "createdAt INTEGER NOT NULL, attemptCount INTEGER NOT NULL, state TEXT NOT NULL, lastError TEXT NOT NULL)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS index_sync_outbox_entityUuid ON sync_outbox(entityUuid)")
                db.execSQL("CREATE INDEX IF NOT EXISTS index_sync_outbox_state ON sync_outbox(state)")
            }
        }

        private val MIGRATION_21_22 = object : Migration(21, 22) {
            override fun migrate(db: SupportSQLiteDatabase) {
                RecordSyncSchema.migrate(db, RecordSyncSchema.REPORT_TABLES)
            }
        }

        private val MIGRATION_22_23 = object : Migration(22, 23) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE projects ADD COLUMN assignedUids TEXT NOT NULL DEFAULT ''")
            }
        }

        private val MIGRATION_23_24 = object : Migration(23, 24) {
            override fun migrate(db: SupportSQLiteDatabase) {
                RecordSyncSchema.migrate(db, RecordSyncSchema.SDP_TABLES)
            }
        }

        private val MIGRATION_24_25 = object : Migration(24, 25) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE sdp_plans ADD COLUMN scaleDenominator INTEGER NOT NULL DEFAULT 0")
            }
        }

        private val MIGRATION_25_26 = object : Migration(25, 26) {
            override fun migrate(db: SupportSQLiteDatabase) {
                for (column in listOf("projectedBeneficiaries", "boardResolution", "noticeOfAward", "noticeToProceed")) {
                    db.execSQL("ALTER TABLE projects ADD COLUMN $column TEXT NOT NULL DEFAULT ''")
                }
            }
        }

        private val MIGRATION_26_27 = object : Migration(26, 27) {
            override fun migrate(db: SupportSQLiteDatabase) {
                for (column in SIGNATORY_COLUMNS) {
                    db.execSQL("ALTER TABLE projects ADD COLUMN $column TEXT NOT NULL DEFAULT ''")
                }
            }
        }

        private val MIGRATION_27_28 = object : Migration(27, 28) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE project_issues ADD COLUMN targetDate TEXT NOT NULL DEFAULT ''")
                for (column in WEEKLY_SIGNATORY_COLUMNS) {
                    db.execSQL("ALTER TABLE projects ADD COLUMN $column TEXT NOT NULL DEFAULT ''")
                }
                db.execSQL("ALTER TABLE sdp_lot_progress ADD COLUMN photosJson TEXT NOT NULL DEFAULT '[]'")
                db.execSQL("ALTER TABLE weekly_reports ADD COLUMN photoDetailsJson TEXT NOT NULL DEFAULT '{}'")
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `developer_requests` (`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, `projectId` INTEGER NOT NULL, " +
                        "`requestType` TEXT NOT NULL, `details` TEXT NOT NULL, `dateRequested` TEXT NOT NULL, `dateReceived` TEXT NOT NULL, " +
                        "`datePackaged` TEXT NOT NULL, `uuid` TEXT NOT NULL, `revision` INTEGER NOT NULL, `updatedAt` INTEGER NOT NULL, " +
                        "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_developer_requests_projectId` ON `developer_requests` (`projectId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_developer_requests_uuid` ON `developer_requests` (`uuid`)")
            }
        }

        private val MIGRATION_28_29 = object : Migration(28, 29) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE project_issues ADD COLUMN actionBy TEXT NOT NULL DEFAULT ''")
            }
        }

        private val MIGRATION_29_30 = object : Migration(29, 30) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE sdp_lots ADD COLUMN lotUse TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE sdp_lot_progress ADD COLUMN drainageProgress INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE sdp_plans ADD COLUMN frame TEXT NOT NULL DEFAULT ''")
            }
        }

        private val MIGRATION_30_31 = object : Migration(30, 31) {
            override fun migrate(db: SupportSQLiteDatabase) {
                for (column in OFFICE_COLUMNS) {
                    db.execSQL("ALTER TABLE projects ADD COLUMN $column TEXT NOT NULL DEFAULT ''")
                }
            }
        }

        // Lots are billed twice; the existing billing columns hold M1 (80%), these M2 (20%).
        private val MIGRATION_32_33 = object : Migration(32, 33) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE project_payments ADD COLUMN billingType TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE project_payments ADD COLUMN units INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE project_payments ADD COLUMN unitPrice REAL NOT NULL DEFAULT 0.0")
                db.execSQL("ALTER TABLE project_payments ADD COLUMN retentionPct REAL NOT NULL DEFAULT 0.0")
            }
        }

        private val MIGRATION_33_34 = object : Migration(33, 34) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `contractor_letters` (`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, `projectId` INTEGER NOT NULL, " +
                        "`dateSent` TEXT NOT NULL, `subject` TEXT NOT NULL, `actionTaken` TEXT NOT NULL, `dateReplied` TEXT NOT NULL, " +
                        "`replyFileUrl` TEXT NOT NULL, `uuid` TEXT NOT NULL, `revision` INTEGER NOT NULL, `updatedAt` INTEGER NOT NULL, " +
                        "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_contractor_letters_projectId` ON `contractor_letters` (`projectId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_contractor_letters_uuid` ON `contractor_letters` (`uuid`)")
            }
        }

        private val MIGRATION_34_35 = object : Migration(34, 35) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE developer_requests ADD COLUMN requestFileUrl TEXT NOT NULL DEFAULT ''")
            }
        }

        private val MIGRATION_35_36 = object : Migration(35, 36) {
            override fun migrate(db: SupportSQLiteDatabase) {
                RecordSyncSchema.migrate(db, RecordSyncSchema.AUDIT_TABLES)
            }
        }

        private val MIGRATION_36_37 = object : Migration(36, 37) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE sdp_plans ADD COLUMN siteName TEXT NOT NULL DEFAULT ''")
            }
        }

        private val MIGRATION_37_38 = object : Migration(37, 38) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE contractor_letters ADD COLUMN dateReceived TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE contractor_letters ADD COLUMN receivedFileUrl TEXT NOT NULL DEFAULT ''")
            }
        }

        private val MIGRATION_38_39 = object : Migration(38, 39) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE projects ADD COLUMN barChartJson TEXT NOT NULL DEFAULT ''")
            }
        }

        private val MIGRATION_39_40 = object : Migration(39, 40) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE sdp_plans ADD COLUMN rotation INTEGER NOT NULL DEFAULT 0")
            }
        }

        // The uploaded abstracts (Actual Accomplishment tab), created with their sync columns.
        private val MIGRATION_40_41 = object : Migration(40, 41) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `project_abstracts` (`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, `projectId` INTEGER NOT NULL, " +
                        "`asOf` TEXT NOT NULL, `overallPct` REAL NOT NULL, `rowsJson` TEXT NOT NULL, `fileName` TEXT NOT NULL, `uploadedBy` TEXT NOT NULL, " +
                        "`equivUnits` REAL NOT NULL DEFAULT 0, `uuid` TEXT NOT NULL, `revision` INTEGER NOT NULL, `updatedAt` INTEGER NOT NULL, " +
                        "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_project_abstracts_projectId` ON `project_abstracts` (`projectId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_project_abstracts_uuid` ON `project_abstracts` (`uuid`)")
            }
        }

        // The billing abstract's own four signers.
        private val MIGRATION_41_42 = object : Migration(41, 42) {
            override fun migrate(db: SupportSQLiteDatabase) {
                for (column in BILLING_SIGNATORY_COLUMNS) {
                    db.execSQL("ALTER TABLE projects ADD COLUMN $column TEXT NOT NULL DEFAULT ''")
                }
            }
        }

        // A request for billing: what is billed, how many, and the billing saved from it.
        private val MIGRATION_42_43 = object : Migration(42, 43) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE developer_requests ADD COLUMN billingType TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE developer_requests ADD COLUMN units INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE developer_requests ADD COLUMN paymentUuid TEXT NOT NULL DEFAULT ''")
            }
        }

        // A community facility's deductions from a billing's check.
        private val MIGRATION_43_44 = object : Migration(43, 44) {
            override fun migrate(db: SupportSQLiteDatabase) {
                for (column in listOf("recoupmentAmount", "vatAmount", "withholdingAmount")) {
                    db.execSQL("ALTER TABLE project_payments ADD COLUMN $column REAL NOT NULL DEFAULT 0")
                }
            }
        }

        // The Monthly Inspection Report's typed parts (MonthlyInspection).
        private val MIGRATION_44_45 = object : Migration(44, 45) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE monthly_reports ADD COLUMN inspectionJson TEXT NOT NULL DEFAULT '{}'")
            }
        }

        // The contractor's declared unworkable days (Weather tab), created with their sync columns.
        private val MIGRATION_45_46 = object : Migration(45, 46) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `unworkable_declarations` (`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, `projectId` INTEGER NOT NULL, " +
                        "`month` TEXT NOT NULL, `declaredDaysJson` TEXT NOT NULL, `notice` TEXT NOT NULL, `uuid` TEXT NOT NULL, `revision` INTEGER NOT NULL, `updatedAt` INTEGER NOT NULL, " +
                        "FOREIGN KEY(`projectId`) REFERENCES `projects`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE)"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_unworkable_declarations_projectId` ON `unworkable_declarations` (`projectId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_unworkable_declarations_uuid` ON `unworkable_declarations` (`uuid`)")
            }
        }

        private val MIGRATION_31_32 = object : Migration(31, 32) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE sdp_lot_progress ADD COLUMN m2BillingStatus TEXT NOT NULL DEFAULT 'NOT BILLED'")
                for (column in listOf("m2BillingDate", "m2BilledBy", "m2BillingReference", "m2BillingRemarks")) {
                    db.execSQL("ALTER TABLE sdp_lot_progress ADD COLUMN $column TEXT NOT NULL DEFAULT ''")
                }
            }
        }

        val OFFICE_COLUMNS = listOf("preparedByOffice", "checkedByOffice", "notedByOffice", "weeklyCheckedByOffice", "weeklyNotedByOffice")
        val SIGNATORY_COLUMNS = listOf("preparedByName", "preparedByPosition", "checkedByName", "checkedByPosition", "notedByName", "notedByPosition")
        val WEEKLY_SIGNATORY_COLUMNS = listOf("weeklyCheckedByName", "weeklyCheckedByPosition", "weeklyNotedByName", "weeklyNotedByPosition")
        val BILLING_SIGNATORY_COLUMNS = listOf(
            "billingPreparedByName", "billingPreparedByPosition", "billingPreparedByOffice",
            "billingCheckedByName", "billingCheckedByPosition", "billingCheckedByOffice",
            "billingReviewedByName", "billingReviewedByPosition", "billingReviewedByOffice",
            "billingRecommendedByName", "billingRecommendedByPosition", "billingRecommendedByOffice"
        )

        fun getDatabase(context: Context, scope: CoroutineScope): AppDatabase {
            return INSTANCE ?: synchronized(this) {
                // Older versions copied the whole database here on every start, and nothing ever read the copy.
                context.applicationContext.getDatabasePath("nha_construction_db_10_pre_migration_backup.db.enc").delete()

                val instance = Room.databaseBuilder(
                    context.applicationContext,
                    AppDatabase::class.java,
                    "nha_construction_db_10"
                )
                .addMigrations(MIGRATION_11_12, MIGRATION_12_13, MIGRATION_13_14, MIGRATION_16_17, MIGRATION_17_18, MIGRATION_18_19, MIGRATION_19_20, MIGRATION_20_21, MIGRATION_21_22, MIGRATION_22_23, MIGRATION_23_24, MIGRATION_24_25, MIGRATION_25_26, MIGRATION_26_27, MIGRATION_27_28, MIGRATION_28_29, MIGRATION_29_30, MIGRATION_30_31, MIGRATION_31_32, MIGRATION_32_33, MIGRATION_33_34, MIGRATION_34_35, MIGRATION_35_36, MIGRATION_36_37, MIGRATION_37_38, MIGRATION_38_39, MIGRATION_39_40, MIGRATION_40_41, MIGRATION_41_42, MIGRATION_42_43, MIGRATION_43_44, MIGRATION_44_45, MIGRATION_45_46)
                .addCallback(DatabaseCallback(context.applicationContext, scope))
                .build()
                INSTANCE = instance
                instance
            }
        }

        private class DatabaseCallback(
            private val context: Context,
            private val scope: CoroutineScope
        ) : RoomDatabase.Callback() {
            override fun onCreate(db: SupportSQLiteDatabase) {
                super.onCreate(db)
                db.execSQL("PRAGMA foreign_keys=ON;")
            }

            override fun onOpen(db: SupportSQLiteDatabase) {
                super.onOpen(db)
                db.execSQL("PRAGMA foreign_keys=ON;")
                RecordSyncSchema.install(db)
            }
        }
    }
}
