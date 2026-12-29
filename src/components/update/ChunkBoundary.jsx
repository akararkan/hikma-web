/* A lazy page file that cannot be loaded (after a deploy) used to unmount the whole app: React 19 drops the tree on an
   uncaught render error. This boundary sits around the routes and, for THAT one kind of error only, keeps the page quiet
   so <UpdateHost/> (outside it) can reload once or show the force dialog. Every other error is thrown on, unchanged. */
import React from 'react'
import { isChunkError } from '../../lib/update/chunkGuard.js'
import { webUpdater } from '../../lib/update/runtime.js'

export class ChunkBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) {
    /* The vite:preloadError event usually got there first (the controller treats the second report within 3 s as the same
       failure). This covers an import that failed without the event. */
    if (isChunkError(error)) { try { webUpdater().onChunkError() } catch { /* never throw from here */ } }
  }
  render() {
    const { error } = this.state
    if (error && !isChunkError(error)) throw error
    return error ? null : this.props.children
  }
}

/* Around the lazy toast: if its file (or anything in it) fails, the prompt simply does not show. The page is never taken down by it. */
export class QuietBoundary extends React.Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? null : this.props.children }
}
