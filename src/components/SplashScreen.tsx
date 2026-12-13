import React, { useEffect, useState } from 'react';
import { HimaraGiraffeLogo, NionsoOkapiLogo } from './BrandLogos';

interface SplashScreenProps {
  isReady: boolean;
  onComplete: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ isReady, onComplete }) => {
  const [phase, setPhase] = useState<'enter' | 'visible' | 'exit'>('enter');
  const [elapsedLong, setElapsedLong] = useState(false);

  useEffect(() => {
    const enterTimer = setTimeout(() => setPhase('visible'), 40);
    const minTimer = setTimeout(() => {
      if (isReady) {
        setPhase('exit');
      }
    }, 1600);
    const longTimer = setTimeout(() => {
      setElapsedLong(true);
    }, 2200);

    return () => {
      clearTimeout(enterTimer);
      clearTimeout(minTimer);
      clearTimeout(longTimer);
    };
  }, [isReady]);

  useEffect(() => {
    if (isReady && elapsedLong && phase !== 'exit') {
      setPhase('exit');
    }
  }, [isReady, elapsedLong, phase]);

  useEffect(() => {
    if (phase === 'exit') {
      const doneTimer = setTimeout(onComplete, 350);
      return () => clearTimeout(doneTimer);
    }
  }, [phase, onComplete]);

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-white pt-safe pb-safe transition-opacity duration-300 ${
        phase === 'enter' ? 'opacity-0' : phase === 'exit' ? 'opacity-0' : 'opacity-100'
      }`}
      aria-label="Chargement de NIONSO IA Studio"
    >
      <div className="flex flex-col items-center justify-center px-6 text-center">
        <NionsoOkapiLogo size={92} variant="roundedSquare" className="shadow-sm" />
        <h1 className="mt-5 font-display text-xl font-bold tracking-tight text-[#3B2A1A]">
          NIONSO IA Studio
        </h1>
        {elapsedLong && !isReady && (
          <div
            className="mt-4 h-4 w-4 animate-spin rounded-full border-2 border-[#C9A227]/30 border-t-[#B8860B]"
            aria-label="Chargement en cours"
          />
        )}
      </div>

      {/* Très bas du premier écran : Logo Himara Group + slogan & Okapi du monde en dessous */}
      <div className="absolute inset-x-0 bottom-5 flex flex-col items-center gap-1.5 px-6 pb-safe text-center">
        <div className="flex items-center gap-2 text-[#3B2A1A]">
          <HimaraGiraffeLogo size={22} />
          <span className="font-display text-xs font-bold tracking-wide">Himara Group</span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-[#B8860B]">
          <NionsoOkapiLogo size={16} />
          <span>L’Okapi du monde</span>
        </div>
      </div>
    </div>
  );
};
