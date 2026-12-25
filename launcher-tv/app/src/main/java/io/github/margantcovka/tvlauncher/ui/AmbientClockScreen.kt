package io.github.margantcovka.tvlauncher.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.margantcovka.tvlauncher.R
import kotlinx.coroutines.delay

/** 100% offline OLED burn-in-safe drifting Apple TV clock screensaver. Any key press wakes back to Home. */
@Composable
fun AmbientClockScreen(onWake: () -> Unit) {
    BackHandler(onBack = onWake)
    val clock = rememberClockText()
    val focusReq = remember { FocusRequester() }
    var shiftStep by remember { mutableIntStateOf(0) }

    LaunchedEffect(Unit) {
        withFrameNanos { }
        runCatching { focusReq.requestFocus() }
        while (true) {
            delay(30_000L)
            shiftStep = (shiftStep + 1) % 6
        }
    }

    val offsets = listOf(
        IntOffset(0, 0),
        IntOffset(36, -24),
        IntOffset(-42, 18),
        IntOffset(28, 30),
        IntOffset(-32, -26),
        IntOffset(14, -12),
    )

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusRequester(focusReq)
            .onPreviewKeyEvent { ev ->
                if (ev.type == KeyEventType.KeyDown) {
                    onWake()
                    true
                } else {
                    false
                }
            }
            .focusable(),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier.offset { offsets[shiftStep] },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            BasicText(
                clock.value.time,
                style = TextStyle(
                    color = Color(0xE8F2F2F7),
                    fontSize = 96.sp,
                    fontFamily = InterDisplay,
                    fontWeight = FontWeight.SemiBold,
                    fontFeatureSettings = "tnum",
                ),
            )
            Spacer(Modifier.height(10.dp))
            BasicText(
                "${clock.value.greeting} · ${clock.value.date}",
                style = TextStyle(
                    color = Color(0x8CEBEBF5),
                    fontSize = 24.sp,
                    fontFamily = InterDisplay,
                    fontWeight = FontWeight.Medium,
                ),
            )
            Spacer(Modifier.height(26.dp))
            BasicText(
                stringResource(R.string.ambient_wake_hint),
                style = TextStyle(color = Color(0x45EBEBF5), fontSize = 14.sp, fontFamily = InterDisplay),
            )
        }
    }
}
