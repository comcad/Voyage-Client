"""The start of the app, its own code run in an emulator: start_test.py <eboot.bin> [picture.png]."""
import struct, sys
import numpy as np
from PIL import Image
from unicorn import *
from unicorn.x86_const import *
import build as B, start as S

data = open(sys.argv[1], 'rb').read(); prog = B.Program(data)
STOP, IMPORT, STACK, MEM = 0x200000000, 0x200001000, 0x300000000, 0x310000000
R = lambda n: globals()['UC_X86_REG_' + n]
good = True


def check(name, ok, more=''):
    global good
    good &= bool(ok); print('ok  ' if ok else 'FAIL', name, more)


class App:
    """The program in memory, with the few functions of the system that the start uses played here."""
    def __init__(self, files=None):
        u = self.u = Uc(UC_ARCH_X86, UC_MODE_64); self.files = files or {}; self.open = {}; self.log = []
        u.mem_map(0x100000000, 0x4a20000); u.mem_map(STOP, 0x10000); u.mem_map(STACK, 0x100000); u.mem_map(MEM, 0x900000)
        for v, size, at in prog.parts:
            if 0x100000000 <= v < 0x104879000: u.mem_write(v, data[at:at + size])
        u.mem_write(STOP, b'\xc3' * 0x10000)
        slots = {0x10316ca60: self.fopen, 0x10316ca68: self.fgets, 0x10316ca70: self.fclose, 0x10316ca28: self.strchr, 0x10316c9e8: self.strlen,
                 0x10316ca00: self.memmove, 0x10316c9f8: self.snprintf, 0x10316ca10: self.strcmp}
        self.at = {}
        for i, (slot, f) in enumerate(slots.items()): u.mem_write(slot, struct.pack('<Q', IMPORT + 16 * i)); self.at[IMPORT + 16 * i] = f
        u.mem_write(S.LOG, b'\xc3'); self.at[S.LOG] = self.gxlog
        for a in self.at: u.hook_add(UC_HOOK_CODE, self.called, None, a, a)
    def s(self, a):
        b = bytes(self.u.mem_read(a, 1024)); return b[:b.index(0)]
    def a(self, *names): return [self.u.reg_read(R(n)) for n in names]
    def called(self, u, at, size, _):
        assert u.reg_read(R('RSP')) % 16 == 8, 'stack'
        v = self.at[at]()
        for r in ('RCX', 'RDX', 'RSI', 'RDI', 'R8', 'R9', 'R10', 'R11'): u.reg_write(R(r), 0xdeaddeaddead)
        u.reg_write(R('RAX'), v or 0)
    def fopen(self):
        path, mode = map(self.s, self.a('RDI', 'RSI')); assert mode == b'r', mode
        if path.decode() not in self.files: return 0
        h = 0x1000 + len(self.open) * 16; self.open[h] = self.files[path.decode()].splitlines(True); return h
    def fgets(self):
        to, n, h = self.a('RDI', 'RSI', 'RDX')
        if not self.open[h]: return 0
        self.u.mem_write(to, self.open[h].pop(0)[:n - 1] + b'\0'); return to
    def fclose(self): self.open[self.a('RDI')[0]] = None
    def strchr(self):
        a, c = self.a('RDI', 'RSI'); i = self.s(a).find(bytes([c & 255])); return a + i if i >= 0 else 0
    def strlen(self): return len(self.s(self.a('RDI')[0]))
    def memmove(self):
        to, a, n = self.a('RDI', 'RSI', 'RDX'); self.u.mem_write(to, bytes(self.u.mem_read(a, n))); return to
    def strcmp(self): a, b = map(self.s, self.a('RDI', 'RSI')); return int(a != b)
    def snprintf(self):
        to, n, f, v = self.a('RDI', 'RSI', 'RDX', 'RCX'); f = self.s(f).decode()
        cut = {'%s': None, '%.47s': 47, '%.399s': 399, 'http://%s': None}[f]
        self.u.mem_write(to, (f[:f.index('%')].encode() + self.s(v)[:cut])[:n - 1] + b'\0')
    def gxlog(self): f, v, n = self.a('RDX', 'RCX', 'R8'); self.log.append((self.s(f).decode(), self.s(v).decode() if b'%s' in self.s(f) else '', n & 0xffffffff))
    def run(self, begin, end, **regs):
        fp = STACK + 0x80000
        for k, v in dict(dict(RBP=fp, RSP=fp - 0x400), **regs).items(): self.u.reg_write(R(k), v)
        self.u.emu_start(begin, end); assert self.u.reg_read(R('RIP')) == end, hex(self.u.reg_read(R('RIP')))
    def call(self, f, **regs):
        sp = STACK + 0x80000 - 8; self.u.mem_write(sp, struct.pack('<Q', STOP)); self.run(f, STOP, RSP=sp, **regs); return self.u.reg_read(R('RAX'))
    def boot(self):
        """The config files are read, by the app's own list of them."""
        list_ = prog.d.find(struct.pack('<Q', 0x10187b895))      # /data/.../config.ini, the first
        paths = [struct.unpack_from('<Q', prog.d, list_ + 24 * i)[0] for i in range(4)]
        self.u.mem_write(MEM, struct.pack('<5Q', *paths, 0)); self.paths = [self.s(p).decode() for p in paths]
        self.run(0x10000ed19, 0x10000f012, R15=MEM)
    def setting(self, key):
        self.u.mem_write(MEM + 0x100, key.encode() + b'\0'); v = self.call(S.CFG, RDI=MEM + 0x100, RSI=0); return self.s(v).decode() if v else None
    def first(self):
        """What the first page opens, and what the interface is told."""
        url = self.call(S.CFG, RDI=S.KEY, RSI=0)
        self.run(0x10001d0fc, 0x10001d147, RDX=url, RDI=3840, RSI=2160, RSP=STACK + 0x70008)
        return self.s(0x103ff5710).decode(), self.s(self.call(S.CFG, RDI=S.KEY, RSI=S.USUAL)).decode()


DATA, APP, OWN = '/data/voyage-ps5tv/config.ini', '/app0/config.ini', '/app0/assets/config.ini'
here = B.here; own = (here / 'settings.ini').read_bytes(); made = (here / 'config.ini').read_bytes().replace(b'@HOME@', B.HOME.encode())
a = App({OWN: own, APP: made}); a.boot()
print('files, the first counts:', *a.paths); check('the files of the app', a.paths[0] == DATA and a.paths[2:] == [APP, OWN], a.log)
check('as installed', a.first() == (B.HOME, B.HOME) and a.setting('view.width') == '3840' and a.setting('run') == 'browser' and a.setting('screen.even') == '1')
for text, want in ((b'url = http://192.168.1.50:3000\n', 'http://192.168.1.50:3000'), (b'url=192.168.1.50:3000\r\n', 'http://192.168.1.50:3000'), (b'\xef\xbb\xbf# a note\r\nurl = my.server:81/ # mine\r\n', 'http://my.server:81/'),
                   (b'url = https://10.0.0.2/', 'https://10.0.0.2/'), (b'url =\n', B.HOME), (b'', B.HOME)):
    a = App({OWN: own, APP: text}); a.boot(); first, told = a.first()
    page = told if '://' in told else 'http://' + told if told else B.HOME      # as shell.html reads it
    check(f'{text!r}', first == page == want and a.setting('view.height') == '2160', f'opens {first}, told {told!r}')
a = App({OWN: own, APP: made, DATA: b'url = http://1.2.3.4\nview.width = 1280\n'}); a.boot()
check('/data comes before the app\'s folder, the rest stays', a.first()[0] == 'http://1.2.3.4' and a.setting('view.width') == '1280' and a.setting('view.height') == '2160', [(x[1], x[2]) for x in a.log])
n, = struct.unpack('<I', a.u.mem_read(S.COUNT, 4)); check('room for more settings', n < 40, n)
a = App(); a.boot(); check('no file at all', a.first() == (B.HOME, B.HOME) and [x[0] for x in a.log] == ['no config.ini found: defaults'])

# the interface's page, and the picture behind it
size = [struct.unpack('<I', prog.at(x, 4))[0] for x in (0x10001d296, 0x10001d29d, 0x10001d319)]
page = bytes(prog.at(S.PAGE, size[1])); check('the page is whole', size == [len(page) - 1, len(page), len(page)] and page.rstrip().endswith(b'</html>') and b'@HOME@' not in page and b'\0' not in page, size[1])
a = App(); fb = MEM + 0x10000; a.u.mem_write(S.SCREEN, struct.pack('<Q', fb)); a.u.mem_write(MEM + 0x1000, b'Starting Chromium\0')
loading, y0, y1 = MEM, MEM + 0x800, MEM + 0x900
a.call(S.ROOM, RDI=loading, RSI=MEM + 0x1000, RDX=y0, RCX=y1)
rows = struct.unpack('<i', a.u.mem_read(y0, 4)) + struct.unpack('<i', a.u.mem_read(y1, 4)); check('all rows are sent to the screen', rows == (0, 1080), rows)
got = np.frombuffer(a.u.mem_read(fb, 1920 * 1080 * 4), np.uint8).reshape(1080, 1920, 4)
want = np.asarray(B.splash(Image.open(here / '../assets/icon0.png').convert('RGBA')).convert('RGB').resize((1920, 1080), Image.BOX), np.int16)
d = np.abs(got[..., :3].astype(np.int16) - want); inside = d[280:640, 780:1140].copy(); d[280:640, 780:1140] = 0
check('it is the console\'s splash picture', d.max() <= 2 and inside.mean() < 6 and (got[..., 3] == 255).all(), f'around the icon at most {d.max()} off, in it {inside.mean():.1f} of 255')
check('nothing is written past it', bytes(a.u.mem_read(fb + 1920 * 1080 * 4, 64)) == bytes(64))
if len(sys.argv) > 2: Image.fromarray(got[..., :3]).save(sys.argv[2])
a.u.mem_write(fb, bytes(64)); a.call(S.ROOM, RDI=loading, RSI=MEM + 0x1000, RDX=y0, RCX=y1)
check('later calls draw nothing', bytes(a.u.mem_read(fb, 64)) == bytes(64) and bytes(a.u.mem_read(y1, 4)) == bytes(4))
print('all right' if good else 'NOT RIGHT'); sys.exit(not good)
