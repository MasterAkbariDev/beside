<p align="center">
  <img src="apps/mobile/assets/icon.png" width="88" alt="Beside app icon" />
</p>

<h1 align="center">Beside</h1>
<p align="center"><strong>A shared map for two.</strong><br/>Location, places, messages and activity in one Android-first app.</p>

<p align="center">
  <img src="docs/media/beside-overview.svg" alt="Illustration of the shared map and partner status" width="100%" />
</p>

## Overview

Beside connects two paired accounts so they can share locations, view recent journeys, save places and exchange messages. The mobile app uses React Native and Expo. A Go service stores shared data in SQLite and delivers live events.

- **Shared map** with location accuracy and saved places
- **Journey history** and place arrival and departure alerts
- **Partner status** including battery and, while the map is open, foreground app activity
- **Local Android notifications** for supported events, with no Firebase dependency
- **Battery-aware tracking** that requests precise fixes during detected movement

The image above is an illustration of the experience. Device behavior depends on Android permissions, sensors, connectivity and background execution limits.

## Architecture

![Two clients exchange updates through the Go server](docs/media/architecture.svg)

The Android service handles background location and notifications. The client receives live events while open and refreshes over HTTP after reconnecting. Native background support is currently implemented for Android.

## Repository

| Path | Contents |
| --- | --- |
| [apps/mobile](apps/mobile) | Expo Router app, TypeScript, Android native integration and tests |
| [apps/server](apps/server) | Go API, SQLite storage and event hub |
| [docs](docs) | Architecture, API, development and release guides |
| [tools](tools) | OTA publishing script |

## Get started

Install Node.js 20 or newer, npm, Go 1.26 or newer, Android SDK and JDK 17. The app requires a native development build because it uses custom Android modules and MapLibre.

Start the server from the repository root

```powershell
Set-Location apps/server
go run ./cmd/server
```

In a second terminal, install the mobile dependencies

```powershell
Set-Location apps/mobile
npm ci
```

Create a local `.env` from `.env.example` and set `EXPO_PUBLIC_API_URL` to an address reachable by the device. For the Android emulator, a local server can be reached at `http://10.0.2.2:8080`.

Apply the native updates and launch the app

```powershell
node -e "require('./plugins/withBesideBackgroundFixes').applyNativeUpdates(require('path').resolve('android'))"
npx expo run:android
```

## Verify

```powershell
Set-Location apps/mobile
npm run typecheck
npm test
```

Run `go test ./...` from `apps/server`.

## Documentation

- [Architecture and data flow](docs/architecture.md)
- [HTTP and event reference](docs/api.md)
- [Development and Android builds](docs/development.md)
- [APK versions and OTA releases](docs/releases.md)

## Release version

The Android app is version **1.0.7**, with version code **9** and OTA runtime **1.0.7-native.9**. Native changes require a new APK (`node tools/verify-ota-eligibility.mjs`). See [Release management](docs/releases.md) and [Server deployment (systemd)](docs/deployment.md).
