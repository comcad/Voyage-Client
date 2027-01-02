"""Runs the changed parts of the app in an emulator: pacing_test.py <eboot.bin>."""
import random, struct, sys
from unicorn import *
from unicorn.x86_const import *
import pacing as P, build as B

data = open(sys.argv[1], 'rb').read(); prog = B.Program(data)
STOP, IMPORT, STACK, MSG = 0x200000000, 0x200001000, 0x300000000, 0x310000000
TAB0, TAB1 = P.TABS, P.TABS + P.TAB


class App:
    def __init__(self, even=1):
        u = self.u = Uc(UC_ARCH_X86, UC_MODE_64); self.even = even
        u.mem_map(0x100000000, 0x4a20000); u.mem_map(STOP, 0x10000); u.mem_map(STACK, 0x100000); u.mem_map(MSG, 0x10000)
        for v, size, at in prog.parts:
            if 0x100000000 <= v < 0x104879000: u.mem_write(v, data[at:at + size])
        u.mem_write(STOP, b'\xc3' * 0x10000)
        for slot in (P.LOCK, P.UNLOCK): u.mem_write(slot, struct.pack('<Q', IMPORT))
        self.acks, self.freed = [], []
        for f in (P.SENDF, P.FREE, P.CFG): u.mem_write(f, b'\xc3'); u.hook_add(UC_HOOK_CODE, self.mock, None, f, f)
        for t in (TAB0, TAB1): u.mem_write(t, struct.pack('<I', 2))
    def mock(self, u, at, size, _):
        r = u.reg_read
        assert r(UC_X86_REG_RSP) % 16 == 8, 'stack'
        if at == P.SENDF:
            s = lambda a: bytes(u.mem_read(a, 40)).split(b'\0')[0].decode()
            assert r(UC_X86_REG_RSI) & 0xffffffff == 0 and r(UC_X86_REG_RAX) & 255 == 0
            self.acks.append((r(UC_X86_REG_RDI), s(r(UC_X86_REG_RDX)), s(r(UC_X86_REG_RCX)), r(UC_X86_REG_R8)))
        elif at == P.FREE:
            if r(UC_X86_REG_RDI): self.freed.append(r(UC_X86_REG_RDI))
        else:
            assert bytes(u.mem_read(r(UC_X86_REG_RDI), 12)) == b'screen.even\0' and r(UC_X86_REG_RSI) == 1
            u.reg_write(UC_X86_REG_RAX, self.even); return
        for x in (UC_X86_REG_RAX, UC_X86_REG_RCX, UC_X86_REG_RDX, UC_X86_REG_RSI, UC_X86_REG_RDI, UC_X86_REG_R8, UC_X86_REG_R9, UC_X86_REG_R10, UC_X86_REG_R11): u.reg_write(x, 0xdeaddeaddead)
    def run(self, start, stop, **regs):
        u = self.u; fp, sp = STACK + 0x80000, STACK + 0x70000
        keep = {k: random.getrandbits(60) for k in ('RBX', 'R12', 'R13', 'R14', 'R15')}; keep.update(RBP=fp, RSP=sp); keep.update(regs)
        for k, v in keep.items(): u.reg_write(globals()['UC_X86_REG_' + k], v)
        u.emu_start(start, stop, count=100000)
        assert u.reg_read(UC_X86_REG_RIP) == stop, hex(u.reg_read(UC_X86_REG_RIP))
        for k in ('RBX', 'R12', 'R13', 'R14', 'R15', 'RBP', 'RSP'): assert u.reg_read(globals()['UC_X86_REG_' + k]) == keep[k], k
    def picture(self, tab, pic, w, h, stamp, cast=1, face=0):
        """A picture comes: the io thread's own code around the two changed places."""
        u = self.u; fp = STACK + 0x80000
        t = f'","metadata":{{"offsetTop":0,"pageScaleFactor":1,"timestamp":{stamp}}},"sessionId":{cast}}}'.encode() + b'\0'
        u.mem_write(MSG, t); u.mem_write(fp - 0x30, struct.pack('<Q', tab))
        u.reg_write(UC_X86_REG_R8, cast)
        self.run(0x100021466, 0x100021481, RBX=MSG, R14=face)
        u.mem_write(fp - 0x980, struct.pack('<i', w)); u.mem_write(fp - 0x3f0, struct.pack('<i', h))
        self.run(0x100021604, 0x100021637, R13=tab, R15=pic, R14=face)
        old = struct.unpack('<Q', u.mem_read(fp - 0x38, 8))[0]
        if old: self.freed.append(old)
    def refresh(self, tab=TAB1):
        """The screen asks for the next one: what is shown then (picture, width, height, number)."""
        self.run(0x100023bdd, 0x100023bea)
        return struct.unpack('<QiiQ', self.u.mem_read(tab + P.PIC, 24))


# 1: acknowledgements and the time
a = App()
a.picture(TAB1, 1001, 1928, 1088, '1798854683.5')
assert [x[1:] for x in a.acks] == [('Page.screencastFrameAck', '"sessionId":%ld', 1)] * 3 and {x[0] for x in a.acks} == {TAB1}, a.acks
T = lambda: struct.unpack('<Q', a.u.mem_read(P.DATA, 8))[0]
assert T() == 1798854683500000
for s, v in (('1798854683.540265', 1798854683540265), ('1798854684', 1798854684000000), ('1798854684.0000019', 1798854684000001)):
    a.picture(TAB1, 1002, 9, 9, s); assert T() == v, (s, T())
assert len(a.acks) == 6
a.picture(TAB1, 1003, 9, 9, '1798854685.1', cast=2); assert len(a.acks) == 9      # a new cast
a.picture(TAB0, 1, 3848, 2168, '1798854685.2', face=1); assert len(a.acks) == 10  # the interface: as before
a.picture(TAB0, 2, 3848, 2168, '1798854685.3', face=1)
assert struct.unpack('<QiiQ', a.u.mem_read(TAB0 + P.PIC, 24)) == (2, 3848, 2168, 2) and a.freed[-1] == 1

# 2: order, sizes, a picture too late, the clock put back, a closed tab, a full line; every picture is given back once
a = App(); now = 1798854683.0
a.picture(TAB1, 10, 8, 8, now); assert a.refresh()[0] == 10
a.picture(TAB1, 12, 12, 7, now + .032); a.picture(TAB1, 11, 11, 6, now + .016)
assert a.refresh() == (11, 11, 6, 2) and a.refresh() == (12, 12, 7, 3) and a.refresh() == (12, 12, 7, 3) and a.freed == [10, 11]
a.picture(TAB1, 13, 8, 8, now + .02); assert a.freed[-1] == 13 and a.refresh()[0] == 12
a.picture(TAB1, 14, 8, 8, now - 3600); assert a.refresh()[0] == 14
a.picture(TAB1, 15, 8, 8, now - 3599); a.u.mem_write(TAB1 + P.PIC, bytes(8)); a.freed.append(14); a.refresh(); assert a.freed[-1] == 15
a = App(); a.picture(TAB1, 1, 8, 8, now); a.refresh()
for i in range(2, 14): a.picture(TAB1, i, 8, 8, f'{now + i / 60:.6f}')
assert a.freed == [2, 3, 4, 5]
shown = [a.refresh()[0] for _ in range(40)]; assert shown[:3] == [11, 12, 13] and sorted(a.freed + [13]) == list(range(1, 14)), (shown, a.freed)
a = App(even=0); a.picture(TAB1, 1, 8, 8, now); a.refresh(); a.picture(TAB1, 2, 8, 8, now + .1); a.picture(TAB1, 3, 8, 8, now + .2); assert a.refresh()[0] == 3
print('acknowledgements, order, line: right')

# 3: a minute of a game at 60 pictures a second on a 59.94 Hz screen, with the browser's unevenness
def minute(even, jitter, seed=7):
    r = random.Random(seed); a = App(even); N = 3600; come = []
    for i in range(N):
        come.append((i / 60 + .012 + r.random() * jitter, i))
    come.sort(); k = 0; steps = []; wait = []
    for v in range(int(60 * 59.94)):
        t = v / 59.94 + .0001
        while k < N and come[k][0] <= t:
            at, i = come[k]; a.picture(TAB1, i + 1, 8, 8, f'{now + i / 60:.6f}'); k += 1
        p = a.refresh()[0]
        if p: steps.append(p); wait.append(t - (p - 1) / 60)
    d = [y - x for x, y in zip(steps, steps[1:])]
    assert len(set(a.freed)) == len(a.freed)
    return dict(repeated=d.count(0), skipped=sum(x - 1 for x in d if x > 1), backwards=sum(x < 0 for x in d), ms_behind=round(1000 * sum(wait) / len(wait), 1))
for j in (.004, .010, .020, .030):
    print(f'{j * 1000:.0f} ms uneven:', 'before', minute(0, j), ' now', minute(1, j))
