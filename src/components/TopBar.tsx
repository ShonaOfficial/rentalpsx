import React from 'react';
import type { User } from 'firebase/auth';
import { LogIn, LogOut } from 'lucide-react';

export type AppTab = 'console' | 'multiplayer' | 'memcard' | 'gameshark' | 'debug';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  user: User | null;
  authReady: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'console', label: 'Console' },
  { id: 'multiplayer', label: 'Multiplayer' },
  { id: 'memcard', label: 'Memory Card' },
  { id: 'gameshark', label: 'GameShark' },
  { id: 'debug', label: 'Debug' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  user,
  authReady,
  onSignIn,
  onSignOut,
}) => {
  return (
    <header className="border-b border-white/10 bg-[#12151C]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
        <button
          type="button"
          onClick={() => onSelectTab('console')}
          className="text-base sm:text-lg font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4C6EF5] rounded"
        >
          PSX CloudStation
        </button>

        <nav className="flex items-center gap-4 sm:gap-6 overflow-x-auto" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-4 sm:py-5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4C6EF5] ${
                  active
                    ? 'border-[#4C6EF5] text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          {!authReady ? (
            <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">Memuat akun...</span>
          ) : user ? (
            <button
              type="button"
              onClick={onSignOut}
              title={`Signed in as ${user.email || user.displayName}`}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-200 bg-[#1C202B] hover:bg-[#252A38] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <span className="max-w-[140px] truncate">{user.displayName || user.email}</span>
              <LogOut className="w-3.5 h-3.5 text-slate-400" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#3B5BDB] hover:bg-[#4C6EF5] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Masuk Google</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
