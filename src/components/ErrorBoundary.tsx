import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Intentionally suppress internal error details from DOM rendering
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#FFF8E7] px-6 text-center text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
          <div className="max-w-md space-y-4 rounded-2xl border border-[#C9A227]/40 bg-white/95 p-6 shadow-md dark:bg-[#1E1912]">
            <h1 className="font-display text-lg font-bold text-[#3B2A1A] dark:text-[#F2B705]">
              NIONSO IA Studio — Interruption momentanée
            </h1>
            <p className="text-xs opacity-80">
              Un affichage inattendu s’est produit dans cet écran. Vos conversations et crédits restent protégés sur le serveur.
            </p>
            <div className="flex justify-center gap-3">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false })}
                className="rounded-xl border border-[#C9A227]/40 px-4 py-2 text-xs font-semibold"
              >
                Réessayer
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-[#3B2A1A] px-4 py-2 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
              >
                Recharger l’espace
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
