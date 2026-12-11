package com.example.ui.components

import com.example.ui.theme.LocalNHAColors
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.foundation.border
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.foundation.clickable
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.animation.core.*

import androidx.compose.ui.platform.testTag
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.res.painterResource
import kotlinx.coroutines.launch
import com.example.BuildConfig
import com.example.R
import com.example.data.model.AppThemeMode
import com.example.data.model.UserAccount
import com.example.data.model.UserRole
import com.example.ui.theme.*
import com.example.ui.components.TextButton

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HeaderBadge(
    text: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    iconTint: Color,
    textColor: Color,
    backgroundColor: Color,
    borderColor: Color,
    onClick: (() -> Unit)? = null,
    isSpinning: Boolean = false
) {
    val content = @Composable {
        Row(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center
        ) {
            // A new icon pops in, so the badge turning SYNCED after an upload reads like a check mark.
            androidx.compose.animation.AnimatedContent(icon, transitionSpec = { com.example.ui.theme.Motion.pop() }, label = "badge_icon") { shown ->
                val angle = if (isSpinning) rememberInfiniteTransition(label = "spin_trans").animateFloat(
                    initialValue = 0f,
                    targetValue = 360f,
                    animationSpec = infiniteRepeatable(
                        animation = tween(1000, easing = LinearEasing),
                        repeatMode = RepeatMode.Restart
                    ),
                    label = "spin_angle"
                ) else null
                Icon(
                    imageVector = shown,
                    contentDescription = null,
                    tint = iconTint,
                    modifier = Modifier
                        .size(10.dp)
                        .graphicsLayer { rotationZ = angle?.value ?: 0f }
                )
            }
            Spacer(modifier = Modifier.width(4.dp))
            Text(
                text = text,
                style = MaterialTheme.typography.labelSmall.copy(
                    color = textColor,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 12.sp,
                    letterSpacing = 0.4.sp
                ),
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Ellipsis
            )
        }
    }

    // clickable, not Surface(onClick): that pads the chip to 48dp and makes the header taller.
    // Compose still widens the touch area of a small clickable to 48dp.
    Surface(
        color = backgroundColor,
        border = BorderStroke(1.dp, borderColor),
        shape = RoundedCornerShape(50.dp),
        modifier = if (onClick != null) Modifier.clip(RoundedCornerShape(50.dp)).clickable(role = Role.Button, onClick = onClick) else Modifier
    ) {
        content()
    }
}

/** What the sync chip's state means, when everything was last sent, and Retry while changes are waiting. */
@Composable
fun SyncDialog(sync: SyncChip, lastSynced: String, onRetry: (() -> Unit)?, onDismiss: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val canRetry = sync is SyncChip.Waiting && onRetry != null
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(sync.label.lowercase().replaceFirstChar { it.uppercase() }, color = scheme.onSurface) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.verticalScroll(rememberScrollState())) { // many failures: scroll, don't clip
                Text(sync.meaning, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
                if (sync is SyncChip.Waiting) sync.reasons.forEach { Text(it, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurface) }
                if (sync != SyncChip.PhoneOnly) Text(lastSynced, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurface)
            }
        },
        containerColor = scheme.surface,
        confirmButton = {
            if (canRetry) TextButton(onClick = { onRetry?.invoke(); onDismiss() }) { Text("Retry now") }
            else TextButton(onClick = onDismiss) { Text("Close") }
        },
        dismissButton = if (canRetry) { { TextButton(onClick = onDismiss) { Text("Close") } } } else null
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TopAppBarHeader(
    currentUser: UserAccount,
    onSwitchUser: (UserAccount) -> Unit,
    onBackClick: (() -> Unit)? = null,
    sync: SyncChip = SyncChip.Synced,
    lastSyncedAt: Long? = null,
    onRetrySync: (() -> Unit)? = null,
    onEditProfileClick: (() -> Unit)? = null,
    profile: com.example.ui.viewmodel.ProjectViewModel.ProfileExtras = com.example.ui.viewmodel.ProjectViewModel.ProfileExtras(),
    onSignOut: (() -> Unit)? = null,
    unreadNotificationCount: Int = 0,
    onOpenNotifications: (() -> Unit)? = null,
    appThemeMode: AppThemeMode = AppThemeMode.SYSTEM,
    onSetThemeMode: ((AppThemeMode) -> Unit)? = null,
    onManageUsers: (() -> Unit)? = null
) {
    var showUserMenu by remember { mutableStateOf(false) }
    var showAboutDialog by remember { mutableStateOf(false) }
    var showSyncDialog by remember { mutableStateOf(false) }
    var availableUpdate by remember { mutableStateOf<com.example.util.AppUpdateInfo?>(null) }
    var isCheckingUpdate by remember { mutableStateOf(false) }
    val coroutineScope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current

    // A white panel with one hairline under it, like Figma's toolbar.
    val hairline = MaterialTheme.colorScheme.outlineVariant
    Surface(
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 0.dp,
        modifier = Modifier.drawWithContent {
            drawContent()
            drawLine(hairline, Offset(0f, size.height - 0.5f), Offset(size.width, size.height - 0.5f), 1.dp.toPx())
        }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .padding(horizontal = 16.dp, vertical = 8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f)
                ) {
                    if (onBackClick != null) {
                        IconButton(
                            onClick = onBackClick,
                            modifier = Modifier
                                .size(36.dp)
                                .testTag("top_bar_back_button")
                        ) {
                            Icon(
                                imageVector = Icons.Default.ArrowBack,
                                contentDescription = "Back",
                                tint = MaterialTheme.colorScheme.onSurface,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                        Spacer(modifier = Modifier.width(6.dp))
                    }

                    Box(
                        modifier = Modifier
                            .size(46.dp)
                            .background(Color.Transparent, shape = CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            painter = painterResource(id = R.drawable.ic_nha_logo),
                            contentDescription = "NHA Logo",
                            tint = Color.Unspecified,
                            modifier = Modifier.size(46.dp)
                        )
                    }

                    Spacer(modifier = Modifier.width(10.dp))

                    Column(
                        verticalArrangement = Arrangement.Center
                    ) {
                        Text(
                            text = "NHA Monitoring Application",
                            style = MaterialTheme.typography.titleMedium.copy(
                                color = MaterialTheme.colorScheme.onSurface,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 16.sp,
                                lineHeight = 20.sp,
                                letterSpacing = (-0.2).sp
                            ),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = currentUser.office.uppercase(),
                            style = MaterialTheme.typography.labelSmall.copy(
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                fontWeight = FontWeight.Normal,
                                letterSpacing = 0.6.sp,
                                fontSize = 12.sp,
                                lineHeight = 16.sp
                            )
                        )
                        Spacer(modifier = Modifier.height(3.dp))
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            // Quiet green when everything is up; amber only when something hasn't reached the cloud.
                            val nha = LocalNHAColors.current
                            val (tone, toneContainer) = when (sync) {
                                SyncChip.Synced -> nha.onTrack to nha.onTrackContainer
                                is SyncChip.Uploading -> MaterialTheme.colorScheme.primary to MaterialTheme.colorScheme.primaryContainer
                                else -> nha.watch to nha.watchContainer
                            }
                            HeaderBadge(
                                text = sync.label,
                                icon = when (sync) {
                                    SyncChip.PhoneOnly -> Icons.Default.Storage
                                    SyncChip.Synced -> Icons.Default.CloudDone
                                    is SyncChip.Uploading -> Icons.Default.Sync
                                    is SyncChip.Waiting -> Icons.Default.CloudOff
                                },
                                iconTint = tone,
                                textColor = tone,
                                backgroundColor = toneContainer,
                                borderColor = tone.copy(alpha = 0.8f),
                                onClick = { showSyncDialog = true },
                                isSpinning = sync is SyncChip.Uploading
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.width(6.dp))

                Row(verticalAlignment = Alignment.CenterVertically) {
                    // Notification Bell for Super Admin & Engineer Admin
                    if ((currentUser.role == UserRole.SUPER_ADMIN || currentUser.role == UserRole.ENGINEER_ADMIN) && onOpenNotifications != null) {
                        IconButton(
                            onClick = onOpenNotifications,
                            modifier = Modifier
                                .size(38.dp)
                                .testTag("admin_notifications_bell")
                        ) {
                            BadgedBox(
                                badge = {
                                    if (unreadNotificationCount > 0) {
                                        Badge(
                                            containerColor = LocalNHAColors.current.behind,
                                            contentColor = MaterialTheme.colorScheme.surface
                                        ) {
                                            Text(text = if (unreadNotificationCount > 9) "9+" else "$unreadNotificationCount")
                                        }
                                    }
                                }
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Notifications,
                                    contentDescription = "Notifications",
                                    tint = if (unreadNotificationCount > 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(22.dp)
                                )
                            }
                        }
                        Spacer(modifier = Modifier.width(4.dp))
                    }

                    // Profile / Role Switcher Button Original Form
                    Box {
                    // The account: picture (or initial) and an arrow; the menu has the name, role and the rest, as on the website.
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .clip(CircleShape)
                            .clickable(role = Role.Button, onClickLabel = "Account menu") { showUserMenu = true }
                            .padding(2.dp)
                            .testTag("role_switcher_button")
                    ) {
                        ProfileAvatar(profile.photoDataUrl, currentUser.name, 36.dp)
                        Icon(Icons.Default.ArrowDropDown, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }

                    DropdownMenu(
                        expanded = showUserMenu,
                        onDismissRequest = { showUserMenu = false },
                        modifier = Modifier.background(MaterialTheme.colorScheme.surface)
                    ) {
                        // Picture, name, the role under it, then position and office; About me under them.
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.widthIn(max = 300.dp).padding(horizontal = 16.dp, vertical = 8.dp)
                        ) {
                            ProfileAvatar(profile.photoDataUrl, currentUser.name, 48.dp)
                            Spacer(modifier = Modifier.width(12.dp))
                            Column {
                                Text(
                                    text = currentUser.name,
                                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface)
                                )
                                Text(
                                    text = currentUser.role.label,
                                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                                )
                                Text(
                                    text = "${currentUser.title} • ${currentUser.office}",
                                    style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                                )
                            }
                        }
                        Column(modifier = Modifier.widthIn(max = 300.dp).padding(horizontal = 16.dp, vertical = 4.dp)) {
                            Text(
                                text = "ABOUT ME",
                                style = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.SemiBold)
                            )
                            Text(
                                text = profile.aboutMe.ifBlank { "Nothing yet. Add a few words in Update profile." },
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = if (profile.aboutMe.isBlank()) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface
                                )
                            )
                        }

                        if (onEditProfileClick != null) {
                            DropdownMenuItem(
                                text = { Text("Update profile", color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.SemiBold) },
                                leadingIcon = { Icon(Icons.Default.Badge, contentDescription = null, tint = MaterialTheme.colorScheme.secondary) },
                                onClick = {
                                    showUserMenu = false
                                    onEditProfileClick()
                                }
                            )
                        }

                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Text(
                            text = "APPEARANCE / THEME",
                            style = MaterialTheme.typography.labelSmall.copy(
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                fontWeight = FontWeight.SemiBold
                            ),
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)
                        )

                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            AppThemeMode.values().forEach { mode ->
                                val isSelected = appThemeMode == mode
                                Surface(
                                    onClick = { onSetThemeMode?.invoke(mode) },
                                    shape = RoundedCornerShape(6.dp),
                                    color = if (isSelected) MaterialTheme.colorScheme.primary.copy(alpha = 0.25f) else MaterialTheme.colorScheme.surfaceVariant,
                                    border = BorderStroke(1.dp, if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Column(
                                        modifier = Modifier.padding(vertical = 6.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        Icon(
                                            imageVector = when (mode) {
                                                AppThemeMode.SYSTEM -> Icons.Default.SettingsSuggest
                                                AppThemeMode.LIGHT -> Icons.Default.LightMode
                                                AppThemeMode.DARK -> Icons.Default.DarkMode
                                            },
                                            contentDescription = mode.displayName,
                                            tint = if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                                            modifier = Modifier.size(16.dp)
                                        )
                                        Spacer(modifier = Modifier.height(2.dp))
                                        Text(
                                            text = when (mode) {
                                                AppThemeMode.SYSTEM -> "System"
                                                AppThemeMode.LIGHT -> "Light"
                                                AppThemeMode.DARK -> "Dark"
                                            },
                                            style = MaterialTheme.typography.labelSmall.copy(
                                                color = if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                                                fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                                                fontSize = 12.sp
                                            )
                                        )
                                    }
                                }
                            }
                        }

                        if (onManageUsers != null && currentUser.role == UserRole.SUPER_ADMIN) {
                            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            DropdownMenuItem(
                                text = { Text("Manage users & roles", color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.SemiBold) },
                                leadingIcon = { Icon(Icons.Default.ManageAccounts, contentDescription = null, tint = MaterialTheme.colorScheme.secondary) },
                                onClick = {
                                    showUserMenu = false
                                    onManageUsers()
                                },
                                modifier = Modifier.testTag("manage_users_button")
                            )
                        }

                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        DropdownMenuItem(
                            text = {
                                Text(
                                    text = "About NHA Monitor",
                                    style = MaterialTheme.typography.bodyMedium.copy(
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                )
                            },
                            onClick = {
                                showUserMenu = false
                                showAboutDialog = true
                            },
                            leadingIcon = {
                                Icon(
                                    imageVector = Icons.Default.Info,
                                    contentDescription = "About App",
                                    tint = MaterialTheme.colorScheme.primary
                                )
                            }
                        )

                        if (onSignOut != null) {
                            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            DropdownMenuItem(
                                text = {
                                    Text(
                                        text = "Sign Out",
                                        style = MaterialTheme.typography.bodyMedium.copy(
                                            fontWeight = FontWeight.SemiBold,
                                            color = MaterialTheme.colorScheme.error
                                        )
                                    )
                                },
                                onClick = {
                                    showUserMenu = false
                                    onSignOut()
                                },
                                leadingIcon = {
                                    Icon(
                                        imageVector = Icons.Default.Logout,
                                        contentDescription = "Sign Out",
                                        tint = MaterialTheme.colorScheme.error
                                    )
                                }
                            )
                        }
                    }
                }
            }
        }
    }

    if (showSyncDialog) SyncDialog(sync, lastSyncedText(lastSyncedAt), onRetrySync) { showSyncDialog = false }

    if (showAboutDialog) {
        AlertDialog(
            onDismissRequest = { showAboutDialog = false },
            confirmButton = {
                TextButton(onClick = { showAboutDialog = false }) {
                    Text("CLOSE", color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                }
            },
            title = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Default.Info,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(24.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = "About NHA Monitor",
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                    )
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(6.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth().testTag("about_unofficial")
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(
                                text = "ABOUT THIS APP",
                                style = MaterialTheme.typography.labelSmall.copy(
                                    color = MaterialTheme.colorScheme.primary,
                                    fontWeight = FontWeight.SemiBold
                                )
                            )
                            Spacer(modifier = Modifier.height(2.dp))
                            Text(
                                text = "This is not an official application of the National Housing Authority (NHA). " +
                                    "It was made by Engr. Glenn C. Aprovechado for the Bulacan District Office to help monitor its projects. " +
                                    "Other NHA district offices are welcome to try it.",
                                style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurface)
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = "For official records and reports, follow NHA's own systems and documents.",
                                style = MaterialTheme.typography.bodySmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
                            )
                        }
                    }

                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(6.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(
                                text = "APPLICATION CREATOR",
                                style = MaterialTheme.typography.labelSmall.copy(
                                    color = MaterialTheme.colorScheme.primary,
                                    fontWeight = FontWeight.SemiBold
                                )
                            )
                            Spacer(modifier = Modifier.height(2.dp))
                            Text(
                                text = "ENGR. GLENN C. APROVECHADO",
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    color = MaterialTheme.colorScheme.onSurface,
                                    fontWeight = FontWeight.SemiBold
                                )
                            )
                            Text(
                                text = "Principal Engineer C • Bulacan District Office",
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            )
                        }
                    }

                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(6.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(
                                text = "BUILD & SYSTEM INFO",
                                style = MaterialTheme.typography.labelSmall.copy(
                                    color = LocalNHAColors.current.onTrack,
                                    fontWeight = FontWeight.SemiBold
                                )
                            )
                            Spacer(modifier = Modifier.height(2.dp))
                            Text(
                                text = "Version: v${BuildConfig.VERSION_NAME} (Build ${BuildConfig.VERSION_CODE})",
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    color = MaterialTheme.colorScheme.onSurface,
                                    fontWeight = FontWeight.SemiBold
                                )
                            )
                            Text(
                                text = "Made for NHA Bulacan District Office • Region III",
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            )
                            Text(
                                text = "Engine: Android Jetpack Compose + In-App Auto Updater",
                                style = MaterialTheme.typography.bodySmall.copy(
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            Button(
                                onClick = {
                                    isCheckingUpdate = true
                                    kotlinx.coroutines.GlobalScope.launch(kotlinx.coroutines.Dispatchers.Main) {
                                        val info = com.example.util.AppUpdateManager.checkForUpdates()
                                        isCheckingUpdate = false
                                        if (info == null) {
                                            android.widget.Toast.makeText(
                                                context,
                                                "Couldn't check for updates. Check the internet connection and try again.",
                                                android.widget.Toast.LENGTH_LONG
                                            ).show()
                                        } else if (info.isUpdateAvailable) {
                                            availableUpdate = info
                                            showAboutDialog = false
                                        } else {
                                            android.widget.Toast.makeText(
                                                context,
                                                "NHA Infrastructure Monitor is up to date!\nVersion: v${BuildConfig.VERSION_NAME} (Build ${BuildConfig.VERSION_CODE}) is the latest release.",
                                                android.widget.Toast.LENGTH_LONG
                                            ).show()
                                        }
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = MaterialTheme.colorScheme.primary,
                                    contentColor = MaterialTheme.colorScheme.onPrimary
                                ),
                                shape = RoundedCornerShape(6.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Icon(
                                    imageVector = Icons.Default.SystemUpdate,
                                    contentDescription = null,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = if (isCheckingUpdate) "CHECKING FOR UPDATES..." else "CHECK FOR LIVE UPDATES",
                                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold)
                                )
                            }
                        }
                    }
                }
            },
            containerColor = MaterialTheme.colorScheme.surface,
            shape = RoundedCornerShape(8.dp)
        )
    }

    if (availableUpdate != null) {
        com.example.ui.dialogs.UpdateAvailableDialog(
            updateInfo = availableUpdate!!,
            onDismiss = { availableUpdate = null }
        )
    }
}

}

/** The profile picture saved with the account (website or phone), else the name's first letter, in a circle. */
@Composable
fun ProfileAvatar(photoDataUrl: String, name: String, size: androidx.compose.ui.unit.Dp) {
    val picture = remember(photoDataUrl) {
        com.example.util.ProfilePhoto.bytes(photoDataUrl)?.let { android.graphics.BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }
    }
    val shape = CircleShape
    if (picture != null) {
        androidx.compose.foundation.Image(
            bitmap = picture,
            contentDescription = null,
            contentScale = androidx.compose.ui.layout.ContentScale.Crop,
            modifier = Modifier.size(size).clip(shape).border(1.dp, MaterialTheme.colorScheme.outlineVariant, shape)
        )
    } else {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(size).clip(shape).background(MaterialTheme.colorScheme.secondaryContainer)
        ) {
            Text(
                com.example.util.ProfilePhoto.initial(name),
                color = MaterialTheme.colorScheme.onSecondaryContainer,
                fontWeight = FontWeight.SemiBold,
                fontSize = (size.value * 0.42f).sp
            )
        }
    }
}
