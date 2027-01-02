"""Even frames: the small program put into the app, in the room of the Chromium mark it no longer draws.

Chromium draws by a clock of its own and hands its pictures over in bunches, now and then in the wrong order, and
the app showed the newest only: of two that came between two refreshes of the screen one was never seen, and the
refresh after showed the last one again. Chromium also left pictures out whenever two were on their way. Here:
  ack     lets four be on their way (two more acknowledgements with a tab's first picture) and notes when a picture was taken
  arrive  puts a picture of the page into a line, by the time it was taken, in place of showing it at once
  step    once per refresh of the screen: the next one of the line is shown; a line that stays too long is shortened
screen.even in config.ini: how many may wait (1), 0: the newest at once, as before."""
import struct
import keystone

ROOM, END = 0x100056b90, 0x100057050
TABS, TAB = 0x103ff6500, 0x10c0
DATA = TABS + 11 * TAB + 0x200        # inside the twelfth tab, which this app never opens
LOCK, UNLOCK = 0x10316c9b8, 0x10316c9d0   # where the program keeps the addresses of these
SENDF, FREE, CFG = 0x10002c1c0, 0x100019bd0, 0x10000e690
METHOD, FORMAT = 0x1018912a9, 0x1018ad5e7
# a tab: its picture, its size, its number
PIC, SIZE, NUMBER = 0x10a8, 0x10b0, 0x10b8
# DATA: time of the picture at hand, of the last one shown, how many wait, for how long too many, the setting, casts, the line
TIME, LAST, COUNT, OVER, EVEN, CASTS, LINE = 0, 8, 0x10, 0x14, 0x18, 0x20, 0x60

SOURCE = f'''
ack:
    push rbp
    mov rbp, rsp
    push r12
    push r13
    push r14
    push r15
    lea r15, [rip + @DATA@]
    mov r12, rdi
    mov r13, r8
    xor eax, eax
    call {SENDF}
    test r14b, 1
    jne ack_time
    lea rcx, [rip + @TABS@]
    mov rax, r12
    sub rax, rcx
    xor edx, edx
    mov ecx, {TAB}
    div ecx
    cmp eax, 11
    jae ack_time
    lea rcx, [r15 + rax*4 + {CASTS}]
    cmp qword ptr [r12 + {PIC}], 0
    je ack_more
    cmp dword ptr [rcx], r13d
    je ack_time
ack_more:
    mov dword ptr [rcx], r13d
    mov r14d, 2
ack_again:
    mov rdi, r12
    xor esi, esi
    lea rdx, [rip + @METHOD@]
    lea rcx, [rip + @FORMAT@]
    mov r8, r13
    xor eax, eax
    call {SENDF}
    dec r14d
    jne ack_again
ack_time:
    movabs rdx, {int.from_bytes(b'timestam', 'little')}
    mov rax, rbx
ack_look:
    cmp byte ptr [rax], 0
    je ack_none
    cmp qword ptr [rax], rdx
    je ack_found
    inc rax
    jmp ack_look
ack_none:
    inc qword ptr [r15 + {TIME}]
    jmp ack_out
ack_found:
    add rax, 11
    xor ecx, ecx
    xor edi, edi
    mov edx, 6
ack_digit:
    movzx esi, byte ptr [rax]
    inc rax
    cmp esi, 46
    jne ack_number
    inc edi
    jmp ack_digit
ack_number:
    sub esi, 48
    cmp esi, 9
    ja ack_pad
    test edi, edi
    je ack_take
    test edx, edx
    je ack_digit
    dec edx
ack_take:
    imul rcx, rcx, 10
    add rcx, rsi
    jmp ack_digit
ack_pad:
    test edx, edx
    je ack_store
    imul rcx, rcx, 10
    dec edx
    jmp ack_pad
ack_store:
    mov qword ptr [r15 + {TIME}], rcx
ack_out:
    pop r15
    pop r14
    pop r13
    pop r12
    pop rbp
    ret

arrive:
    lea r11, [rip + @DATA@]
    shl rcx, 32
    mov edx, edx
    or rcx, rdx
    mov r9, qword ptr [r11 + {TIME}]
    test r8b, 1
    jne arrive_show
    cmp qword ptr [rdi + {PIC}], 0
    je arrive_first
    cmp dword ptr [r11 + {EVEN}], 0
    je arrive_first
    mov rdx, qword ptr [r11 + {LAST}]
    sub rdx, r9
    jb arrive_line
    cmp rdx, 1000000
    jae arrive_line
    mov rax, rsi
    ret
arrive_line:
    xor eax, eax
    mov r10d, dword ptr [r11 + {COUNT}]
    cmp r10d, 8
    jb arrive_place
    mov rax, qword ptr [r11 + {LINE} + 8]
    push rdi
    push rsi
    push rcx
    lea rdi, [r11 + {LINE}]
    lea rsi, [r11 + {LINE} + 32]
    mov ecx, 28
    rep movsq
    pop rcx
    pop rsi
    pop rdi
    mov r10d, 7
arrive_place:
    lea edx, [r10 + 1]
    mov dword ptr [r11 + {COUNT}], edx
    shl r10d, 5
    lea rdx, [r11 + r10 + {LINE}]
    lea r11, [r11 + {LINE}]
arrive_back:
    cmp rdx, r11
    je arrive_put
    cmp qword ptr [rdx - 8], r9
    jbe arrive_put
    mov r10, qword ptr [rdx - 32]
    mov qword ptr [rdx], r10
    mov r10, qword ptr [rdx - 24]
    mov qword ptr [rdx + 8], r10
    mov r10, qword ptr [rdx - 16]
    mov qword ptr [rdx + 16], r10
    mov r10, qword ptr [rdx - 8]
    mov qword ptr [rdx + 24], r10
    sub rdx, 32
    jmp arrive_back
arrive_put:
    mov qword ptr [rdx], rdi
    mov qword ptr [rdx + 8], rsi
    mov qword ptr [rdx + 16], rcx
    mov qword ptr [rdx + 24], r9
    ret
arrive_first:
    mov qword ptr [r11 + {LAST}], r9
arrive_show:
    mov rax, qword ptr [rdi + {PIC}]
    mov qword ptr [rdi + {PIC}], rsi
    mov qword ptr [rdi + {SIZE}], rcx
    inc qword ptr [rdi + {NUMBER}]
    ret

step:
    push rbp
    mov rbp, rsp
    push rbx
    push r12
    sub rsp, 16
    mov r12, rdi
    lea rbx, [rip + @DATA@]
    movabs rax, {int.from_bytes(b'screen.e', 'little')}
    mov qword ptr [rsp], rax
    mov dword ptr [rsp + 8], {int.from_bytes(b'ven', 'little')}
    mov rdi, rsp
    mov esi, 1
    call {CFG}
    mov rdi, r12
    mov r12d, eax
    call qword ptr [rip + @LOCK@]
    mov dword ptr [rbx + {EVEN}], r12d
step_next:
    mov ecx, dword ptr [rbx + {COUNT}]
    test ecx, ecx
    je step_calm
    dec ecx
    mov dword ptr [rbx + {COUNT}], ecx
    mov rdx, qword ptr [rbx + {LINE}]
    mov r8, qword ptr [rbx + {LINE} + 8]
    mov r9, qword ptr [rbx + {LINE} + 16]
    mov r10, qword ptr [rbx + {LINE} + 24]
    lea rdi, [rbx + {LINE}]
    lea rsi, [rbx + {LINE} + 32]
    shl ecx, 2
    rep movsq
    mov rdi, r8
    cmp dword ptr [rdx], 0
    je step_gone
    mov rax, qword ptr [rdx + {PIC}]
    test rax, rax
    je step_gone
    mov rdi, rax
    mov qword ptr [rdx + {PIC}], r8
    mov qword ptr [rdx + {SIZE}], r9
    inc qword ptr [rdx + {NUMBER}]
    mov qword ptr [rbx + {LAST}], r10
    call {FREE}
    mov eax, dword ptr [rbx + {COUNT}]
    lea ecx, [r12 + 1]
    cmp eax, ecx
    ja step_next
    cmp eax, r12d
    jbe step_calm
    inc dword ptr [rbx + {OVER}]
    cmp dword ptr [rbx + {OVER}], 30
    jb step_out
    mov dword ptr [rbx + {OVER}], 0
    jmp step_next
step_gone:
    call {FREE}
    jmp step_next
step_calm:
    mov dword ptr [rbx + {OVER}], 0
step_out:
    add rsp, 16
    pop r12
    pop rbx
    pop rbp
    ret
'''


def build():
    """The code, and where its three parts begin."""
    ks = keystone.Ks(keystone.KS_ARCH_X86, keystone.KS_MODE_64)
    places = {'DATA': DATA, 'TABS': TABS, 'METHOD': METHOD, 'FORMAT': FORMAT, 'LOCK': LOCK}
    text, marks = SOURCE, {}
    for i, (name, address) in enumerate(places.items()):
        marks[0x7a5a5a00 + i] = address
        text = text.replace(f'@{name}@', str(0x7a5a5a00 + i))
    size = lambda part: len(ks.asm(part, ROOM)[0])
    b = bytearray(ks.asm(text, ROOM)[0])
    for mark, address in marks.items():
        m, at = struct.pack('<i', mark), 0
        while (at := b.find(m, at)) >= 0: struct.pack_into('<i', b, at, address - (ROOM + at + 4)); at += 4
    assert b'\x5a\x5a\x7a' not in b and ROOM + len(b) <= END, hex(len(b))
    # a label's place: what the code before it takes, with a jump's length the same as in the whole
    starts = {}
    for name in ('ack', 'arrive', 'step'):
        probe = ks.asm(text + f'\ncall {name}', ROOM)[0]
        starts[name] = ROOM + len(probe) + struct.unpack('<i', bytes(probe[-4:]))[0]
    assert starts['ack'] == ROOM
    return bytes(b), starts


def put(p):
    code, at = build()
    call = lambda here, to: (b'\xe8' + struct.pack('<i', to - here - 5)).hex()
    old = bytes(p.at(ROOM, len(code)))
    p.code(ROOM, old.hex(), code.hex(), 'room')
    p.code(0x10002147c, call(0x10002147c, SENDF), call(0x10002147c, at['ack']), 'acknowledged')
    # the picture that came: where it was made the tab's own, it goes to arrive (tab, picture, width, height, is it the interface)
    here = '4c89ef' '4c89fe' '8b9580f6ffff' '8b8d10fcffff' '4589f0'
    here += call(0x100021604 + len(here) // 2, at['arrive']) + '488945c8'
    old = bytes(p.at(0x100021604, 0x33)).hex()
    assert old.startswith('498b85a8100000' '4d89bda8100000' '488945c8') and old.endswith('49ff85b8100000'), old
    p.code(0x100021604, old, here + '90' * (0x33 - len(here) // 2), 'arrived')
    p.code(0x100023be4, 'ff15ce8d1403', call(0x100023be4, at['step']) + '90', 'shown')
    return len(code)
