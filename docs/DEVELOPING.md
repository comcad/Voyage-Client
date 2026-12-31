# Changing the code

Read [How it works](HOW-IT-WORKS.md) first: it says where things are.

## Set up

```sh
git clone https://github.com/comcad/Voyage-Client.git
cd Voyage-Client
npm install
node server.js
```

`src/` is built into `public/Voyage.js` as the server starts. After a change, restart it (Ctrl+C and `node server.js`), and reload the page. `node server/build.mjs` only builds, which is a quick way to see whether it still can.

Leave `Build.Obfuscate` off while you work: the browser's console then gives the names of functions.

With `?debug` in the address, `maple` in the console is the running game: `maple.player.x`, `maple.map.id`, `maple.net.unhandled` (packets nobody reads).

## Finding things

| You look for | Look in |
|---|---|
| A window | `src/ui/<subject>/`. Each is a class that extends `Win`, with a comment on how it is laid out |
| What happens when the server says something | `src/net/channel/` for how it is read, then `src/game/handlers.js` for the function of that name |
| What is sent when you do something | The method on the session in `src/net/channel/` |
| A number of a packet | `src/net/opcodes.js`: `C` is what we send, `S` what comes in |
| How a skill works | `src/combat/casting.js`, `attacks.js`, `skill-art.js` |
| A text of the game | Search for it in `src/`. If it isn't there, it comes from the assets (`String/`, `UI/`) or the server |

## Adding a setting

1. In `conf/client.conf.dist`, with a description like the others and its default.
2. If the page needs it: `src/app/config.js`. If only `server.js` does: `server/serverconfigs.mjs`.
3. In [Settings](SETTINGS.md).

Something each player chooses for themselves is a choice in System Options instead: `src/app/settings.js` keeps it, `src/ui/player/options.js` shows it.

## Adding a packet

The server needs [its half](https://github.com/comcad/Voyage-Server/blob/main/docs/HOW-IT-WORKS.md#adding-a-packet). Here:

```js
// src/net/opcodes.js: the number, in C for what goes out and S for what comes in
WAVE: 0x1F0,

// src/net/channel/players.js: reading it
on(S.WAVE, (r) => this.emit('wave', r.int(), r.byte()));

// and sending it: a method of the same class
wave(how) { this.send(new PacketWriter(C.WAVE).int(how)); }

// src/game/handlers.js: what it does
wave(id, how) { const who = this.others.get(id); if (who) this.hud.message(`${who.name} waves.`); }
```

Read exactly what the server writes, in the same order and size: `byte`, `short`, `int`, `long`, `string`.

## Adding a window

```js
import { Win } from '../kit/win.js';

export class HelloWin extends Win {
  constructor(mgr) {
    super(mgr, mgr.W.Hello?.backgrnd, 200, 100);              // its background in UIWindow.img, and where it opens
    this.button(mgr.B.BtOK2, 60, 120, () => mgr.close(this)); // a button of Basic.img
  }
  body(ctx) {                                                 // drawn each frame, from the window's top left corner
    ctx.fillText('Hello!', 20, 40);
  }
  down(x, y) {}                                               // pressed inside it
  key(e) { if (e.key === 'Escape') this.mgr.close(this); }
}
```

The windows are made in `src/ui/kit`; add yours beside the others. The simplest to look at is `ChannelWin` in `src/ui/player/options.js`.

For people to be able to change its look in the editor, its pictures must come from the assets by their path, as `mgr.W...` and `mgr.B...` do.

## Phones

**Mobile UI** is a second face for the same windows: `src/ui/mobile`. Whatever you add to a window that isn't only decoration needs its place there too (`mobilesheets.js`).

## Before you call it done

- [ ] It builds, and the console stays free of errors.
- [ ] Log in, change maps, change channel, open the window again.
- [ ] A second character, in another browser, sees what it should.
- [ ] At 800 by 600, and at a larger screen size.
- [ ] In Safari as well: it handles sound, workers and timers in its own way.
- [ ] `/fps` stays green in a crowd, if you touched anything that is drawn.

Then [Contributing](../CONTRIBUTING.md).

## Never put in the repository

Pictures, sounds, texts or data from the game, or anything made from them. The assets are everyone's own.
