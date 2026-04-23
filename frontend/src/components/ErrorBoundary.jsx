import React from 'react';
import { AlertTriangle, RefreshCcw, Home } from 'lucide-react';
import { Button } from './ui/button';

/**
 * Top-level React error boundary. Any uncaught render/lifecycle error inside
 * the wrapped subtree is caught here so the whole app never falls back to a
 * blank white screen. In development we surface the stack; in production we
 * show a friendly fallback plus a reload button.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, info: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    this.setState({ info });
    // eslint-disable-next-line no-console
    console.error('[EcoTrip] Uncaught UI error:', error, info?.componentStack);
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null, info: null });
    window.location.reload();
  };

  handleHome = () => {
    this.setState({ hasError: false, error: null, info: null });
    window.location.href = '/';
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const isDev = import.meta.env.DEV;
    const stack = this.state.error?.stack || this.state.error?.message || 'Unknown error';

    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="max-w-xl w-full bg-card border border-border rounded-2xl shadow-soft p-8 text-center">
          <div className="mx-auto w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center mb-4">
            <AlertTriangle className="w-7 h-7 text-destructive" />
          </div>
          <h1 className="font-serif text-2xl font-bold text-foreground mb-2">
            Something went wrong
          </h1>
          <p className="text-sm text-muted-foreground mb-6">
            EcoTrip hit an unexpected error and couldn't finish rendering this page.
            Your data is safe — reload to try again, or head back to the dashboard.
          </p>
          <div className="flex gap-3 justify-center flex-wrap">
            <Button onClick={this.handleReload} className="rounded-full gap-2">
              <RefreshCcw className="w-4 h-4" /> Reload page
            </Button>
            <Button onClick={this.handleHome} variant="outline" className="rounded-full gap-2">
              <Home className="w-4 h-4" /> Go home
            </Button>
          </div>
          {isDev && (
            <details className="mt-6 text-left">
              <summary className="text-xs text-muted-foreground cursor-pointer">
                Technical details (dev mode)
              </summary>
              <pre className="mt-2 p-3 rounded-lg bg-muted text-xs overflow-auto max-h-64 whitespace-pre-wrap break-words">
                {stack}
              </pre>
            </details>
          )}
        </div>
      </div>
    );
  }
}
