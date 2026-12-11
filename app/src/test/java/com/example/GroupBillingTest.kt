package com.example

import com.example.data.model.SdpLotProgress
import com.example.ui.detail.tabs.groupBillingPicks
import org.junit.Assert.assertEquals
import org.junit.Test

class GroupBillingTest {
    private fun lot(m1: Boolean, m2: Boolean) = SdpLotProgress(
        projectId = 1, sdpPlanId = 1, sdpLotId = 1,
        billingStatus = if (m1) "BILLED" else "NOT BILLED", m2BillingStatus = if (m2) "BILLED" else "NOT BILLED"
    )

    @Test
    fun onlyLotsTheMarkChangesInM1ThenM2Order() {
        val lots = listOf(null, lot(true, false), lot(true, true))
        // M1 billed: only the lot without M1.
        assertEquals(listOf(true, false, false), groupBillingPicks(lots, 1, true))
        // M2 billed: only the lot with M1 and without M2; the lot without M1 waits.
        assertEquals(listOf(false, true, false), groupBillingPicks(lots, 2, true))
        // M1 not billed: not under M2.
        assertEquals(listOf(false, true, false), groupBillingPicks(lots, 1, false))
        // M2 not billed: only the lot with M2.
        assertEquals(listOf(false, false, true), groupBillingPicks(lots, 2, false))
    }
}
