# HTTP and event reference

The server implementation is in `apps/server/internal/transport`. Mobile request helpers are in `apps/mobile/src/services/apiClient.ts`. Pair-specific routes require an active pair.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Server health |
| `POST /v1/auth/register` | Create an account and return a session |
| `POST /v1/auth/login` | Start a session |
| `POST /v1/auth/refresh` | Refresh a session |
| `POST /v1/auth/forgot-password` | Request password recovery |
| `POST /v1/auth/reset-password` | Complete password recovery |
| `GET /v1/pairing/status` | Return the current pair and partner status |
| `POST /v1/pairing/invite` | Create or reuse an invitation |
| `POST /v1/pairing/accept` | Accept an invitation with `inviteCode` |
| `DELETE /v1/pairing` | End the active pair |
| `PATCH /v1/profile` | Update profile fields |
| `POST /v1/status` | Submit device status |
| `POST /v1/sync/locations` | Submit location samples |
| `GET /v1/history` | Return up to 500 recent paired locations |
| `GET /v1/messages` | List pair messages |
| `POST /v1/messages` | Send a message with `id` and `text` |
| `GET /v1/sleep` | List sleep sessions |
| `POST /v1/sleep` | Submit a sleep session |
| `POST /v1/partner-view` | Renew a viewing session with `sessionId` |
| `DELETE /v1/partner-view` | Close that viewing session |
| `GET /v1/partner-view` | Check whether the partner is viewing; supports `wait=1` and `since` |
| `POST /v1/active-app` | Report `name` during an active viewing session |
| `GET /v1/events/stream` | Stream paired events |
| `GET /v1/app/version` | Read the latest APK version record |
| `GET /v1/ota/latest` | Read the latest compatible OTA manifest |
| `POST /v1/ota/publish` | Publish an OTA bundle |

Location samples include `id`, `latitude`, `longitude`, `accuracyMeters`, `speedMps`, `confidence` and `recordedAt`. Device status can include battery, charging, network, movement and phone activity fields. Location-only uploads preserve the last device status.

The event stream sends `data:` lines containing a prefix and JSON. The app handles `partner_location:`, `partner_status:`, `partner_message:`, `partner_profile:` and `partner_app_activity:`.

The admin versions page manages APK version records and uploads the latest APK. Release files and records are described in [Release management](releases.md).
