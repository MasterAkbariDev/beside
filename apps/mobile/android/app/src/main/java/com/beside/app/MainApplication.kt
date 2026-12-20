package com.beside.app

import android.app.Activity
import android.app.Application
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactPackage
import com.facebook.react.ReactPackageTurboModuleManagerDelegate
import com.facebook.react.bridge.JSBundleLoader
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.common.build.ReactBuildConfig
import com.facebook.react.defaults.DefaultComponentsRegistry
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint
import com.facebook.react.defaults.DefaultTurboModuleManagerDelegate
import com.facebook.react.devsupport.DevSupportManagerFactory
import com.facebook.react.fabric.ComponentFactory
import com.facebook.react.runtime.BindingsInstaller
import com.facebook.react.runtime.JSRuntimeFactory
import com.facebook.react.runtime.ReactHostDelegate
import com.facebook.react.runtime.ReactHostImpl
import com.facebook.react.runtime.hermes.HermesInstance

import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ExpoModulesPackage
import com.beside.app.tracking.BesideOtaManager
import com.beside.app.tracking.BesideTrackingPackage
import java.io.File

class MainApplication : Application(), ReactApplication {

  private var startedActivities = 0
  private var leftAppAtMs = 0L

  @Volatile
  private var reloadScheduled = false

  private fun isTrackingProcess(): Boolean {
    val procName = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      Application.getProcessName()
    } else {
      try {
        File("/proc/self/cmdline").readText().trim('\u0000', ' ', '\n', '\r')
      } catch (_: Exception) {
        ""
      }
    }
    return procName.endsWith(":tracking")
  }

  @OptIn(UnstableReactNativeAPI::class)
  override val reactHost: ReactHost by lazy {
    val context = applicationContext
    val useDevSupport = ReactBuildConfig.DEBUG
    val packageList = PackageList(this).packages.apply {
      add(BesideTrackingPackage())
    }
    val hostHandlers = ExpoModulesPackage.packageList
      .flatMap { it.createReactNativeHostHandlers(context) }
    val devSupportManagerFactory = hostHandlers
      .firstNotNullOfOrNull { it.devSupportManagerFactory as? DevSupportManagerFactory }

    val delegate = object : ReactHostDelegate {
      override val jsMainModulePath: String = ".expo/.virtual-metro-entry"
      override val bindingsInstaller: BindingsInstaller? = null
      override val turboModuleManagerDelegateBuilder: ReactPackageTurboModuleManagerDelegate.Builder =
        DefaultTurboModuleManagerDelegate.Builder()
      override val jsRuntimeFactory: JSRuntimeFactory = HermesInstance()
      override val reactPackages: List<ReactPackage> = packageList

      override val jsBundleLoader: JSBundleLoader
        get() {
          val otaPath = BesideOtaManager.getActiveBundlePath(context)
          if (!otaPath.isNullOrBlank()) {
            // OTA bundles reuse the APK's Android resources. Keep the source URL
            // pointing at assets so React Native resolves fonts and images there.
            return JSBundleLoader.createFileLoader(otaPath, "assets://index.android.bundle", false)
          }
          return JSBundleLoader.createAssetLoader(context, "assets://index.android.bundle", true)
        }

      override fun handleInstanceException(error: Exception) {
        if (hostHandlers.isEmpty()) {
          throw error
        }
        hostHandlers.forEach { handler ->
          handler.onReactInstanceException(useDevSupport, error)
        }
      }
    }

    val componentFactory = ComponentFactory()
    DefaultComponentsRegistry.register(componentFactory)

    hostHandlers.forEach { handler ->
      handler.onWillCreateReactInstance(useDevSupport)
    }

    val reactHostImpl = ReactHostImpl(
      context,
      reactHostDelegate = delegate,
      componentFactory = componentFactory,
      allowPackagerServerAccess = true,
      useDevSupport = useDevSupport,
      devSupportManagerFactory = devSupportManagerFactory
    )

    hostHandlers.forEach { handler ->
      handler.onDidCreateReactHost(context, reactHostImpl)
      handler.onDidCreateDevSupportManager(reactHostImpl.devSupportManager)
    }

    reactHostImpl.addReactInstanceEventListener(object : ReactInstanceEventListener {
      override fun onReactContextInitialized(reactContext: ReactContext) {
        hostHandlers.forEach { handler ->
          handler.onDidCreateReactInstance(useDevSupport, reactContext)
        }
      }
    })

    reactHostImpl
  }

  override fun onCreate() {
    super.onCreate()

    // Keep the :tracking process tiny (~12 MB native-only) without loading React Native / Hermes.
    if (isTrackingProcess()) {
      return
    }

    DefaultNewArchitectureEntryPoint.releaseLevel = try {
      ReleaseLevel.valueOf(BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase())
    } catch (e: IllegalArgumentException) {
      ReleaseLevel.STABLE
    }
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)

    // Silently apply any downloaded JS update when returning to a live Activity after >= 15s away.
    registerActivityLifecycleCallbacks(object : ActivityLifecycleCallbacks {
      override fun onActivityStarted(activity: Activity) {
        startedActivities++
      }

      override fun onActivityResumed(activity: Activity) {
        if (activity !is MainActivity) return
        val awayMs = if (leftAppAtMs > 0L) System.currentTimeMillis() - leftAppAtMs else 0L
        leftAppAtMs = 0L

        if (awayMs >= 15_000L && BesideOtaManager.hasPendingUpdate(applicationContext) && !reloadScheduled) {
          reloadScheduled = true
          activity.window.decorView.postDelayed({
            reloadScheduled = false
            if (!activity.isFinishing && !activity.isDestroyed) {
              try {
                reactHost.reload("Apply background update")
              } catch (_: Exception) {
              }
            }
          }, 150L)
        }
      }

      override fun onActivityStopped(activity: Activity) {
        startedActivities = (startedActivities - 1).coerceAtLeast(0)
        if (startedActivities == 0) {
          leftAppAtMs = System.currentTimeMillis()
        }
      }

      override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
      override fun onActivityPaused(activity: Activity) {}
      override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
      override fun onActivityDestroyed(activity: Activity) {}
    })
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    if (!isTrackingProcess()) {
      ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
    }
  }
}
