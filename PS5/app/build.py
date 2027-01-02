#!/usr/bin/env python3
"""Makes Voyage's PS5 app from a release of Chromium PS5: build.py <CHRM00000.zip> <icon0.png> <out folder>.

The browser stays as it is. What changes: its interface (shell.html), what it adds to the page (button.js), the
screen's size (4K), where it keeps its data, its name and its pictures."""
import hashlib, io, json, os, pathlib, struct, sys, zipfile
import numpy as np
from PIL import Image
import pacing, start

HOME = os.environ.get('VOYAGE_URL', 'http://your-voyage-client:3000')   # the address, until config.ini says otherwise
RELEASE = '8b15c75ed4fe0b6fdfc0b8e8a7b285590317b7ab0cf5748317afe6990d17e0a5'   # v1.0 build 72
ID, NAME, DATA = 'VOYG00001', 'Voyage', b'voyage-ps5tv'
here = pathlib.Path(__file__).parent


class Program:
    """eboot.bin: an ELF in a signed envelope whose signatures are all zero: nothing in it vouches for its bytes."""
    def __init__(self, data):
        self.d = bytearray(data)
        n = struct.unpack_from('<H', data, 24)[0]
        elf = 32 + 32 * n
        phoff, phn = struct.unpack_from('<Q', data, elf + 32)[0], struct.unpack_from('<H', data, elf + 56)[0]
        ph = [struct.unpack_from('<IIQQQQQQ', data, elf + phoff + 56 * i) for i in range(phn)]
        self.parts = []   # (address, size, place in this file)
        for i in range(n):
            flags, at, size, _ = struct.unpack_from('<4Q', data, 32 + 32 * i)
            if flags & 0x800: p = ph[flags >> 20 & 0xfff]; self.parts.append((p[3], size, at))

    def place(self, address):
        return next(o + address - v for v, s, o in self.parts if v <= address < v + s)

    def at(self, address, size):
        at = self.place(address)
        return self.d[at:at + size]

    def code(self, address, old, new, why):
        at = self.place(address)
        old, new = bytes.fromhex(old), bytes.fromhex(new)
        assert self.d[at:at + len(old)] == old and len(new) == len(old), why
        self.d[at:at + len(new)] = new

    def text(self, start, make, fill):
        """One of the texts in it, found by its start, put in the room of the old one."""
        assert self.d.count(start) == 1, start
        at = self.d.find(start); end = self.d.find(b'\0', at)
        new = make(bytes(self.d[at:end]))
        assert len(new) <= end - at, (start, len(new), end - at)
        self.d[at:end] = new.ljust(end - at, fill)


def page_script(old):
    """What the app adds to every page: without the web store and the translator, with the button."""
    s = old.decode()
    a, b = s.index('  // ---- 4. the Chrome Web Store'), s.index('  // ---- what gx asks of the page')
    s = s[:a] + (here / 'button.js').read_text() + s[b:]
    assert s.count('trAsk(text)') == 1
    return s.replace('trAsk(text)', 'told(text)').encode('ascii')


def program(data, icon):
    p = Program(data)
    # the screen: 3840 x 2160 (the app's own code falls back to 1920 x 1080 if it is refused)
    p.code(0x10004d260, 'be80070000', 'be000f0000', 'width')
    p.code(0x10004d265, 'ba38040000', 'ba70080000', 'height')
    # what Chromium is told of it
    p.code(0x10001e1ac, '4169c080070000', '4169c0000f0000', 'height for its width')
    p.code(0x10001e1e4, '41b980070000', '41b9000f0000', 'width')
    # Chromium's graphics driver leaves the graphics chip's drawing limits at the size of the picture it drew last, and
    # the screen's driver set only some of them: with a page smaller than the screen (1080p, 1440p) now and then only
    # the top left part of a frame was drawn, the rest showed the frame before the last. Three settings it writes
    # twice for every draw (0x90, 0x91, 0x8e) become, the first time, the ones it never set: no limit
    p.code(0x1000f65c9, '49b89000000000000080', '49b88100000000000080', 'window limit, from')
    p.code(0x1000f65e0, '8b00c1e0100b01c704d791000000', 'b8004000406690c704d782000000', 'window limit, to')
    p.code(0x1000f65f2, '48ba8e0000000f000000', '48ba0d00000000400040', 'screen limit, to')
    # a keyboard's keys all go to the page: no shortcuts of a browser
    p.code(0x1000503fb, '89d1', 'eb79', 'shortcuts')
    # no Chromium mark while it starts
    p.code(0x100056b80, '55', 'c3', 'mark')
    # the page's pictures one by one, in order, one per refresh of the screen
    print('even frames:', pacing.put(p), 'bytes')
    # the interface, the picture while it starts, the address from config.ini
    print('start:', start.put(p, (here / 'shell.html').read_text().replace('@HOME@', HOME).encode(), icon, HOME), 'bytes')
    p.text(b'/*\n * Chromium PS5 - what gx adds', page_script, b'\n')
    n = p.d.count(b'chromium-ps5')
    p.d[:] = p.d.replace(b'chromium-ps5', DATA)
    print('data folder renamed in', n, 'places')
    return bytes(p.d)


def bc7(im):
    """A picture as BC7 (mode 6, one line of colours a block), the format of the console's splash pictures."""
    a = np.asarray(im.convert('RGBA'), np.float32)
    h, w, _ = a.shape
    b = a.reshape(h // 4, 4, w // 4, 4, 4).swapaxes(1, 2).reshape(-1, 16, 4)
    lo, hi = b.min(1), b.max(1)
    # the darker and the lighter end along the block's main direction
    c = b - b.mean(1, keepdims=True); g = c.sum(2, keepdims=True)
    flip = (c * g).sum(1) < 0
    e0, e1 = np.where(flip, hi, lo), np.where(flip, lo, hi)
    q0, q1 = (np.clip(np.round((e - 1) / 2), 0, 127).astype(np.uint64) for e in (e0, e1))   # 7 bits and a last one, 1 in all
    r0, r1 = q0.astype(np.float32) * 2 + 1, q1.astype(np.float32) * 2 + 1
    d = r1 - r0
    t = ((b - r0[:, None]) * d[:, None]).sum(2) / np.maximum((d * d).sum(1), 1)[:, None]
    i = np.clip(np.round(t * 15), 0, 15).astype(np.uint64)
    s = i[:, 0] > 7   # the first index has 3 bits: the ends change places if it needs the fourth
    i[s] = 15 - i[s]; q0[s], q1[s] = q1[s].copy(), q0[s].copy()
    low = np.full(len(b), 1 << 6, np.uint64); at = 7
    for ch in range(4):
        for q in (q0, q1): low |= q[:, ch] << np.uint64(at); at += 7
    low |= np.uint64(1) << np.uint64(63)
    high = np.ones(len(b), np.uint64) | i[:, 0] << np.uint64(1); at = 4
    for k in range(1, 16): high |= i[:, k] << np.uint64(at); at += 4
    return np.stack([low, high], 1).astype('<u8').tobytes()


def splash(icon):
    w, h = 3840, 2160
    im = Image.fromarray(start.background(w, h)).convert('RGBA')
    im.alpha_composite(icon.resize((720, 720), Image.LANCZOS), ((w - 720) // 2, 560))
    return im


def main(release, icon, out):
    data = pathlib.Path(release).read_bytes()
    assert hashlib.sha256(data).hexdigest() == RELEASE, 'not the release this was made for (v1.0 build 72)'
    out = pathlib.Path(out) / ID
    zf = zipfile.ZipFile(io.BytesIO(data))
    for n in zf.namelist():
        rel = n.partition('/')[2]
        if not rel or n.endswith('/'): continue
        f = zf.read(n)
        if rel == 'eboot.bin': f = program(f, Image.open(icon))
        elif rel == 'assets/config.ini': f = (here / 'settings.ini').read_bytes()
        elif rel == 'assets/banner.txt': f = b'Voyage PS5\n'
        elif rel == 'sce_sys/icon0.png': f = pathlib.Path(icon).read_bytes()
        elif rel in ('sce_sys/pic0.dds', 'sce_sys/pic1.dds'): f = f[:148] + bc7(splash(Image.open(icon).convert('RGBA')))
        elif rel == 'sce_sys/param.json':
            p = json.loads(f)
            p.update(titleId=ID, contentId=f'UP9000-{ID}_00-VOYAGEPS50000000')
            p['localizedParameters']['en-US']['titleName'] = NAME
            f = json.dumps(p, indent=2).encode()
        to = out / rel
        to.parent.mkdir(parents=True, exist_ok=True)
        to.write_bytes(f)
    (out / 'config.ini').write_text((here / 'config.ini').read_text().replace('@HOME@', HOME))
    print('made', out)


if __name__ == '__main__': main(*sys.argv[1:4])
