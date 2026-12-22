<div align="center">

# FocuswFrnds

### Study together in your own cinema hall.

A free, browser-based study room shaped like a 3D cinema: friends take seats, watch YouTube in sync on one big screen, run a shared Pomodoro timer, quiz themselves, chat and talk, with no download and no install.

![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Three.js](https://img.shields.io/badge/Three.js-0.188-000000?logo=threedotjs&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio&logoColor=white)
![WebRTC](https://img.shields.io/badge/WebRTC-voice-333333?logo=webrtc&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Auth-3FCF8E?logo=supabase&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss&logoColor=white)

<img src="docs/screenshots/hall-overview.png" alt="The 3D cinema hall from above: three friends in their seats, one of them talking, with the room panel on the right" width="900">

</div>

---

## Contents

- [Why FocuswFrnds](#why-focuswfrnds)
- [Features](#features)
- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [System architecture](#system-architecture)
- [How it works](#how-it-works)
  - [User journey](#user-journey)
  - [Signing in and joining a room](#signing-in-and-joining-a-room)
  - [Keeping the video in sync](#keeping-the-video-in-sync)
  - [Shared focus timer](#shared-focus-timer)
  - [Voice](#voice)
  - [The 3D hall](#the-3d-hall)
- [Data model](#data-model)
- [Real-time protocol](#real-time-protocol)
- [Roles and permissions](#roles-and-permissions)
- [Security](#security)
- [Performance](#performance)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Testing](#testing)
- [Deployment](#deployment)
- [Limitations and roadmap](#limitations-and-roadmap)
- [Credits](#credits)

---

## Why FocuswFrnds

Studying alone is hard to keep up; studying on a video call is distracting. FocuswFrnds sits between the two: a shared place with a shared rhythm, where everyone sees the same screen, follows the same timer, and can talk only when the room allows it.

The cinema is more than decoration. A seat gives each person a place in the room, the curtain opens when you sit down, the house lights dim when a film or a focus round starts, and the admin runs the room like a projectionist.

| Principle | What it means in practice |
|---|---|
| **Free to run** | Static website on Vercel, one small Node server on Render's free plan, Supabase's free tier for sign-in. Voice goes browser to browser, so it costs the server nothing. |
| **Nothing to install** | Everything runs in the browser, on desktop and phone. |
| **Smooth over showy** | 100 seats instead of 1,000, drawing only when something changes, and graphics that lower themselves on slow devices. |
| **The admin is in charge** | Who gets in, who may talk, chat or change the screen, and the lights are the admin's call, and the server enforces every one of them. |

---

## Features

**Rooms**
- Create a room in one click and share a 6-character code or an invite link. Codes skip look-alike characters (0/O, 1/I/L) so they can be read aloud.
- Optional approval: newcomers wait at the door until the admin accepts or declines them.
- Up to 20 people per room. A dropped connection keeps its seat for 30 seconds, so a reload is seamless.

**The big screen**
- **YouTube in sync.** Play, pause, seek and speed changes reach everyone, corrected for each computer's clock and network delay.
- **Pomodoro timer.** Presets of 25/5, 50/10 and 90/15, or your own plan of up to 8 rounds, with a chime at each phase change.
- **Quiz.** Timed practice questions, 20 seconds each, with faster answers scoring more.
- **Catch up.** Pause the video just for yourself, then rejoin the room with one click.

**The cinema**
- A 3D hall with 100 recliners in two tiers (Stalls and Circle) and eight sections, a velvet curtain that opens when you sit, and house lights that follow what's on screen.
- Choose a seat from the whole-hall view, from a section seen from the front, or from menus. Move with the arrow keys, and zoom from your seat.
- Friends appear as lettered markers above their seats, and **a gold ring glows around whoever is talking**.

**Talking and chat**
- **Voice** with a mic button or **push-to-talk (hold Space)**, peer to peer over WebRTC.
- Room chat with unread badges.
- The People list shows who is where, whose mic is on and who is talking, with "Sit near" to move next to a friend.

**Admin controls**
- Accept or decline people, remove people, mute (no chat, no voice), and hand over admin.
- Who can talk: everyone, only the admin, or nobody. Mics can close automatically during focus rounds, and one click turns every mic off.
- Who can control the screen, whether chat is open, and the hall lights (auto, on or off).
- End the room for everyone.

**Everywhere**
- Email sign-up with confirmation, password reset, and "check your email" screens with one-click inbox links.
- Light mode by default, dark mode one click away. The hall itself always stays dark: it's a cinema.
- A landing page with a rotating hologram of the hall that you can drag to turn.
- Responsive layout for desktop, tablet and phone, plus keyboard access and screen-reader labels.

---

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/landing-light.png" alt="Landing page in light mode with sign-in form and a rotating hologram of the hall"><br><sub><b>Landing page</b>: sign in beside a draggable hologram of the hall.</sub></td>
    <td width="50%"><img src="docs/screenshots/landing-dark.png" alt="Landing page in dark mode, cyan hologram"><br><sub><b>Dark mode</b>: one click, remembered per browser.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/seat-video.png" alt="View from a seat: a YouTube film plays on the big screen between red curtains"><br><sub><b>From your seat</b>: YouTube in sync for everyone, mic on.</sub></td>
    <td><img src="docs/screenshots/admin-timer.png" alt="A focus timer on the big screen with the admin panel open beside it"><br><sub><b>Focus round and admin panel</b>: voice, lights and permissions.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/choose-seat.png" alt="A section of red recliners seen from the front, one taken by a friend"><br><sub><b>Choosing a seat</b>: each section seen from the front.</sub></td>
    <td><img src="docs/screenshots/hall-overview.png" alt="The whole hall from above with friends' markers and a talking ring"><br><sub><b>Who's talking</b>: a gold ring in the hall and in the People list.</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/phone-hall.png" alt="The hall on a phone" width="260">
  &nbsp;&nbsp;
  <img src="docs/screenshots/phone-seat.png" alt="A focus timer seen from a seat on a phone, mics closed during focus" width="260">
  <br><sub><b>On a phone</b>: lighter graphics, the same room. Mics close during a focus round.</sub>
</p>

---

## Tech stack

| Layer | Technology | Why |
|---|---|---|
| UI | **React 19**, **TypeScript**, **Tailwind CSS 4** | Typed components, with design tokens for light and dark themes. |
| 3D | **Three.js** (WebGL), custom shaders | The hall, the seats, the curtain and the hologram, all drawn in the browser. |
| Big screen | DOM element placed over the canvas with a CSS `matrix3d` homography | A real YouTube iframe that looks painted onto the 3D screen and stays clickable. |
| Real time | **Socket.IO 4** | Rooms, chat, stage state and voice setup messages, with reconnection built in. |
| Voice | **WebRTC** (Opus audio, peer-to-peer mesh) | Free, private and low-latency. The server never carries audio. |
| Server | **Node.js 24** + **Express 5** | Runs TypeScript directly (Node's type stripping), so there is no build step on the server. |
| Auth | **Supabase Auth** + **jose** (JWT/JWKS) | Email accounts, with tokens verified on the server against Supabase's public keys. |
| Build | **Vite 8** (Rolldown) | Fast dev server, and a production build split into cacheable library files. |
| Tests | `node:test` | No extra test framework; real Socket.IO servers in tests. |
| Hosting | **Vercel** (website), **Render** (room server), **GitHub Actions** (CI) | Free tiers throughout. |

---

## System architecture

The website is a static bundle. All live state lives in one small room server. Sign-in belongs to Supabase, and voice flows directly between browsers.

```mermaid
flowchart LR
    subgraph Browser["Browser (each person)"]
        UI["React UI<br/>panels, chat, admin"]
        Hall["Three.js hall<br/>seats, curtain, lights"]
        Screen["Big screen<br/>YouTube iframe, timer, quiz"]
        Voice["Voice<br/>WebRTC + Web Audio"]
    end

    subgraph Vercel["Vercel (static)"]
        Site["index.html + JS/CSS bundles"]
    end

    subgraph Render["Render (Node.js)"]
        IO["Socket.IO gateway<br/>auth check, rate limits"]
        Rooms["Room engine<br/>members, door, stage, chat"]
    end

    Supabase[("Supabase Auth<br/>accounts, email, JWKS")]
    YouTube[("YouTube<br/>IFrame Player API")]
    STUN[("Public STUN servers")]
    Peers["Other people's browsers"]

    Site -- "page load" --> UI
    UI -- "sign up / sign in" --> Supabase
    UI <-- "WebSocket: rooms, chat, stage, voice setup" --> IO
    IO -- "verify token (JWKS)" --> Supabase
    IO --- Rooms
    Screen -- "video stream" --> YouTube
    Voice <-. "audio, peer to peer" .-> Peers
    Voice -. "find public address" .-> STUN
```

### Deployment

```mermaid
flowchart TB
    Dev["Developer"] -- "git push" --> GH["GitHub repository"]
    GH -- "Actions: typecheck, build, tests" --> CI{"CI passes?"}
    GH -- "auto-deploy" --> V["Vercel<br/>static website (dist/)"]
    GH -- "auto-deploy (render.yaml)" --> R["Render<br/>node server/index.ts --prod"]
    V -. "VITE_SERVER_URL" .-> R
    R -. "CLIENT_ORIGIN (CORS)" .-> V
    V & R -- "SUPABASE_URL + publishable key" --> S[("Supabase")]
```

On a single machine (development, or one Render service), the same Node server serves the website too, and no address settings are needed.

### Inside the browser

```mermaid
flowchart TB
    App["App.tsx<br/>layout, keyboard, seat logic"]
    App --> useAccount["useAccount<br/>Supabase session"]
    App --> useRoom["useRoom<br/>Socket.IO, clock offset"]
    App --> useVoice["useVoice<br/>mic, push-to-talk, rules"]
    App --> useTheme["useTheme<br/>light / dark"]
    App --> HallView["HallView<br/>camera, input, render loop"]
    HallView --> HallModel["HallModel<br/>geometry, materials, markers"]
    HallView --> Layout["layout.ts<br/>100 seats, codes, neighbours"]
    App --> BigScreen["BigScreen<br/>YouTube, timer, quiz"]
    App --> Panels["Entrance, Panel, RoomPanel,<br/>AdminPanel, Hologram"]
    useVoice --> VoiceLinks["VoiceLinks<br/>RTCPeerConnection per person"]
    useRoom -. "voice setup messages" .-> useVoice
    Shared["shared/<br/>protocol, stage rules, timer"] --- useRoom
    Shared --- Server["server/rooms.ts"]
```

The rules for the stage (what may be shown, how the timer advances, who may talk) live in `shared/` and run **identically on the server and in the browser**. The server decides, and the browser predicts without waiting.

---

## How it works

### User journey

```mermaid
flowchart LR
    A([Open the site]) --> B{Signed in?}
    B -- No --> C[Sign up or sign in] --> D[Confirm email] --> E
    B -- Yes --> E[Welcome]
    E --> F[Create a room]
    E --> G[Join by code or invite link]
    G --> H{Approval on?}
    H -- Yes --> I[Wait at the door] --> J{Admin decides}
    J -- Decline --> E
    J -- Accept --> K
    H -- No --> K[Enter the hall]
    F --> K
    K --> L[Choose a section, then a seat]
    L --> M[Curtain opens]
    M --> N[Watch, focus, quiz, chat, talk]
    N --> O([Leave, or the admin ends the room])
```

### Signing in and joining a room

Supabase issues a signed token. The room server checks it on every connection against Supabase's public keys, so no password or secret ever reaches the room server.

```mermaid
sequenceDiagram
    autonumber
    actor Ben
    participant B as Ben's browser
    participant SB as Supabase Auth
    participant S as Room server
    participant A as Admin's browser

    Ben->>B: Sign in (email + password)
    B->>SB: signInWithPassword
    SB-->>B: Access token (JWT)
    B->>S: Connect (auth: token)
    S->>SB: Fetch public keys (JWKS, cached)
    S->>S: Verify signature, issuer, audience, role
    B->>S: join("AW3Q8Q")
    alt Approval on and Ben not yet allowed
        S-->>B: waiting (admin's name)
        S->>A: door (Ben is waiting)
        A->>S: manage { admit Ben }
        S-->>B: admitted (room state)
    else Open room
        S-->>B: room state
    end
    S->>A: people (Ben joined)
```

### Keeping the video in sync

The server stores no playback timeline. It stores **one stamped fact**: "at server time `since`, the video was at second `at`, playing at `rate`". Every browser derives the current position from that.

```mermaid
sequenceDiagram
    autonumber
    participant H as Admin's browser
    participant S as Room server
    participant G as Guest's browser

    G->>S: time() ×5
    S-->>G: server clock
    Note over G: Keeps the fastest round trip:<br/>offset = server + trip/2 − local
    H->>S: act { play, at: 12.4 }
    S->>S: stage.video = { at: 12.4, since: now, playing, rate }
    S-->>H: stage
    S-->>G: stage
    Note over G: position = at + (localNow + offset − since) × rate
    loop every 400 ms
        G->>G: Compare the player with the expected position
        alt drift > 0.9 s
            G->>G: Seek. On slow networks, wait 3 s, then 6 s, up to 30 s between seeks
        end
    end
```

- Pausing just for yourself is allowed. The bar then offers **Catch up**, which jumps back to the room's position.
- Only people allowed to control the screen send `play`, `pause`, `seek` and `rate`. Everyone else's player follows.

### Shared focus timer

The timer stores **when the phase ends** (`endsAt`), not a ticking count, so it is exact on every device, survives sleeping tabs and needs no messages while running.

```mermaid
stateDiagram-v2
    [*] --> Ready: plan (focus, break, rounds)
    Ready --> Focus: start
    Focus --> FocusPaused: pause
    FocusPaused --> Focus: resume
    Focus --> Break: time up, or skip
    Break --> Focus: time up, or skip (next round)
    Break --> BreakPaused: pause
    BreakPaused --> Break: resume
    Focus --> Done: last round finished
    Done --> Ready: reset
    note right of Focus
        House lights go down.
        Mics close if the admin chose that.
    end note
```

### Voice

Each pair of people in a room gets a direct WebRTC audio link. The room server only passes the short setup messages between them.

```mermaid
sequenceDiagram
    autonumber
    participant A as Asha (smaller id, makes the offer)
    participant S as Room server (relay only)
    participant B as Ben

    Note over A,B: Both see each other in the people list
    B->>S: signal(Asha, hello)
    S->>A: signal(Ben, hello)
    A->>A: RTCPeerConnection + audio transceiver
    A->>S: signal(Ben, offer SDP)
    S->>B: signal(Asha, offer SDP)
    B->>S: signal(Asha, answer SDP)
    S->>A: signal(Ben, answer SDP)
    A-->>B: ICE candidates (via server)
    A->>B: Encrypted audio (DTLS-SRTP), peer to peer
    B->>A: Encrypted audio (DTLS-SRTP), peer to peer
    Note over A,B: Mic on or push-to-talk only enables the track.<br/>No renegotiation, so talking starts instantly.
```

- **One side always makes the offer** (the person with the smaller id), so the two never offer at once. A reloaded page sends `hello` to ask for a fresh offer.
- **Who is talking** is measured locally: a Web Audio `AnalyserNode` checks each incoming stream's loudness about 8 times a second. The result drives the ring in the hall and the People list, with no network traffic.
- **The rules hold even against a modified page.** The server refuses mic flags that break the rules, and every browser refuses to *play* audio from anyone the rules currently silence: muted people, "only the admin", "nobody", and focus rounds.
- The mic is released after 20 seconds unused, so the browser's recording indicator goes off.

### The 3D hall

- **Layout.** Two tiers (Stalls: 3 rows, Circle: 2 rows), four sections each, five seats per row in a section, 100 seats in all. Rows rise so that no head blocks the screen: an automated check measured at least 0.34 m of clearance from every seat.
- **Camera modes.** Whole hall (free orbit, 360°), section (seen from the front, or from behind for the view of the screen), and seat (first person, with zoom).
- **Big screen.** A real DOM element (YouTube iframe, timer, quiz) is projected onto the 3D screen every frame with a homography, so it stays sharp and interactive.
- **Atmosphere.** House lights, screen glow, stage spots and wall lamps follow what's showing. The admin can force the lights on or off.

---

## Data model

```mermaid
classDiagram
    class Room {
        code: 6 characters
        owner: account id
        members: Member by id
        allowed: accounts let in
        muted: accounts muted
        blocked: accounts blocked
        waiting: people at the door
        messages: last 100
        stage: Stage
    }
    class Member {
        id: uuid
        user: account id
        name: string
        seat: S-103-R2-N2 or none
        online: boolean
        mic: boolean
    }
    class Stage {
        show: idle, video or timer
        video: Video or none
        timer: Timer
        host: admin's member id
        open: others control the screen
        chat: boolean
        approval: boolean
        lights: auto, up or down
        voice: everyone, admin or off
        quietFocus: boolean
    }
    class Video {
        id: YouTube id
        playing: boolean
        at: seconds
        since: server time
        rate: 0.25 to 2
    }
    class Timer {
        plan: focus, rest, rounds
        phase: focus, break or done
        round: number
        endsAt: time or none
        left: milliseconds
    }
    class Message {
        id: number
        from: person or none
        text: up to 500 characters
        at: time
    }
    Room "1" *-- "1..20" Member
    Room "1" *-- "1" Stage
    Room "1" *-- "0..100" Message
    Stage "1" *-- "0..1" Video
    Stage "1" *-- "1" Timer
```

Rooms live **in memory** on purpose: they are live sessions, not documents. A room closes 10 minutes after the last person leaves, or when the server restarts.

---

## Real-time protocol

All messages are typed once in [`shared/protocol.ts`](shared/protocol.ts) and checked by TypeScript on both ends.

**Browser → server**

| Event | Payload | Who may send it |
|---|---|---|
| `create` | (none) | Anyone signed in |
| `join` | room code | Anyone not blocked from that room |
| `sit` | seat code | People in the room |
| `say` | text | People in the room, unless muted or chat is closed |
| `act` | stage action (video, play, pause, seek, rate, timer, plan, show) | The admin, or everyone if the screen is open |
| `manage` | admin action (admit, decline, mute, remove, admin, lights, voice, quietFocus, hush, chat, open, approval, end) | The admin only |
| `mic` | on / off | People in the room, within the voice rules |
| `signal` | person id + voice setup message | People in the room, only to others in the same room |
| `time` | (none) | Anyone: returns the server clock |
| `leave` | (none) | Anyone |

**Server → browser**

| Event | Meaning |
|---|---|
| `people` | Who is in the room, where they sit, online, muted, mic |
| `message` | A new chat message or room notice |
| `stage` | What the big screen shows, plus room settings |
| `door` | Who is waiting and who is blocked (admin only) |
| `admitted` | You were let in |
| `signal` | A voice setup message from someone |
| `hush` | The admin turned your mic off |
| `out` | You are back at the entrance, and why |

---

## Roles and permissions

| Action | Admin | Others (default) | Can the admin change it? |
|---|:---:|:---:|---|
| Accept or decline people at the door | ✅ | ❌ | Approval can be turned off |
| Put on a video, run the timer | ✅ | ❌ | "Control the screen" |
| Chat | ✅ | ✅ | "Chat" off, or mute a person |
| Talk | ✅ | ✅ | Everyone, only the admin, or nobody. Quiet focus rounds. Mute a person. |
| Turn every mic off | ✅ | ❌ | |
| Set the hall lights | ✅ | ❌ | |
| Remove someone, or let them back | ✅ | ❌ | |
| Hand over admin | ✅ | ❌ | The room's creator gets admin back on returning, unless they gave it away |
| End the room | ✅ | ❌ | |
| Practice quiz | ✅ | ✅ | Personal, never shared |

---

## Security

- **Authentication.** Every Socket.IO connection must carry a Supabase access token. The server verifies its signature against Supabase's JWKS (ES256, RS256 or EdDSA), and checks the issuer, audience and `authenticated` role. Anonymous sign-ins are refused. Older shared-secret projects are verified by asking Supabase directly.
- **No secrets in the client.** The browser only ever holds Supabase's *publishable* key, which is public by design. `.env` is git-ignored, and no secret or `service_role` key is used anywhere.
- **Server-side authority.** Every admin action, screen action, mic flag and chat message is checked on the server against the room's rules, whatever the page sends.
- **Input hygiene.** Every network value is type-checked and length-limited. Control characters are stripped, and voice setup messages are rebuilt from known fields only (SDP ≤ 12 kB).
- **Rate limits** per connection: joining, chatting, sitting, screen actions, admin actions, mic changes and voice setup each have their own budget. Socket messages are capped at 20 kB.
- **Privacy.** Audio goes browser to browser, encrypted (DTLS-SRTP), and never touches the server. Rooms and chat exist only in memory.
- **CORS.** When the website is hosted separately, only the origins listed in `CLIENT_ORIGIN` may connect.

---

## Performance

| Technique | Effect |
|---|---|
| **Render on demand** | The hall is drawn only when something moves or changes, and the slow idle drift at 30 fps. |
| **Paused behind the landing page** | No 3D work at all until you enter a room. |
| **Two quality levels** | *High*: bloom glow and gold reflections. *Low* (phones): plain materials, no post-processing. |
| **Self-adjusting** | If frames run slow, the hall first drops the glow, then draws fewer pixels. |
| **Shader warm-up** | `compileAsync` prepares every material in the background, then the hall fades in, with no freeze on first view. |
| **Instanced seats** | 100 chairs and their side tables are drawn in a handful of draw calls. |
| **Hologram only when visible** | Its own small WebGL context stops drawing when scrolled away, and holds still for reduced-motion users. |
| **Code splitting** | The app's own code is about 108 kB (37 kB gzip). Three.js, React, Supabase and Socket.IO are separate long-cached files that load in parallel. |
| **Voice costs the server nothing** | About 30 kbps of audio per speaker, sent peer to peer. Speaking detection runs locally. |

Production bundle (gzip): app 37 kB · three.js 155 kB · React 68 kB · Supabase 57 kB · Socket.IO 13 kB.

---

## Project structure

```text
FocuswFrnds/
├── server/                 Node.js room server (runs TypeScript directly)
│   ├── index.ts            HTTP + Socket.IO, /api/config, CORS, static files or Vite in dev
│   ├── rooms.ts            Room engine: members, door, stage, chat, voice relay, rate limits
│   ├── supabase.ts         Sign-in token verification (JWKS)
│   └── util.ts             Text cleaning, rate limiter
├── shared/                 Used by both server and browser
│   ├── protocol.ts         Every message and type on the wire
│   ├── stage.ts            Big-screen rules, voice rules
│   └── timer.ts            Pomodoro timer maths
├── src/                    The website (React + Three.js)
│   ├── App.tsx             Layout, seat logic, keyboard, push-to-talk
│   ├── account.ts          Supabase session hook
│   ├── room.ts             Socket.IO connection, clock offset, reconnection
│   ├── voice.ts            WebRTC voice links, mic, speaking detection
│   ├── theme.ts            Light and dark mode
│   ├── server.ts           Where the room server is (same site or VITE_SERVER_URL)
│   ├── hall/
│   │   ├── layout.ts       100-seat layout, seat codes, neighbours
│   │   ├── model.ts        Geometry, materials, curtain, lights, markers
│   │   └── HallView.ts     Camera, input, render loop, screen projection
│   ├── screen/             Big screen: BigScreen, YouTube sync, timer, quiz
│   └── ui/                 Landing, hologram, panels, admin panel, theme toggle
├── tests/                  node:test suites (rooms, stage rules, auth)
├── docs/screenshots/       Images used in this README
├── .github/workflows/      CI: typecheck, build, tests
├── vercel.json             Website hosting
└── render.yaml             Room server hosting
```

---

## Getting started

**Requirements:** Node.js 22.18 or newer (24 recommended, see `.node-version`) and a free [Supabase](https://supabase.com) project.

```bash
git clone https://github.com/<your-name>/focuswfrnds.git
cd focuswfrnds
npm install
cp .env.example .env        # then add your Supabase URL and publishable key
npm run dev                 # http://localhost:5173
```

In Supabase, go to **Authentication → URL Configuration** and add `http://localhost:5173/**` to the Redirect URLs, so confirmation and reset links come back to your machine.

> `npm run dev` runs one Node server that serves the website (with live reload) and the rooms. Changes under `src/` reload in the browser. **Changes under `server/` or `shared/` need a restart** of `npm run dev`.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Website and room server on port 5173, with live reload for the website |
| `npm run build` | Type-check, then build the website into `dist/` |
| `npm start` | Production server: the built website plus rooms (run `build` first) |
| `npm test` | All tests |
| `npm run typecheck` | TypeScript only |

---

## Configuration

| Variable | Where | Purpose |
|---|---|---|
| `SUPABASE_URL` | Server (`.env`, Render) | Your Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Server (`.env`, Render) | Supabase publishable key (public by design) |
| `CLIENT_ORIGIN` | Server (Render) | The website's address(es), comma-separated, when hosted separately |
| `PORT` | Server | Port to listen on (default 5173, and Render sets its own) |
| `HOST` | Server | Set to `0.0.0.0` to allow other devices on your network in development |
| `VITE_SERVER_URL` | Website build (Vercel) | The room server's address, when the website is hosted separately |
| `VITE_SUPABASE_URL` | Website build (Vercel) | Optional: lets sign-in work before the room server wakes up |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Website build (Vercel) | Optional, as above |

Never put a Supabase secret key (`sb_secret_…`) or the `service_role` key anywhere in this project.

---

## Testing

```bash
npm test
```

27 tests run against **real Socket.IO servers and clients** in memory. They cover:

- Joining by code, approval at the door, declines and blocks, rooms filling at 20 people
- Seats: two people can never hold one seat, and moving frees the old one
- Chat reaching only the room, with history kept for latecomers
- Reconnection grace, a second tab taking over, empty rooms closing
- Admin powers: mute, chat off, lights, remove, hand over, end, and the creator regaining admin
- Screen control: only permitted people can steer the video or timer
- Voice: setup messages reach only the intended person in the same room, malformed ones are dropped, and mic rules (mute, nobody, only admin, quiet focus, turn every mic off) are enforced
- Stage rules and the timer: video position over time, people with wrong clocks still agreeing, and rejection of nonsense input
- Token verification: valid tokens accepted; forged, expired, wrong project or audience, guest, unsigned and tampered tokens refused; Supabase being unreachable reported as an error, not a refusal

Every push and pull request runs the type check, the production build and the tests on GitHub Actions.

The UI was also checked end to end in a real browser: sign-up and email flows, two and three people in a room, seat choosing, video sync, panels on desktop and phone, and voice between two browsers using Chrome's fake microphone.

---

## Deployment

The website goes on **Vercel**. Live rooms need a server that holds connections open, which Vercel's serverless functions don't, so the **room server** goes on **Render**.

1. **GitHub.** Create an empty repository and push:
   ```bash
   git remote add origin https://github.com/<your-name>/focuswfrnds.git
   git push -u origin main
   ```
2. **Render (room server).** Choose New → Blueprint and pick the repository; it reads `render.yaml`. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Note the address, such as `https://focuswfrnds.onrender.com`.
3. **Vercel (website).** Choose Add New → Project and import the repository; it reads `vercel.json`. Add `VITE_SERVER_URL` (the Render address), plus `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Deploy.
4. **Connect them.**
   - In Render, set `CLIENT_ORIGIN` to the Vercel address (no trailing slash).
   - In Supabase → Authentication → URL Configuration, set the Site URL to the Vercel address and add `https://<your-site>.vercel.app/**` to the Redirect URLs.

After that, every push to `main` redeploys both.

> **Free plan note.** Render's free server sleeps after 15 minutes without traffic and takes about a minute to wake. The website wakes it as soon as someone opens the page, while they sign in.

**Email.** Supabase's built-in email only sends to your own team, about 2 emails an hour. For real users, add your own SMTP provider in Supabase → Authentication → Emails.

---

## Limitations and roadmap

**Known limitations**
- Rooms live in memory on a single server: a restart ends open rooms, and one instance serves everyone.
- Voice uses a mesh, which suits rooms of up to 20, but every speaker sends one stream per listener.
- About 10–20% of people on strict networks (some offices, colleges and mobile carriers) need a TURN relay for voice. Only STUN is set up today.
- The quiz uses built-in sample questions and is practised alone.

**Roadmap**
- [ ] TURN relay (Cloudflare or Metered free tier) for voice on strict networks
- [ ] Shared quizzes: questions written by the admin and played together, with a leaderboard
- [ ] Optional sound by distance, so people nearby sound louder
- [ ] Study statistics: focus minutes per person and per room
- [ ] Persistent rooms and schedules (Supabase database)
- [ ] An SFU (for example LiveKit) for larger rooms and video calls
- [ ] Scale out with a Socket.IO adapter (Redis) for many server instances

---

## Credits

- Film in the screenshots: *Big Buck Bunny*, © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
- Fonts: [Big Shoulders](https://fonts.google.com/specimen/Big+Shoulders) and [Instrument Sans](https://fonts.google.com/specimen/Instrument+Sans), via Fontsource (SIL Open Font License).
- Built with [Three.js](https://threejs.org), [React](https://react.dev), [Socket.IO](https://socket.io), [Supabase](https://supabase.com) and [Vite](https://vite.dev).
