package io.github.margantcovka.tvlauncher.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.margantcovka.tvlauncher.R

private val pinPanelShape = RoundedCornerShape(28.dp)
private val pinPanelBrush = Brush.verticalGradient(listOf(Color(0xE824262E), Color(0xF214151A)))

/** Liquid Glass 4-digit D-Pad PIN keypad for App Lock (verify or set new PIN). */
@Composable
fun PinLockOverlay(
    title: String,
    subtitle: String,
    errorText: String?,
    onComplete: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    BackHandler(onBack = onDismiss)
    var code by remember { mutableStateOf("") }
    val firstKey = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        withFrameNanos { }
        runCatching { firstKey.requestFocus() }
    }

    fun pushDigit(d: String) {
        if (code.length >= 4) return
        val next = code + d
        code = next
        if (next.length == 4) {
            onComplete(next)
            code = ""
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color(0xCC000000)),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .width(380.dp)
                .background(pinPanelBrush, pinPanelShape)
                .border(1.dp, Color(0x38FFFFFF), pinPanelShape)
                .padding(28.dp)
                .focusProperties { onExit = { cancelFocusChange() } }
                .focusGroup(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            BasicText(
                title,
                style = TextStyle(color = Tokens.textPrimary, fontSize = 24.sp, fontFamily = InterDisplay, fontWeight = FontWeight.Bold),
            )
            Spacer(Modifier.height(6.dp))
            BasicText(
                subtitle,
                style = TextStyle(color = Tokens.textSecondary, fontSize = 14.sp, fontFamily = InterDisplay),
            )
            Spacer(Modifier.height(20.dp))

            // 4 PIN dots
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                repeat(4) { idx ->
                    val filled = idx < code.length
                    Box(
                        Modifier
                            .size(16.dp)
                            .background(if (filled) Color(0xFFF2F2F7) else Color(0x28FFFFFF), CircleShape)
                            .border(1.dp, Color(0x55FFFFFF), CircleShape),
                    )
                }
            }

            if (errorText != null) {
                Spacer(Modifier.height(10.dp))
                BasicText(
                    errorText,
                    style = TextStyle(color = Color(0xFFFF6961), fontSize = 13.sp, fontFamily = InterDisplay, fontWeight = FontWeight.Medium),
                )
            }

            Spacer(Modifier.height(22.dp))
            val rows = listOf(
                listOf("1", "2", "3"),
                listOf("4", "5", "6"),
                listOf("7", "8", "9"),
                listOf("⌫", "0", "✕"),
            )
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                rows.forEachIndexed { rIdx, row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        row.forEachIndexed { cIdx, key ->
                            val mod = if (rIdx == 0 && cIdx == 0) Modifier.focusRequester(firstKey) else Modifier
                            PinDigitKey(
                                label = key,
                                modifier = mod,
                                onClick = {
                                    when (key) {
                                        "⌫" -> if (code.isNotEmpty()) code = code.dropLast(1)
                                        "✕" -> onDismiss()
                                        else -> pushDigit(key)
                                    }
                                },
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            BasicText(
                stringResource(R.string.menu_cancel),
                style = TextStyle(color = Tokens.textSecondary, fontSize = 12.sp, fontFamily = InterDisplay),
            )
        }
    }
}

@Composable
private fun PinDigitKey(label: String, modifier: Modifier, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val bg = if (focused) Tokens.rowFocused else Color(0x1EFFFFFF)
    val fg = if (focused) Tokens.rowTextFocused else Tokens.textPrimary
    Box(
        modifier
            .size(width = 86.dp, height = 50.dp)
            .background(bg, RoundedCornerShape(14.dp))
            .onFocusChanged { focused = it.isFocused }
            .remoteClick(onClick)
            .focusable(),
        contentAlignment = Alignment.Center,
    ) {
        BasicText(
            label,
            style = TextStyle(color = fg, fontSize = 20.sp, fontFamily = InterDisplay, fontWeight = FontWeight.SemiBold),
        )
    }
}
