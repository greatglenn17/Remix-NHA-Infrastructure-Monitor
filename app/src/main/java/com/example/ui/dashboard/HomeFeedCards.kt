package com.example.ui.dashboard

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.data.model.Project
import com.example.ui.theme.CardLift
import com.example.ui.theme.LocalNHAColors
import com.example.util.HomeFeed
import com.example.util.ProjectSchedule
import com.example.utils.CurrencyFormatter
import java.time.format.DateTimeFormatter
import java.util.Locale
import com.example.ui.components.TextButton

private val MONTH_DAY = DateTimeFormatter.ofPattern("MMM d", Locale.US)

/** Coming up and Latest activity, side by side on wide screens; a card with nothing to show is left out. */
@Composable
internal fun HomeFeedCards(upcoming: List<HomeFeed.Due>, activity: List<HomeFeed.Activity>, wide: Boolean, onOpen: (Project) -> Unit) {
    val cards = listOfNotNull<@Composable (Modifier) -> Unit>(
        upcoming.takeIf { it.isNotEmpty() }?.let { { m -> ComingUpCard(it, onOpen, m) } },
        // As many activity rows as Coming up has (at least 2), so the two cards end level.
        activity.takeIf { it.isNotEmpty() }?.let { { m -> ActivityCard(it, maxOf(upcoming.size, 2), onOpen, m) } }
    )
    if (wide) Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) { cards.forEach { it(Modifier.weight(1f)) } }
    else Column(verticalArrangement = Arrangement.spacedBy(16.dp)) { cards.forEach { it(Modifier.fillMaxWidth()) } }
}

@Composable
private fun FeedCard(title: String, icon: ImageVector, tag: String, modifier: Modifier, rows: @Composable ColumnScope.() -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Surface(shape = RoundedCornerShape(8.dp), color = scheme.surface, border = BorderStroke(1.dp, scheme.outlineVariant), shadowElevation = CardLift, modifier = modifier.testTag(tag)) {
        Column(modifier = Modifier.padding(vertical = 8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) {
                Icon(icon, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = scheme.onSurface)
            }
            rows()
        }
    }
}

@Composable
private fun FeedRow(onClick: () -> Unit, content: @Composable RowScope.() -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 6.dp),
        content = content
    )
}

@Composable
private fun ComingUpCard(due: List<HomeFeed.Due>, onOpen: (Project) -> Unit, modifier: Modifier) {
    val scheme = MaterialTheme.colorScheme
    val colors = LocalNHAColors.current
    FeedCard("Coming up", Icons.Default.Event, "home_coming_up", modifier) {
        due.forEach { d ->
            FeedRow({ onOpen(d.project) }) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.width(52.dp)) {
                    Text(d.day.format(MONTH_DAY), style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = scheme.onSurface, maxLines = 1)
                    Text("${d.day.year}", style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant)
                }
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(d.project.name, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, color = scheme.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(
                        daysLeft(d.daysLeft),
                        style = MaterialTheme.typography.bodySmall,
                        color = when { d.daysLeft < 0 -> colors.behind; d.daysLeft <= 30 -> colors.watch; else -> scheme.onSurfaceVariant }
                    )
                }
                Icon(Icons.Default.ChevronRight, contentDescription = null, tint = scheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun ActivityCard(activity: List<HomeFeed.Activity>, preview: Int, onOpen: (Project) -> Unit, modifier: Modifier) {
    val scheme = MaterialTheme.colorScheme
    val colors = LocalNHAColors.current
    var showAll by rememberSaveable { mutableStateOf(false) }
    FeedCard("Latest activity", Icons.Default.History, "home_latest_activity", modifier) {
        (if (showAll) activity else activity.take(preview)).forEach { a ->
            val (icon, tint) = when (a.kind) {
                HomeFeed.Kind.UPDATE -> Icons.Default.Update to scheme.primary
                HomeFeed.Kind.BILLING -> Icons.Default.Payments to colors.onTrack
                HomeFeed.Kind.ISSUE -> Icons.Default.NotificationImportant to colors.watch
            }
            FeedRow({ onOpen(a.project) }) {
                Surface(shape = CircleShape, color = tint.copy(alpha = 0.12f), modifier = Modifier.size(32.dp)) {
                    Box(contentAlignment = Alignment.Center) { Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(18.dp)) }
                }
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            a.text + if (a.amount > 0) " · ${CurrencyFormatter.formatPhp(a.amount)}" else "",
                            style = MaterialTheme.typography.bodyMedium, color = scheme.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        if (a.kind == HomeFeed.Kind.ISSUE && (a.resolved || a.critical)) {
                            Spacer(Modifier.width(6.dp))
                            if (a.resolved) Badge("Resolved", colors.onTrack, colors.onTrackContainer) else Badge("Critical", colors.behind, colors.behindContainer)
                        }
                    }
                    Text(
                        "${a.project.name} · ${ProjectSchedule.displayDate(a.day)}",
                        style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
        if (activity.size > preview) {
            TextButton(onClick = { showAll = !showAll }, modifier = Modifier.padding(horizontal = 4.dp)) {
                Text(if (showAll) "Show fewer" else "See all ${activity.size}")
            }
        }
    }
}

internal fun daysLeft(n: Long) = when {
    n < 0 -> "${-n} ${if (n == -1L) "day" else "days"} overdue"
    n == 0L -> "Due today"
    else -> "$n ${if (n == 1L) "day" else "days"} left"
}
