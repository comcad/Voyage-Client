# What you can change, and where

Most of what players see is data and not code. Take the first of these that does what you want.

| Where | For | What you need to know |
|---|---|---|
| [Voyage-Editor](https://github.com/comcad/Voyage-Editor/tree/main/docs) | Maps, items, NPCs, monsters, quests, classes, skills, pets, hair and faces, the UI, the login screens, the Cash Shop, every text | Nothing: it is all clicking |
| [`conf/client.conf`](SETTINGS.md) | A few ways the game plays | Changing a line in a file |
| [The customs folder](ASSETS.md#the-customs-folder), by hand | A file of the game's you want another in place of | Where things are in the assets |
| The source | Everything else | JavaScript: [Changing the code](DEVELOPING.md) |

## I want to...

| ...do this | Where |
|---|---|
| Have another login screen, with my own name and picture | Editor, **Login Screens** |
| Make the windows and the bar look different | Editor, **UI** |
| Move, hide or add buttons and values on a window | Editor, **UI**, **Edit** |
| Change a word the game says | Editor, **Locale**, English |
| Have the game in another language | Editor, **Locale**, **New language...** |
| Change the damage numbers | Editor, **Player**, **Hit numbers** |
| Change the music of a map | Editor, **Maps**, **Settings**, **Music** |
| Show the time left on buffs and cooldowns | [`Buffs.ShowTimeLeft`, `Skills.ShowCooldownTime`](SETTINGS.md#how-the-game-plays) |
| Climb faster | `Ladders.ClimbSpeedMultiplier` |
| No emojis | `Chat.Emojis = false` |
| Change the name and icon of the installed app | `public/manifest.webmanifest` and `public/icons/` |
| Change the icon on the browser's tab | `public/favicon.ico` |
| Change the page's title | `public/index.html` |
| Change EXP, drops, prices | [The server](https://github.com/comcad/Voyage-Server/blob/main/docs/MAKING-THINGS.md) |
| Change how far one jumps, how fast attacks are, what a window does | The source |

## When a change shows

| You changed | Players have it |
|---|---|
| Something published in the editor | After a restart of server and client. Maps also reach players the next time they change maps; languages and the Cash Shop need no restart |
| `client.conf` | After a restart, when they load the page again |
| The source | After `docker compose up -d --build`. Those who play are asked to reload |
| A file in `customs`, by hand | The next time their browser asks for it, or when they load the page again |
