"""The screen's driver sets every drawing limit itself: limits_test.py <eboot.bin>. Runs the app's own code for a
draw of the screen after Chromium's driver has drawn a picture of a given size; prints what part of the screen is drawn."""
import struct, sys
from unicorn import *
from unicorn.x86_const import *
import build as B

data = open(sys.argv[1], 'rb').read(); prog = B.Program(data)
STOP, STACK, MEM = 0x200000000, 0x300000000, 0x310000000
W, H = 3840, 2160


def table(u, at, n): return [struct.unpack('<HHI', u.mem_read(at + 8 * i, 8)) for i in range(n)]


def draw():
    """The registers a draw writes, in order: the target's table, then the limits of the draw."""
    u = Uc(UC_ARCH_X86, UC_MODE_64)
    u.mem_map(0x100000000, 0x4a20000); u.mem_map(STOP, 0x1000); u.mem_map(STACK, 0x100000); u.mem_map(MEM, 0x40000)
    for v, size, at in prog.parts:
        if 0x100000000 <= v < 0x104879000: u.mem_write(v, data[at:at + size])
    u.mem_write(STOP, b'\xc3')
    u.mem_write(0x1033118a0, struct.pack('<II', W, H))     # the driver's own idea of the target's size
    # the target's table, from after its vector instructions (the emulator has none; no limit is set before) to its end
    u.mem_write(MEM + 0x2000, struct.pack('<I', 1))      # its first row is counted already
    for r, v in ((UC_X86_REG_RSP, STACK + 0x80000), (UC_X86_REG_RDI, MEM), (UC_X86_REG_RSI, MEM + 0x2000), (UC_X86_REG_RDX, 0),
                 (UC_X86_REG_RCX, 0x1033118a0), (UC_X86_REG_RAX, 0x1033118a4)): u.reg_write(r, v)
    u.emu_start(0x1000f6527 - 10, 0x1000f6607, count=100000)
    assert u.reg_read(UC_X86_REG_RIP) == 0x1000f6607
    n, = struct.unpack('<I', u.mem_read(MEM + 0x2000, 4)); first = table(u, MEM, n)
    # the later part of the draw: its own target mask and general limit
    state, out, fp = MEM + 0x10000, MEM + 0x20000, STACK + 0x80000
    u.mem_write(state + 0x4b8, struct.pack('<II', 0x80000000, W | H << 16)); u.mem_write(state + 0x21c, struct.pack('<I', 15))
    u.mem_write(fp - 0x40, struct.pack('<Q', state)); u.mem_write(fp - 0xa8, struct.pack('<Q', out - 0x6800))
    for r, v in ((UC_X86_REG_RBP, fp), (UC_X86_REG_RSP, fp - 0x1000), (UC_X86_REG_RSI, out)): u.reg_write(r, v)
    u.emu_start(0x1000f4a03, 0x1000f4c76, count=100000)
    assert u.reg_read(UC_X86_REG_RIP) == 0x1000f4c76
    later = table(u, out, u.reg_read(UC_X86_REG_RDX) + 1)
    return first, later


def drawn(first, later, left):
    regs = dict(left)
    for r, zero, v in first + later: assert zero == 0; regs[r] = v
    xy = lambda v: (v & 0x7fff, v >> 16 & 0x7fff)
    x0 = y0 = 0; x1, y1 = W, H
    for a, b in ((0x0c, 0x0d), (0x81, 0x82), (0x90, 0x91)):
        x0, y0 = max(x0, xy(regs[a])[0]), max(y0, xy(regs[a])[1]); x1, y1 = min(x1, xy(regs[b])[0]), min(y1, xy(regs[b])[1])
    return (x0, y0, max(x0, x1), max(y0, y1)), regs


first, later = draw()
print(len(first), 'settings for the target,', len(later), 'for the draw')
ok = True
for name, w, h in (('1080p', 1920, 1088), ('1440p', 2560, 1440), ('4K', 3840, 2176), ('a small one', 64, 64)):
    left = {0x0c: 0, 0x0d: w | h << 16, 0x81: 0, 0x82: w | h << 16, 0x90: 0x80000000, 0x91: 0x40004000, 0x8e: 15}
    area, regs = drawn(first, later, left); full = area == (0, 0, W, H); ok &= full
    print(f'after a picture of {name}: drawn {area}', 'the whole screen' if full else 'ONLY A PART')
assert regs[0x8e] == 15 and regs[0x91] == W | H << 16 and regs[0x90] == 0x80000000
print('all right' if ok else 'NOT RIGHT'); sys.exit(not ok)
