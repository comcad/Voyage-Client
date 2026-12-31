# Settings of the client

They are in `conf/client.conf`, which the server makes from `conf/client.conf.dist` on its first start. The template explains each one as well. **Restart the client after a change.**

- A line is `Key = value`. Text stands in double quotes, `true` and `false` don't.
- Other files in `conf/` that end in `.conf` are read too. Each key can only be in one of them.
- `node server.js --conf <folder>` reads another folder.
- `client.conf` is yours: updates leave it alone. After an update, look in `client.conf.dist` for new keys. One you don't have has its default.

These are for everyone who plays on your client. What each player chooses for themselves is in the game, under [System Options](PLAYING.md#system-options).

## The server

| Key | Default | What it does |
|---|---|---|
| `Server.Host` | `"0.0.0.0"` | The address it listens on. `"0.0.0.0"` is every one the machine has, and what Docker needs; `"127.0.0.1"` only this machine, for behind a proxy |
| `Server.Port` | `3000` | The port of the page, the assets and the game's connection |
| `Server.AssetsDir` | `"../voyage-assets"` | The assets folder, from the folder `server.js` is in. Its `customs` folder goes first |
| `Server.Sheets` | `true` | Pack the many small pictures into sheets, so that a crowd, a town or the windows load in dozens of requests and not in thousands. [How](ASSETS.md#sheets) |
| `Server.CacheDir` | `"cache"` | Where the sheets are kept |
| `Server.AuthenticatedClient` | `false` | Send `Server.ClientKey` first on every connection to the game server, for a Voyage-Server that only lets its own client in (`AUTHENTICATED_CLIENT`) |
| `Server.ClientKey` | `""` | That key: the same as `CLIENT_KEY` in the server's `config.yaml`. Long and random. Players never see it |
| `Relay.Servers` | `"gameserver=127.0.0.1"` | The game servers, as `name=address` with commas between. Only the ports 8484 and 7575 to 7699 are passed on |
| `Build.Obfuscate` | `false` | Make the page's code small and hard to read. Starting takes longer |

## How the game plays

As they come, these are the way the original is.

| Key | Default | What it does |
|---|---|---|
| `Account.SkipBirthdayCode` | `false` | Never ask for the birthday code (gifts, rings, stores) and send the one below |
| `Account.BirthdayCode` | `20050511` | That code, as year, month, day. It is what Voyage-Server gives new accounts. Every browser is told it, so don't put a real birthday here |
| `Buffs.ShowTimeLeft` | `false` | The time left under each buff icon |
| `Chat.Emojis` | `true` | Emojis in chat, with a button for them |
| `Combat.NoWhack` | `false` | Bows, crossbows, claws and guns always shoot, also at a monster right in front |
| `Ladders.ClimbSpeedMultiplier` | `1.0` | How fast ladders and ropes are climbed, 1.0 to 3.0 |
| `Login.TypePic` | `false` | The PIC can be typed on the keyboard too |
| `Monsters.BossHpPercent` | `false` | A boss's HP in percent on its bar |
| `Skills.ShowCooldownTime` | `false` | The time left on a skill's cooldown, under its quick slot |

## The same keys, on the other side

| Here | In Voyage-Server's `config.yaml` |
|---|---|
| `Server.AuthenticatedClient` | `AUTHENTICATED_CLIENT` |
| `Server.ClientKey` | `CLIENT_KEY` |
| `Server.AssetsDir` | `ASSETS_PATH` (`VOYAGE_ASSETS` with Docker): the same folder |
