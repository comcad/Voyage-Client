<div align="center">

<img src="https://github.com/user-attachments/assets/f3327f7f-5a19-403d-b881-d540287cdf14" width="120" height="120" alt="Voyage Client logo" />

# Voyage Client: Version 83 Web Client

**An open-source Version 83 web client that runs in your browser.**
Pure JavaScript · Part of Voyage-Server and Voyage-Editor (Compatible with cosmic)

<br />

![Status](https://img.shields.io/badge/status-alpha-yellow?style=for-the-badge)

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2018-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?style=flat-square&logo=docker&logoColor=white)
[![Voyage-Server](https://img.shields.io/badge/Server-Voyage--Server-blue?style=flat-square)](https://github.com/comcad/Voyage-Server)
[![Stars](https://img.shields.io/github/stars/comcad/Voyage-Client?style=flat-square&logo=github)](https://github.com/comcad/Voyage-Client/stargazers)
[![Forks](https://img.shields.io/github/forks/comcad/Voyage-Client?style=flat-square&logo=github)](https://github.com/comcad/Voyage-Client/forks)
[![Last commit](https://img.shields.io/github/last-commit/comcad/Voyage-Client?style=flat-square)](https://github.com/comcad/Voyage-Client/commits/main)



</div>

<br />

**Voyage Client** is an open-source **version 83 web client**. It brings the classic version 83 game client to modern web browsers using pure JavaScript, so players can open a URL and play without installing a desktop client. It plays on [Voyage-Server](https://github.com/comcad/Voyage-Server), the Voyage game server.

The repository contains the browser game, the small Node.js server that serves it and relays players to the game server, and a Dockerfile for running it.

> [!WARNING]
> Voyage Client is in **alpha**. Expect rough edges, and some classes and skills are still being worked on.

## 🧭 The Voyage Projects

Voyage is made up of five projects that work together, all reading one assets folder made from your own game files:

| Project | What it does |
|---|---|
| **Voyage-Client** (this one) | The web client: serves the game to browsers and relays them to the game server |
| [Voyage-Server](https://github.com/comcad/Voyage-Server) | The game server: reads the same assets, with an admin page |
| [Voyage-Editor](https://github.com/comcad/Voyage-Editor) | The editor for maps, items, NPCs, monsters, quests, classes, skills, looks, the UI and the Cash Shop: publishes what you make into the assets' `customs` folder |
| [Voyage-Wz-Extractor](https://github.com/comcad/Voyage-Wz-Extractor) | Turns your own `.wz` files into the assets folder the others read |
| [Voyage-Bots](https://github.com/comcad/Voyage-Bots) | Bots that play on the server like real players, run from a page of their own |

```
voyage-assets/                 # made by the extractor from your own .wz files
├── Map/ Npc/ String/ ...
└── customs/                   # what Voyage-Editor publishes: files that stand in for the assets' own
Voyage-Client/  Voyage-Server/  Voyage-Editor/  Voyage-Bots/    # each pointed at ../voyage-assets
```

## ✨ Features

| | Area | What's included |
|---|---|---|
| 🔐 | **Login & account** | v83 login scene, PIN, PIC soft keyboard, world / channel / character select, server-ban and client-update notices; deleting a character asks for its name, and for a PIC where the server uses them |
| 🗺️ | **Maps** | Full map rendering from the extracted WZ files, NPCs, portals, ladders and ropes, reactors, weather, ranking statues, forced map equipment, obstacles and traps |
| ⚔️ | **Combat** | Monster spawns, deaths, statuses and immunities, auto-aggro and banishing monsters, damage and hit rules, multi-line attacks, buffs and curses |
| 🪄 | **Skills** | Every class line, including the full Pirate line (Pirate → Corsair, Brawler → Outlaw, Marauder → Gunslinger) and Thunder Breaker skills, plus the skill macro editor and quick slots |
| 👹 | **Bosses** | Boss HP bar, plus Horntail and Zakum parts (order, boxes, icons, and hits landing on the part struck), and bosses that speak on the screen |
| 🎪 | **Party quests & events** | The banners, clocks, gates and scenes of the party quests, Monster Carnival with its own window, Ariant, the Dojo and the Pyramid, Snowball and Coconut |
| 🪟 | **Windows** | Inventory, stats, trade, Maker, Dojo, Pyramid, Transform, Cash Shop, Player Shop (MTS), guild (alliance invitations), party, messenger and world map |
| 💬 | **Social** | Chat with emojis and speech balloons, whispers, buddies, parties, guilds, families, messenger, weddings, and fame given and taken |
| 🌊 | **Aran** | Energy charge and combo count |
| 🧰 | **Made in the editor** | Classes, skills, monsters, pets, mounts, chairs, effects, hair, faces, hit numbers, whole UI looks and login screens from [Voyage-Editor](https://github.com/comcad/Voyage-Editor), played like the game's own |
| 📱 | **Touch & gamepad** | Play on phones and touch screens with drag-arrangeable touch controls, plus gamepad support |
| 🕹️ | **PS5** | An app for a PS5 that runs homebrew, which plays on your deployed client in 4K (see [`PS5/`](PS5/README.md)) |
| 🎛️ | **Settings** | Server and quality-of-life options in `conf/client.conf` (see [Settings](#%EF%B8%8F-settings)) |

## 🧩 How It Works in a Browser

```
┌──────────────────┐   WebSocket   ┌──────────────────┐     TCP     ┌──────────────────┐
│     Browser      │ ◄───────────► │    server.js     │ ◄─────────► │  Voyage-Server   │
│   (Voyage.js)    │               │  Express + relay │             │   game server    │
└──────────────────┘               └────────▲─────────┘             └────────▲─────────┘
                                            │ reads                    reads │
                                   ┌────────┴────────────────────────────────┴──┐
                                   │  voyage-assets/  (extracted WZ: JSON, PNG) │
                                   │  └── customs/  ◄── Voyage-Editor publishes │
                                   └────────────────────────────────────────────┘
```

The browser talks to `server.js` over WebSocket. The server relays that traffic over TCP to the game server and serves the assets, with the `customs` folder's files in place of the assets' own (all but what is there for the game server alone, `customs/server` and `customs/scripts`, which it never hands out). Voyage-Server reads the same folder, so players and the game server see the same game.

## 📋 Requirements

- A folder of version 83 `*.wz` files (your own)
- [Voyage-Server](https://github.com/comcad/Voyage-Server) to log in and play against
- **Either** Node.js ≥ 18 **or** Docker

## 🚀 Quick Start: Run Voyage Client

### 1. Clone the repo

```sh
git clone https://github.com/comcad/Voyage-Client.git
cd Voyage-Client
```

### 2. Extract assets

The WZ extractor lives in its own repo: **[Voyage-Wz-Extractor](https://github.com/comcad/Voyage-Wz-Extractor)** (pure Node, zero dependencies).

> [!NOTE]
> Use your own version 83 `.wz` files.

```sh
cd ..                                # beside Voyage-Client, not inside it
git clone https://github.com/comcad/Voyage-Wz-Extractor
cd Voyage-Wz-Extractor
node wz-extract.mjs <path-to-wz-folder> ../voyage-assets
cd ../Voyage-Client
```

The assets folder is shared: Voyage-Client, [Voyage-Server](https://github.com/comcad/Voyage-Server) and
[Voyage-Editor](https://github.com/comcad/Voyage-Editor) all point at the same one (here `voyage-assets`, beside
the three repos; `Server.AssetsDir` in `conf/client.conf`). Its `customs` folder is where the editor publishes: see
[Customs](#%EF%B8%8F-customs).

### 3. Run it

<details>
<summary><b>🐳 Option A: Docker</b></summary>

<br />

Builds the image (installs dependencies and bundles the client), then runs it with the assets folder mounted in, on port 3000. (For another port, change it both in `docker-compose.yml` and in `Server.Port`.)

```sh
cd Voyage-Client
docker compose up --build -d
# → http://<your-host-ip>:3000
```

The first start makes `conf/client.conf`. Tell it there where the game server is, then `docker compose restart`:

```toml
# Voyage-Server on this same machine (127.0.0.1 would be the container itself)
Relay.Servers = "voyage=host.docker.internal"
# on another machine it is that one's address: "voyage=192.168.1.10"
```

Manage it with `docker compose logs -f`, `docker compose restart` and `docker compose down`. Settings live in `conf/client.conf`, mounted into the container (see [Settings](#%EF%B8%8F-settings)); the assets folder is `../voyage-assets` unless `VOYAGE_ASSETS` says otherwise (a `.env` file beside `docker-compose.yml` will do).

</details>

<details>
<summary><b>🟢 Option B: Node directly</b></summary>

<br />

```sh
cd Voyage-Client
npm install          # if you haven't already
node server.js
# → http://localhost:3000
```

The server bundles the client (`src/main.js` → `public/Voyage.js`) on boot via `server/build.mjs`. Point it at the game server with `Relay.Servers` in `conf/client.conf` (see [Settings](#%EF%B8%8F-settings)). Run `node build.mjs` to rebuild the bundle on its own.

On start the server also packs the game's many small images (characters, NPCs, monsters, map objects, backgrounds and tiles, skills, effects, reactors, morphs, pets and the windows, your own in the `customs` folder too) into sheets, so the game, crowds, towns and skills load in far fewer requests. The first start takes a little longer; the sheets are kept in `cache/` (you can delete it at any time; it is made again) and your assets folder is never written to. Turn it off with `Server.Sheets = false`.

</details>

### 4. Play

Open `http://<host>:3000`, log in, and pick a channel and a character. 🎮

On a supported browser, install Voyage Client from the browser's **Install app** or **Add to Home Screen** option. Installation requires HTTPS, or `localhost` during development. The service worker caches the app shell for launch, but playing still requires a connection to Voyage-Client, Voyage-Server and the game assets; gameplay is not available offline.

### 5. Play on a PS5 (optional)

There is an app for a PS5 that runs homebrew: it opens your Voyage Client full screen, in 4K, with the controller, a mouse or a keyboard.

> [!IMPORTANT]
> The app **connects to the client, it does not replace it**. You still need to deploy Voyage Client (steps 1 to 3) and Voyage-Server, on an address the PS5 can reach.

1. Download `VOYG00001.zip` from the [PS5 release](https://github.com/comcad/Voyage-Client/releases/tag/ps5-v1.0) and unzip it.
2. In `VOYG00001/config.ini`, put in the address of your client: `url = http://<your-host-ip>:3000`
3. Copy the folder `VOYG00001` to `/data/homebrew/` on the PS5, let ShadowMountPlus add it, and start **Voyage**.

The full guide, the controls and the app's source are in [`PS5/`](PS5/README.md).

## 📚 Documentation

The guides are in [`docs/`](docs/README.md):

| | |
|---|---|
| **Running it** | [Installing](docs/INSTALL.md) · [Settings](docs/SETTINGS.md) · [Putting it on the internet](docs/HOSTING.md) · [When something goes wrong](docs/TROUBLESHOOTING.md) |
| **Playing** | [Keys, chat, options, controllers, phones, languages](docs/PLAYING.md) |
| **Changing it** | [What you can change, and where](docs/MAKING-THINGS.md) · [The assets and the customs folder](docs/ASSETS.md) · [How it works](docs/HOW-IT-WORKS.md) · [Changing the code](docs/DEVELOPING.md) |

## ⚙️ Settings

`conf/client.conf` (TOML) holds every setting. The server creates it from the tracked `conf/client.conf.dist` on first start; that template documents each key and its default. `client.conf` is gitignored, so your settings stay local.

Other `conf/*.conf` files are read too (each key in only one file), and `node server.js --conf <dir>` reads another folder. **Restart the server after a change.**

| Key | Default | Meaning |
|---|---|---|
| `Server.Host` | `"0.0.0.0"` | Address the client listens on |
| `Server.Port` | `3000` | Port the client listens on |
| `Server.AssetsDir` | `"../voyage-assets"` | The assets folder the extractor made, shared with Voyage-Server and Voyage-Editor, relative to `server.js`; its `customs` folder is served in front of it |
| `Server.Sheets` | `true` | Pack the images of characters, NPCs, monsters, maps, skills, effects, reactors, morphs, pets and windows into sheets (made from your assets on start) |
| `Server.CacheDir` | `"cache"` | Where the server keeps the sheets it makes, relative to `server.js` |
| `Server.AuthenticatedClient` | `false` | Send `Server.ClientKey` to the game server first on every connection, for a Voyage-Server that only lets its own client in (its `AUTHENTICATED_CLIENT`) |
| `Server.ClientKey` | `""` | That key: the same as `CLIENT_KEY` in Voyage-Server's `config.yaml`, long and random. Players never see it |
| `Relay.Servers` | `"gameserver=127.0.0.1"` | `name=host` pairs, comma-separated; the first is the default. In Docker, a server on the same machine is `host.docker.internal` |
| `Build.Obfuscate` | `false` | Minify and obfuscate the bundle |
| `Account.SkipBirthdayCode` | `false` | Send `Account.BirthdayCode` instead of asking for the birthday code |
| `Account.BirthdayCode` | `20050511` | The code sent when the prompt is skipped (`YYYYMMDD`) |
| `Buffs.ShowTimeLeft` | `false` | Show time left under each buff icon |
| `Chat.Emojis` | `true` | Emojis in chat, with a button for them in the chat line |
| `Combat.NoWhack` | `false` | Bows, crossbows, claws and guns never swing at close monsters |
| `Ladders.ClimbSpeedMultiplier` | `1.0` | Climbing speed on ladders and ropes, 1.0 to 3.0 |
| `Login.TypePic` | `false` | Type your PIC on the keyboard as well as clicking it |
| `Monsters.BossHpPercent` | `false` | Show the boss's HP % on the boss HP bar |
| `Skills.ShowCooldownTime` | `false` | Show time left on quick slot skill cooldowns |

## 🗂️ Customs

The assets folder's `customs` folder holds changes and additions to the game's data, laid out like the assets folder
itself:

```
voyage-assets/
├── Map/ Npc/ String/ ...          # the game's own, as the extractor made them
└── customs/
    ├── Map/Map/Map1/100000000.img.json      # served in place of the assets' own Henesys
    ├── Map/Map/Map9/990000001.img.json      # a map of your own: only customs has it
    ├── String/Map.img.json                  # the names, with yours in them
    └── Npc/_custom/npcs/guide.png           # a picture of your own
```

A file in `customs` is served in place of the assets' file of the same name, and one only `customs` has is served as
well. [Voyage-Editor](https://github.com/comcad/Voyage-Editor) writes them when you publish, and
[Voyage-Server](https://github.com/comcad/Voyage-Server) reads the same files, so players and the game server see the
same game. The client looks at `customs` again whenever a page asks for its settings (a couple of seconds apart at
most), and players get a changed file the next time they change maps; restarting the client does no harm either.
Classes and skills made in the editor come the same way (`customs/Etc/CustomJobs.img.json` and `customs/Skill/`); restart
the client after publishing those. A UI look is the same: changed UI files and pictures in `customs/UI/`, and in
`customs/UI/CustomUI.img.json` the colours the client writes text in and what is moved or added in its windows. A login
screen of your own is in `customs/UI/CustomLogin.img.json`. The assets folder itself is only ever read. What was made there can also be a changed one of the game's own, under its own number: it takes the original's place for as long as it is published. Unpublish it (or delete a file you put in `customs` yourself) and the game is as the assets have it again.

## 📁 Project Layout

<details>
<summary><b>Click to expand the directory tree</b></summary>

```
voyage-assets/            # the extracted assets (JSON and images), beside the repo
Voyage-Client/
├── cache/                # sheets the server makes from your assets on start: gitignored
├── public/
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── service-worker.js
│   ├── icons/              # install and home-screen icons
│   ├── style.css
│   ├── FrameWorker.js    # worker that puts character frames together off the page's thread (/fps worker)
│   └── Voyage.js         # built client bundle: gitignored, generated at build/boot
├── own/                  # pictures of the client's own (the bar's emoji button), laid out and served as the assets are:
│                         #   customs may replace them. Voyage-Editor has the same folder
├── src/
│   ├── main.js           # entry point
│   ├── app/              # build id, client.conf settings, System Option choices, what's kept on the device
│   ├── data/             # WZ JSON loader and image cache, music and sounds, fixed tables (EXP, jobs, actions)
│   ├── net/              # crypto, packet framing, opcodes, login; channel.js, the channel session
│   │   └── channel/      # the session by area (field, players, life, character, social, trade, cash shop, quests,
│   │                     #   events): each area's packets read and requests sent
│   ├── input/            # keyboard, controller and key bindings, key-sequence skills; game-input.js: keys and clicks in the game
│   ├── render/           # screen size and scaling, pixel snapping, frame pacing, name tags; draw.js: the camera and drawing order
│   ├── game/             # game.js: the Game class's core (loop, a frame, constructor); handlers.js (the server's events),
│   │                     #   session.js (channels, Cash Shop, leaving), shared.js (what Game's parts share)
│   ├── world/            # the map (GameMap), animations, monsters and NPCs (Life), footholds, movement paths, reactors, weather,
│   │                     #   kites, shop signs, scenes; field.js, players.js, life.js, movement.js: the game on the map
│   ├── fields/           # event maps: Snowball, Coconut, Ariant, Carnival, Witch Tower, guild boss; events.js
│   ├── characters/       # avatar assembly, frames made off the page's thread, morphs, set effects; looks.js, stats.js
│   ├── companions/       # pets, summons, the Evan's dragon, the beginner guide; game-companions.js
│   ├── combat/           # Skill.wz and skill levels, effects; attacks.js, casting.js, skill-art.js, monsters.js
│   ├── items/            # inventory.js (your items, equipping, using), cash-items.js (cash items in the game)
│   ├── social/           # groups.js (party, guild, family, messenger, whispers), chat.js, trade.js (trades and shops)
│   ├── quests/           # Quest.wz logic, the quest lightbulb; game-quests.js
│   ├── debug/            # the /fps meter
│   └── ui/
│       ├── kit/          # the window manager, Win (every window's base) and its helpers, UI.wz widgets, inputs, rich text
│       ├── login/        # the login scene and flow, terms
│       ├── hud/          # status bar, notices, balloons, quest lines, Quest Helper, mini map, world map
│       ├── npc/          # NPC dialogs, quest flow, books, medals
│       ├── player/       # Item, Equipment, Stat, Skill and Quest windows, Key Setting, AP reset, options, Monster Book,
│       │                 #   Maker, Etc item windows
│       ├── social/       # buddies, party, guild, family, messenger, notes, weddings
│       ├── trade/        # trade, shops, storage, Duey, Fredrick, Item Guard
│       ├── cash/         # MTS, cash item windows, megaphones, MapleTV; cashshop.js, the Cash Shop window
│       │   └── cashshop/ # the Cash Shop window by subject (answers, catalog, buying, preview, drawing, input), its dialogs
│       ├── events/       # Carnival, Dojo, Pyramid, minigames, Rock-Paper-Scissors
│       └── mobile/       # MOBILE UI and touch controls
├── docs/                 # the guides
├── PS5/                  # the PS5 app that opens a deployed client: guide and source (the app itself is in the releases)
├── conf/
│   ├── client.conf.dist  # settings template; server.js creates client.conf from it
│   └── client.conf       # your local config (gitignored)
├── server.js             # Express server + WS↔TCP relay to the game server
├── server/
│   ├── build.mjs         # bundles src/ → public/Voyage.js (esbuild, optional obfuscation)
│   ├── configmgr.mjs     # reads conf/*.conf (TOML)
│   ├── serverconfigs.mjs # server.js's settings
│   ├── sheets.mjs        # packs the game's images into sheets (made on start, kept in cache/)
│   ├── mapart.mjs        # which map objects and backgrounds go into a sheet together: those the same maps use
│   ├── png.mjs           # the small PNG reader/writer sheets.mjs uses
│   └── customs.mjs       # the assets' customs folder: what it changes, served in front of the assets
├── package.json          # Node dependencies
├── Dockerfile, docker-compose.yml, .dockerignore
├── LICENSE.txt
├── .gitignore            # assets/, test/, node_modules/ are excluded
└── README.md
```

The three largest classes are kept by subject in several files: `Game` (src/game/game.js), `ChannelSession`
(src/net/channel.js) and `CashShopWin` (src/ui/cash/cashshop.js). Each part file holds a class of that class's own
methods (`GameAttacks`, `ChannelTrade`, `CsBuying`...), and the main file copies every part's methods onto the class
right after defining it, so they are its methods as any other, `this` included. A method is found by its subject: a
Game method about attacks is in src/combat/attacks.js, a request the session sends about trading in
src/net/channel/trade.js.

</details>

## ❓ FAQ

<details>
<summary><b>What is a web client?</b></summary>

<br />

A web client is a game client that runs inside a web browser instead of as a downloaded desktop program. Voyage Client is a version 83 web client written in pure JavaScript.

</details>

<details>
<summary><b>Can I play in my browser?</b></summary>

<br />

Yes, with Voyage Client. It renders maps, characters, monsters, and the v83 UI in the browser and connects to a compatible server: [Voyage-Server](https://github.com/comcad/Voyage-Server), which reads the same assets.

</details>

<details>
<summary><b>Does it work on phones and tablets?</b></summary>

<br />

Yes. It includes drag-arrangeable touch controls for phones and touch screens, plus gamepad support.

</details>

<details>
<summary><b>Where do the game assets come from?</b></summary>

<br />

You supply your own version 83 `.wz` files. The [Voyage-Wz-Extractor](https://github.com/comcad/Voyage-Wz-Extractor) converts them to JSON and PNG, into the assets folder the client, the server, the editor and the bots share.

</details>

<details>
<summary><b>How do I change maps, items, NPCs or quests?</b></summary>

<br />

With [Voyage-Editor](https://github.com/comcad/Voyage-Editor). Publishing writes the changed files into the assets' `customs` folder: players get them the next time they change maps, and Voyage-Server reads them when it restarts. Delete a file from `customs` and the game is as the assets have it again.

</details>

## 💬 Community

Questions, feedback, or want to help test? Come hang out on Discord. Before opening a pull request, please read [CONTRIBUTING.md](CONTRIBUTING.md).

[![Discord](https://img.shields.io/badge/Discord-discord.gg%2FSCVxm6tB4g-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/SCVxm6tB4g)

## 🙏 Credits

- **Server:** [Voyage-Server](https://github.com/comcad/Voyage-Server)

## 📄 License

- **License:** [PolyForm Noncommercial License 1.0.0](LICENSE.txt)
- **The PS5 app** ([`PS5/`](PS5/README.md)): [GPL-3.0-or-later](PS5/LICENSE), as the browser it is made from


## ⚠️ Disclaimer

### No Game Assets Included
This repository contains **no** copyrighted game assets: no `.wz` files, extracted images, audio, maps or any other game data. It contains only source code.

To use this software, you must supply your own legally obtained asset files. You are solely responsible for making sure you have the legal right to possess and use them. The contributors do not provide, host, link to or distribute these files, and will not help anyone obtain them.

### Intended Use
This software is provided for educational, research and interoperability purposes, and for use with self-hosted servers on a private, non-commercial basis. It is not intended to circumvent any technological protection measure, to replace or compete with any official product or service, or to be used for commercial gain.

The contributors do not sell this software, charge for access or accept payment for in-game items or advantages. Anyone who does so with this software acts on their own account and at their own risk.

### License Scope
The license in this repository applies **only** to the source code written by the contributors. It grants no rights to any third party's trademarks, assets or other intellectual property.

### No Warranty
THIS SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR CONTRIBUTORS BE LIABLE FOR ANY CLAIM, DAMAGES, OR OTHER LIABILITY ARISING FROM THE USE OF THIS SOFTWARE.

### Your Responsibility
You are responsible for complying with all applicable laws, and with any license or terms of service that apply to the game files and servers you use.


<div align="right">

[⬆ Back to top](#voyage-client-version-83-web-client)

</div>
