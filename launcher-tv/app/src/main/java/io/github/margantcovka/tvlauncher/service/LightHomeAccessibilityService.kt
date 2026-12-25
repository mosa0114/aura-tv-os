package io.github.margantcovka.tvlauncher.service

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent
import io.github.margantcovka.tvlauncher.MainActivity

/**
 * Optional Light-mode AccessibilityService.
 * Disabled by default in system settings (zero background overhead unless explicitly enabled
 * by users who choose Light mode without disabling the stock TV launcher).
 */
class LightHomeAccessibilityService : AccessibilityService() {

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // No continuous window polling; reacts strictly to hardware HOME key press below.
    }

    override fun onInterrupt() = Unit

    override fun onKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_HOME) {
            if (event.action == KeyEvent.ACTION_DOWN) {
                return true
            }
            if (event.action == KeyEvent.ACTION_UP) {
                runCatching {
                    val intent = Intent(this, MainActivity::class.java).apply {
                        action = Intent.ACTION_MAIN
                        addCategory(Intent.CATEGORY_HOME)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    }
                    startActivity(intent)
                }
                return true
            }
        }
        return super.onKeyEvent(event)
    }
}
