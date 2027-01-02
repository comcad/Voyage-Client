# Voyage on the PS5

An app for a PS5 that runs homebrew. It opens your **Voyage Client** full screen, in 4K, drawn by the PS5's graphics
chip, with the controller, a mouse or a keyboard.

> [!IMPORTANT]
> **The game is not in this app.** It connects to a Voyage Client that is already running, the way a browser does. You
> still need to deploy [Voyage Client](../README.md#-quick-start-run-voyage-client) and
> [Voyage-Server](https://github.com/comcad/Voyage-Server), on an address the PS5 can reach.

It is [Chromium PS5](https://github.com/MounirHero/Chromium-PS5) v1.0 build 72 with another interface: no address bar,
tabs or menus that lead elsewhere.

## Install

You need a PS5 (it does not run on a PS4) with homebrew enabled and [ShadowMountPlus](https://github.com/drakmor/ShadowMountPlus) or etaHEN.

1. **Deploy Voyage Client** and check that you can play in a browser on a computer in the same network.
2. Download **`VOYG00001.zip`** from the [PS5 release](https://github.com/comcad/Voyage-Client/releases/tag/ps5-v1.0) and unzip it. (It is 217 MB,
   more than GitHub takes in a repository, so it is there and not in this folder.)
3. Open `VOYG00001/config.ini` in a text editor and put in the address of your client:

   ```ini
   url = http://192.168.1.50:3000
   ```

   It is the address you open in the browser. `localhost` does not work: that would be the PS5 itself.
4. Copy the folder `VOYG00001` to `/data/homebrew/` on the PS5 (FTP or a USB drive), so that there is a
   `/data/homebrew/VOYG00001/eboot.bin`, and let ShadowMountPlus add it.
5. Start **Voyage** from the home screen.

**Another address later:** change `/data/homebrew/VOYG00001/config.ini` and open the app again. The same line in
`/data/voyage-ps5tv/config.ini` counts before it, and stays when the app is replaced by a new version.

## Play

The button at the right edge of the game, or L3 + R3, switches between two modes. It starts in mouse mode.

| | Mouse mode | Controller mode |
|---|---|---|
| Left stick, touchpad | cursor | walk |
| Cross | click (held: drag) | the game's |
| Right stick | scroll | the game's cursor |
| Circle | Escape | the game's |
| Options | the app's menu: picture 4K / 1440p / 1080p, load again, close | the game's |

A USB or Bluetooth mouse and keyboard work. A click on a text box opens the PS5's keyboard (in controller mode, the
game's own). Circle held for two seconds closes the app.

## When something goes wrong

- **"Connection error. Can't connect to the client."** Nothing answers at the address shown. Check that Voyage Client
  is running, that `config.ini` has its address and port, and that the address opens in a browser on another device.
- **It does not start.** After 90 seconds the log is shown (Options shows it at once). It is also in
  `/data/voyage-ps5tv/logs/`, and live at `nc <ps5-ip> 9031`.
- **It is slow.** Options, then a smaller picture.

## Build it yourself

`./build.sh <CHRM00000.zip>` with the zip of [that release of Chromium PS5](https://github.com/MounirHero/Chromium-PS5/releases/tag/v1.0-b72)
makes `build/VOYG00001` (Python 3 with numpy, Pillow and keystone-engine). `VOYAGE_URL=http://... ./build.sh ...` puts
your address in from the start.

| | |
|---|---|
| `app/build.py` | the changes to the program |
| `app/shell.html` | the interface |
| `app/button.js` | the button in the page |
| `app/start.py` | the picture while it starts, and the address from `config.ini` |
| `app/pacing.py` | even frames: Chromium draws by its own clock; its pictures are put in order and shown one per refresh of the screen |
| `app/settings.ini` | how the app runs; becomes `assets/config.ini` |
| `app/*_test.py <eboot.bin>` | run the changed parts in an emulator (also needs unicorn) |

Two graphics drivers share the console's chip: Chromium's and the one that draws the screen. Chromium's leaves its
drawing limits at the size of its last picture and the screen's never set them, so with a picture smaller than 4K some
frames were drawn in the top left part only. `app/build.py` makes the screen's driver set them for every draw.

## License

This folder and the app are **GPL-3.0-or-later** ([LICENSE](LICENSE)), not the license of the rest of this repository,
because the app is made from [Chromium PS5](https://github.com/MounirHero/Chromium-PS5) by MounirHero, where its source
and its parts are named: gx and LKL (GPL-2.0), [PS5_Vulkan](https://github.com/mihawk-99/PS5_Vulkan) (GPL-3.0-or-later),
Mesa (MIT), Debian's Chromium. Its `libc.prx` is the one PS5_Vulkan generates from source. Not affiliated with Google or Sony.
