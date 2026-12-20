import React, { useRef } from 'react';
import { PS1Button } from '../emulator/types';
import { Gamepad2, Pin, PinOff } from 'lucide-react';

interface DualShockControllerProps {
  activeMask: number;
  remoteMask: number;
  assignedPort: 1 | 2 | 0;
  physicalGamepadName: string | null;
  pinnedBottom: boolean;
  fullscreenMode?: boolean;
  onTogglePinnedBottom: () => void;
  onButtonHold: (button: PS1Button, pressed: boolean) => void;
}

export const DualShockController: React.FC<DualShockControllerProps> = ({
  activeMask,
  remoteMask,
  assignedPort,
  physicalGamepadName,
  pinnedBottom,
  fullscreenMode = false,
  onTogglePinnedBottom,
  onButtonHold,
}) => {
  const activePointersRef = useRef<Map<number, PS1Button>>(new Map());
  const isPressed = (btn: PS1Button) => Boolean(activeMask & btn);

  const releasePointer = (pointerId: number) => {
    const held = activePointersRef.current.get(pointerId);
    if (held === undefined) return;
    activePointersRef.current.delete(pointerId);
    let stillHeld = false;
    for (const b of activePointersRef.current.values()) {
      if (b === held) {
        stillHeld = true;
        break;
      }
    }
    if (!stillHeld) {
      onButtonHold(held, false);
    }
  };

  const bindTouch = (btn: PS1Button) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
      activePointersRef.current.set(e.pointerId, btn);
      onButtonHold(btn, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      releasePointer(e.pointerId);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      releasePointer(e.pointerId);
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      releasePointer(e.pointerId);
    },
  });

  if (fullscreenMode) {
    return (
      <>
        {/* Portrait Fullscreen: Docked neatly underneath the 4:3 CRT stage */}
        <div className="landscape:hidden shrink-0 w-full bg-[#12151C] border-t border-white/10 px-3 pt-2.5 pb-4 select-none touch-none">
          <div className="grid grid-cols-2 gap-3 max-w-md mx-auto mb-2.5">
            <div className="flex gap-1.5">
              <button
                type="button"
                {...bindTouch(PS1Button.L2)}
                className={`flex-1 min-h-[38px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
                  isPressed(PS1Button.L2)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-300'
                }`}
              >
                L2
              </button>
              <button
                type="button"
                {...bindTouch(PS1Button.L1)}
                className={`flex-1 min-h-[38px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
                  isPressed(PS1Button.L1)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-300'
                }`}
              >
                L1
              </button>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                {...bindTouch(PS1Button.R1)}
                className={`flex-1 min-h-[38px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
                  isPressed(PS1Button.R1)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-300'
                }`}
              >
                R1
              </button>
              <button
                type="button"
                {...bindTouch(PS1Button.R2)}
                className={`flex-1 min-h-[38px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
                  isPressed(PS1Button.R2)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-300'
                }`}
              >
                R2
              </button>
            </div>
          </div>

          <div className="max-w-md mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div className="grid grid-cols-3 gap-1 w-[136px] justify-self-start">
              <div />
              <button
                type="button"
                aria-label="D-Pad Up"
                {...bindTouch(PS1Button.UP)}
                className={`min-h-[44px] min-w-[44px] rounded-lg text-sm font-mono border transition-colors touch-none ${
                  isPressed(PS1Button.UP)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-200'
                }`}
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                aria-label="D-Pad Left"
                {...bindTouch(PS1Button.LEFT)}
                className={`min-h-[44px] min-w-[44px] rounded-lg text-sm font-mono border transition-colors touch-none ${
                  isPressed(PS1Button.LEFT)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-200'
                }`}
              >
                ◀
              </button>
              <div className="min-h-[44px] rounded-lg bg-[#0E1015] border border-white/5" />
              <button
                type="button"
                aria-label="D-Pad Right"
                {...bindTouch(PS1Button.RIGHT)}
                className={`min-h-[44px] min-w-[44px] rounded-lg text-sm font-mono border transition-colors touch-none ${
                  isPressed(PS1Button.RIGHT)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-200'
                }`}
              >
                ▶
              </button>
              <div />
              <button
                type="button"
                aria-label="D-Pad Down"
                {...bindTouch(PS1Button.DOWN)}
                className={`min-h-[44px] min-w-[44px] rounded-lg text-sm font-mono border transition-colors touch-none ${
                  isPressed(PS1Button.DOWN)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-200'
                }`}
              >
                ▼
              </button>
              <div />
            </div>

            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                {...bindTouch(PS1Button.SELECT)}
                className={`min-h-[40px] px-2.5 py-1.5 text-[10px] font-mono rounded border transition-colors touch-none ${
                  isPressed(PS1Button.SELECT)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-300'
                }`}
              >
                SELECT
              </button>
              <button
                type="button"
                {...bindTouch(PS1Button.START)}
                className={`min-h-[40px] px-2.5 py-1.5 text-[10px] font-mono rounded border transition-colors touch-none ${
                  isPressed(PS1Button.START)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B] border-white/10 text-slate-300'
                }`}
              >
                START
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 w-[136px] justify-self-end">
              <div />
              <button
                type="button"
                aria-label="Triangle"
                {...bindTouch(PS1Button.TRIANGLE)}
                className={`min-h-[44px] min-w-[44px] rounded-full text-base font-bold border transition-colors touch-none ${
                  isPressed(PS1Button.TRIANGLE)
                    ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                    : 'bg-[#1C202B] border-white/10 text-emerald-400'
                }`}
              >
                △
              </button>
              <div />
              <button
                type="button"
                aria-label="Square"
                {...bindTouch(PS1Button.SQUARE)}
                className={`min-h-[44px] min-w-[44px] rounded-full text-base font-bold border transition-colors touch-none ${
                  isPressed(PS1Button.SQUARE)
                    ? 'bg-pink-500 border-pink-400 text-white'
                    : 'bg-[#1C202B] border-white/10 text-pink-400'
                }`}
              >
                □
              </button>
              <div />
              <button
                type="button"
                aria-label="Circle"
                {...bindTouch(PS1Button.CIRCLE)}
                className={`min-h-[44px] min-w-[44px] rounded-full text-base font-bold border transition-colors touch-none ${
                  isPressed(PS1Button.CIRCLE)
                    ? 'bg-red-500 border-red-400 text-white'
                    : 'bg-[#1C202B] border-white/10 text-red-400'
                }`}
              >
                ○
              </button>
              <div />
              <button
                type="button"
                aria-label="Cross"
                {...bindTouch(PS1Button.CROSS)}
                className={`min-h-[44px] min-w-[44px] rounded-full text-base font-bold border transition-colors touch-none ${
                  isPressed(PS1Button.CROSS)
                    ? 'bg-blue-500 border-blue-400 text-white'
                    : 'bg-[#1C202B] border-white/10 text-blue-400'
                }`}
              >
                ✕
              </button>
              <div />
            </div>
          </div>
        </div>

        {/* Landscape Fullscreen: Edge-anchored split HUD clusters inside pillarbox / corners */}
        <div className="hidden landscape:flex pointer-events-none fixed inset-x-0 bottom-0 z-30 items-end justify-between px-3 sm:px-6 pb-3 sm:pb-5 select-none touch-none">
          {/* Left Cluster: L2/L1 + D-Pad + SELECT */}
          <div className="pointer-events-auto bg-[#12151C]/75 backdrop-blur-sm border border-white/15 rounded-2xl p-2 sm:p-2.5 flex flex-col items-center gap-1.5">
            <div className="flex gap-1.5 w-full">
              <button
                type="button"
                {...bindTouch(PS1Button.L2)}
                className={`flex-1 min-h-[36px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
                  isPressed(PS1Button.L2)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-slate-200'
                }`}
              >
                L2
              </button>
              <button
                type="button"
                {...bindTouch(PS1Button.L1)}
                className={`flex-1 min-h-[36px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
                  isPressed(PS1Button.L1)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-slate-200'
                }`}
              >
                L1
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 w-[136px]">
              <div />
              <button
                type="button"
                aria-label="D-Pad Up"
                {...bindTouch(PS1Button.UP)}
                className={`min-h-[44px] min-w-[44px] rounded-lg text-sm font-mono border transition-colors touch-none ${
                  isPressed(PS1Button.UP)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-slate-100'
                }`}
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                aria-label="D-Pad Left"
                {...bindTouch(PS1Button.LEFT)}
                className={`min-h-[44px] min-w-[44px] rounded-lg text-sm font-mono border transition-colors touch-none ${
                  isPressed(PS1Button.LEFT)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-slate-100'
                }`}
              >
                ◀
              </button>
              <div className="min-h-[44px] rounded-lg bg-[#0E1015]/80 border border-white/5" />
              <button
                type="button"
                aria-label="D-Pad Right"
                {...bindTouch(PS1Button.RIGHT)}
                className={`min-h-[44px] min-w-[44px] rounded-lg text-sm font-mono border transition-colors touch-none ${
                  isPressed(PS1Button.RIGHT)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-slate-100'
                }`}
              >
                ▶
              </button>
              <div />
              <button
                type="button"
                aria-label="D-Pad Down"
                {...bindTouch(PS1Button.DOWN)}
                className={`min-h-[44px] min-w-[44px] rounded-lg text-sm font-mono border transition-colors touch-none ${
                  isPressed(PS1Button.DOWN)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-slate-100'
                }`}
              >
                ▼
              </button>
              <div />
            </div>

            <button
              type="button"
              {...bindTouch(PS1Button.SELECT)}
              className={`w-full min-h-[36px] px-3 py-1 text-[10px] font-mono rounded border transition-colors touch-none ${
                isPressed(PS1Button.SELECT)
                  ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                  : 'bg-[#1C202B]/90 border-white/10 text-slate-300'
              }`}
            >
              SELECT
            </button>
          </div>

          {/* Right Cluster: R1/R2 + Face Buttons + START */}
          <div className="pointer-events-auto bg-[#12151C]/75 backdrop-blur-sm border border-white/15 rounded-2xl p-2 sm:p-2.5 flex flex-col items-center gap-1.5">
            <div className="flex gap-1.5 w-full">
              <button
                type="button"
                {...bindTouch(PS1Button.R1)}
                className={`flex-1 min-h-[36px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
                  isPressed(PS1Button.R1)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-slate-200'
                }`}
              >
                R1
              </button>
              <button
                type="button"
                {...bindTouch(PS1Button.R2)}
                className={`flex-1 min-h-[36px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
                  isPressed(PS1Button.R2)
                    ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-slate-200'
                }`}
              >
                R2
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 w-[136px]">
              <div />
              <button
                type="button"
                aria-label="Triangle"
                {...bindTouch(PS1Button.TRIANGLE)}
                className={`min-h-[44px] min-w-[44px] rounded-full text-base font-bold border transition-colors touch-none ${
                  isPressed(PS1Button.TRIANGLE)
                    ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                    : 'bg-[#1C202B]/90 border-white/10 text-emerald-400'
                }`}
              >
                △
              </button>
              <div />
              <button
                type="button"
                aria-label="Square"
                {...bindTouch(PS1Button.SQUARE)}
                className={`min-h-[44px] min-w-[44px] rounded-full text-base font-bold border transition-colors touch-none ${
                  isPressed(PS1Button.SQUARE)
                    ? 'bg-pink-500 border-pink-400 text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-pink-400'
                }`}
              >
                □
              </button>
              <div />
              <button
                type="button"
                aria-label="Circle"
                {...bindTouch(PS1Button.CIRCLE)}
                className={`min-h-[44px] min-w-[44px] rounded-full text-base font-bold border transition-colors touch-none ${
                  isPressed(PS1Button.CIRCLE)
                    ? 'bg-red-500 border-red-400 text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-red-400'
                }`}
              >
                ○
              </button>
              <div />
              <button
                type="button"
                aria-label="Cross"
                {...bindTouch(PS1Button.CROSS)}
                className={`min-h-[44px] min-w-[44px] rounded-full text-base font-bold border transition-colors touch-none ${
                  isPressed(PS1Button.CROSS)
                    ? 'bg-blue-500 border-blue-400 text-white'
                    : 'bg-[#1C202B]/90 border-white/10 text-blue-400'
                }`}
              >
                ✕
              </button>
              <div />
            </div>

            <button
              type="button"
              {...bindTouch(PS1Button.START)}
              className={`w-full min-h-[36px] px-3 py-1 text-[10px] font-mono rounded border transition-colors touch-none ${
                isPressed(PS1Button.START)
                  ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                  : 'bg-[#1C202B]/90 border-white/10 text-slate-300'
              }`}
            >
              START
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <div
      className={
        pinnedBottom
          ? 'fixed bottom-0 left-0 right-0 z-40 bg-[#12151C]/95 backdrop-blur-md border-t border-white/15 px-3 pt-2.5 pb-3 shadow-2xl select-none touch-none'
          : 'bg-[#161922] border border-white/10 rounded-xl p-3.5 sm:p-5 select-none touch-none'
      }
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${
          pinnedBottom ? 'pb-2 mb-2 border-b border-white/10 max-w-2xl mx-auto' : 'pb-3 mb-3 sm:mb-4 border-b border-white/10'
        }`}
      >
        <div className="flex items-center gap-2">
          <Gamepad2 className="w-4 h-4 text-[#4C6EF5]" />
          <h3 className="text-xs sm:text-sm font-semibold text-white">
            DualShock Touch Pad
          </h3>
        </div>

        <div className="flex items-center gap-2.5 text-[11px] sm:text-xs text-slate-400 font-mono">
          <span>{assignedPort === 0 ? 'Spectator' : `Port ${assignedPort}`}</span>
          <span className="hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline">
            {physicalGamepadName ? `USB/BT: ${physicalGamepadName.slice(0, 18)}` : 'Multi-Touch + Keyboard'}
          </span>
          {remoteMask !== 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-400">Peer</span>
            </>
          )}
          <button
            type="button"
            onClick={onTogglePinnedBottom}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-sans font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              pinnedBottom
                ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                : 'bg-[#1C202B] border-white/10 text-slate-300 hover:text-white'
            }`}
          >
            {pinnedBottom ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
            <span>{pinnedBottom ? 'Lepas Dock' : 'Pin Bawah'}</span>
          </button>
        </div>
      </div>

      {/* Shoulder Triggers */}
      <div className={`grid grid-cols-2 gap-3 sm:gap-8 max-w-xl mx-auto ${pinnedBottom ? 'mb-2' : 'mb-3'}`}>
        <div className="flex gap-1.5 sm:gap-2">
          <button
            type="button"
            {...bindTouch(PS1Button.L2)}
            className={`flex-1 min-h-[36px] sm:min-h-[40px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
              isPressed(PS1Button.L2)
                ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                : 'bg-[#1C202B] border-white/10 text-slate-300 hover:bg-[#252A38]'
            }`}
          >
            L2
          </button>
          <button
            type="button"
            {...bindTouch(PS1Button.L1)}
            className={`flex-1 min-h-[36px] sm:min-h-[40px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
              isPressed(PS1Button.L1)
                ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                : 'bg-[#1C202B] border-white/10 text-slate-300 hover:bg-[#252A38]'
            }`}
          >
            L1
          </button>
        </div>

        <div className="flex gap-1.5 sm:gap-2">
          <button
            type="button"
            {...bindTouch(PS1Button.R1)}
            className={`flex-1 min-h-[36px] sm:min-h-[40px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
              isPressed(PS1Button.R1)
                ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                : 'bg-[#1C202B] border-white/10 text-slate-300 hover:bg-[#252A38]'
            }`}
          >
            R1
          </button>
          <button
            type="button"
            {...bindTouch(PS1Button.R2)}
            className={`flex-1 min-h-[36px] sm:min-h-[40px] rounded-md text-xs font-mono font-semibold border transition-colors touch-none ${
              isPressed(PS1Button.R2)
                ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                : 'bg-[#1C202B] border-white/10 text-slate-300 hover:bg-[#252A38]'
            }`}
          >
            R2
          </button>
        </div>
      </div>

      {/* Main Thumb Zone: D-Pad left, Select/Start center, Action buttons right */}
      <div className="max-w-xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4">
        {/* D-Pad */}
        <div className="grid grid-cols-3 gap-1 sm:gap-1.5 w-[134px] sm:w-[144px] justify-self-start sm:justify-self-center">
          <div />
          <button
            type="button"
            aria-label="D-Pad Up"
            {...bindTouch(PS1Button.UP)}
            className={`min-h-[44px] min-w-[42px] rounded-lg text-sm font-mono border transition-colors touch-none ${
              isPressed(PS1Button.UP)
                ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                : 'bg-[#1C202B] border-white/10 text-slate-200'
            }`}
          >
            ▲
          </button>
          <div />
          <button
            type="button"
            aria-label="D-Pad Left"
            {...bindTouch(PS1Button.LEFT)}
            className={`min-h-[44px] min-w-[42px] rounded-lg text-sm font-mono border transition-colors touch-none ${
              isPressed(PS1Button.LEFT)
                ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                : 'bg-[#1C202B] border-white/10 text-slate-200'
            }`}
          >
            ◀
          </button>
          <div className="min-h-[44px] rounded-lg bg-[#12151C] border border-white/5" />
          <button
            type="button"
            aria-label="D-Pad Right"
            {...bindTouch(PS1Button.RIGHT)}
            className={`min-h-[44px] min-w-[42px] rounded-lg text-sm font-mono border transition-colors touch-none ${
              isPressed(PS1Button.RIGHT)
                ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                : 'bg-[#1C202B] border-white/10 text-slate-200'
            }`}
          >
            ▶
          </button>
          <div />
          <button
            type="button"
            aria-label="D-Pad Down"
            {...bindTouch(PS1Button.DOWN)}
            className={`min-h-[44px] min-w-[42px] rounded-lg text-sm font-mono border transition-colors touch-none ${
              isPressed(PS1Button.DOWN)
                ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                : 'bg-[#1C202B] border-white/10 text-slate-200'
            }`}
          >
            ▼
          </button>
          <div />
        </div>

        {/* Select / Start */}
        <div className="flex flex-col items-center gap-2">
          <div className="flex flex-col sm:flex-row items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              {...bindTouch(PS1Button.SELECT)}
              className={`min-h-[38px] px-2.5 py-1.5 text-[10px] sm:text-[11px] font-mono rounded border transition-colors touch-none ${
                isPressed(PS1Button.SELECT)
                  ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                  : 'bg-[#1C202B] border-white/10 text-slate-300'
              }`}
            >
              SELECT
            </button>
            <button
              type="button"
              {...bindTouch(PS1Button.START)}
              className={`min-h-[38px] px-2.5 py-1.5 text-[10px] sm:text-[11px] font-mono rounded border transition-colors touch-none ${
                isPressed(PS1Button.START)
                  ? 'bg-[#3B5BDB] border-[#4C6EF5] text-white'
                  : 'bg-[#1C202B] border-white/10 text-slate-300'
              }`}
            >
              START
            </button>
          </div>
          {!pinnedBottom && (
            <p className="hidden sm:block text-[11px] text-slate-400 text-center">
              Arrow Keys · Z (×) · X (○) · A (□) · S (△)
            </p>
          )}
        </div>

        {/* Action Buttons (Triangle, Circle, Cross, Square) */}
        <div className="grid grid-cols-3 gap-1 sm:gap-1.5 w-[134px] sm:w-[144px] justify-self-end sm:justify-self-center">
          <div />
          <button
            type="button"
            aria-label="Triangle"
            {...bindTouch(PS1Button.TRIANGLE)}
            className={`min-h-[44px] min-w-[42px] rounded-full text-base font-bold border transition-colors touch-none ${
              isPressed(PS1Button.TRIANGLE)
                ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                : 'bg-[#1C202B] border-white/10 text-emerald-400 hover:bg-[#252A38]'
            }`}
          >
            △
          </button>
          <div />
          <button
            type="button"
            aria-label="Square"
            {...bindTouch(PS1Button.SQUARE)}
            className={`min-h-[44px] min-w-[42px] rounded-full text-base font-bold border transition-colors touch-none ${
              isPressed(PS1Button.SQUARE)
                ? 'bg-pink-500 border-pink-400 text-white'
                : 'bg-[#1C202B] border-white/10 text-pink-400 hover:bg-[#252A38]'
            }`}
          >
            □
          </button>
          <div />
          <button
            type="button"
            aria-label="Circle"
            {...bindTouch(PS1Button.CIRCLE)}
            className={`min-h-[44px] min-w-[42px] rounded-full text-base font-bold border transition-colors touch-none ${
              isPressed(PS1Button.CIRCLE)
                ? 'bg-red-500 border-red-400 text-white'
                : 'bg-[#1C202B] border-white/10 text-red-400 hover:bg-[#252A38]'
            }`}
          >
            ○
          </button>
          <div />
          <button
            type="button"
            aria-label="Cross"
            {...bindTouch(PS1Button.CROSS)}
            className={`min-h-[44px] min-w-[42px] rounded-full text-base font-bold border transition-colors touch-none ${
              isPressed(PS1Button.CROSS)
                ? 'bg-blue-500 border-blue-400 text-white'
                : 'bg-[#1C202B] border-white/10 text-blue-400 hover:bg-[#252A38]'
            }`}
          >
            ✕
          </button>
          <div />
        </div>
      </div>
    </div>
  );
};
