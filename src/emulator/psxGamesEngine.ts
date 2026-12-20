import type { ActiveGameSharkEffects } from './gameShark';
import { psxSound } from './psxSound';
import { PS1Button, type ControllerState, type GameDefinition } from './types';

export const BUILTIN_GAMES: GameDefinition[] = [
  {
    id: 'ridge-apex',
    serial: 'SLUS-00196',
    title: "Ridge Apex '96",
    genre: '3D Arcade Racer',
    players: '1-2P Online',
    region: 'NTSC-U',
    coverImage: '/src/assets/images/disc_ridge_apex_1795790526673.jpg',
    description:
      'Coastal highway 3D racer rendered with PS1 GTE-style vertex snapping, 3-lap championship, and live P1 vs P2 head-to-head sync.',
    controlsHint: 'D-Pad/Left Stick: Steer · Cross (Z): Accelerate · Square (A): Drift/Brake · Start: Pause',
  },
  {
    id: 'cyber-strikers',
    serial: 'SLUS-00412',
    title: 'Cyber Strikers',
    genre: '3D Mech Arena Duel',
    players: '1-2P Online',
    region: 'NTSC-U',
    coverImage: '/src/assets/images/disc_cyber_strikers_1795790527360.jpg',
    description:
      'Polygonal mech-tank combat inside a steel hangar arena. Duel an online friend on Port 2 or challenge the tactical bot.',
    controlsHint: 'D-Pad: Move · L1/R1 (Q/E): Rotate Turret · Cross (Z): Fire Cannon · Square (A): Dash',
  },
  {
    id: 'valkyrie-grid',
    serial: 'SCUS-94208',
    title: 'Valkyrie Grid',
    genre: 'Arcade Prism Blitz',
    players: '1-2P Online',
    region: 'NTSC-U',
    coverImage: '/src/assets/images/disc_valkyrie_grid_1795790527955.jpg',
    description:
      'High-speed 2-player cooperative & competitive prism breaker with multi-ball combos and synced Memory Card high scores.',
    controlsHint: 'D-Pad Left/Right: Move Deflector · Cross (Z): Pulse Boost · Triangle (W): Launch',
  },
];

export interface RidgeApexState {
  p1Pos: number;
  p1X: number;
  p1Speed: number;
  p1Lap: number;
  p1LapFrames: number;
  p1BestLapFrames: number;
  p2Pos: number;
  p2X: number;
  p2Speed: number;
  p2Lap: number;
  finishedWinner: 0 | 1 | 2;
  raceFrames: number;
}

export interface CyberStrikersState {
  p1x: number;
  p1y: number;
  p1Angle: number;
  p1Hp: number;
  p1Cooldown: number;
  p1Dash: number;
  p1Wins: number;
  p2x: number;
  p2y: number;
  p2Angle: number;
  p2Hp: number;
  p2Cooldown: number;
  p2Dash: number;
  p2Wins: number;
  bullets: Array<{ x: number; y: number; vx: number; vy: number; owner: 1 | 2; life: number }>;
  roundWinner: 0 | 1 | 2;
  roundTimer: number;
}

export interface ValkyrieGridState {
  p1x: number;
  p2x: number;
  p1Score: number;
  p2Score: number;
  lives: number;
  level: number;
  balls: Array<{ x: number; y: number; vx: number; vy: number; owner: 1 | 2 }>;
  bricks: Array<{ x: number; y: number; hp: number; color: string }>;
  gameOver: boolean;
}

export type EngineMenuPhase = 'title' | 'menu' | 'playing';

export interface EmulatorEngineState {
  gameId: GameDefinition['id'];
  frame: number;
  bootPhaseFrames: number; // >0 plays authentic PS1 BIOS boot logo sequence
  menuPhase: EngineMenuPhase;
  menuCursor: 0 | 1;
  prevMenuMask: number;
  paused: boolean;
  ridge: RidgeApexState;
  cyber: CyberStrikersState;
  valkyrie: ValkyrieGridState;
}

function createInitialBricks(): ValkyrieGridState['bricks'] {
  const colors = ['#3b82f6', '#6366f1', '#f59e0b', '#10b981', '#ef4444'];
  const bricks: ValkyrieGridState['bricks'] = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 10; col++) {
      bricks.push({
        x: 24 + col * 27.5,
        y: 52 + row * 12,
        hp: row < 2 ? 2 : 1,
        color: colors[row % colors.length],
      });
    }
  }
  return bricks;
}

export function createInitialEngineState(gameId: GameDefinition['id']): EmulatorEngineState {
  return {
    gameId,
    frame: 0,
    bootPhaseFrames: 110,
    menuPhase: 'title',
    menuCursor: 0,
    prevMenuMask: 0,
    paused: false,
    ridge: {
      p1Pos: 0,
      p1X: -0.35,
      p1Speed: 0,
      p1Lap: 1,
      p1LapFrames: 0,
      p1BestLapFrames: 0,
      p2Pos: 0,
      p2X: 0.35,
      p2Speed: 0,
      p2Lap: 1,
      finishedWinner: 0,
      raceFrames: 0,
    },
    cyber: {
      p1x: 66,
      p1y: 124,
      p1Angle: 0,
      p1Hp: 100,
      p1Cooldown: 0,
      p1Dash: 0,
      p1Wins: 0,
      p2x: 254,
      p2y: 124,
      p2Angle: Math.PI,
      p2Hp: 100,
      p2Cooldown: 0,
      p2Dash: 0,
      p2Wins: 0,
      bullets: [],
      roundWinner: 0,
      roundTimer: 0,
    },
    valkyrie: {
      p1x: 160,
      p2x: 160,
      p1Score: 0,
      p2Score: 0,
      lives: 5,
      level: 1,
      balls: [{ x: 160, y: 185, vx: 1.8, vy: -2.1, owner: 1 }],
      bricks: createInitialBricks(),
      gameOver: false,
    },
  };
}

function trackCurvatureAt(pos: number): number {
  const s = (pos % 1200) / 1200;
  if (s > 0.12 && s < 0.32) return 0.9;
  if (s > 0.42 && s < 0.62) return -1.1;
  if (s > 0.72 && s < 0.88) return 0.7;
  return 0;
}

export function stepEmulatorFrame(
  state: EmulatorEngineState,
  p1: ControllerState,
  p2: ControllerState,
  isTwoPlayerOnline: boolean,
  activeCheats?: ActiveGameSharkEffects,
): void {
  state.frame++;
  if (state.bootPhaseFrames > 0) {
    state.bootPhaseFrames--;
    state.prevMenuMask = p1.mask;
    return;
  }

  // Handle authentic PS1 Title -> New Game Menu before gameplay starts
  if (state.menuPhase !== 'playing') {
    const justPressed = p1.mask & ~state.prevMenuMask;
    state.prevMenuMask = p1.mask;

    if (state.menuPhase === 'title') {
      if (justPressed & (PS1Button.START | PS1Button.CROSS)) {
        state.menuPhase = 'menu';
        state.menuCursor = 0;
        psxSound.playTone(660, 0.08, 'triangle', 0.14);
      }
      return;
    }

    if (state.menuPhase === 'menu') {
      if (justPressed & (PS1Button.UP | PS1Button.DOWN)) {
        state.menuCursor = state.menuCursor === 0 ? 1 : 0;
        psxSound.playTone(520, 0.05, 'square', 0.08);
      } else if (justPressed & (PS1Button.START | PS1Button.CROSS)) {
        if (state.menuCursor === 0) {
          // Reset fresh match and start New Game
          const fresh = createInitialEngineState(state.gameId);
          state.ridge = fresh.ridge;
          state.cyber = fresh.cyber;
          state.valkyrie = fresh.valkyrie;
          state.menuPhase = 'playing';
          state.paused = false;
          psxSound.playSaveChime();
        } else {
          state.menuPhase = 'title';
          psxSound.playTone(360, 0.06, 'triangle', 0.1);
        }
      }
      return;
    }
  }

  state.prevMenuMask = p1.mask;
  if (state.paused) return;

  if (state.gameId === 'ridge-apex') {
    stepRidgeApex(state.ridge, p1, p2, isTwoPlayerOnline, activeCheats);
  } else if (state.gameId === 'cyber-strikers') {
    stepCyberStrikers(state.cyber, p1, p2, isTwoPlayerOnline, state.frame, activeCheats);
  } else if (state.gameId === 'valkyrie-grid') {
    stepValkyrieGrid(state.valkyrie, p1, p2, isTwoPlayerOnline, activeCheats);
  }
}

function stepRidgeApex(
  r: RidgeApexState,
  p1: ControllerState,
  p2: ControllerState,
  isTwoPlayerOnline: boolean,
  cheats?: ActiveGameSharkEffects,
) {
  if (r.finishedWinner !== 0) {
    if (p1.mask & PS1Button.START || p1.mask & PS1Button.CROSS) {
      r.p1Pos = 0;
      r.p1X = -0.35;
      r.p1Speed = 0;
      r.p1Lap = 1;
      r.p1LapFrames = 0;
      r.p2Pos = 0;
      r.p2X = 0.35;
      r.p2Speed = 0;
      r.p2Lap = 1;
      r.finishedWinner = 0;
      r.raceFrames = 0;
    }
    return;
  }

  r.raceFrames++;
  r.p1LapFrames++;

  if (cheats?.ridgeFinalLap && r.p1Lap < 3) {
    r.p1Lap = 3;
    r.p1Pos = Math.max(r.p1Pos, 2400);
  }

  const steer1 = (p1.mask & PS1Button.RIGHT ? 1 : 0) - (p1.mask & PS1Button.LEFT ? 1 : 0) + p1.lx;
  const accel1 = (p1.mask & PS1Button.CROSS) || (p1.mask & PS1Button.UP) ? 1 : 0;
  const brake1 = (p1.mask & PS1Button.SQUARE) || (p1.mask & PS1Button.DOWN) ? 1 : 0;

  const maxSpeed1 = cheats?.ridgeTurbo ? 7.2 : 4.8;
  const accelRate1 = cheats?.ridgeTurbo ? 0.16 : 0.085;

  if (accel1) r.p1Speed = Math.min(maxSpeed1, r.p1Speed + accelRate1);
  else if (brake1) r.p1Speed = Math.max(0, r.p1Speed - 0.18);
  else r.p1Speed = Math.max(0, r.p1Speed - 0.035);

  const curve1 = trackCurvatureAt(r.p1Pos);
  r.p1X += steer1 * 0.038 * (0.4 + r.p1Speed / 4.8) - curve1 * (r.p1Speed / 4.8) * 0.015;
  if (Math.abs(r.p1X) > 1.05) {
    if (!cheats?.ridgeNoFriction) {
      r.p1Speed *= 0.94; // Off-road friction
    }
    r.p1X = Math.max(-1.25, Math.min(1.25, r.p1X));
  }
  r.p1Pos += r.p1Speed;

  const lapLen = 1200;
  const newLap1 = Math.floor(r.p1Pos / lapLen) + 1;
  if (newLap1 > r.p1Lap) {
    if (r.p1BestLapFrames === 0 || r.p1LapFrames < r.p1BestLapFrames) {
      r.p1BestLapFrames = r.p1LapFrames;
    }
    r.p1LapFrames = 0;
    r.p1Lap = newLap1;
    psxSound.playTone(784, 0.12, 'triangle', 0.14);
    if (r.p1Lap > 3) {
      r.finishedWinner = 1;
      return;
    }
  }

  // Player 2 (Online Peer or AI Rival)
  if (isTwoPlayerOnline) {
    const steer2 = (p2.mask & PS1Button.RIGHT ? 1 : 0) - (p2.mask & PS1Button.LEFT ? 1 : 0) + p2.lx;
    const accel2 = (p2.mask & PS1Button.CROSS) || (p2.mask & PS1Button.UP) ? 1 : 0;
    const brake2 = (p2.mask & PS1Button.SQUARE) || (p2.mask & PS1Button.DOWN) ? 1 : 0;
    if (accel2) r.p2Speed = Math.min(4.8, r.p2Speed + 0.085);
    else if (brake2) r.p2Speed = Math.max(0, r.p2Speed - 0.18);
    else r.p2Speed = Math.max(0, r.p2Speed - 0.035);
    const curve2 = trackCurvatureAt(r.p2Pos);
    r.p2X += steer2 * 0.038 * (0.4 + r.p2Speed / 4.8) - curve2 * (r.p2Speed / 4.8) * 0.015;
    r.p2X = Math.max(-1.25, Math.min(1.25, r.p2X));
  } else if (cheats?.ridgeFreezeCpu) {
    r.p2Speed = 0;
  } else {
    // AI Rival
    const targetSpeed = 3.85 + Math.sin(r.raceFrames * 0.02) * 0.35;
    r.p2Speed += (targetSpeed - r.p2Speed) * 0.05;
    r.p2X += (Math.sin(r.raceFrames * 0.015) * 0.35 - r.p2X) * 0.04;
  }
  r.p2Pos += r.p2Speed;
  r.p2Lap = Math.floor(r.p2Pos / lapLen) + 1;
  if (r.p2Lap > 3) {
    r.finishedWinner = 2;
  }
}

function stepCyberStrikers(
  c: CyberStrikersState,
  p1: ControllerState,
  p2: ControllerState,
  isTwoPlayerOnline: boolean,
  frame: number,
  cheats?: ActiveGameSharkEffects,
) {
  if (c.roundWinner !== 0) {
    c.roundTimer++;
    if (c.roundTimer > 120) {
      c.p1x = 66;
      c.p1y = 124;
      c.p1Angle = 0;
      c.p1Hp = 100;
      c.p2x = 254;
      c.p2y = 124;
      c.p2Angle = Math.PI;
      c.p2Hp = 100;
      c.bullets = [];
      c.roundWinner = 0;
      c.roundTimer = 0;
    }
    return;
  }

  if (cheats?.cyberInfHp) c.p1Hp = 100;
  if (cheats?.cyberOneHitKo && !isTwoPlayerOnline && c.p2Hp > 20) c.p2Hp = 20;

  const movePlayer = (
    px: number,
    py: number,
    angle: number,
    cd: number,
    dash: number,
    input: ControllerState,
    owner: 1 | 2,
  ) => {
    let dx = (input.mask & PS1Button.RIGHT ? 1 : 0) - (input.mask & PS1Button.LEFT ? 1 : 0) + input.lx;
    let dy = (input.mask & PS1Button.DOWN ? 1 : 0) - (input.mask & PS1Button.UP ? 1 : 0) + input.ly;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    let nextDash = Math.max(0, dash - 1);
    const canDash = owner === 1 && cheats?.cyberInstantDash ? nextDash <= 28 : nextDash === 0;
    if ((input.mask & PS1Button.SQUARE) && canDash) {
      nextDash = 42;
      psxSound.playTone(220, 0.07, 'sine', 0.1);
    }
    const spd = nextDash > 30 ? 3.4 : 1.75;
    let nx = Math.max(28, Math.min(292, px + dx * spd));
    let ny = Math.max(44, Math.min(212, py + dy * spd));

    // Central steel pillar obstacle at (160, 128, r=18)
    const ox = nx - 160;
    const oy = ny - 128;
    const od = Math.hypot(ox, oy);
    if (od < 26 && od > 0.01) {
      nx = 160 + (ox / od) * 26;
      ny = 128 + (oy / od) * 26;
    }

    let nextAngle = angle;
    if (input.mask & PS1Button.L1) nextAngle -= 0.08;
    else if (input.mask & PS1Button.R1) nextAngle += 0.08;
    else if (len > 0.2) nextAngle = Math.atan2(dy, dx);

    let nextCd = Math.max(0, cd - 1);
    const rapid = owner === 1 && cheats?.cyberRapidFire;
    if ((input.mask & PS1Button.CROSS) && (rapid ? nextCd <= 12 : nextCd === 0)) {
      c.bullets.push({
        x: nx + Math.cos(nextAngle) * 12,
        y: ny + Math.sin(nextAngle) * 12,
        vx: Math.cos(nextAngle) * 4.2,
        vy: Math.sin(nextAngle) * 4.2,
        owner,
        life: 80,
      });
      nextCd = 18;
      psxSound.playLaser();
    }

    return { nx, ny, nextAngle, nextCd, nextDash };
  };

  const r1 = movePlayer(c.p1x, c.p1y, c.p1Angle, c.p1Cooldown, c.p1Dash, p1, 1);
  c.p1x = r1.nx;
  c.p1y = r1.ny;
  c.p1Angle = r1.nextAngle;
  c.p1Cooldown = r1.nextCd;
  c.p1Dash = r1.nextDash;

  let p2Input = p2;
  if (!isTwoPlayerOnline) {
    // Tactical AI Bot
    const toP1 = Math.atan2(c.p1y - c.p2y, c.p1x - c.p2x);
    let mask = 0;
    if (Math.sin(frame * 0.04) > 0.1) mask |= PS1Button.UP;
    else mask |= PS1Button.DOWN;
    if (Math.cos(frame * 0.025) > 0.2) mask |= PS1Button.LEFT;
    else if (Math.cos(frame * 0.025) < -0.2) mask |= PS1Button.RIGHT;
    if (c.p2Cooldown === 0 && frame % 29 === 0) mask |= PS1Button.CROSS;
    c.p2Angle = toP1;
    p2Input = { mask, lx: 0, ly: 0, rx: 0, ry: 0 };
  }
  const r2 = movePlayer(c.p2x, c.p2y, c.p2Angle, c.p2Cooldown, c.p2Dash, p2Input, 2);
  c.p2x = r2.nx;
  c.p2y = r2.ny;
  c.p2Angle = isTwoPlayerOnline ? r2.nextAngle : Math.atan2(c.p1y - c.p2y, c.p1x - c.p2x);
  c.p2Cooldown = r2.nextCd;
  c.p2Dash = r2.nextDash;

  const nextBullets: CyberStrikersState['bullets'] = [];
  for (const b of c.bullets) {
    b.x += b.vx;
    b.y += b.vy;
    b.life--;
    if (b.life <= 0 || b.x < 18 || b.x > 302 || b.y < 36 || b.y > 222) continue;
    if (Math.hypot(b.x - 160, b.y - 128) < 18) continue; // Pillar hit

    if (b.owner === 1 && Math.hypot(b.x - c.p2x, b.y - c.p2y) < 12) {
      const dmg = cheats?.cyberOneHitKo ? 100 : 20;
      c.p2Hp = Math.max(0, c.p2Hp - dmg);
      psxSound.playImpact();
      if (c.p2Hp <= 0) {
        c.p1Wins++;
        c.roundWinner = 1;
      }
      continue;
    }
    if (b.owner === 2 && Math.hypot(b.x - c.p1x, b.y - c.p1y) < 12) {
      if (!cheats?.cyberInfHp) {
        c.p1Hp = Math.max(0, c.p1Hp - 20);
      }
      psxSound.playImpact();
      if (c.p1Hp <= 0) {
        c.p2Wins++;
        c.roundWinner = 2;
      }
      continue;
    }
    nextBullets.push(b);
  }
  c.bullets = nextBullets;
}

function stepValkyrieGrid(
  v: ValkyrieGridState,
  p1: ControllerState,
  p2: ControllerState,
  isTwoPlayerOnline: boolean,
  cheats?: ActiveGameSharkEffects,
) {
  if (v.gameOver) {
    if (p1.mask & PS1Button.START || p1.mask & PS1Button.CROSS) {
      v.p1Score = 0;
      v.p2Score = 0;
      v.lives = cheats?.valkyrieInfLives ? 9 : 5;
      v.level = 1;
      v.bricks = createInitialBricks();
      v.balls = [{ x: 160, y: 185, vx: 1.8, vy: -2.1, owner: 1 }];
      v.gameOver = false;
    }
    return;
  }

  if (cheats?.valkyrieInfLives && v.lives < 9) {
    v.lives = 9;
  }

  const move1 = (p1.mask & PS1Button.RIGHT ? 1 : 0) - (p1.mask & PS1Button.LEFT ? 1 : 0) + p1.lx;
  v.p1x = Math.max(36, Math.min(284, v.p1x + move1 * 3.4));

  if (isTwoPlayerOnline) {
    const move2 = (p2.mask & PS1Button.RIGHT ? 1 : 0) - (p2.mask & PS1Button.LEFT ? 1 : 0) + p2.lx;
    v.p2x = Math.max(36, Math.min(284, v.p2x + move2 * 3.4));
  } else if (v.balls[0]) {
    // AI Co-op partner paddle at top
    v.p2x += (v.balls[0].x - v.p2x) * 0.085;
    v.p2x = Math.max(36, Math.min(284, v.p2x));
  }

  const p1HalfWidth = cheats?.valkyrieWidePaddle ? 48 : 28;

  for (const ball of v.balls) {
    ball.x += ball.vx;
    ball.y += ball.vy;

    if (ball.x < 16 || ball.x > 304) {
      ball.vx = -ball.vx;
      ball.x = Math.max(16, Math.min(304, ball.x));
      psxSound.playTone(320, 0.04, 'square', 0.06);
    }
    if (ball.y < 32) {
      // Top paddle (P2) or top wall
      if (Math.abs(ball.x - v.p2x) < 28) {
        ball.vy = Math.abs(ball.vy);
        ball.vx = ((ball.x - v.p2x) / 28) * 2.6;
        ball.owner = 2;
        psxSound.playTone(540, 0.05, 'triangle', 0.1);
      } else if (ball.y < 20) {
        ball.vy = Math.abs(ball.vy);
      }
    }

    // Bottom paddle (P1)
    if (ball.y >= 206 && ball.y <= 214 && ball.vy > 0 && Math.abs(ball.x - v.p1x) < p1HalfWidth) {
      ball.vy = -Math.abs(ball.vy);
      ball.vx = ((ball.x - v.p1x) / p1HalfWidth) * 2.6;
      ball.owner = 1;
      psxSound.playTone(440, 0.05, 'triangle', 0.1);
    }

    // Missed bottom
    if (ball.y > 236) {
      if (!cheats?.valkyrieInfLives) {
        v.lives--;
      }
      psxSound.playImpact();
      if (v.lives <= 0) {
        v.gameOver = true;
        return;
      }
      ball.x = v.p1x;
      ball.y = 195;
      ball.vx = 1.7;
      ball.vy = -2.1;
    }

    // Brick collisions
    for (let i = v.bricks.length - 1; i >= 0; i--) {
      const b = v.bricks[i];
      if (ball.x >= b.x - 2 && ball.x <= b.x + 25 && ball.y >= b.y - 2 && ball.y <= b.y + 10) {
        ball.vy = -ball.vy;
        b.hp--;
        const pts = cheats?.valkyrieDoubleScore ? 200 : 100;
        if (ball.owner === 1) v.p1Score += pts;
        else v.p2Score += pts;
        if (b.hp <= 0) {
          v.bricks.splice(i, 1);
          psxSound.playTone(680, 0.06, 'square', 0.08);
        } else {
          psxSound.playTone(480, 0.04, 'square', 0.06);
        }
        break;
      }
    }
  }

  if (v.bricks.length === 0) {
    v.level++;
    v.bricks = createInitialBricks();
    v.balls.forEach((b) => {
      b.vx *= 1.08;
      b.vy *= 1.08;
    });
  }
}

function snap(n: number): number {
  // Authentic PS1 GTE lack of subpixel precision
  return Math.round(n);
}

export function renderEmulatorFrame(
  ctx: CanvasRenderingContext2D,
  state: EmulatorEngineState,
  isTwoPlayerOnline: boolean,
) {
  const W = 320;
  const H = 240;

  if (state.bootPhaseFrames > 0) {
    // Authentic PS1 BIOS Boot Diamond & Indigo Console Screen
    const t = 110 - state.bootPhaseFrames;
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, W, H);
    const scale = Math.min(1, t / 30);
    ctx.save();
    ctx.translate(W / 2, H / 2 - 14);
    ctx.scale(scale, scale);

    // Classic diamond emblem
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(34, 0);
    ctx.lineTo(0, 34);
    ctx.lineTo(-34, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(24, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#3b82f6';
    ctx.beginPath();
    ctx.moveTo(0, 24);
    ctx.lineTo(-24, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PSX CLOUDSTATION BIOS', W / 2, H / 2 + 42);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '9px monospace';
    ctx.fillText('32-BIT RISC R3000A · GTE · MEMORY CARD READY', W / 2, H / 2 + 58);
    return;
  }

  if (state.gameId === 'ridge-apex') {
    renderRidgeApex(ctx, state.ridge, isTwoPlayerOnline);
  } else if (state.gameId === 'cyber-strikers') {
    renderCyberStrikers(ctx, state.cyber, isTwoPlayerOnline);
  } else if (state.gameId === 'valkyrie-grid') {
    renderValkyrieGrid(ctx, state.valkyrie, isTwoPlayerOnline);
  }

  if (state.menuPhase === 'title') {
    ctx.fillStyle = 'rgba(9, 11, 16, 0.68)';
    ctx.fillRect(0, 0, W, H);

    const gameMeta = BUILTIN_GAMES.find((g) => g.id === state.gameId);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${gameMeta?.serial || 'SLUS-00000'} · PLAYSTATION`, W / 2, 74);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px monospace';
    ctx.fillText((gameMeta?.title || 'PSX GAME').toUpperCase(), W / 2, 102);

    ctx.fillStyle = '#4c6ef5';
    ctx.fillRect(W / 2 - 72, 114, 144, 2);

    if (Math.floor(state.frame / 22) % 2 === 0) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 11px monospace';
      ctx.fillText('PRESS START BUTTON', W / 2, 162);
    }

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '8px monospace';
    ctx.fillText('© PSX CLOUDSTATION · 1-2 PLAYERS', W / 2, 208);
    return;
  }

  if (state.menuPhase === 'menu') {
    ctx.fillStyle = 'rgba(9, 11, 16, 0.78)';
    ctx.fillRect(0, 0, W, H);

    const gameMeta = BUILTIN_GAMES.find((g) => g.id === state.gameId);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText((gameMeta?.title || 'PSX GAME').toUpperCase(), W / 2, 68);

    ctx.fillStyle = '#161922';
    ctx.fillRect(72, 92, 176, 84);
    ctx.strokeStyle = '#4c6ef5';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(72, 92, 176, 84);

    const items = ['NEW GAME', 'TITLE SCREEN'];
    items.forEach((label, idx) => {
      const y = 122 + idx * 28;
      const selected = state.menuCursor === idx;
      if (selected) {
        ctx.fillStyle = 'rgba(59, 91, 219, 0.35)';
        ctx.fillRect(82, y - 14, 156, 22);
      }
      ctx.fillStyle = selected ? '#fbbf24' : '#cbd5e1';
      ctx.font = selected ? 'bold 12px monospace' : '11px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${selected ? '►' : ' '} ${label}`, 102, y);
    });

    ctx.fillStyle = '#94a3b8';
    ctx.font = '8px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('D-PAD: SELECT · CROSS / START: CONFIRM', W / 2, 206);
    return;
  }

  if (state.paused) {
    ctx.fillStyle = 'rgba(10, 12, 18, 0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', W / 2, H / 2 - 4);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '9px monospace';
    ctx.fillText('PRESS START TO RESUME', W / 2, H / 2 + 14);
  }
}

function renderRidgeApex(ctx: CanvasRenderingContext2D, r: RidgeApexState, isTwoPlayerOnline: boolean) {
  const W = 320;
  const H = 240;
  const horizon = 104;

  // Sunset sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#0f172a');
  sky.addColorStop(0.55, '#312e81');
  sky.addColorStop(1, '#ea580c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, horizon);

  // Low-poly coastal mountains
  const curveShift = trackCurvatureAt(r.p1Pos) * 24;
  ctx.fillStyle = '#1e1b4b';
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  ctx.lineTo(snap(50 - curveShift), 72);
  ctx.lineTo(snap(110 - curveShift), horizon);
  ctx.lineTo(snap(175 - curveShift), 64);
  ctx.lineTo(snap(245 - curveShift), horizon);
  ctx.lineTo(snap(295 - curveShift), 76);
  ctx.lineTo(W, horizon);
  ctx.fill();

  // Pseudo-3D scanline road with PS1 vertex snapping
  const curve = trackCurvatureAt(r.p1Pos);
  for (let y = horizon; y < H; y++) {
    const p = (y - horizon) / (H - horizon);
    const z = 1 / (p + 0.08);
    const stripe = Math.floor(r.p1Pos * 0.25 + z * 1.4) % 2 === 0;
    const roadHalfW = snap(14 + p * 126);
    const center = snap(W / 2 - r.p1X * p * 110 + curve * (1 - p) * (1 - p) * 78);

    // Grass / Shoulder
    ctx.fillStyle = stripe ? '#14532d' : '#166534';
    ctx.fillRect(0, y, W, 1);

    // Rumble strips
    ctx.fillStyle = stripe ? '#dc2626' : '#f8fafc';
    ctx.fillRect(center - roadHalfW - snap(p * 10 + 2), y, roadHalfW * 2 + snap(p * 20 + 4), 1);

    // Asphalt
    ctx.fillStyle = stripe ? '#1e293b' : '#263349';
    ctx.fillRect(center - roadHalfW, y, roadHalfW * 2, 1);

    // Center dashed line
    if (stripe) {
      ctx.fillStyle = '#facc15';
      ctx.fillRect(center - 1, y, 3, 1);
    }
  }

  // Draw Rival / Player 2 car if ahead or nearby
  const relPos = r.p2Pos - r.p1Pos;
  if (relPos > -8 && relPos < 110) {
    const p = Math.max(0.05, Math.min(0.95, 1 - relPos / 110));
    const y = snap(horizon + p * (H - horizon - 24));
    const x = snap(W / 2 + (r.p2X - r.p1X) * p * 110 + curve * (1 - p) * (1 - p) * 78);
    const scale = 0.25 + p * 0.75;
    drawLowPolyCar(ctx, x, y, scale, '#3b82f6', isTwoPlayerOnline ? 'P2' : 'CPU');
  }

  // Draw Player 1 car
  drawLowPolyCar(ctx, snap(W / 2), H - 28, 1.0, '#ef4444', 'P1');

  // HUD bar
  ctx.fillStyle = 'rgba(14, 16, 21, 0.75)';
  ctx.fillRect(0, 0, W, 22);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`LAP ${Math.min(3, r.p1Lap)}/3`, 8, 14);
  ctx.fillText(`${Math.round(r.p1Speed * 52)} KM/H`, 74, 14);
  ctx.textAlign = 'right';
  const sec = (r.p1LapFrames / 60).toFixed(2);
  ctx.fillStyle = '#fbbf24';
  ctx.fillText(`TIME ${sec}s`, W - 8, 14);

  if (r.finishedWinner !== 0) {
    ctx.fillStyle = 'rgba(14, 16, 21, 0.85)';
    ctx.fillRect(48, 86, 224, 68);
    ctx.strokeStyle = '#4c6ef5';
    ctx.strokeRect(48, 86, 224, 68);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      r.finishedWinner === 1 ? 'PLAYER 1 WINS THE RACE!' : isTwoPlayerOnline ? 'PLAYER 2 WINS!' : 'CPU RIVAL WINS!',
      W / 2,
      114,
    );
    ctx.fillStyle = '#94a3b8';
    ctx.font = '9px monospace';
    ctx.fillText('PRESS CROSS OR START TO REMATCH', W / 2, 136);
  }
}

function drawLowPolyCar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  bodyColor: string,
  tag: string,
) {
  const w = snap(36 * scale);
  const h = snap(18 * scale);
  ctx.fillStyle = '#090b10';
  ctx.fillRect(cx - w / 2 - 2, cy - 2, w + 4, h + 4);
  // Tires
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(cx - w / 2 - 2, cy + snap(h * 0.45), snap(8 * scale), snap(h * 0.6));
  ctx.fillRect(cx + w / 2 - snap(6 * scale), cy + snap(h * 0.45), snap(8 * scale), snap(h * 0.6));
  // Chassis
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, cy + h * 0.7);
  ctx.lineTo(cx - w * 0.4, cy);
  ctx.lineTo(cx + w * 0.4, cy);
  ctx.lineTo(cx + w / 2, cy + h * 0.7);
  ctx.closePath();
  ctx.fill();
  // Windshield
  ctx.fillStyle = '#93c5fd';
  ctx.fillRect(cx - snap(w * 0.28), cy - snap(h * 0.35), snap(w * 0.56), snap(h * 0.42));
  // Taillights
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(cx - snap(w * 0.38), cy + snap(h * 0.25), snap(6 * scale), snap(3 * scale));
  ctx.fillRect(cx + snap(w * 0.22), cy + snap(h * 0.25), snap(6 * scale), snap(3 * scale));

  if (scale > 0.45) {
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(tag, cx, cy - snap(h * 0.55));
  }
}

function renderCyberStrikers(ctx: CanvasRenderingContext2D, c: CyberStrikersState, isTwoPlayerOnline: boolean) {
  const W = 320;
  const H = 240;

  // Industrial steel floor grid
  ctx.fillStyle = '#111622';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  for (let x = 16; x < W; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 32);
    ctx.lineTo(x, 226);
    ctx.stroke();
  }
  for (let y = 32; y < 226; y += 24) {
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(304, y);
    ctx.stroke();
  }

  // Arena perimeter
  ctx.strokeStyle = '#475569';
  ctx.strokeRect(16, 32, 288, 194);

  // Center polygonal steel pillar
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(160, 128, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.stroke();

  const drawMech = (x: number, y: number, angle: number, color: string, label: string) => {
    const sx = snap(x);
    const sy = snap(y);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.fillRect(-10, -9, 20, 18);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(4, -3, 12, 6);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(-3, -4, 6, 8);
    ctx.restore();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, sx, sy - 14);
  };

  drawMech(c.p1x, c.p1y, c.p1Angle, '#3b82f6', 'P1');
  drawMech(c.p2x, c.p2y, c.p2Angle, '#ef4444', isTwoPlayerOnline ? 'P2' : 'BOT');

  // Projectiles
  for (const b of c.bullets) {
    ctx.fillStyle = b.owner === 1 ? '#60a5fa' : '#f87171';
    ctx.fillRect(snap(b.x - 2), snap(b.y - 2), 5, 5);
  }

  // Top HUD
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, W, 26);
  ctx.fillStyle = '#60a5fa';
  ctx.font = 'bold 9px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`P1 (${c.p1Wins})`, 8, 11);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(8, 14, 100, 6);
  ctx.fillStyle = '#3b82f6';
  ctx.fillRect(8, 14, c.p1Hp, 6);

  ctx.fillStyle = '#f87171';
  ctx.textAlign = 'right';
  ctx.fillText(`${isTwoPlayerOnline ? 'P2' : 'BOT'} (${c.p2Wins})`, W - 8, 11);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(W - 108, 14, 100, 6);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(W - 108 + (100 - c.p2Hp), 14, c.p2Hp, 6);

  if (c.roundWinner !== 0) {
    ctx.fillStyle = 'rgba(14, 16, 21, 0.82)';
    ctx.fillRect(68, 98, 184, 44);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(c.roundWinner === 1 ? 'PLAYER 1 KO!' : 'PLAYER 2 KO!', W / 2, 124);
  }
}

function renderValkyrieGrid(ctx: CanvasRenderingContext2D, v: ValkyrieGridState, isTwoPlayerOnline: boolean) {
  const W = 320;
  const H = 240;

  ctx.fillStyle = '#0c101b';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#1e293b';
  ctx.strokeRect(12, 24, W - 24, H - 30);

  // Bricks
  for (const b of v.bricks) {
    ctx.fillStyle = b.color;
    ctx.fillRect(snap(b.x), snap(b.y), 24, 9);
    if (b.hp > 1) {
      ctx.strokeStyle = '#f8fafc';
      ctx.strokeRect(snap(b.x), snap(b.y), 24, 9);
    }
  }

  // Paddles
  ctx.fillStyle = '#3b82f6';
  ctx.fillRect(snap(v.p1x - 24), 208, 48, 6);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(snap(v.p2x - 24), 28, 48, 6);

  // Balls
  for (const ball of v.balls) {
    ctx.fillStyle = ball.owner === 1 ? '#93c5fd' : '#fde047';
    ctx.fillRect(snap(ball.x - 3), snap(ball.y - 3), 6, 6);
  }

  // HUD
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, W, 20);
  ctx.fillStyle = '#60a5fa';
  ctx.font = 'bold 9px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`P1:${v.p1Score}`, 8, 13);
  ctx.fillStyle = '#fbbf24';
  ctx.fillText(`${isTwoPlayerOnline ? 'P2' : 'AI'}:${v.p2Score}`, 90, 13);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(`LV ${v.level} · LIVES ${v.lives}`, W - 8, 13);

  if (v.gameOver) {
    ctx.fillStyle = 'rgba(14, 16, 21, 0.85)';
    ctx.fillRect(60, 88, 200, 62);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('GAME OVER', W / 2, 114);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '9px monospace';
    ctx.fillText('PRESS CROSS OR START TO RETRY', W / 2, 134);
  }
}
