# The assets and the customs folder

## The assets folder

The [extractor](https://github.com/comcad/Voyage-Wz-Extractor) makes it from your `.wz` files. Each `.img` becomes a JSON file, and a folder of the same name with its pictures and sounds:

```
voyage-assets/
├── Character/     # bodies, hair, faces, everything worn
├── Effect/        # level up, scrolls, set effects
├── Etc/           # tables: the Cash Shop, starting characters, set items
├── Item/          # Consume, Install, Etc, Cash, Pet, Special
├── Map/           # Map (the maps), Obj, Tile, Back (their pictures), WorldMap
├── Mob/  Morph/  Npc/  Reactor/  TamingMob/
├── Quest/         # what quests say, need and give
├── Skill/         # a file for each job
├── Sound/         # music and sounds, MP3
├── String/        # every name and description
├── UI/            # windows, buttons, the login
└── customs/       # yours
```

`Npc/9000000.img.json`, for example, with `Npc/9000000.img/stand/0.png`:

```json
{
  "info": { "speak": { "0": "n0", "1": "n1" } },
  "stand": {
    "0": { "origin": [24, 60], "_w": 48, "_h": 60, "_canvas": "9000000.img/stand/0.png" }
  }
}
```

| In the JSON | Means |
|---|---|
| `"_canvas"` | A picture: its file, from the folder of its kind |
| `"_w"`, `"_h"` | Its size |
| `"origin"` | The point it is put down by. For an NPC that is between its feet |
| `"delay"` | How long a frame shows, in milliseconds |
| `"_sound"` | An MP3 |
| `"_uol"` | The same as something else in the file, by its path |

[The JSON guide](https://github.com/comcad/Voyage-Editor/blob/main/docs/JSON.md) explains the fields of maps, items, monsters, quests, skills and the rest.

**The assets are only ever read.** Nothing of Voyage writes to them, and none of it is in the repositories.

## The customs folder

`voyage-assets/customs` is laid out the same. What is in it goes first:

1. Is the file in `customs`? Then it is that one.
2. Is it one of the client's own (`own/`, such as the emoji button)? That one.
3. Otherwise it is the assets' own.

So a file is changed by putting another in its place, and it is put back by taking that one out. [Voyage-Editor](https://github.com/comcad/Voyage-Editor) does this with **Publish** and **Unpublish**.

| In `customs` | For the client it is |
|---|---|
| The same names as in the assets | In place of those |
| `<kind>/_custom/...` | Pictures of your own: `Npc/_custom/npcs/guide.png` |
| `Sound/BgmCustom.img` | Music of your own |
| `Etc/CustomJobs.img.json`, `Skill/` | Classes and skills of your own |
| `Etc/CustomCashShop.img.json` | What is different in the Cash Shop |
| `UI/CustomUI.img.json` | A look for the UI: what is moved, added, hidden, and its colours |
| `UI/CustomLogin.img.json` | A login screen |
| `Locale/` | Languages: [how they work](https://github.com/comcad/Voyage-Editor/blob/main/docs/LOCALE.md) |
| `server/`, `scripts/` | Not for the client: it never hands them out |

### By hand

Without the editor, to have another picture for an NPC:

1. Copy `Npc/9000000.img.json` to `customs/Npc/9000000.img.json`.
2. Put your picture at `customs/Npc/9000000.img/stand/0.png`.
3. In your copy of the JSON, set `_w`, `_h` and `origin` to fit it.
4. Load the page again.

### How browsers know a file changed

A browser keeps what it has fetched. The page gets a list of all files in `customs` with a version for each (`/config.json`), and asks for each file with that version in the address. A changed file has a new address, so nobody sees an old copy. The same goes for the assets as a whole, when you extract them again.

## Sheets

A character is made of a hundred little pictures, and a busy town has thousands. Fetching each by itself takes long. So the server packs them into **sheets**: large pictures with many small ones on them, and a copy of the JSON that says where each is.

- They are made from your assets as the server starts, and kept in `cache/`. Later starts make only what changed.
- What is in `customs` is packed too.
- Item and skill icons, and very large pictures, are left as they are.
- `cache/` can be deleted whenever you like.
- `Server.Sheets = false` turns it off. Then the game asks for every picture by itself.

## What the server answers

| Address | What it is |
|---|---|
| `/` | The page |
| `/Voyage.js` | The client itself, built as the server starts |
| `/config.json` | The settings the page needs, and the versions of what is in `customs` |
| `/build.json` | Which build it is. The page looks now and then, and asks players to reload for a new one |
| `/servers.json` | The names of the game servers |
| `/assets/...` | The assets, `customs` first |
| `/assets/_sheets/...` | The sheets |
| `/ws?port=8484` | The connection to the game server |
