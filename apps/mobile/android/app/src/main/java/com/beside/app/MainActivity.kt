package com.beside.app

import android.os.Build
import android.os.Bundle
import android.os.Process

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme)
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "main"

  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
      this,
      BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
      object : DefaultReactActivityDelegate(
        this,
        mainComponentName,
        fabricEnabled
      ) {}
    )
  }

  override fun invokeDefaultOnBackPressed() {
    if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
      if (!moveTaskToBack(false)) {
        super.invokeDefaultOnBackPressed()
      }
      return
    }
    super.invokeDefaultOnBackPressed()
  }

  override fun onDestroy() {
    val shouldTerminateUiProcess = !BuildConfig.DEBUG && isFinishing && !isChangingConfigurations
    super.onDestroy()
    if (shouldTerminateUiProcess) {
      // BesideLocationService runs in its own :tracking process and stays completely unaffected.
      // Ending the UI process in release builds guarantees a clean cold start on next open
      // (lower RAM usage and immediate activation of any downloaded background JS update).
      Process.killProcess(Process.myPid())
    }
  }
}
