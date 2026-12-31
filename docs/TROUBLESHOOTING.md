# When something goes wrong

Look in two places: what the server says (`docker compose logs --tail 50`), and the browser's console (F12; in Safari, turn on the Develop menu first).

## The page

| What you see | Why, and what to do |
|---|---|
| Nothing opens at `http://...:3000` | It isn't running (`docker compose ps`), or the port is another. In Docker, `Server.Host` must be `"0.0.0.0"` |
| *Unable to start...* | The page can't reach its server, or the assets aren't there. The log's first line says which folder it reads |
| The server stops and speaks of the assets folder | `VOYAGE_ASSETS` or `Server.AssetsDir` names a folder that isn't there or is empty. Docker makes an empty one when the path is wrong |
| A black screen, or pictures missing | The log lists files that were asked for and aren't there. Extract the assets again; look whether it ran to the end |
| Pictures all wrong after extracting again | Delete `cache/` and restart |
| *EACCES* or *permission denied* | `sudo chown -R 1000:1000 conf cache` |

## Logging in

| What you see | Why, and what to do |
|---|---|
| It can't connect | `Relay.Servers`. In Docker `127.0.0.1` is the container itself: `host.docker.internal` for this machine. The log says `bridge <address>:<port>` and why |
| The list of worlds comes, a channel doesn't open | The server's channel ports (7575 and up) can't be reached from here |
| *This client is not made for this server.* | The server only lets its own client in, and the keys differ: [Settings](SETTINGS.md#the-same-keys-on-the-other-side). Behind a proxy, `Host` must be passed on |
| It connects and drops after a minute, behind a proxy | The proxy doesn't let WebSockets through, or ends them: [Putting it on the internet](HOSTING.md) |

## Playing

| What you see | Why, and what to do |
|---|---|
| *There was an update to the client* | You updated or restarted it. OK reloads the page |
| No sound | Browsers allow it only after a first click or key. Then look at the volume and MUTE in System Options, and at the tab itself |
| Something published isn't there | Restart the client and the server, then load the page again. In the editor, look whether it says **Published** |
| Something unpublished is still there | The same |
| Chat commands do nothing | `@` is for everyone, `!` for GMs |
| Everything is slow | [If it isn't smooth](PLAYING.md#if-it-isnt-smooth) |
| Others freeze, all at once, and jump | The line between you and the client's machine. Try a cable, or another network |
| Others freeze only when a crowd comes | `Server.Sheets` is off, or `cache/` can't be written: then everything loads by itself |

## Asking for help

On [Discord](https://discord.gg/SCVxm6tB4g): what you did, what you saw, which browser, and what the console says. For slowness, `/fps copy` right after it happened (GM level 6) is worth more than any description. Leave passwords and keys out.
