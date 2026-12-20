import { PS1Button } from './types';

export interface MipsSnapshot {
  pc: number;
  hi: number;
  lo: number;
  sr: number;
  regs: Uint32Array;
  cycles: number;
  ttyLogs: string[];
  displayX: number;
  displayY: number;
  displayW: number;
  displayH: number;
  running: boolean;
  haltedReason: string | null;
}

export class MipsR3000Core {
  public ram = new Uint8Array(2 * 1024 * 1024); // 2MB PS1 Main RAM
  public scratchpad = new Uint8Array(1024); // 1KB D-Cache Scratchpad
  public vram = new Uint16Array(1024 * 512); // 1MB 15-bit RGB555 VRAM (1024x512)
  public regs = new Uint32Array(32);
  public pc = 0x80010000;
  public nextPc = 0x80010004;
  public hi = 0;
  public lo = 0;
  public sr = 0;
  public cycles = 0;
  public running = false;
  public haltedReason: string | null = null;
  public ttyLogs: string[] = [];

  public displayX = 0;
  public displayY = 0;
  public displayW = 320;
  public displayH = 240;

  private gp0Fifo: number[] = [];
  private gp0Remaining = 0;
  private gp0Cmd = 0;
  private vramTransfer: { active: boolean; x: number; y: number; w: number; h: number; curX: number; curY: number } = {
    active: false,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    curX: 0,
    curY: 0,
  };

  private port1Mask = 0xffff;
  private port2Mask = 0xffff;
  private joyReadStep = 0;

  public reset() {
    this.ram.fill(0);
    this.scratchpad.fill(0);
    this.vram.fill(0);
    this.regs.fill(0);
    this.pc = 0x80010000;
    this.nextPc = 0x80010004;
    this.hi = 0;
    this.lo = 0;
    this.sr = 0;
    this.cycles = 0;
    this.running = false;
    this.haltedReason = null;
    this.ttyLogs = [];
    this.gp0Fifo = [];
    this.gp0Remaining = 0;
    this.displayX = 0;
    this.displayY = 0;
    this.displayW = 320;
    this.displayH = 240;
  }

  public setControllerMasks(p1MaskActiveHigh: number, p2MaskActiveHigh: number) {
    // PS1 joypad hardware uses active-low 16-bit bitmask (0 = pressed, 1 = released)
    const toPs1Low = (m: number) => {
      let low = 0xffff;
      if (m & PS1Button.SELECT) low &= ~(1 << 0);
      if (m & PS1Button.L3) low &= ~(1 << 1);
      if (m & PS1Button.R3) low &= ~(1 << 2);
      if (m & PS1Button.START) low &= ~(1 << 3);
      if (m & PS1Button.UP) low &= ~(1 << 4);
      if (m & PS1Button.RIGHT) low &= ~(1 << 5);
      if (m & PS1Button.DOWN) low &= ~(1 << 6);
      if (m & PS1Button.LEFT) low &= ~(1 << 7);
      if (m & PS1Button.L2) low &= ~(1 << 8);
      if (m & PS1Button.R2) low &= ~(1 << 9);
      if (m & PS1Button.L1) low &= ~(1 << 10);
      if (m & PS1Button.R1) low &= ~(1 << 11);
      if (m & PS1Button.TRIANGLE) low &= ~(1 << 12);
      if (m & PS1Button.CIRCLE) low &= ~(1 << 13);
      if (m & PS1Button.CROSS) low &= ~(1 << 14);
      if (m & PS1Button.SQUARE) low &= ~(1 << 15);
      return low & 0xffff;
    };
    this.port1Mask = toPs1Low(p1MaskActiveHigh);
    this.port2Mask = toPs1Low(p2MaskActiveHigh);
  }

  public loadPsxExe(exeBytes: Uint8Array) {
    this.reset();
    const dv = new DataView(exeBytes.buffer, exeBytes.byteOffset, exeBytes.byteLength);
    const pc0 = dv.getUint32(0x10, true);
    const gp0 = dv.getUint32(0x14, true);
    const tAddr = dv.getUint32(0x18, true);
    const tSize = dv.getUint32(0x1c, true);
    const spBase = dv.getUint32(0x30, true) || 0x801ffff0;
    const spOff = dv.getUint32(0x34, true);

    const ramOffset = tAddr & 0x001fffff;
    const payload = exeBytes.subarray(2048, Math.min(exeBytes.length, 2048 + tSize));
    if (ramOffset + payload.length <= this.ram.length) {
      this.ram.set(payload, ramOffset);
    }

    this.pc = pc0 >>> 0;
    this.nextPc = (pc0 + 4) >>> 0;
    this.regs[28] = gp0 >>> 0; // $gp
    this.regs[29] = ((spBase + spOff) >>> 0) || 0x801ffff0; // $sp
    this.regs[30] = this.regs[29]; // $fp
    this.regs[31] = 0x80000000; // $ra return sentinel
    this.running = true;
    this.pushTty(`Loaded PS-X EXE: PC=0x${this.pc.toString(16)} RAM=0x${tAddr.toString(16)} (${payload.length} B)`);
  }

  private pushTty(line: string) {
    this.ttyLogs.push(line);
    if (this.ttyLogs.length > 60) this.ttyLogs.shift();
  }

  private physAddr(addr: number): number {
    return addr & 0x1fffffff;
  }

  private read8(addr: number): number {
    const p = this.physAddr(addr);
    if (p < 0x00200000) return this.ram[p];
    if (p >= 0x1f800000 && p < 0x1f800400) return this.scratchpad[p - 0x1f800000];
    if (p === 0x1f801040) {
      const val = this.joyReadStep % 2 === 0 ? this.port1Mask & 0xff : (this.port1Mask >> 8) & 0xff;
      this.joyReadStep++;
      return val;
    }
    return 0;
  }

  private read16(addr: number): number {
    const p = this.physAddr(addr);
    if (p < 0x001fffff) return this.ram[p] | (this.ram[p + 1] << 8);
    if (p >= 0x1f800000 && p < 0x1f8003ff) {
      const o = p - 0x1f800000;
      return this.scratchpad[o] | (this.scratchpad[o + 1] << 8);
    }
    if (p === 0x1f801040) return this.port1Mask;
    if (p === 0x1f801042) return this.port2Mask;
    return 0;
  }

  private read32(addr: number): number {
    const p = this.physAddr(addr);
    if (p < 0x001ffffd) {
      return (this.ram[p] | (this.ram[p + 1] << 8) | (this.ram[p + 2] << 16) | (this.ram[p + 3] << 24)) >>> 0;
    }
    if (p >= 0x1f800000 && p < 0x1f8003fd) {
      const o = p - 0x1f800000;
      return (
        this.scratchpad[o] |
        (this.scratchpad[o + 1] << 8) |
        (this.scratchpad[o + 2] << 16) |
        (this.scratchpad[o + 3] << 24)
      ) >>> 0;
    }
    if (p === 0x1f801814) return 0x1c000000; // GPUSTAT ready
    if (p === 0x1f801040) return (this.port1Mask | (this.port2Mask << 16)) >>> 0;
    if (p === 0x1f801100 || p === 0x1f801110 || p === 0x1f801120) return (this.cycles & 0xffff) >>> 0;
    return 0;
  }

  private write8(addr: number, val: number) {
    const p = this.physAddr(addr);
    if (p < 0x00200000) this.ram[p] = val & 0xff;
    else if (p >= 0x1f800000 && p < 0x1f800400) this.scratchpad[p - 0x1f800000] = val & 0xff;
  }

  private write16(addr: number, val: number) {
    const p = this.physAddr(addr);
    if (p < 0x001fffff) {
      this.ram[p] = val & 0xff;
      this.ram[p + 1] = (val >> 8) & 0xff;
    } else if (p >= 0x1f800000 && p < 0x1f8003ff) {
      const o = p - 0x1f800000;
      this.scratchpad[o] = val & 0xff;
      this.scratchpad[o + 1] = (val >> 8) & 0xff;
    }
  }

  public readRam8(addr: number): number {
    const p = addr & 0x001fffff;
    return this.ram[p];
  }

  public readRam16(addr: number): number {
    const p = addr & 0x001ffffe;
    return this.ram[p] | (this.ram[p + 1] << 8);
  }

  public writeRam8(addr: number, val: number): void {
    const p = addr & 0x001fffff;
    this.ram[p] = val & 0xff;
  }

  public writeRam16(addr: number, val: number): void {
    const p = addr & 0x001ffffe;
    this.ram[p] = val & 0xff;
    this.ram[p + 1] = (val >> 8) & 0xff;
  }

  private write32(addr: number, val: number) {
    const p = this.physAddr(addr);
    if (p < 0x001ffffd) {
      this.ram[p] = val & 0xff;
      this.ram[p + 1] = (val >> 8) & 0xff;
      this.ram[p + 2] = (val >> 16) & 0xff;
      this.ram[p + 3] = (val >> 24) & 0xff;
      return;
    }
    if (p >= 0x1f800000 && p < 0x1f8003fd) {
      const o = p - 0x1f800000;
      this.scratchpad[o] = val & 0xff;
      this.scratchpad[o + 1] = (val >> 8) & 0xff;
      this.scratchpad[o + 2] = (val >> 16) & 0xff;
      this.scratchpad[o + 3] = (val >> 24) & 0xff;
      return;
    }
    if (p === 0x1f801810) {
      this.handleGp0(val >>> 0);
      return;
    }
    if (p === 0x1f801814) {
      this.handleGp1(val >>> 0);
      return;
    }
    // DMA Ch2 (GPU) trigger
    if (p === 0x1f8010a8 && (val & 0x01000000)) {
      const base = this.read32(0x1f8010a0) & 0x001ffffc;
      let cur = base;
      let guard = 0;
      while (guard < 4096) {
        const header = this.read32(cur);
        const count = (header >>> 24) & 0xff;
        const next = header & 0x00ffffff;
        for (let i = 1; i <= count; i++) {
          this.handleGp0(this.read32(cur + i * 4));
        }
        if (next === 0x00ffffff || next === 0) break;
        cur = next & 0x001ffffc;
        guard++;
      }
    }
  }

  private rgb24To15(rgb: number): number {
    const r = (rgb & 0xff) >> 3;
    const g = ((rgb >> 8) & 0xff) >> 3;
    const b = ((rgb >> 16) & 0xff) >> 3;
    return r | (g << 5) | (b << 10);
  }

  private plotVram(x: number, y: number, color15: number) {
    if (x < 0 || x >= 1024 || y < 0 || y >= 512) return;
    this.vram[y * 1024 + x] = color15;
  }

  private fillVramRect(x: number, y: number, w: number, h: number, color15: number) {
    const x0 = Math.max(0, x);
    const y0 = Math.max(0, y);
    const x1 = Math.min(1024, x + w);
    const y1 = Math.min(512, y + h);
    for (let py = y0; py < y1; py++) {
      const row = py * 1024;
      for (let px = x0; px < x1; px++) {
        this.vram[row + px] = color15;
      }
    }
  }

  private drawTri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, color15: number) {
    const minX = Math.max(0, Math.min(x0, x1, x2));
    const maxX = Math.min(1023, Math.max(x0, x1, x2));
    const minY = Math.max(0, Math.min(y0, y1, y2));
    const maxY = Math.min(511, Math.max(y0, y1, y2));
    const edge = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
      (cx - ax) * (by - ay) - (cy - ay) * (bx - ax);

    const area = edge(x0, y0, x1, y1, x2, y2);
    if (area === 0) return;

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const w0 = edge(x1, y1, x2, y2, x, y);
        const w1 = edge(x2, y2, x0, y0, x, y);
        const w2 = edge(x0, y0, x1, y1, x, y);
        if ((area > 0 && w0 >= 0 && w1 >= 0 && w2 >= 0) || (area < 0 && w0 <= 0 && w1 <= 0 && w2 <= 0)) {
          this.plotVram(x, y, color15);
        }
      }
    }
  }

  private handleGp1(val: number) {
    const cmd = (val >>> 24) & 0xff;
    if (cmd === 0x05) {
      this.displayX = val & 0x3ff;
      this.displayY = (val >>> 10) & 0x1ff;
    } else if (cmd === 0x08) {
      const hr = (val & 3) | (((val >> 6) & 1) << 2);
      this.displayW = hr === 0 ? 256 : hr === 1 ? 320 : hr === 2 ? 512 : hr === 3 ? 640 : 368;
      this.displayH = val & 4 ? 480 : 240;
    }
  }

  private handleGp0(val: number) {
    if (this.vramTransfer.active) {
      this.plotVram(this.vramTransfer.curX, this.vramTransfer.curY, val & 0xffff);
      this.advanceVramTransfer();
      if (this.vramTransfer.active) {
        this.plotVram(this.vramTransfer.curX, this.vramTransfer.curY, (val >>> 16) & 0xffff);
        this.advanceVramTransfer();
      }
      return;
    }

    if (this.gp0Remaining === 0) {
      const cmd = (val >>> 24) & 0xff;
      this.gp0Cmd = cmd;
      this.gp0Fifo = [val];
      if (cmd === 0x02) this.gp0Remaining = 2; // Fill Rect
      else if (cmd === 0x20 || cmd === 0x22) this.gp0Remaining = 3; // Mono Tri
      else if (cmd === 0x28 || cmd === 0x2a) this.gp0Remaining = 4; // Mono Quad
      else if (cmd === 0x30 || cmd === 0x32) this.gp0Remaining = 5; // Gouraud Tri
      else if (cmd === 0x38 || cmd === 0x3a) this.gp0Remaining = 7; // Gouraud Quad
      else if (cmd === 0x60 || cmd === 0x62) this.gp0Remaining = 2; // Variable Rect
      else if (cmd === 0xa0) this.gp0Remaining = 2; // CPU -> VRAM copy
      else this.gp0Remaining = 0;
      return;
    }

    this.gp0Fifo.push(val);
    this.gp0Remaining--;
    if (this.gp0Remaining > 0) return;

    const f = this.gp0Fifo;
    const cmd = this.gp0Cmd;
    const sign11 = (n: number) => ((n << 21) >> 21);

    if (cmd === 0x02 || cmd === 0x60 || cmd === 0x62) {
      const col = this.rgb24To15(f[0]);
      const x = sign11(f[1] & 0xffff);
      const y = sign11((f[1] >>> 16) & 0xffff);
      const w = f[2] & 0x3ff;
      const h = (f[2] >>> 16) & 0x1ff;
      this.fillVramRect(x, y, w, h, col);
    } else if (cmd === 0x20 || cmd === 0x22) {
      const col = this.rgb24To15(f[0]);
      this.drawTri(
        sign11(f[1] & 0xffff),
        sign11((f[1] >>> 16) & 0xffff),
        sign11(f[2] & 0xffff),
        sign11((f[2] >>> 16) & 0xffff),
        sign11(f[3] & 0xffff),
        sign11((f[3] >>> 16) & 0xffff),
        col,
      );
    } else if (cmd === 0x28 || cmd === 0x2a) {
      const col = this.rgb24To15(f[0]);
      const x0 = sign11(f[1] & 0xffff);
      const y0 = sign11((f[1] >>> 16) & 0xffff);
      const x1 = sign11(f[2] & 0xffff);
      const y1 = sign11((f[2] >>> 16) & 0xffff);
      const x2 = sign11(f[3] & 0xffff);
      const y2 = sign11((f[3] >>> 16) & 0xffff);
      const x3 = sign11(f[4] & 0xffff);
      const y3 = sign11((f[4] >>> 16) & 0xffff);
      this.drawTri(x0, y0, x1, y1, x2, y2, col);
      this.drawTri(x1, y1, x2, y2, x3, y3, col);
    } else if (cmd === 0x30 || cmd === 0x32) {
      const col = this.rgb24To15(f[0]);
      this.drawTri(
        sign11(f[1] & 0xffff),
        sign11((f[1] >>> 16) & 0xffff),
        sign11(f[3] & 0xffff),
        sign11((f[3] >>> 16) & 0xffff),
        sign11(f[5] & 0xffff),
        sign11((f[5] >>> 16) & 0xffff),
        col,
      );
    } else if (cmd === 0x38 || cmd === 0x3a) {
      const col = this.rgb24To15(f[0]);
      const x0 = sign11(f[1] & 0xffff);
      const y0 = sign11((f[1] >>> 16) & 0xffff);
      const x1 = sign11(f[3] & 0xffff);
      const y1 = sign11((f[3] >>> 16) & 0xffff);
      const x2 = sign11(f[5] & 0xffff);
      const y2 = sign11((f[5] >>> 16) & 0xffff);
      const x3 = sign11(f[7] & 0xffff);
      const y3 = sign11((f[7] >>> 16) & 0xffff);
      this.drawTri(x0, y0, x1, y1, x2, y2, col);
      this.drawTri(x1, y1, x2, y2, x3, y3, col);
    } else if (cmd === 0xa0) {
      const x = f[1] & 0x3ff;
      const y = (f[1] >>> 16) & 0x1ff;
      const w = ((f[2] - 1) & 0x3ff) + 1;
      const h = (((f[2] >>> 16) - 1) & 0x1ff) + 1;
      this.vramTransfer = { active: true, x, y, w, h, curX: x, curY: y };
    }
  }

  private advanceVramTransfer() {
    this.vramTransfer.curX++;
    if (this.vramTransfer.curX >= this.vramTransfer.x + this.vramTransfer.w) {
      this.vramTransfer.curX = this.vramTransfer.x;
      this.vramTransfer.curY++;
      if (this.vramTransfer.curY >= this.vramTransfer.y + this.vramTransfer.h) {
        this.vramTransfer.active = false;
      }
    }
  }

  private readCString(addr: number, maxLen = 128): string {
    let str = '';
    for (let i = 0; i < maxLen; i++) {
      const ch = this.read8(addr + i);
      if (ch === 0) break;
      str += String.fromCharCode(ch);
    }
    return str;
  }

  private handleBiosCall(vector: number): boolean {
    const fn = this.regs[9] & 0xff; // $t1
    if (vector === 0xa0 && fn === 0x3f) {
      // printf(fmt, ...)
      const fmt = this.readCString(this.regs[4]);
      if (fmt) this.pushTty(`[BIOS TTY] ${fmt}`);
      return true;
    }
    if ((vector === 0xa0 && fn === 0x3c) || (vector === 0xb0 && fn === 0x3d)) {
      const ch = this.regs[4] & 0xff;
      if (ch >= 32 && ch < 127) {
        const last = this.ttyLogs[this.ttyLogs.length - 1] || '';
        if (last.startsWith('[TTY] ') && last.length < 76) {
          this.ttyLogs[this.ttyLogs.length - 1] = last + String.fromCharCode(ch);
        } else {
          this.pushTty(`[TTY] ${String.fromCharCode(ch)}`);
        }
      }
      return true;
    }
    return false;
  }

  public stepFrame(maxInstructions = 24000) {
    if (!this.running) return;
    for (let i = 0; i < maxInstructions; i++) {
      const pcPhys = this.physAddr(this.pc);
      if (pcPhys === 0x00000000 || this.pc === 0x80000000) {
        this.running = false;
        this.haltedReason = 'Executable returned to BIOS ($ra=0x80000000)';
        return;
      }
      if (pcPhys === 0x000000a0 || pcPhys === 0x000000b0 || pcPhys === 0x000000c0) {
        this.handleBiosCall(pcPhys);
        this.pc = this.regs[31];
        this.nextPc = (this.pc + 4) >>> 0;
        continue;
      }

      const instr = this.read32(this.pc);
      const curPc = this.pc;
      this.pc = this.nextPc;
      this.nextPc = (this.nextPc + 4) >>> 0;
      this.cycles++;

      const op = (instr >>> 26) & 0x3f;
      const rs = (instr >>> 21) & 0x1f;
      const rt = (instr >>> 16) & 0x1f;
      const rd = (instr >>> 11) & 0x1f;
      const shamt = (instr >>> 6) & 0x1f;
      const funct = instr & 0x3f;
      const imm = instr & 0xffff;
      const simm = (imm << 16) >> 16;
      const target = instr & 0x03ffffff;

      switch (op) {
        case 0x00: {
          // SPECIAL
          switch (funct) {
            case 0x00: this.regs[rd] = (this.regs[rt] << shamt) >>> 0; break;
            case 0x02: this.regs[rd] = this.regs[rt] >>> shamt; break;
            case 0x03: this.regs[rd] = ((this.regs[rt] | 0) >> shamt) >>> 0; break;
            case 0x04: this.regs[rd] = (this.regs[rt] << (this.regs[rs] & 0x1f)) >>> 0; break;
            case 0x06: this.regs[rd] = this.regs[rt] >>> (this.regs[rs] & 0x1f); break;
            case 0x07: this.regs[rd] = ((this.regs[rt] | 0) >> (this.regs[rs] & 0x1f)) >>> 0; break;
            case 0x08: this.nextPc = this.regs[rs]; break; // JR
            case 0x09: { const ret = (curPc + 8) >>> 0; this.nextPc = this.regs[rs]; this.regs[rd] = ret; break; } // JALR
            case 0x10: this.regs[rd] = this.hi; break;
            case 0x11: this.hi = this.regs[rs]; break;
            case 0x12: this.regs[rd] = this.lo; break;
            case 0x13: this.lo = this.regs[rs]; break;
            case 0x18: {
              const res = BigInt(this.regs[rs] | 0) * BigInt(this.regs[rt] | 0);
              this.lo = Number(res & 0xffffffffn) >>> 0;
              this.hi = Number((res >> 32n) & 0xffffffffn) >>> 0;
              break;
            }
            case 0x19: {
              const res = BigInt(this.regs[rs]) * BigInt(this.regs[rt]);
              this.lo = Number(res & 0xffffffffn) >>> 0;
              this.hi = Number((res >> 32n) & 0xffffffffn) >>> 0;
              break;
            }
            case 0x1a: {
              const b = this.regs[rt] | 0;
              if (b !== 0) {
                const a = this.regs[rs] | 0;
                this.lo = ((a / b) | 0) >>> 0;
                this.hi = (a % b) >>> 0;
              }
              break;
            }
            case 0x1b: {
              const b = this.regs[rt];
              if (b !== 0) {
                this.lo = Math.floor(this.regs[rs] / b) >>> 0;
                this.hi = (this.regs[rs] % b) >>> 0;
              }
              break;
            }
            case 0x20:
            case 0x21: this.regs[rd] = (this.regs[rs] + this.regs[rt]) >>> 0; break;
            case 0x22:
            case 0x23: this.regs[rd] = (this.regs[rs] - this.regs[rt]) >>> 0; break;
            case 0x24: this.regs[rd] = (this.regs[rs] & this.regs[rt]) >>> 0; break;
            case 0x25: this.regs[rd] = (this.regs[rs] | this.regs[rt]) >>> 0; break;
            case 0x26: this.regs[rd] = (this.regs[rs] ^ this.regs[rt]) >>> 0; break;
            case 0x27: this.regs[rd] = (~(this.regs[rs] | this.regs[rt])) >>> 0; break;
            case 0x2a: this.regs[rd] = (this.regs[rs] | 0) < (this.regs[rt] | 0) ? 1 : 0; break;
            case 0x2b: this.regs[rd] = this.regs[rs] < this.regs[rt] ? 1 : 0; break;
            default: break;
          }
          break;
        }
        case 0x01: {
          const s = this.regs[rs] | 0;
          const branch = (rt === 0 && s < 0) || (rt === 1 && s >= 0);
          if (branch) this.nextPc = (this.pc + (simm << 2)) >>> 0;
          break;
        }
        case 0x02: this.nextPc = ((this.pc & 0xf0000000) | (target << 2)) >>> 0; break; // J
        case 0x03: this.regs[31] = (curPc + 8) >>> 0; this.nextPc = ((this.pc & 0xf0000000) | (target << 2)) >>> 0; break; // JAL
        case 0x04: if (this.regs[rs] === this.regs[rt]) this.nextPc = (this.pc + (simm << 2)) >>> 0; break;
        case 0x05: if (this.regs[rs] !== this.regs[rt]) this.nextPc = (this.pc + (simm << 2)) >>> 0; break;
        case 0x06: if ((this.regs[rs] | 0) <= 0) this.nextPc = (this.pc + (simm << 2)) >>> 0; break;
        case 0x07: if ((this.regs[rs] | 0) > 0) this.nextPc = (this.pc + (simm << 2)) >>> 0; break;
        case 0x08:
        case 0x09: this.regs[rt] = (this.regs[rs] + simm) >>> 0; break;
        case 0x0a: this.regs[rt] = (this.regs[rs] | 0) < simm ? 1 : 0; break;
        case 0x0b: this.regs[rt] = this.regs[rs] < (simm >>> 0) ? 1 : 0; break;
        case 0x0c: this.regs[rt] = (this.regs[rs] & imm) >>> 0; break;
        case 0x0d: this.regs[rt] = (this.regs[rs] | imm) >>> 0; break;
        case 0x0e: this.regs[rt] = (this.regs[rs] ^ imm) >>> 0; break;
        case 0x0f: this.regs[rt] = (imm << 16) >>> 0; break;
        case 0x10: {
          // COP0
          if (rs === 0x00) this.regs[rt] = this.sr;
          else if (rs === 0x04) this.sr = this.regs[rt];
          break;
        }
        case 0x20: { const b = this.read8(this.regs[rs] + simm); this.regs[rt] = ((b << 24) >> 24) >>> 0; break; }
        case 0x21: { const h = this.read16(this.regs[rs] + simm); this.regs[rt] = ((h << 16) >> 16) >>> 0; break; }
        case 0x23: this.regs[rt] = this.read32(this.regs[rs] + simm); break;
        case 0x24: this.regs[rt] = this.read8(this.regs[rs] + simm); break;
        case 0x25: this.regs[rt] = this.read16(this.regs[rs] + simm); break;
        case 0x28: this.write8(this.regs[rs] + simm, this.regs[rt]); break;
        case 0x29: this.write16(this.regs[rs] + simm, this.regs[rt]); break;
        case 0x2b: this.write32(this.regs[rs] + simm, this.regs[rt]); break;
        default: break;
      }

      this.regs[0] = 0; // $zero hardwired to 0
    }
  }

  public renderDisplayToImageData(imgData: ImageData) {
    const out = imgData.data;
    const w = imgData.width; // 320
    const h = imgData.height; // 240
    for (let y = 0; y < h; y++) {
      const sy = Math.min(511, this.displayY + Math.floor((y * this.displayH) / h));
      for (let x = 0; x < w; x++) {
        const sx = Math.min(1023, this.displayX + Math.floor((x * this.displayW) / w));
        const px15 = this.vram[sy * 1024 + sx];
        const idx = (y * w + x) * 4;
        out[idx] = ((px15 & 0x1f) * 255) >> 5;
        out[idx + 1] = (((px15 >> 5) & 0x1f) * 255) >> 5;
        out[idx + 2] = (((px15 >> 10) & 0x1f) * 255) >> 5;
        out[idx + 3] = 255;
      }
    }
  }

  public getSnapshot(): MipsSnapshot {
    return {
      pc: this.pc,
      hi: this.hi,
      lo: this.lo,
      sr: this.sr,
      regs: new Uint32Array(this.regs),
      cycles: this.cycles,
      ttyLogs: [...this.ttyLogs],
      displayX: this.displayX,
      displayY: this.displayY,
      displayW: this.displayW,
      displayH: this.displayH,
      running: this.running,
      haltedReason: this.haltedReason,
    };
  }
}
