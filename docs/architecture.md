# Architecture

![Two mobile clients connected through the Go server](media/architecture.svg)

## Components

| Component | Responsibility |
| --- | --- |
| `apps/mobile/app` | Expo Router screens and application lifecycle |
| `apps/mobile/src/stores` | Shared state, synchronization and event handling |
| `apps/mobile/src/features` | Maps, tracking policy, place detection, history and device status |
| `apps/mobile/src/database` | Local SQLite schema and repositories |
| `apps/mobile/android` | Customized Android service, motion detection, notifications and OTA loader |
| `apps/mobile/plugins` | Repeatable updates to the customized Android project |
| `apps/server` | Go HTTP API, SQLite persistence and in-memory event delivery |

## Location flow

1. The Android service monitors motion. It uses a significant-motion trigger where available and falls back to acceleration sampling.
2. During detected movement, the service requests a recent precise location and sends accepted fixes to the server. It reduces request frequency at low battery levels.
3. The server stores samples in SQLite and publishes a location event to the pair.
4. The foreground client updates its map from events and periodically refreshes history. The service checks saved places against received partner locations.

Motion detection depends on the device sensors and can miss or misclassify movement. A stationary device may retain its last reported position. The current native upload path does not guarantee durable queuing during network outages.

## Partner activity

When a paired viewer opens the map in the foreground, the client renews a short viewing session. The partner's Android service observes the session and reports the foreground app name while it is active and the operating system provides usage data. Sessions expire after 25 seconds without renewal. The server keeps this activity in memory and forwards changes to the pair.

## Notifications

Android posts local notifications for supported partner events and low-battery transitions. Background checks target three minutes with the screen on and six minutes with it off. Android scheduling, device restrictions and connectivity can delay delivery. Force-stopping the app can prevent background delivery. Firebase is not used.

## Storage and events

The server stores accounts, pairs, locations, messages, sleep sessions and version records in SQLite. The event hub is in memory and serves foreground clients through Server-Sent Events. Periodic HTTP refresh provides a fallback after reconnecting.

Mobile SQLite stores local app data including saved places and alerts. Android is the implemented native background platform. The iOS and web interfaces do not provide equivalent background tracking.
