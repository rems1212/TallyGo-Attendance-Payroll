import { Component } from 'react'
import ErrorSupportCard from '../support/ErrorSupportCard'

export default class AppErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error) {
    console.error('TallyGo rendering error:', error?.name || 'Unknown error')
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-canvas p-3 sm:p-6">
        <section className="w-full max-w-xl space-y-4 rounded-card border border-slate-200 bg-white p-4 shadow-card sm:p-6" role="alert">
          <div>
            <h1 className="font-heading text-xl font-bold text-obsidian">TallyGo needs to reload</h1>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Something unexpected interrupted this screen. Your saved attendance is not changed by this display error.
            </p>
          </div>
          <ErrorSupportCard errorCode={this.state.error?.code} />
          <button type="button" className="btn-primary min-h-11 w-full" onClick={() => window.location.reload()}>
            Reload TallyGo
          </button>
        </section>
      </main>
    )
  }
}
