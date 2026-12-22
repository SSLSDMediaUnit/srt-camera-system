# SRT Camera System
## Complete Software Requirements & Technical Specification
**Version 1.1 — Tailscale, LAN and Public Internet Support**

---

# 1. Project Overview

## 1.1 Official project name

**srt-camera-system**

SRT Camera System is a self-hosted, browser-based application for managing multiple wireless camera feeds and OBS Studio production workflows.

It will run on the production PC alongside OBS Studio and provide a centralised interface for registering cameras, preparing events, configuring SRT connections, managing OBS sources and monitoring incoming camera feeds.

The application must support camera connections through three different network environments:

1. Local Area Network (LAN).
2. Tailscale private network.
3. Public Internet.

These three connection modes are fundamental Version 1.0 features, not future additions.

## 1.2 Main objectives

1. Centralise camera registration and management.
2. Give every physical camera a permanent identity.
3. Maintain unique, persistent SRT credentials for each camera.
4. Automatically configure incoming SRT listener sources in OBS.
5. Support reusable sports event profiles and custom profiles.
6. Generate connection instructions for camera operators.
7. Monitor camera connectivity and system health.
8. Support local LAN streaming without internet.
9. Support streaming between different physical locations through Tailscale.
10. Support direct SRT streaming over the public internet.
11. Allow operators to change network connection modes without recreating camera identities.
12. Provide a public documentation website.
13. Remain straightforward enough for other Media Unit operators to use.

## 1.3 Architectural decisions

| Component | Final decision |
|---|---|
| Project name | srt-camera-system |
| Application | Web application |
| Backend | Node.js + TypeScript |
| Backend framework | Fastify |
| Frontend | React |
| Database | SQLite |
| ORM | Drizzle ORM |
| Streaming transport | SRT |
| Video production | OBS Studio |
| OBS integration | OBS WebSocket v5 |
| Dashboard authentication | Master passphrase in `.env` |
| Camera credentials | Unique per camera |
| Credential storage | Encrypted |
| Event profiles | Built-in and custom |
| Camera laptop configuration | Manual OBS configuration |
| Documentation | Public MDX website |
| Deployment | Production PC |
| Network modes | LAN, Tailscale and Public Internet |

The project will not use Electron, Python, PostgreSQL, MongoDB or a custom video-streaming engine.

---

# 2. Technical Stack

| Technology | Purpose |
|---|---|
| Node.js LTS | Backend runtime |
| TypeScript | Main programming language |
| Fastify | HTTP server and API |
| React | Dashboard |
| Vite | Frontend build tooling |
| Tailwind CSS | Styling |
| shadcn/ui | Interface components |
| SQLite | Persistent database |
| Drizzle ORM | Database operations |
| Zod | Input and configuration validation |
| Socket.IO | Real-time dashboard updates |
| OBS WebSocket v5 | OBS integration |
| MDX | Documentation |
| pnpm | Package and workspace management |

Additional networking requirements:

- Native operating-system network interface discovery.
- Tailscale CLI or supported local status integration.
- UDP port and firewall diagnostics.
- Network address selection and validation.
- Optional external public-IP discovery.
- Configurable public hostname.

The application must not require an external cloud service for ordinary local operation.

---

# 3. Overall Architecture

## 3.1 System overview

The application consists of:

- React dashboard.
- Node.js backend.
- SQLite database.
- Camera and credential management services.
- Event and profile management services.
- SRT configuration manager.
- Network management service.
- Tailscale integration.
- OBS WebSocket integration.
- Monitoring and diagnostics services.
- Public documentation website.

The application runs on the production PC.

## 3.2 Video transport architecture

Camera laptops run OBS Studio as SRT senders.

The production PC runs OBS Studio as an SRT receiver.

The Node.js application manages configuration and communicates with OBS through OBS WebSocket.

```text
                 CAMERA LAPTOPS
                OBS Studio Senders
                       |
                       |
                 Encrypted SRT
                       |
          +------------+------------+
          |            |            |
          |            |            |
        Camera 1     Camera 2     Camera 3
          |            |            |
          +------------+------------+
                       |
             Selected Network Mode
                       |
          +------------+------------+
          |            |            |
         LAN        Tailscale     Internet
          |            |            |
          +------------+------------+
                       |
                 PRODUCTION PC
                       |
                   OBS Studio
                 SRT Listeners
                       |
              Video Production
                       |
               Recording / Output


             SRT CAMERA SYSTEM
                       |
              Node.js Backend
                       |
             OBS WebSocket API
                       |
                SQLite Database
                       |
              React Dashboard
```

## 3.3 Division of responsibility

SRT Camera System manages:

- Camera registration.
- Camera credentials.
- Event configuration.
- Network selection.
- SRT connection generation.
- OBS source configuration.
- Monitoring.
- Diagnostics.

OBS Studio manages:

- Video reception and decoding.
- Video composition.
- Scene switching.
- Recording.
- Final broadcast output.

SRT Camera System must not implement its own video decoding or encoding pipeline.

---

# 4. Network Architecture

This is a core part of the revised specification.

The application must support three network modes from its initial release.

## 4.1 Network Mode 1 — Local LAN

This mode is designed for situations where the production PC and camera laptops are connected to the same local network.

Example:

```text
Production PC: 192.168.50.10

Camera 1:      192.168.50.21
Camera 2:      192.168.50.22
Camera 3:      192.168.50.23
```

The camera laptops connect directly to the production PC using its local IP address.

Example SRT destination:

```text
srt://192.168.50.10:9001
```

Requirements:

- Detect available network interfaces.
- Detect the production PC's local IPv4 addresses.
- Allow the operator to select the camera-network interface.
- Generate connection addresses using the selected interface.
- Check UDP port availability.
- Provide firewall instructions.
- Detect common local-network connectivity problems.
- Warn about wireless client isolation.
- Allow operation without internet access.

Recommended physical arrangement:

- Production PC connected through Ethernet.
- Camera laptops connected through 5 GHz Wi-Fi.
- Dedicated production SSID where possible.
- Client isolation disabled.
- Stable production PC IP address or DHCP reservation.

LAN mode must work independently of Tailscale.

## 4.2 Network Mode 2 — Tailscale

<badge color="success">Required in Version 1.0</badge>

Tailscale support must be implemented as a first-class networking feature.

The purpose is to allow camera laptops and the production PC to communicate securely even when they are connected to different physical networks.

For example:

- Production PC is connected to the school's network.
- Camera laptop is connected to another venue's Wi-Fi.
- Both devices are signed into the same Tailscale network.
- The camera laptop sends an SRT stream to the production PC using its Tailscale address.

The physical networks do not need to be the same LAN.

### 4.2.1 Required setup

Tailscale must be installed separately on:

1. Production PC.
2. Camera laptop 1.
3. Camera laptop 2.
4. Camera laptop 3.
5. Any additional camera laptop.

All devices must be authorised members of the appropriate Tailscale network (tailnet).

The tailnet must permit camera devices to reach the production PC on the configured SRT UDP ports.

### 4.2.2 Tailscale address detection

The application must attempt to detect the production PC's Tailscale address.

For example:

```text
Production PC Tailscale IP:
100.x.x.x
```

The application should support:

- Automatic Tailscale installation detection.
- Detection of the Tailscale service state.
- Detection of the production PC's Tailscale IPv4 address.
- Display of its Tailscale IPv6 address when available.
- Display of the device hostname.
- Optional MagicDNS hostname configuration.
- Manual entry if automatic detection fails.

The application must not assume Tailscale is installed or running.

If Tailscale is unavailable, the dashboard should explain the problem and provide setup instructions.

### 4.2.3 Connection generation

When Tailscale mode is selected, the application must generate SRT connection details using the production PC's Tailscale address.

Example:

```text
srt://100.x.x.x:9001
```

The camera laptop will use OBS Studio in SRT caller mode.

The production PC will use OBS Studio in SRT listener mode.

### 4.2.4 Tailscale networking requirements

The application must account for:

- Tailnet membership.
- Device authorisation.
- Tailscale service availability.
- Tailscale IP changes.
- MagicDNS availability.
- Tailnet ACL or grants restrictions.
- Host firewall rules.
- UDP port accessibility.
- Direct versus relayed connectivity.

Tailscale can establish direct device-to-device connections when network conditions permit. If direct connectivity is unavailable, it may use DERP relays.

Relayed connectivity can increase latency and limit available throughput.

The application must not promise that every Tailscale connection will be direct or capable of carrying any arbitrary number of high-bitrate camera feeds.

### 4.2.5 Tailscale connectivity diagnostics

The dashboard should provide a Tailscale diagnostics section displaying:

| Diagnostic | Information |
|---|---|
| Tailscale installed | Yes / No |
| Tailscale running | Yes / No |
| Production PC Tailscale IP | Detected address |
| Device hostname | Detected hostname |
| Tailnet connectivity | Available / Unavailable |
| SRT UDP port | Available / Blocked / Unknown |
| Connectivity type | Direct / Relayed / Unknown, when reliably detectable |
| Camera reachability | Available / Unavailable / Not tested |

The application should use supported local Tailscale status information rather than inventing connection metrics.

If direct versus relayed path information cannot be retrieved reliably, display `Unknown`.

### 4.2.6 Security

Tailscale provides a private encrypted network layer.

SRT encryption must still be enabled independently.

The system must not treat Tailscale membership as a replacement for SRT passphrases.

The OBS WebSocket interface must remain private and must not be exposed to camera laptops unnecessarily.

The Tailscale integration must not require the application to possess a tailnet administrator API key.

The initial integration should use local device status information and operator-managed Tailscale installation and configuration.

### 4.2.7 Remote dashboard access

The operator should be able to access the private dashboard through Tailscale when permitted by the tailnet configuration.

For example:

```text
http://production-pc:3000
```

or:

```text
http://100.x.x.x:3000
```

The dashboard must still require its normal authentication.

The application must not expose OBS WebSocket directly to the tailnet or public internet.

## 4.3 Network Mode 3 — Public Internet

<badge color="success">Required in Version 1.0</badge>

This mode allows camera laptops to send SRT streams to the production PC using a publicly reachable address.

Example:

```text
Camera laptop
      |
      | Internet
      |
Public IP / Hostname
      |
Router UDP forwarding
      |
Production PC
      |
OBS SRT listener
```

### 4.3.1 Requirements

The production PC must be reachable through:

- A public IPv4 address.
- A public IPv6 address, where supported and correctly configured.
- A public DNS hostname pointing to a reachable address.

The operator must configure the router and firewall appropriately.

### 4.3.2 UDP port forwarding

SRT uses UDP.

The application must clearly explain that TCP forwarding alone is insufficient.

Example configuration:

```text
External UDP 9001
        |
        v
Production PC UDP 9001

External UDP 9002
        |
        v
Production PC UDP 9002

External UDP 9003
        |
        v
Production PC UDP 9003
```

The dashboard should generate instructions based on the actual event port allocation.

### 4.3.3 Public address configuration

The application should support:

- Manual public IP entry.
- Manual hostname entry.
- Optional external public-IP detection.
- Optional dynamic DNS hostname.
- Address validation.
- Configurable port forwarding instructions.

The application must not assume that the detected public address is reachable from the internet.

### 4.3.4 CGNAT and blocked inbound connections

The application must explain that standard inbound port forwarding may not work when:

- The ISP uses CGNAT.
- The router does not have a publicly reachable address.
- The ISP blocks inbound UDP.
- The network administrator blocks incoming traffic.

If inbound connectivity cannot be established, the dashboard should identify the limitation where possible and recommend an alternative such as Tailscale or a future VPS-based SRT relay.

A custom relay is not required in Version 1.0.

### 4.3.5 Public internet security

Requirements:

- Unique strong SRT passphrase per camera.
- SRT encryption enabled.
- UDP forwarding restricted to required ports.
- Host firewall configuration.
- No public OBS WebSocket exposure.
- No unauthenticated dashboard exposure.
- Clear warnings about public UDP listeners.
- No secret values in logs.
- Optional source-IP restrictions when practical.

### 4.3.6 Public connectivity testing

A local UDP port check cannot prove that an internet connection can reach the production PC.

The application must distinguish:

- Local port availability.
- Local firewall configuration.
- Public address configuration.
- Externally verified reachability.
- Actual SRT connection status.

The application must not report an internet-facing port as publicly reachable merely because it is locally available.

---

# 5. Network Mode Management Interface

The dashboard must contain a dedicated Network Management section.

## 5.1 Available modes

The operator should be able to select:

- Local Network (LAN).
- Tailscale.
- Public Internet.
- Custom.

## 5.2 Mode selection

The selected mode should be associated with an event.

The operator must be able to change the mode before or during an event, subject to the consequences of reconfiguring active connections.

Changing the mode must not:

- Delete physical camera records.
- Change permanent camera IDs.
- Automatically rotate camera credentials.
- Destroy historical event data.

Only connection parameters should change.

## 5.3 Per-camera overrides

An event should support a default network mode.

Individual cameras may optionally use a different destination configuration if required.

For example:

```text
Event: Football

Default network mode: Tailscale

CAM-0001: Tailscale
CAM-0002: Tailscale
CAM-0003: Custom
```

The application must validate each camera's connection configuration separately.

## 5.4 Network configuration fields

Each network configuration should support:

- Network mode.
- Destination hostname or IP.
- SRT port.
- SRT latency.
- Address family where applicable.
- Connection status.
- Last successful connection.
- Diagnostic information.

Camera credentials remain associated with the physical camera.

---

# 6. Authentication and Security

## 6.1 Dashboard authentication

The private dashboard must be protected by a master passphrase stored in `.env`.

Example:

```env
NODE_ENV=production

HOST=127.0.0.1
PORT=3000

DATABASE_PATH=./data/srt-camera-system.db

DASHBOARD_PASSPHRASE=replace-with-strong-passphrase
SESSION_SECRET=replace-with-long-random-secret

OBS_HOST=127.0.0.1
OBS_PORT=4455
OBS_PASSWORD=your-obs-websocket-password

CREDENTIAL_ENCRYPTION_KEY=your-protected-encryption-key
```

Requirements:

- Dedicated login page.
- Master passphrase authentication.
- Passphrase visibility toggle.
- Secure session management.
- Logout.
- Session expiration.
- Login rate limiting.
- HTTP-only cookies.
- Secure cookie configuration when using HTTPS.
- CSRF protection.
- Authenticated Socket.IO connections.
- Protection against brute-force attempts.

The master passphrase must never be sent to frontend JavaScript or stored in SQLite.

The session secret must be different from the dashboard passphrase.

## 6.2 Camera credentials

Every registered physical camera receives a unique SRT passphrase.

Requirements:

- Cryptographically secure generation.
- Unique credentials per camera.
- Persistent credentials between events.
- Encrypted storage in SQLite.
- Authorised reveal functionality.
- Explicit rotation.
- Revocation.
- Secret redaction in logs and diagnostics.

Camera usernames are application-level identifiers.

They are not native SRT username/password authentication.

SRT encryption protects the stream but does not independently prove that a particular physical camera is the registered device.

## 6.3 OBS configuration security

OBS may persist source URLs containing SRT passphrases.

The system must therefore protect:

- OBS configuration directories.
- Application database.
- Backups.
- Environment files.
- Diagnostic exports.

Credential encryption in the application database alone does not protect copies of secrets stored in OBS configuration.

---

# 7. Dashboard Modules

## 7.1 Overview

The dashboard should display:

- Backend status.
- Database status.
- OBS connection status.
- Selected network mode.
- Network interface.
- Tailscale status when relevant.
- Current event.
- Assigned cameras.
- Connected feeds.
- Disconnected feeds.
- Application version.

Quick actions:

- Create event.
- Start event.
- Stop event.
- Manage cameras.
- Connect to OBS.
- Open network diagnostics.

## 7.2 Camera Management

Each physical camera must have:

| Field | Description |
|---|---|
| Camera ID | Permanent unique identifier |
| Camera name | Human-readable name |
| Username | Unique application username |
| Description | Optional description |
| Status | Enabled / Disabled |
| Default resolution | Preferred resolution |
| Default FPS | Preferred frame rate |
| Default bitrate | Preferred bitrate |
| Created date | Registration timestamp |
| Last used | Most recent event assignment |

Example:

```text
CAM-0001

Name: Main Football Camera
Username: football_cam_01
Status: Enabled

Default resolution: 1280x720
Default FPS: 60
Default bitrate: 4000 Kbps
```

Operations:

- Register.
- Edit.
- Delete.
- Enable or disable.
- View details.
- Reveal credentials.
- Copy connection details.
- Rotate credentials.
- Revoke credentials.
- View connection history.
- Assign to events.

Camera identities must persist between events.

## 7.3 Event Management

Built-in profiles:

| Profile | Default camera slots |
|---|---:|
| Football | 3 |
| Cricket | 3 |
| Volleyball | 2 |
| Basketball | 2 |
| Athletics | 2 |

Custom profiles must support any number of camera slots.

Custom events may include:

- School concerts.
- Graduation ceremonies.
- Award ceremonies.
- Interviews.
- Other sports.
- Custom productions.

Profile configuration:

- Profile name.
- Description.
- Camera slots.
- Camera roles.
- Default assignments.
- SRT ports.
- Resolution.
- FPS.
- Bitrate.
- OBS source names.
- OBS scene configuration.

Profiles are templates, not active events.

### Event lifecycle

```text
DRAFT
  |
READY
  |
ACTIVE
  |
STOPPED
  |
ARCHIVED
```

Each event must retain a snapshot of its configuration.

Changing a profile later must not silently change previously created events.

Each event must store its selected network mode and relevant connection configuration.

## 7.4 SRT Connection Management

The SRT manager must:

- Allocate ports.
- Avoid duplicate allocations.
- Detect local port conflicts.
- Track active allocations.
- Release temporary allocations safely.
- Generate SRT connection URLs.
- Generate manual OBS sender instructions.
- Configure OBS listener sources.
- Validate connection parameters.
- Support configurable latency.
- Support encryption.
- Support reconnection.

Example port allocation:

| Camera | Port |
|---|---:|
| CAM-0001 | 9001 |
| CAM-0002 | 9002 |
| CAM-0003 | 9003 |

The application must use the actual selected network destination when generating connection details.

### Example connection details

```text
Camera: CAM-0001
Network: Tailscale

Destination: 100.x.x.x
Port: 9001

Protocol: SRT
Mode: Caller
Encryption: Enabled
```

The actual URL must only be revealed to an authenticated operator upon request.

SRT URL parameters must be validated against the actual OBS/FFmpeg build being supported.

The system must not assume that every OBS version accepts exactly the same URL syntax.

## 7.5 OBS Integration

OBS WebSocket v5 is required.

Functions:

- Connect.
- Disconnect.
- Check status.
- Read scenes.
- Read sources.
- Create Media Sources.
- Configure SRT listener URLs.
- Update camera sources.
- Enable and disable sources.
- Create event-specific scenes where configured.
- Remove application-managed temporary sources.
- Detect OBS disconnections.

Source naming convention:

```text
CAM_01_MAIN
CAM_02_SIDE
CAM_03_GOAL
CAM_04_WIDE
```

The application must track which OBS resources it manages.

It must never blindly overwrite or delete unrelated OBS sources or scenes.

OBS must remain usable even when SRT Camera System is unavailable.

## 7.6 Live Monitoring

Statuses:

| Status | Meaning |
|---|---|
| Connected | Feed is available |
| Connecting | Connection is being established |
| Disconnected | Expected feed is unavailable |
| Inactive | Not assigned to active event |
| Error | Configuration or system failure |

Monitoring should include:

- OBS connection status.
- Source configuration status.
- Feed availability.
- Connection errors.
- Reconnection attempts.
- Port conflicts.
- Event state.
- Application health.
- Selected network mode.
- Relevant Tailscale diagnostics.

Transport statistics such as bitrate, packet loss and latency must only be displayed when a tested integration can provide reliable values.

## 7.7 Network Management

This module is responsible for all three connection modes.

It must include:

### General

- Network interface discovery.
- Local IP detection.
- Interface selection.
- Port range management.
- UDP port availability.
- Firewall guidance.
- Network diagnostics.

### LAN

- Local interface detection.
- Production PC local IP.
- Local connection address generation.
- Local network instructions.

### Tailscale

- Installation detection.
- Service status.
- Tailscale IP detection.
- MagicDNS configuration.
- Connectivity diagnostics.
- Tailnet access instructions.
- Direct/relayed status when reliably available.

### Public Internet

- Public hostname configuration.
- Public IP configuration.
- Optional external IP discovery.
- UDP forwarding instructions.
- Firewall instructions.
- CGNAT warnings.
- Public connectivity testing where an external verification method is available.

### Custom

- Manual destination hostname or IP.
- Manual port.
- Configurable connection settings.

## 7.8 System Settings

Include:

- Application configuration.
- Authentication settings.
- OBS connection settings.
- Network configuration.
- Port range configuration.
- Database information.
- Backup and restoration.
- Application version.
- Diagnostic exports.
- Log management.

Sensitive values must remain masked unless explicitly revealed.

---

# 8. Public Documentation Website

The documentation website must be accessible without dashboard authentication.

It should explain the actual implemented system.

Required sections:

```text
/docs

├── introduction
│   ├── overview
│   ├── features
│   └── architecture
│
├── getting-started
│   ├── requirements
│   ├── installation
│   ├── configuration
│   └── first-launch
│
├── dashboard
│   ├── authentication
│   ├── overview
│   ├── cameras
│   ├── events
│   └── settings
│
├── cameras
│   ├── registration
│   ├── identities
│   ├── credentials
│   └── connection-setup
│
├── events
│   ├── built-in-profiles
│   ├── custom-profiles
│   ├── assignments
│   └── lifecycle
│
├── streaming
│   ├── srt-overview
│   ├── encryption
│   ├── connection-urls
│   ├── ports
│   └── obs-configuration
│
├── networking
│   ├── overview
│   ├── local-lan
│   ├── tailscale
│   ├── public-internet
│   ├── router-setup
│   ├── firewall
│   └── troubleshooting
│
├── security
│   ├── dashboard-security
│   ├── credential-storage
│   ├── tailscale-security
│   └── backups
│
├── troubleshooting
│   ├── camera-disconnected
│   ├── obs-connection
│   ├── srt-errors
│   ├── lan-errors
│   ├── tailscale-errors
│   └── public-network-errors
│
└── developer
    ├── architecture
    ├── project-structure
    ├── api-reference
    ├── database
    └── development
```

Documentation functionality:

- Homepage.
- Sidebar navigation.
- Search.
- Responsive layout.
- Breadcrumbs.
- Previous and next page navigation.
- Code blocks.
- Copy controls.
- Diagrams.
- Screenshots.
- Version information.

Never publish real camera credentials, dashboard passphrases, OBS passwords, private addresses or actual event connection URLs.

---

# 9. Backend Services

The backend should use separate modules.

| Service | Responsibility |
|---|---|
| AuthService | Authentication and sessions |
| CameraService | Camera registration |
| CredentialService | Credential generation and encryption |
| EventService | Event lifecycle |
| ProfileService | Event profiles |
| SRTService | SRT URLs and port allocation |
| OBSService | OBS WebSocket integration |
| NetworkService | Interfaces and connectivity |
| TailscaleService | Tailscale detection and diagnostics |
| MonitoringService | Health and feed monitoring |
| BackupService | Backup and restoration |
| LogService | Diagnostic logging and redaction |

The Tailscale service must be isolated from the core SRT service.

SRT connection generation should accept a validated destination address from the network configuration rather than assuming that every camera uses a local IP address.

The application must continue to work in LAN mode if Tailscale is not installed.

---

# 10. API Structure

Proposed endpoints:

```text
/api/auth
    POST   /login
    POST   /logout
    GET    /session

/api/cameras
    GET    /
    POST   /
    GET    /:id
    PATCH  /:id
    DELETE /:id
    POST   /:id/rotate-credentials
    POST   /:id/revoke-credentials
    GET    /:id/connection-details

/api/events
    GET    /
    POST   /
    GET    /:id
    PATCH  /:id
    DELETE /:id
    POST   /:id/start
    POST   /:id/stop
    POST   /:id/archive

/api/profiles
    GET    /
    POST   /
    PATCH  /:id
    DELETE /:id
    POST   /:id/duplicate

/api/obs
    GET    /status
    POST   /connect
    POST   /disconnect
    GET    /scenes
    GET    /sources

/api/network
    GET    /interfaces
    GET    /status
    GET    /modes
    GET    /ports
    POST   /test
    POST   /configuration

/api/network/tailscale
    GET    /status
    GET    /address
    POST   /diagnostics

/api/network/public
    GET    /address
    POST   /test

/api/monitoring
    GET    /status
    GET    /cameras
    GET    /logs

/api/system
    GET    /health
    GET    /version
    POST   /backup
    POST   /restore
```

All endpoints except explicitly public routes require authentication.

The API must implement:

- Request validation.
- Consistent response formats.
- Correct HTTP status codes.
- Error handling.
- Rate limiting.
- Secret redaction.
- Permission checks.
- No-cache headers on connection-detail endpoints.

Socket.IO connections must also require authentication.

---

# 11. SQLite Database Design

SQLite remains the only database.

Required tables:

| Table | Purpose |
|---|---|
| cameras | Permanent camera records |
| camera_credentials | Encrypted camera credentials |
| event_profiles | Reusable templates |
| profile_cameras | Profile camera slots |
| events | Event records |
| event_cameras | Event assignments |
| srt_ports | Port allocations |
| obs_sources | Managed OBS references |
| network_profiles | Saved network configurations |
| event_network_configs | Event network selections |
| camera_network_overrides | Optional per-camera network overrides |
| settings | Application settings |
| connection_history | Connection history |
| system_logs | Diagnostics |

Requirements:

- Foreign keys enabled.
- SQLite WAL mode.
- Database migrations.
- Transactions for multi-step operations.
- Appropriate indexes.
- Consistent timestamps.
- Persistent camera identities.
- Encrypted credentials.
- Event configuration snapshots.
- Safe backups.
- Restoration validation.

Temporary network state must not be confused with permanent configuration.

The application must reconcile saved state with actual OBS and network state on startup.

---

# 12. Normal Operating Workflow

## 12.1 Event preparation

1. Launch SRT Camera System.
2. Open the dashboard.
3. Authenticate.
4. Select an event profile.
5. Create the event.
6. Assign registered physical cameras.
7. Select the network mode.
8. Verify network configuration.
9. Allocate SRT ports.
10. Configure OBS listener sources.
11. Generate connection details.
12. Configure camera laptops manually.
13. Verify incoming feeds.
14. Begin production through OBS.

## 12.2 Example: Local football event

```text
Event: Football
Cameras: 3
Network: LAN

Production PC: 192.168.50.10

CAM-0001 -> UDP 9001
CAM-0002 -> UDP 9002
CAM-0003 -> UDP 9003
```

All cameras send to the production PC's local address.

## 12.3 Example: Tailscale football event

```text
Event: Football
Cameras: 3
Network: Tailscale

Production PC:
100.x.x.x

CAM-0001 -> UDP 9001
CAM-0002 -> UDP 9002
CAM-0003 -> UDP 9003
```

Camera laptops use the production PC's Tailscale IP or configured MagicDNS hostname.

They do not need to be connected to the same physical Wi-Fi network.

## 12.4 Example: Public internet football event

```text
Event: Football
Cameras: 3
Network: Public Internet

Production hostname:
stream.example.com

CAM-0001 -> UDP 9001
CAM-0002 -> UDP 9002
CAM-0003 -> UDP 9003
```

The production router must forward the relevant UDP ports to the production PC.

## 12.5 Switching network modes

If the operator changes from LAN to Tailscale:

1. Verify Tailscale availability.
2. Retrieve the production PC's Tailscale address.
3. Update the event network configuration.
4. Reconfigure the relevant OBS listener sources if necessary.
5. Generate updated sender instructions.
6. Reconnect camera laptops.
7. Verify all incoming feeds.

The camera registry and permanent camera credentials must remain unchanged.

---

# 13. Project Structure

```text
srt-camera-system/
│
├── apps/
│   ├── server/
│   │   └── src/
│   │       ├── routes/
│   │       ├── services/
│   │       ├── repositories/
│   │       ├── middleware/
│   │       ├── plugins/
│   │       ├── websocket/
│   │       └── utils/
│   │
│   ├── dashboard/
│   │   └── src/
│   │       ├── pages/
│   │       ├── components/
│   │       ├── layouts/
│   │       ├── hooks/
│   │       ├── services/
│   │       ├── context/
│   │       └── styles/
│   │
│   └── docs/
│       ├── content/
│       ├── components/
│       └── layouts/
│
├── packages/
│   ├── database/
│   │   ├── schema/
│   │   └── migrations/
│   ├── shared/
│   ├── validation/
│   └── config/
│
├── data/
├── backups/
├── scripts/
├── tests/
│
├── .env.example
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.json
├── README.md
└── LICENSE
```

---

# 14. Development Phases

## Phase 1 — Foundation

- Set up monorepo.
- Configure Node.js and TypeScript.
- Set up Fastify.
- Set up React and Vite.
- Configure Tailwind and shadcn/ui.
- Set up SQLite and Drizzle.
- Configure environment validation.
- Implement authentication.
- Build dashboard layout.
- Build documentation shell.

**Milestone:** Application launches and authentication works.

## Phase 2 — Camera Management

- Camera registration.
- Permanent IDs.
- Unique usernames.
- SRT credential generation.
- Credential encryption.
- Reveal, copy, rotation and revocation.
- Camera management interface.

**Milestone:** Complete camera registry.

## Phase 3 — Network Architecture

- Local interface discovery.
- LAN address selection.
- Tailscale detection.
- Tailscale IP retrieval.
- Tailscale diagnostics.
- Public address configuration.
- Custom destination configuration.
- UDP port management.
- Network mode selection.
- Per-camera network overrides.
- Network configuration persistence.

**Milestone:** All three network modes can be configured and validated.

## Phase 4 — OBS and SRT Integration

- OBS WebSocket connection.
- Scene and source discovery.
- Port allocation.
- SRT URL generation.
- OBS listener source creation.
- Encryption configuration.
- Camera sender instructions.
- OBS failure detection.
- Multiple simultaneous feed testing.

**Milestone:** Real multi-camera streaming works over LAN and Tailscale.

## Phase 5 — Event Management

- Built-in profiles.
- Custom profiles.
- Camera assignments.
- Event lifecycle.
- Network mode selection per event.
- Event configuration snapshots.
- Automated OBS source configuration.
- Event archiving.

**Milestone:** Complete event management.

## Phase 6 — Monitoring and Diagnostics

- Live camera status.
- OBS health monitoring.
- Feed availability.
- Connection history.
- Reconnection handling.
- Port conflict reporting.
- Tailscale diagnostics.
- Public connectivity diagnostics.
- Live dashboard updates.

**Milestone:** Operational monitoring.

## Phase 7 — Documentation

- Public landing page.
- MDX documentation.
- Installation instructions.
- Camera setup.
- OBS and SRT guides.
- LAN guide.
- Tailscale guide.
- Public internet guide.
- Troubleshooting.
- Developer documentation.

**Milestone:** Complete documentation portal.

## Phase 8 — Security, Testing and Release

- Authentication tests.
- API authorisation tests.
- WebSocket security tests.
- Credential encryption tests.
- Secret redaction.
- Backup and restore.
- OBS reconnection tests.
- Multi-camera stress tests.
- LAN testing.
- Tailscale testing.
- Public internet testing.
- Windows and macOS deployment testing.

**Milestone:** SRT Camera System v1.0.

---

# 15. Error Handling and Recovery

The application must handle:

| Problem | Expected behaviour |
|---|---|
| OBS closed | Report OBS unavailable |
| OBS WebSocket disconnected | Retry and notify |
| Camera disconnects | Mark feed disconnected |
| SRT port occupied | Report conflict |
| Credentials unavailable | Prevent source provisioning |
| Database unavailable | Prevent unsafe writes |
| Local interface changes | Re-evaluate destination |
| Tailscale not installed | Display installation instructions |
| Tailscale stopped | Report unavailable |
| Tailscale IP changes | Refresh destination configuration |
| Tailnet access blocked | Report connectivity failure |
| Tailscale relay used | Report when reliably detectable |
| Public port forwarding missing | Report that external reachability is unverified or failed |
| CGNAT detected or suspected | Explain why inbound forwarding may not work |
| Event startup fails | Roll back managed changes where possible |
| Application restarts | Reconcile saved state with OBS |
| Invalid SRT configuration | Report exact issue without revealing secrets |

The application must distinguish between:

- Camera not yet connected.
- Previously connected camera that disconnected.
- Configured OBS source without a feed.
- Camera not assigned to the event.
- Network destination unavailable.
- Network mode unavailable.
- SRT configuration error.

---

# 16. Backup and Data Management

Support:

- Manual backup.
- Scheduled local backups.
- Restore.
- Backup validation.
- Backup timestamps.
- Retention settings.

Backups must include the database and required recovery configuration.

The credential encryption key must be backed up separately and securely.

The application must never put unencrypted secrets into diagnostic archives.

OBS configuration files may also contain SRT credentials and should be included in the security and recovery documentation.

---

# 17. Deployment Requirements

## 17.1 Production PC

Supported initial platforms:

- Windows.
- macOS.

Required software:

- Supported Node.js LTS.
- OBS Studio with OBS WebSocket v5.
- OBS/FFmpeg build with SRT support.
- SRT Camera System.

## 17.2 Server binding

Default:

```env
HOST=127.0.0.1
PORT=3000
```

This makes the dashboard available only on the production PC.

For LAN or Tailscale dashboard access, the operator may enable an appropriate network bind, for example:

```env
HOST=0.0.0.0
PORT=3000
```

This must be accompanied by appropriate authentication, firewall restrictions and HTTPS considerations.

The application must never expose OBS WebSocket publicly.

## 17.3 Offline operation

The following must work without internet:

- Dashboard.
- Camera registration.
- Event creation.
- Profile management.
- LAN streaming.
- OBS integration.
- Local monitoring.
- Database storage.

Tailscale mode requires a functioning Tailscale network connection.

Public internet mode requires public network reachability.

Internet access may also be required for external broadcasting or updates.

---

# 18. Version 1.0 Acceptance Criteria

The application is not complete merely because the dashboard looks finished.

| Area | Acceptance requirement |
|---|---|
| Application | Starts on Windows and macOS |
| Authentication | Dashboard protected |
| Documentation | Public documentation works |
| Camera registry | Permanent identities persist |
| Credentials | Unique persistent credentials |
| Encryption | Secrets encrypted at rest |
| OBS | Sources can be managed |
| SRT | Multiple feeds can connect simultaneously |
| LAN | Local streaming works without internet |
| Tailscale | Camera laptops can stream through Tailscale from different physical networks |
| Tailscale diagnostics | Service state and address detection work |
| Public Internet | Direct SRT works when public networking is correctly configured |
| Network switching | Connection mode can be changed without recreating cameras |
| Event profiles | Built-in profiles available |
| Custom profiles | Operators can create profiles |
| Monitoring | Actual connection state displayed |
| Recovery | Common failures handled |
| Database | Data persists after restart |
| Backup | Database can be restored |
| Security | Credentials and secrets protected |
| Documentation | All three networking modes documented |

## 18.1 Required networking acceptance tests

### Test A — LAN

- Production PC and camera laptops connected to the same LAN.
- Three simultaneous camera feeds.
- No internet connection required.
- OBS receives all three feeds.

### Test B — Tailscale

- Production PC connected to Tailscale.
- Camera laptops connected to the same tailnet.
- At least one camera laptop connected through a different physical network.
- Production PC Tailscale address detected or manually configured.
- Required UDP traffic permitted.
- Three simultaneous SRT feeds tested.
- OBS receives the feeds.
- Camera reconnection tested.

This test must demonstrate actual SRT video transport over Tailscale, not merely successful Tailscale login or ping connectivity.

### Test C — Public Internet

- Production PC has a publicly reachable address.
- Required UDP ports forwarded correctly.
- Host firewall permits the traffic.
- Camera laptop connects from an external network.
- OBS receives the SRT stream.
- Connection loss and reconnection tested.

The public internet test must be performed from outside the production PC's local network.

---

# 19. Explicitly Excluded From Version 1.0

- Electron application.
- Python backend.
- PostgreSQL or MongoDB.
- Custom SRT relay.
- Custom video decoder or encoder.
- Replacement for OBS.
- Automatic camera laptop software installation.
- Automatic camera hardware control.
- Cloud database.
- Cloud video transport service.
- Tailnet administrator API integration.
- Complex multi-user roles.
- Built-in broadcast graphics.
- Scoreboard engine.

A VPS-based SRT relay may be considered later if public internet connectivity or CGNAT limitations require it.

---

# 20. Future Development

Potential Version 2 features:

- Multiple operator accounts.
- Role-based permissions.
- Camera preview thumbnails.
- Advanced SRT analytics.
- Automatic scene switching.
- OBS scene templates.
- Recording management.
- Event reports.
- Advanced network diagnostics.
- Optional VPS-based SRT relay.
- More streaming protocols.
- Camera-specific profiles.

These features must not be required for Version 1.0.

---

# 21. Final Specification Summary

**SRT Camera System** is a self-hosted multi-camera streaming management platform built with Node.js, TypeScript, React, Fastify, SQLite, Drizzle, Socket.IO and OBS WebSocket.

Its primary responsibility is to simplify the preparation and management of multiple OBS-based SRT camera feeds.

It supports three connection environments:

1. Local LAN.
2. Tailscale private network.
3. Public Internet.

The same physical camera identities and credentials persist across all three modes.

The application configures OBS listeners, generates sender instructions, manages event profiles and monitors incoming feeds.

OBS remains responsible for the actual video production.

## Definitive operating principle

**Register cameras once → Select an event → Select a network mode → Assign cameras → Generate SRT connections → Connect camera laptops → Produce through OBS.**

The network mode must not dictate how the camera registry works. It only determines how the camera laptops reach the production PC.

**Tailscale is a required Version 1.0 feature, not a future possibility.**