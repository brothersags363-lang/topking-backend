package expo.modules.livepip

// =====================================================================
// LIVE PIP: app se bahar (Home) jane par live ka chhota window (Picture-in-Picture)
// - setEnabled(true)  -> Android 12+: Home dabate hi apne aap PiP. Android 8-11: onUserLeaveHint par.
// - onPipChange { inPip, dismissed } -> JS ko batata hai; dismissed = window ka ✕ / phenk diya
// =====================================================================

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import androidx.lifecycle.Lifecycle
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class LivePipModule : Module() {
  private var enabled = false
  private var aspect = Rational(9, 16)
  private var hooked: ComponentActivity? = null
  private var listener: Consumer<PictureInPictureModeChangedInfo>? = null
  private val main = Handler(Looper.getMainLooper())

  private fun activity(): Activity? = appContext.currentActivity

  private fun supported(): Boolean {
    val a = activity() ?: return false
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    return try {
      a.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    } catch (_: Throwable) {
      false
    }
  }

  private fun safeAspect(): Rational {
    // Android sirf 1:2.39 se 2.39:1 tak allow karta hai
    val v = aspect.toFloat()
    return when {
      v < 0.42f -> Rational(100, 239)
      v > 2.39f -> Rational(239, 100)
      else -> aspect
    }
  }

  private fun buildParams(): PictureInPictureParams? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
    val b = PictureInPictureParams.Builder().setAspectRatio(safeAspect())
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      b.setAutoEnterEnabled(enabled)
      b.setSeamlessResizeEnabled(false)
    }
    return b.build()
  }

  private fun applyParams() {
    if (!supported()) return
    val a = activity() ?: return
    val p = buildParams() ?: return
    try { a.setPictureInPictureParams(p) } catch (_: Throwable) {}
  }

  private fun enterNow() {
    if (!enabled || !supported()) return
    val a = activity() ?: return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    try {
      if (!a.isInPictureInPictureMode) {
        val p = buildParams() ?: return
        a.enterPictureInPictureMode(p)
      }
    } catch (_: Throwable) {}
  }

  private fun hook() {
    val a = activity() as? ComponentActivity ?: return
    if (hooked === a) return
    unhook()
    val l = Consumer<PictureInPictureModeChangedInfo> { info ->
      val inPip = info.isInPictureInPictureMode
      if (inPip) {
        sendEvent("onPipChange", mapOf("inPip" to true, "dismissed" to false))
      } else {
        // window band hua: ✕ / phenka => activity STOP; bada kiya => RESUMED
        main.postDelayed({
          val st = try { a.lifecycle.currentState } catch (_: Throwable) { Lifecycle.State.RESUMED }
          val dismissed = !st.isAtLeast(Lifecycle.State.STARTED)
          sendEvent("onPipChange", mapOf("inPip" to false, "dismissed" to dismissed))
        }, 600)
      }
    }
    try {
      a.addOnPictureInPictureModeChangedListener(l)
      hooked = a
      listener = l
    } catch (_: Throwable) {}
  }

  private fun unhook() {
    val a = hooked
    val l = listener
    if (a != null && l != null) {
      try { a.removeOnPictureInPictureModeChangedListener(l) } catch (_: Throwable) {}
    }
    hooked = null
    listener = null
  }

  override fun definition() = ModuleDefinition {
    Name("LivePip")

    Events("onPipChange")

    Function("isSupported") {
      supported()
    }

    Function("setEnabled") { on: Boolean, w: Int, h: Int ->
      enabled = on
      aspect = Rational(if (w < 1) 1 else w, if (h < 1) 1 else h)
      main.post {
        if (on) hook()
        applyParams()
      }
    }

    Function("enter") {
      main.post { enterNow() }
    }

    // Android 8-11: Home dabaya -> khud PiP me jao (12+ me autoEnter khud karta hai)
    OnUserLeavesActivity {
      if (enabled && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        main.post { enterNow() }
      }
    }

    OnActivityEntersForeground {
      if (enabled) main.post { hook() }
    }

    OnDestroy {
      main.post { unhook() }
    }
  }
}
