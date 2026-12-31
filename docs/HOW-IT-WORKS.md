# How the client works

```
┌───────────────────┐  WebSocket  ┌───────────────┐   TCP    ┌───────────────┐
│ Browser           │ ◄─────────► │ server.js     │ ◄──────► │ Voyage-Server │
│ Voyage.js         │    HTTP     │ page, assets, │          └───────▲───────┘
│ draws and plays   │ ◄────────── │ relay         │                  │
└───────────────────┘             └───────▲───────┘                  │
                                          └──── voyage-assets ───────┘
```

Two programs are in this repository:

- **`server.js`**, on your machine: hands out the page and the assets, and passes the game's traffic on. It knows nothing of the game.
- **`Voyage.js`**, in each player's browser: the game. It is `src/`, put together into one file.

There are no frameworks: plain JavaScript modules, a canvas, and page elements where text is typed.

## Opening the page

`src/main.js`:

1. The settings (`/config.json`), then the language, then classes made in the editor, then the UI look.
2. The login (`src/ui/login`): the title, worlds, characters. It talks to the game server's port 8484.
3. With a character chosen, a new connection, to the channel's port. The server sends everything about the character at once (`SET_FIELD`).
4. The character's pictures, the map, and the game begins.

## The parts of the source

| Folder | What is in it |
|---|---|
| `src/app` | Settings, what is kept on the device, the build's name, **Try it** for the editor |
| `src/data` | Reading JSON and pictures (`assets.js`), sounds, languages, fixed tables |
| `src/net` | The connection: locking and unlocking packets, their numbers, reading and writing them |
| `src/net/channel` | What each packet means, by subject: `life.js` monsters, `trade.js` shops... |
| `src/input` | Keys, controllers, touch |
| `src/render` | Screen size, zoom, the camera, the order things are drawn in |
| `src/game` | `game.js`: the loop that everything hangs on. `handlers.js`: what to do when the server says something |
| `src/world` | Maps, ground, movement, monsters, NPCs, reactors, weather |
| `src/fields` | Maps with rules of their own: Snowball, Coconut, Ariant, Carnival |
| `src/characters` | Putting a character together from its parts |
| `src/companions` | Pets, summons, Evan's dragon |
| `src/combat` | Attacks, casting, damage, skill effects |
| `src/items` | The bags, using and wearing things |
| `src/social` | Chat, party, guild, trades |
| `src/quests` | Quests |
| `src/ui` | Every window, by subject. `kit/` has what they are made of |
| `src/debug` | The `/fps` meter |

### Game is one class in many files

`Game` would be tens of thousands of lines. It is kept by subject: `src/combat/attacks.js` has a class `GameAttacks` with only the methods about attacking, `src/items/inventory.js` those about items. `game.js` copies all of them onto `Game`. In each of them `this` is the game.

`ChannelSession` (what is sent and received) and the Cash Shop's window are done the same way.

## A frame

The browser calls `Game` some 60 times a second:

1. **Update.** Keys are read; your character walks, falls, climbs; monsters, pets, drops and effects go on; what moved is told to the server.
2. **Draw.** The camera, backgrounds, then the map's eight layers from back to front, each with the monsters, NPCs, players and drops standing on it, then effects, numbers and names, and last the windows and the bar.

While the tab is hidden the browser stops calling. A small worker then keeps the game going, so that monsters this browser moves don't stand still for everyone.

## Who decides what

| Your browser | The server |
|---|---|
| Where you are, how you move | Whether that can be |
| Which monsters an attack reaches, and the damage it shows | Whether that is possible, and the monster's HP |
| How the monsters near you move, when it has been given them | Who moves which monster, who dies, what drops |
| How everything looks and sounds | What you have, what things cost, what happens |

In the original game the client works out damage and moves the monsters too, so this is the way it is here.

## A packet, both ways

You use F1. `Game` calls the session's method for it, which writes a number and the face. The server passes it to everyone on the map. In their browsers:

```js
// src/net/channel/players.js: what comes in, turned into an event with its values
on(S.FACIAL_EXPRESSION, (r) => this.emit('expression', r.int(), r.int()));
```

`src/game/handlers.js` has a function `expression(id, face)`, and that player smiles.

Everything the server says in words goes through `emit` as well, and that is where [languages](https://github.com/comcad/Voyage-Editor/blob/main/docs/LOCALE.md) put the translation in its place.

## Drawing a character

A character in one frame is a body, an arm, a head, a face, hair, and whatever is worn: up to thirty pictures, each hung onto a point of another (the neck, the navel, the hand) and drawn in the order `zmap` gives. That is done once for each frame of each pose; the finished picture is kept, and made ahead of time in a worker where the browser can. A crowd is then one picture for each player.

## What is kept where

| Where | What |
|---|---|
| The browser's storage and a cookie | System Options, volumes, the touch and controller layouts, quick slots of the extra rows |
| The game server | Keys, macros, the first quick slots, everything about the character |
| The browser's cache | Pictures, JSON, sounds |

## The original decides

The client is meant to behave as the original version 83 client does: its timings, distances, texts and oddities. A number that looks wrong is mostly right. That is why [Contributing](../CONTRIBUTING.md) asks how you know what the original does. What isn't in the original (emojis, phones, screen sizes) is an option, or stays out of its way.
