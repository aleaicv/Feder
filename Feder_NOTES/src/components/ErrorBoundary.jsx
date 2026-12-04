import React from 'react';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Feder Notes error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            padding: 40,
            textAlign: 'center',
            color: 'var(--text-primary)',
            background: 'var(--bg-app)',
            height: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
          }}
        >
          <h2 style={{ margin: 0 }}>Something went wrong in Feder Notes.</h2>
          <p style={{ color: 'var(--text-secondary)', maxWidth: 520, margin: 0 }}>
            {this.state.error ? String(this.state.error) : 'Unexpected runtime error'}
          </p>
          <button className="btn-primary-compact" onClick={() => window.location.reload()}>
            Reload Workspace
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
