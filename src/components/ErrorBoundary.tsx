import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { attemptGuardedChunkReload, isDynamicImportError } from '../lib/lazyWithRetry';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    if (isDynamicImportError(error)) {
      return {
        hasError: true,
        message: 'A fresh app update or network refresh is needed to load this page. Please tap Reload Portal.',
      };
    }
    let readable = error.message || 'An unexpected application error occurred.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && parsed.error) {
        readable = `Access or database error (${parsed.operationType || 'op'} on ${parsed.path || 'record'}): ${parsed.error}`;
      }
    } catch {
      // plain string error
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error) {
    if (isDynamicImportError(error) && attemptGuardedChunkReload()) {
      return;
    }
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh overflow-x-hidden overflow-y-auto bg-[#F0F2F5] flex items-center justify-center p-4 pb-24">
          <div className="bg-white rounded-2xl shadow-sm max-w-md w-full p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-50 text-[#E41E3F] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-[#050505]">Something went wrong</h2>
            <p className="text-sm text-[#65676B] leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="w-full min-h-[44px] rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Portal
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
