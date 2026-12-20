import { type EmulatorEngineState } from './psxGamesEngine';
import { PS1Button, type ControllerState, type GameDefinition } from './types';

export type AiPhase =
  | 'off'
  | 'boot'
  | 'press_start'
  | 'select_new_game'
  | 'playing'
  | 'rematch'
  | 'resume';

export interface EjsVisionState {
  started: boolean;
  meanLuma: number;
  motion: number;
  visionReliable: boolean;
}

export interface AutoPlayAiContext {
  customFrame: number;
  discActiveFrame: number;
  stillFrames: number;
  rematchCooldown: number;
  titleWaitFrames: number;
  menuWaitFrames: number;
}

export function createAutoPlayAiContext(): AutoPlayAiContext {
  return {
    customFrame: 0,
    discActiveFrame: 0,
    stillFrames: 0,
    rematchCooldown: 0,
    titleWaitFrames: 0,
    menuWaitFrames: 0,
  };
}

export function resetAutoPlayAiContext(ctx: AutoPlayAiContext): void {
  ctx.customFrame = 0;
  ctx.discActiveFrame = 0;
  ctx.stillFrames = 0;
  ctx.rematchCooldown = 0;
  ctx.titleWaitFrames = 0;
  ctx.menuWaitFrames = 0;
}

export function getAiPhaseLabel(phase: AiPhase): string {
  switch (phase) {
    case 'boot':
      return 'AI: Booting Game';
    case 'press_start':
      return 'AI: Tekan START';
    case 'select_new_game':
      return 'AI: Pilih NEW GAME';
    case 'playing':
      return 'AI: Sedang Bermain';
    case 'rematch':
      return 'AI: Lanjut / Mulai Ulang';
    case 'resume':
      return 'AI: Lanjutkan Game';
    default:
      return 'AI Nonaktif';
  }
}

function trackCurvatureLookahead(pos: number): number {
  const s = (pos % 1200) / 1200;
  if (s > 0.12 && s < 0.32) return 0.9;
  if (s > 0.42 && s < 0.62) return -1.1;
  if (s > 0.72 && s < 0.88) return 0.7;
  return 0;
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function computeAutoPlayInput(
  engine: EmulatorEngineState,
  activeGameId: GameDefinition['id'],
  isCustomExe: boolean,
  isCommercialDisc: boolean,
  ejsVision: EjsVisionState,
  ctx: AutoPlayAiContext,
  frame: number,
): { input: ControllerState; phase: AiPhase } {
  const empty: ControllerState = { mask: 0, lx: 0, ly: 0, rx: 0, ry: 0 };

  // Commercial PS1 disc images (.bin / .iso / .chd / .pbp / .img / .cue) running on PCSX-ReARMed WASM
  if (isCommercialDisc && activeGameId === 'custom-psx') {
    if (!ejsVision.started) {
      return { input: empty, phase: 'boot' };
    }

    ctx.discActiveFrame++;
    const df = ctx.discActiveFrame;

    // Wait briefly for PS1 BIOS / publisher logo splash
    if (df < 180) {
      return { input: empty, phase: 'boot' };
    }

    // Phase 1: Skip FMVs/logos and advance "PRESS START BUTTON" (US/PAL/JP compatible)
    if (df < 540) {
      const local = df - 180;
      const step = local % 90;
      let mask = 0;
      if (step >= 8 && step < 18) mask = PS1Button.START;
      else if (step >= 38 && step < 48) mask = PS1Button.CROSS;
      else if (step >= 68 && step < 78) mask = PS1Button.CIRCLE;
      return { input: { ...empty, mask }, phase: 'press_start' };
    }

    // Phase 2: Confirm default highlighted menu entry (e.g., ARCADE / NEW GAME / 1P START)
    // Avoid moving cursor up/down so we don't drift into OPTION / GALLERY menus.
    if (df < 760) {
      const local = df - 540;
      const step = local % 55;
      let mask = 0;
      if (step >= 10 && step < 20) mask = PS1Button.CROSS;
      else if (step >= 30 && step < 40) mask = PS1Button.START;
      else if (step >= 45 && step < 52) mask = PS1Button.CIRCLE;
      return { input: { ...empty, mask }, phase: 'select_new_game' };
    }

    // Optional lightweight vision guard when WebGL/2D pixel readback is readable
    if (ejsVision.visionReliable) {
      if (ejsVision.meanLuma < 8) {
        // Pure black loading / stage transition screen
        return { input: empty, phase: 'boot' };
      }

      if (ctx.rematchCooldown > 0) {
        ctx.rematchCooldown--;
      }

      if (ejsVision.motion < 2.2) {
        ctx.stillFrames++;
      } else {
        ctx.stillFrames = Math.max(0, ctx.stillFrames - 3);
      }

      // If stuck on a static prompt, cutscene, Continue, or Game Over screen for ~3 seconds
      if (ctx.stillFrames > 180 && ctx.rematchCooldown === 0) {
        const pulse = df % 36;
        let mask = 0;
        if (pulse >= 4 && pulse < 14) mask = PS1Button.CROSS;
        else if (pulse >= 20 && pulse < 28) mask = PS1Button.START;
        if (ctx.stillFrames > 260) {
          ctx.stillFrames = 0;
          ctx.rematchCooldown = 120;
        }
        return { input: { ...empty, mask }, phase: 'rematch' };
      }
    }

    // Phase 3: Active arcade gameplay controller (NO START spam so game never pauses)
    // Tuned for run-and-gun / action games like Metal Slug X, platformers, shooters & fighters:
    // - Strong RIGHT advance with tactical LEFT step-back, UP aim-up, and DOWN crouch
    // - Rapid-fire SQUARE (primary weapon/attack)
    // - Periodic CROSS (jump / accelerate) and CIRCLE (grenade / secondary) / R1 (special)
    let mask = 0;
    const moveCycle = df % 300;
    if (moveCycle < 140) mask |= PS1Button.RIGHT;
    else if (moveCycle < 176) mask |= PS1Button.RIGHT | PS1Button.UP;
    else if (moveCycle < 210) mask |= PS1Button.LEFT;
    else if (moveCycle < 245) mask |= PS1Button.DOWN;
    else mask |= PS1Button.RIGHT;

    // Rapid primary attack (Square)
    if (df % 10 < 5) mask |= PS1Button.SQUARE;

    // Rhythmic jump / accelerate (Cross)
    const jumpCycle = df % 84;
    if (jumpCycle >= 20 && jumpCycle < 34) mask |= PS1Button.CROSS;

    // Periodic grenade / special / secondary (Circle & R1)
    if (df % 135 >= 110 && df % 135 < 120) mask |= PS1Button.CIRCLE;
    if (df % 210 >= 188 && df % 210 < 198) mask |= PS1Button.R1;

    return { input: { ...empty, mask }, phase: 'playing' };
  }

  // Homebrew PS-X EXE running in native TypeScript MIPS R3000A core
  if (isCustomExe && activeGameId === 'custom-psx') {
    ctx.customFrame++;
    const cf = ctx.customFrame;

    if (cf < 100) {
      return { input: empty, phase: 'boot' };
    }
    if (cf < 200) {
      const pulseStart = (cf - 100) % 28 < 8;
      return {
        input: { ...empty, mask: pulseStart ? PS1Button.START : 0 },
        phase: 'press_start',
      };
    }
    if (cf < 320) {
      const local = cf - 200;
      let mask = 0;
      if (local >= 25 && local < 35) mask = PS1Button.CROSS;
      else if (local >= 60 && local < 70) mask = PS1Button.START;
      return { input: { ...empty, mask }, phase: 'select_new_game' };
    }

    let mask = 0;
    const cycle = cf % 240;
    if (cycle < 110) mask |= PS1Button.RIGHT;
    else if (cycle < 160) mask |= PS1Button.LEFT;
    else if (cycle < 200) mask |= PS1Button.UP;
    else mask |= PS1Button.DOWN;

    if (cf % 14 < 6) mask |= PS1Button.SQUARE;
    if (cf % 48 >= 20 && cf % 48 < 30) mask |= PS1Button.CROSS;

    return { input: { ...empty, mask }, phase: 'playing' };
  }

  // Built-in PS1 titles: Boot -> Press START -> Select NEW GAME -> Play
  if (engine.bootPhaseFrames > 0) {
    ctx.titleWaitFrames = 0;
    ctx.menuWaitFrames = 0;
    return { input: empty, phase: 'boot' };
  }

  if (engine.menuPhase === 'title') {
    ctx.titleWaitFrames++;
    ctx.menuWaitFrames = 0;
    const shouldPressStart = ctx.titleWaitFrames >= 40 && (ctx.titleWaitFrames - 40) % 30 < 6;
    return {
      input: { ...empty, mask: shouldPressStart ? PS1Button.START : 0 },
      phase: 'press_start',
    };
  }

  if (engine.menuPhase === 'menu') {
    ctx.menuWaitFrames++;
    ctx.titleWaitFrames = 0;
    let mask = 0;
    if (ctx.menuWaitFrames >= 25 && engine.menuCursor !== 0 && ctx.menuWaitFrames % 20 < 5) {
      mask = PS1Button.UP;
    } else if (ctx.menuWaitFrames >= 45 && (ctx.menuWaitFrames - 45) % 28 < 6) {
      mask = PS1Button.CROSS;
    }
    return { input: { ...empty, mask }, phase: 'select_new_game' };
  }

  ctx.titleWaitFrames = 0;
  ctx.menuWaitFrames = 0;

  if (engine.paused) {
    const pulseResume = frame % 30 < 5;
    return {
      input: { ...empty, mask: pulseResume ? PS1Button.START : 0 },
      phase: 'resume',
    };
  }

  if (engine.gameId === 'ridge-apex') {
    const r = engine.ridge;
    if (r.finishedWinner !== 0) {
      const pulse = frame % 28 < 6;
      return {
        input: { ...empty, mask: pulse ? PS1Button.CROSS : 0 },
        phase: 'rematch',
      };
    }

    let mask = PS1Button.CROSS; // Full throttle
    const curveNow = trackCurvatureLookahead(r.p1Pos);
    const curveAhead = trackCurvatureLookahead(r.p1Pos + 65);
    const curveBias = (curveNow + curveAhead * 0.5) * 0.16;

    // Choose safe lane when approaching rival car
    let targetX = curveBias;
    const relPos = r.p2Pos - r.p1Pos;
    if (relPos > -4 && relPos < 40 && Math.abs(r.p2X - r.p1X) < 0.35) {
      targetX = r.p2X >= 0 ? -0.45 : 0.45;
    }
    targetX = Math.max(-0.72, Math.min(0.72, targetX));

    if (r.p1X < targetX - 0.05) mask |= PS1Button.RIGHT;
    else if (r.p1X > targetX + 0.05) mask |= PS1Button.LEFT;

    return { input: { ...empty, mask }, phase: 'playing' };
  }

  if (engine.gameId === 'cyber-strikers') {
    const c = engine.cyber;
    if (c.roundWinner !== 0) {
      return { input: empty, phase: 'rematch' };
    }

    let mask = 0;
    let moveX = 0;
    let moveY = 0;

    // Keep tactical spacing & strafe around enemy
    const toEnemyX = c.p2x - c.p1x;
    const toEnemyY = c.p2y - c.p1y;
    const enemyDist = Math.hypot(toEnemyX, toEnemyY) || 1;
    const targetAngle = Math.atan2(toEnemyY, toEnemyX);

    if (enemyDist > 125) {
      moveX += toEnemyX / enemyDist;
      moveY += toEnemyY / enemyDist;
    } else if (enemyDist < 85) {
      moveX -= toEnemyX / enemyDist;
      moveY -= toEnemyY / enemyDist;
    }

    // Orbit strafe direction alternating gently
    const strafeSign = Math.sin(frame * 0.015) >= 0 ? 1 : -1;
    moveX += (-toEnemyY / enemyDist) * 0.85 * strafeSign;
    moveY += (toEnemyX / enemyDist) * 0.85 * strafeSign;

    // Dodge incoming enemy bullets and dash if very close
    let dangerNear = false;
    for (const b of c.bullets) {
      if (b.owner !== 2) continue;
      const dx = c.p1x - b.x;
      const dy = c.p1y - b.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 58 && dist > 1) {
        const bSpd = Math.hypot(b.vx, b.vy) || 1;
        const approach = (dx * b.vx + dy * b.vy) / (dist * bSpd);
        if (approach > 0.35) {
          // Move perpendicular to bullet trajectory
          const px = -b.vy / bSpd;
          const py = b.vx / bSpd;
          const side = dx * px + dy * py >= 0 ? 1 : -1;
          moveX += px * side * 2.2;
          moveY += py * side * 2.2;
          if (dist < 32) dangerNear = true;
        }
      }
    }

    // Avoid central pillar at (160, 128)
    const pdx = c.p1x - 160;
    const pdy = c.p1y - 128;
    const pDist = Math.hypot(pdx, pdy) || 1;
    if (pDist < 42) {
      moveX += (pdx / pDist) * 1.8;
      moveY += (pdy / pDist) * 1.8;
    }

    // Keep away from arena walls
    if (c.p1x < 44) moveX += 1.2;
    if (c.p1x > 276) moveX -= 1.2;
    if (c.p1y < 60) moveY += 1.2;
    if (c.p1y > 196) moveY -= 1.2;

    if (moveX > 0.25) mask |= PS1Button.RIGHT;
    else if (moveX < -0.25) mask |= PS1Button.LEFT;
    if (moveY > 0.25) mask |= PS1Button.DOWN;
    else if (moveY < -0.25) mask |= PS1Button.UP;

    if (dangerNear && c.p1Dash === 0) {
      mask |= PS1Button.SQUARE;
    }

    // Aim turret toward enemy
    const angleDiff = normalizeAngle(targetAngle - c.p1Angle);
    if (angleDiff > 0.08) mask |= PS1Button.R1;
    else if (angleDiff < -0.08) mask |= PS1Button.L1;

    // Fire when aligned
    if (Math.abs(angleDiff) < 0.34 && c.p1Cooldown === 0) {
      mask |= PS1Button.CROSS;
    }

    return { input: { ...empty, mask }, phase: 'playing' };
  }

  // Valkyrie Grid (Prism Breaker)
  const v = engine.valkyrie;
  if (v.gameOver) {
    const pulse = frame % 28 < 6;
    return {
      input: { ...empty, mask: pulse ? PS1Button.CROSS : 0 },
      phase: 'rematch',
    };
  }

  let targetX = 160;
  if (v.balls.length > 0) {
    // Prioritize descending ball closest to bottom paddle
    const descending = v.balls.filter((b) => b.vy > 0).sort((a, b) => b.y - a.y);
    const tracked = descending[0] || v.balls[0];

    if (tracked.vy > 0 && tracked.y < 208) {
      const framesToImpact = (208 - tracked.y) / tracked.vy;
      let predX = tracked.x + tracked.vx * framesToImpact;
      // Reflect predicted X off side walls [16, 304]
      while (predX < 16 || predX > 304) {
        if (predX < 16) predX = 32 - predX;
        if (predX > 304) predX = 608 - predX;
      }
      targetX = predX;
    } else {
      targetX = tracked.x;
    }

    // Slight aim nudge toward remaining brick cluster
    if (v.bricks.length > 0) {
      const aimBrick = v.bricks[frame % v.bricks.length];
      targetX += Math.max(-10, Math.min(10, (targetX - aimBrick.x) * 0.08));
    }
  }

  let mask = 0;
  if (v.p1x < targetX - 4) mask |= PS1Button.RIGHT;
  else if (v.p1x > targetX + 4) mask |= PS1Button.LEFT;

  return { input: { ...empty, mask }, phase: 'playing' };
}
