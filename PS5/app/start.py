"""The start: a picture in place of the texts ("Starting Chromium"), and the address from the config file.

  picture   in the room of the drawing of the start screen: the console's own splash picture once more, so that nothing
            changes on the screen until the game is there. Its icon is kept behind the interface's page (shell.html),
            which needs far less than the room of the old one.
  files     every config.ini there is gets read, not only the first: what stands in an earlier one counts
  address   "url" without http:// or https:// gets http://; none at all: the usual one"""
import re, struct
import keystone
import numpy as np
from PIL import Image

ROOM, END = 0x100056060, 0x100056503
SCREEN, CFG, LOG, LOGFMT, LEVELS = 0x10444ed20, 0x10000e620, 0x100018160, 0x1018b42ce, 0x103311490
OPEN, MODE, COUNT = 0x10316ca60, 0x1018ebb6d, 0x103c909f8
PAGE, PAGEROOM = 0x101933320, 0x255e0
AS_IS, KEY, WITH_HTTP, USUAL = 0x1018ad1b1, 0x1018b4552, 0x1018b4556, 0x101923821
W, H, ICON, LEFT, TOP = 1920, 1080, 360, 780, 280
INNER, OUTER = (29, 42, 77), (7, 11, 24)      # the splash picture's colours (build.py)

SOURCE = f'''
picture:
    mov dword ptr [rcx], 0
    mov dword ptr [rdx], 0
    cmp byte ptr [rdi], 0
    jne picture_out
    mov byte ptr [rdi], 1
    mov dword ptr [rdi + 4], 0xbf800000
    mov byte ptr [rdi + 8], 0
    mov dword ptr [rcx], {H}
    mov r8, qword ptr [rip + @SCREEN@]
    lea r11, [rip + @DATA@]
    movaps xmm4, xmmword ptr [r11]
    movaps xmm5, xmmword ptr [r11 + 16]
    xor r9d, r9d
picture_row:
    xorps xmm3, xmm3
    cvtsi2ss xmm3, r9d
    subss xmm3, dword ptr [r11 + 32]
    mulss xmm3, dword ptr [r11 + 36]
    mulss xmm3, xmm3
    xor r10d, r10d
picture_dot:
    xorps xmm1, xmm1
    cvtsi2ss xmm1, r10d
    subss xmm1, dword ptr [r11 + 40]
    mulss xmm1, dword ptr [r11 + 44]
    mulss xmm1, xmm1
    addss xmm1, xmm3
    sqrtss xmm1, xmm1
    minss xmm1, dword ptr [r11 + 48]
    shufps xmm1, xmm1, 0
    mulps xmm1, xmm5
    addps xmm1, xmm4
    cvtps2dq xmm1, xmm1
    packssdw xmm1, xmm1
    packuswb xmm1, xmm1
    movd dword ptr [r8 + r10*4], xmm1
    inc r10d
    cmp r10d, {W}
    jne picture_dot
    add r8, {W * 4}
    inc r9d
    cmp r9d, {H}
    jne picture_row
    mov r8, qword ptr [rip + @SCREEN@]
    add r8, {(TOP * W + LEFT) * 4}
    lea rsi, [r11 + {64 + 1024}]
    mov r9d, {ICON}
icon_row:
    xor r10d, r10d
icon_dot:
    movzx eax, byte ptr [rsi + r10]
    mov eax, dword ptr [r11 + rax*4 + 64]
    mov dword ptr [r8 + r10*4], eax
    inc r10d
    cmp r10d, {ICON}
    jne icon_dot
    add rsi, {ICON}
    add r8, {W * 4}
    dec r9d
    jne icon_row
picture_out:
    ret

next_file:
    lea rax, [rip + @LEVELS@]
    cmp dword ptr [rax + 4], 2
    ja next_open
    mov rcx, qword ptr [rbx]
    mov r8d, dword ptr [rbp - 0x68]
    lea rdx, [rip + @LOGFMT@]
    mov edi, 1
    mov esi, 2
    xor eax, eax
    call {LOG}
next_open:
    mov r15, qword ptr [rbp - 0x80]
    mov r14, qword ptr [rip + @OPEN@]
    lea rbx, [rip + @MODE@]
    jmp 0x10000ed50

last_file:
    mov eax, dword ptr [rip + @COUNT@]
    test eax, eax
    jg last_some
    jmp 0x10000ef8b
last_some:
    jmp 0x10000f012

setting:
    mov rdi, r12
    xor esi, esi
    call {CFG}
    test rax, rax
    jne setting_known
    mov eax, dword ptr [rip + @COUNT@]
    jmp 0x10000ef12
setting_known:
    jmp 0x10000edb6

address:
    mov rax, rcx
address_look:
    mov edx, dword ptr [rax]
    test dl, dl
    je address_bare
    cmp dl, 47
    je address_bare
    and edx, 0xffffff
    cmp edx, 0x2f2f3a
    je address_whole
    inc rax
    jmp address_look
address_bare:
    lea rdx, [rip + @WITH_HTTP@]
    ret
address_whole:
    lea rdx, [rip + @AS_IS@]
    ret
'''


def assemble(source, room, places, labels):
    """The code for its room, with the addresses of things in it, and where the named parts begin."""
    ks = keystone.Ks(keystone.KS_ARCH_X86, keystone.KS_MODE_64)
    marks, text = {}, source
    for i, (name, address) in enumerate(places.items()):
        marks[0x7a5a5a00 + i] = address
        text = text.replace(f'@{name}@', str(0x7a5a5a00 + i))
    b = bytearray(ks.asm(text, room)[0])
    for mark, address in marks.items():
        m, at = struct.pack('<i', mark), 0
        while (at := b.find(m, at)) >= 0: struct.pack_into('<i', b, at, address - (room + at + 4)); at += 4
    assert b'\x5a\x5a\x7a' not in b
    starts = {}
    for name in labels:   # a label's place: what a call of it at the end says
        probe = ks.asm(text + f'\ncall {name}', room)[0]
        starts[name] = room + len(probe) + struct.unpack('<i', bytes(probe[-4:]))[0]
    return bytes(b), starts


def background(w, h):
    """The splash picture without the icon."""
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    t = np.clip(np.hypot((x - w / 2) / w, (y - h * .42) / h) * 1.5, 0, 1)[..., None]
    return (np.array(INNER) * (1 - t) + np.array(OUTER) * t).round().astype(np.uint8)


def data(icon):
    """What the picture is drawn from: numbers, the icon's 256 colours, its dots."""
    im = icon.convert('RGBA').resize((ICON, ICON), Image.LANCZOS)
    under = Image.fromarray(background(W, H)[TOP:TOP + ICON, LEFT:LEFT + ICON]).convert('RGBA')
    under.alpha_composite(im)
    im = under.convert('RGB').quantize(256, Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
    colours = np.full((256, 4), 255, np.uint8); p = np.array(im.getpalette(), np.uint8).reshape(-1, 3); colours[:len(p), :3] = p
    step = [1.5 * (b - a) for a, b in zip(INNER, OUTER)]
    numbers = struct.pack('<4f4f5f12x', *INNER, 255, *step, 0, H * .42, 1 / H, W / 2, 1 / W, 1 / 1.5)
    assert len(numbers) == 64
    return numbers + colours.tobytes() + np.asarray(im, np.uint8).tobytes()


def put(p, page, icon, usual):
    jump = lambda here, to, size, op=b'\xe9': (op + struct.pack('<i', to - here - 4 - len(op))).hex() + '90' * (size - 4 - len(op))
    lea = lambda here, to: struct.pack('<i', to - here - 7).hex()
    # the interface's page, its length, and behind it what the picture is drawn from
    picture = data(icon); behind = len(page) + 15 & ~15
    while (PAGE + behind) % 16: behind += 1
    assert behind + len(picture) <= PAGEROOM, 'no room for the picture'
    at = p.place(PAGE)
    assert p.d[at:at + 15] == b'<!doctype html>' and p.d[at + PAGEROOM] == 0
    p.d[at:at + PAGEROOM] = page.ljust(behind, b'\n') + picture.ljust(PAGEROOM - behind, b'\0')
    for where, op, old in ((0x10001d293, '4881f9', PAGEROOM - 1), (0x10001d29c, 'b9', PAGEROOM), (0x10001d316, '4981fc', PAGEROOM)):
        p.code(where, op + struct.pack('<I', old).hex(), op + struct.pack('<I', len(page) + old - PAGEROOM).hex(), 'page length')
    places = dict(SCREEN=SCREEN, DATA=PAGE + behind, LEVELS=LEVELS, LOGFMT=LOGFMT, OPEN=OPEN, MODE=MODE, COUNT=COUNT, WITH_HTTP=WITH_HTTP, AS_IS=AS_IS)
    code, to = assemble(SOURCE, ROOM, places, ('picture', 'next_file', 'last_file', 'setting', 'address'))
    assert to['picture'] == ROOM and ROOM + len(code) <= END, hex(len(code))
    p.code(ROOM, bytes(p.at(ROOM, len(code))).hex(), code.hex(), 'room')
    # config files
    p.code(0x10000efe5, '488d05a4243003' '83780402' '7720', jump(0x10000efe5, to['next_file'], 13), 'the next file')
    p.code(0x10000ed57, '0f842e020000', jump(0x10000ed57, to['last_file'], 6, b'\x0f\x84'), 'no more files')
    p.code(0x10000ef0c, '8b05e61ac803', jump(0x10000ef0c, to['setting'], 6), 'a setting')
    # the address; the interface hears it in place of the translator's, which it has no use for
    for here in (0x10001d104, 0x10001d111):
        p.code(here, '488d0d' + lea(here, 0x1018d1079), '488d0d' + lea(here, USUAL), 'usual address')
    p.code(0x10001d133, '488d15' + lea(0x10001d133, AS_IS), jump(0x10001d133, to['address'], 7, b'\xe8'), 'address')
    assert p.place(KEY) == p.d.find(b'translate.url\0') and p.place(USUAL) == p.d.find(b'https://translate.googleapis.com/translate_a/t\0')
    p.text(b'translate.url\0', lambda _: b'url\0http://%s', b'\0')
    p.text(b'https://translate.googleapis.com/translate_a/t', lambda _: usual.encode(), b'\0')
    return len(code)
