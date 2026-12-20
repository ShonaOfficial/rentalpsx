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

export interface AutoPlayAiContext {
  customFrame: number;
  titleWaitFrames: number;
  menuWaitFrames: number;
}

export function createAutoPlayAiContext(): AutoPlayAiContext {
  return {
    customFrame: 0,
    titleWaitFrames: 0,
    menuWaitFrames: 0,
  };
}

export function resetAutoPlayAiContext(ctx: AutoPlayAiContext): void {
  ctx.customFrame = 0;
  ctx.titleWaitFrames = 0;
  ctx.menuWaitFrames = 0;
}

export function getAiPhaseLabel(phase: AiPhase): string {
  switch (phase) {
    case 'boot':
      return 'AI: Booting BIOS';
    case 'press_start':
      return 'AI: Tekan START';
    case 'select_new_game':
      return 'AI: Pilih NEW GAME';
    case 'playing':
      return 'AI: Sedang Bermain';
    case 'rematch':
      return 'AI: Mulai Ulang Game';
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
  ctx: AutoPlayAiContext,
  frame: number,
): { input: ControllerState; phase: AiPhase } {
  const empty: ControllerState = { mask: 0, lx: 0, ly: 0, rx: 0, ry: 0 };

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
      if (local < 25) mask = 0;
      else if (local >= 25 && local < 33) mask = PS1Button.DOWN;
      else if (local >= 50 && local < 58) mask = PS1Button.UP;
      else if (local >= 75 && local < 84) mask = PS1Button.CROSS;
      else if (local >= 100 && local < 109) mask = PS1Button.START;
      return { input: { ...empty, mask }, phase: 'select_new_game' };
    }

    let mask = 0;
    const cycle = cf % 240;
    if (cycle < 70) mask |= PS1Button.RIGHT;
    else if (cycle < 140) mask |= PS1Button.LEFT;
    else if (cycle < 190) mask |= PS1Button.UP;
    else mask |= PS1Button.DOWN;

    if (cf % 18 < 6) mask |= PS1Button.CROSS;
    if (cf % 60 >= 30 && cf % 60 < 38) mask |= PS1Button.SQUARE;
    if (cf % 180 >= 172 && cf % 180 < 178) mask |= PS1Button.START;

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
