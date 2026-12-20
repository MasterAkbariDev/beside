# Development

## Requirements

- Node.js 20 or newer and npm
- Go 1.26 or newer
- Android SDK, JDK 17 and an Android device or emulator for native builds
- A locally available Android signing file for the existing Gradle release configuration

The app uses custom native modules and MapLibre. Expo Go cannot run the full app.

## Run the server

From the repository root

```powershell
Set-Location apps/server
go test ./...
go run ./cmd/server
```

The server listens on port 8080 by default and creates `beside.db` in its working directory. `PORT` and `DB_PATH` override these values. The deployment must supply its application configuration.

## Run the mobile app

In another terminal

```powershell
Set-Location apps/mobile
npm ci
```

Set `EXPO_PUBLIC_API_URL` in a local `.env` file to the server address reachable from the device. The example is in `.env.example`. An Android emulator can reach a host server at `http://10.0.2.2:8080`.

Apply the project’s native updates, then run the Android development build

```powershell
node -e "require('./plugins/withBesideBackgroundFixes').applyNativeUpdates(require('path').resolve('android'))"
npx expo run:android
```

The checked-in Android directory contains custom native code. Preserve it when working with Expo prebuild. A clean regeneration replaces that integration.

## Checks

```powershell
Set-Location apps/mobile
npm run typecheck
npm test
```

Run `go test ./...` from `apps/server`. Tests cover application logic and HTTP behavior. Motion, notification delivery and background execution also require device checks.

## Build an APK

From `apps/mobile`, apply the native updates as above, then

```powershell
Set-Location android
.\gradlew.bat :app:assembleRelease
```

The APK is written to `android/app/build/outputs/apk/release/app-release.apk`. The current Android architecture setting targets arm64 devices. The build references a local signing file that is excluded from Git. Use the same signing identity as an installed APK when upgrading it.

See [Release management](releases.md) for version and OTA handling.
