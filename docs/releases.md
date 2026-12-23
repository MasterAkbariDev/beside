# Release management

## Version identifiers

The Android display version is `1.1.1` and its version code is `13`. The code remains above the previous code `12` so an installed build can be upgraded with the same signing identity.

The native OTA runtime is `1.1.1-native.13`. It combines the display version and Android version code. This prevents a bundle built for an older native runtime from being loaded by this APK. Increase the Android version code and rebuild whenever native compatibility changes.

## Reset server release records

The server stores APK version records in the `app_versions` SQLite table. The latest APK is `downloads/beside-latest.apk`. OTA metadata and bundles live in `ota/manifest.json` and `ota/bundles/`, relative to the server’s working directory.

1. In the server’s admin versions page, delete each old version record. This removes the database record only. Keep account and location data intact.
2. Stop the server through its normal deployment manager. Confirm the working directory is the one used by the running server and back up release files if you need recovery.
3. From that directory, remove the OTA directory and old APK if they exist. The commands below delete release files permanently.

```sh
pwd
ls -ld ./ota ./downloads
rm -rf -- ./ota
rm -f -- ./downloads/beside-latest.apk
```

4. Start the server again. Upload the new APK using the admin versions page, then publish an APK version record with version `1.1.1`, build code `13`, and the download URL `https://YOUR-DOMAIN/downloads/beside-latest.apk`. Uploading the APK and publishing the record are separate actions.
5. Check `GET /v1/app/version`. It should report `1.1.1` and the new download URL. Check `GET /v1/ota/latest?runtimeVersion=1.1.1-native.13`. It should report `hasUpdate: false` until a compatible OTA is published.

Removing server files does not remove bundles already stored on phones. Installing the new APK changes the native runtime and causes the loader to discard an incompatible stored bundle.

## Publish a future JavaScript update

Only JavaScript changes compatible with this native build can use OTA. Native code, Android resources, icons, and new bundled assets require a new APK. Run `node tools/verify-ota-eligibility.mjs` before releasing. Publish a distinct OTA version attached to the APK version such as `1.1.1-ota.1` for the `1.1.1-native.13` runtime.

From the repository root, use `tools/Publish-BesideOta.ps1` with the update version, notes, server URL and the server’s administrator secret. The script derives the runtime from `apps/mobile/app.json` unless `-RuntimeVersion` is supplied.

```powershell
.\tools\Publish-BesideOta.ps1 -Version "1.1.1-ota.1" -Notes "Describe the update" -ServerUrl "https://YOUR-DOMAIN" -AdminSecret $env:BESIDE_ADMIN_SECRET
```

The script uploads immediately. Confirm the target server and runtime before running it. The app can download a compatible update and apply it from its update settings.
