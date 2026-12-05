import { Component, type ErrorInfo, type ReactNode } from 'react'
import { isChunkError, isWebGLError, reloadOnce } from '../lib/recover'

type State = { error: unknown; failed: boolean; reloading: boolean }

/**
 * The app's last line: whatever a page throws while drawing ends up here. A stale chunk after a
 * redeploy reloads the page once by itself; anything else gets a quiet page on the set that says
 * so, and a way back. It sits outside the router, so it uses plain links.
 */
export class AppError extends Component<{ children: ReactNode }, State> {
  state: State = { error: undefined, failed: false, reloading: false }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { failed: true, error }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    if (isChunkError(error) && reloadOnce()) this.setState({ reloading: true })
    else console.error(error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    // The page is on its way back: just the paper, as while a page loads.
    if (this.state.reloading) return <div className="ut ut-loading" aria-busy="true" />
    const webgl = isWebGLError(this.state.error)
    return (
      <main className="ut ut-desk">
        <div className="ut-desk-col ut-lost">
          <header className="ut-wordmark"><a href="/" className="ut-lost-home">Unwrap <em>Together</em></a></header>
          <div className="ut-grow" />
          <span className="ut-mono">{webgl ? 'The set won’t light' : 'A slip on the set'}</span>
          <h1 className="ut-h-step">{webgl ? 'This browser can’t draw the gift.' : 'Something went wrong — reload.'}</h1>
          <p className="ut-sub">
            {webgl
              ? 'It needs WebGL, which is switched off or busy here. Reload, or open the same link in an up-to-date Chrome, Safari or Firefox.'
              : 'Reloading usually puts it right. A gift waits on the server, so its link still works.'}
          </p>
          <div className="ut-grow" />
          <button type="button" className="ut-btn ut-btn-ink" onClick={() => location.reload()}>
            <span>Reload</span><span className="ut-arrow">→</span>
          </button>
        </div>
      </main>
    )
  }
}
