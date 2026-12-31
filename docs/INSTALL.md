# Installing the client

The client is a small web server. It gives browsers the game's page and the game's data, and passes on what they and the game server say to each other. You need:

- your own version 83 `.wz` files,
- a running [Voyage-Server](https://github.com/comcad/Voyage-Server/blob/main/docs/INSTALL.md),
- Docker, or Node.js 18 or newer.

## 1. The assets folder

The [Voyage-Wz-Extractor](https://github.com/comcad/Voyage-Wz-Extractor) turns your `.wz` files into a folder of JSON, pictures and sounds. All the Voyage projects read the same one, so if the server runs already, you have it.

```sh
git clone https://github.com/comcad/Voyage-Wz-Extractor
cd Voyage-Wz-Extractor
node wz-extract.mjs <the folder with your .wz files> ../voyage-assets
```

It takes some gigabytes. Put it beside the projects:

```
voyage-assets/
Voyage-Client/
Voyage-Server/
Voyage-Editor/
```

## 2. With Docker

```sh
git clone https://github.com/comcad/Voyage-Client.git
cd Voyage-Client
docker compose up -d --build
```

The first start makes `conf/client.conf`. Open it and say where the game server is:

```toml
Relay.Servers = "voyage=host.docker.internal"    # on this same machine
Relay.Servers = "voyage=192.168.1.10"            # on another one: its address
```

Then `docker compose restart`, and open `http://<this machine>:3000`.

> [!NOTE]
> In Docker, `127.0.0.1` is the container itself and never your machine. That is what goes wrong most often.

| On your machine | What it is |
|---|---|
| `conf/client.conf` | [Your settings](SETTINGS.md) |
| `cache/` | What the server packs from the assets. You can delete it: it is made again |
| `../voyage-assets` | The assets. Somewhere else: put `VOYAGE_ASSETS=/path/to/it` in a file `.env` beside `docker-compose.yml` |

The container runs as user 1000. If it can't write `conf` or `cache`: `sudo chown -R 1000:1000 conf cache`.

## 3. Without Docker

```sh
git clone https://github.com/comcad/Voyage-Client.git
cd Voyage-Client
npm install
node server.js
```

Set `Relay.Servers` in `conf/client.conf` (`"voyage=127.0.0.1"` for a server on the same machine) and start it again.

## The first start

The server packs the game's many small pictures into sheets, which can take some minutes. You can play meanwhile. Later starts only pack what has changed.

## Everyday commands

| To | Do |
|---|---|
| Restart, after changing settings or publishing | `docker compose restart` |
| Update | `git pull`, then `docker compose up -d --build` |
| See what it says | `docker compose logs -f` |
| Stop it | `docker compose down` |

Those who are playing while you update get a message in the game, *There was an update to the client. Press ok to reload*, and are back at the login after it.

## Another port

Change it in two places, to the same number: `Server.Port` in `conf/client.conf`, and both sides of `"3000:3000"` in `docker-compose.yml`.

## Several game servers

```toml
Relay.Servers = "main=192.168.1.10,test=192.168.1.11"
```

The login screen then has a choice; the first is the one it starts on.
