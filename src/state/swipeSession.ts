import { shuffled } from '../lib/random'
import type { Playlist, Track } from '../types/music'

export type Decision = 'keep' | 'skip'

export interface DecisionEntry {
  trackId: string
  decision: Decision
}

export interface SwipeState {
  /** The playlists being swiped; empty when no session is running. Several are merged into one. */
  playlists: Playlist[]
  /** Tracks in swipe order (shuffled or not). */
  tracks: Track[]
  /** Tracks in source order (playlist by playlist); the new playlist keeps this order. */
  sourceTracks: Track[]
  /** Ordered: entry i is the decision for tracks[i]. */
  decisions: DecisionEntry[]
  /** How many tracks were dropped because an earlier playlist already had them. */
  duplicates: number
}

export interface PlaylistSource {
  playlist: Playlist
  tracks: Track[]
}

export type SwipeAction =
  /**
   * Merges the sources into one session, dropping tracks that appear in more
   * than one. `shuffleSeed` swipes them in a random (seeded, so reproducible) order.
   */
  | { type: 'start'; sources: PlaylistSource[]; shuffleSeed?: string }
  | { type: 'decide'; decision: Decision }
  /** Takes back the last decision; that track becomes the current one again. */
  | { type: 'undo' }
  /** Flips the decision for an already reviewed track (drop a keeper, rescue a skipped one). */
  | { type: 'changeDecision'; trackId: string; decision: Decision }
  | { type: 'restart' }
  | { type: 'reset' }

export const initialSwipeState: SwipeState = {
  playlists: [],
  tracks: [],
  sourceTracks: [],
  decisions: [],
  duplicates: 0,
}

/**
 * Concatenates the sources' tracks in order, keeping the first copy of each
 * track. Every track records which of the playlists it appears in.
 */
export function mergeSources(sources: PlaylistSource[]): { tracks: Track[]; duplicates: number } {
  const byId = new Map<string, Track>()
  let duplicates = 0
  for (const { playlist, tracks } of sources) {
    for (const track of tracks) {
      const first = byId.get(track.id)
      if (first) {
        duplicates++
        if (!first.sourcePlaylistIds!.includes(playlist.id)) first.sourcePlaylistIds!.push(playlist.id)
      } else {
        byId.set(track.id, { ...track, sourcePlaylistIds: [playlist.id] })
      }
    }
  }
  return { tracks: [...byId.values()], duplicates }
}

export function swipeReducer(state: SwipeState, action: SwipeAction): SwipeState {
  switch (action.type) {
    case 'start': {
      const { tracks, duplicates } = mergeSources(action.sources)
      return {
        playlists: action.sources.map((source) => source.playlist),
        tracks: action.shuffleSeed ? shuffled(tracks, action.shuffleSeed) : tracks,
        sourceTracks: tracks,
        decisions: [],
        duplicates,
      }
    }

    case 'decide': {
      const track = currentTrack(state)
      if (!track) return state
      return {
        ...state,
        decisions: [...state.decisions, { trackId: track.id, decision: action.decision }],
      }
    }

    case 'undo':
      if (state.decisions.length === 0) return state
      return { ...state, decisions: state.decisions.slice(0, -1) }

    case 'changeDecision':
      return {
        ...state,
        decisions: state.decisions.map((entry) =>
          entry.trackId === action.trackId ? { ...entry, decision: action.decision } : entry,
        ),
      }

    case 'restart':
      return { ...state, decisions: [] }

    case 'reset':
      return initialSwipeState
  }
}

// ── Selectors ────────────────────────────────────────────────────────────────

export const hasSession = (state: SwipeState) => state.playlists.length > 0

/** Identifies a set of playlists in URLs: their ids, comma separated. */
export const sessionKey = (playlists: Pick<Playlist, 'id'>[]) => playlists.map((p) => p.id).join(',')

/** "Chill", "Chill + Gym" or "Chill, Gym + 2 more". */
export function sessionTitle(playlists: Pick<Playlist, 'name'>[]): string {
  const names = playlists.map((p) => p.name)
  if (names.length <= 2) return names.join(' + ')
  return `${names[0]}, ${names[1]} + ${names.length - 2} more`
}

/** Most playlists one session merges; keeps loading time and Spotify's rate limit in check. */
export const MAX_MERGED_PLAYLISTS = 10

/** Spotify caps playlist names at 100 characters. */
export const MAX_PLAYLIST_NAME = 100

/** The name a new playlist gets when the user doesn't type one. */
export function suggestedPlaylistName(playlists: Pick<Playlist, 'name'>[], now = new Date()): string {
  const name = `${sessionTitle(playlists)} · Swipeified`
  if (playlists.length > 0 && name.length <= MAX_PLAYLIST_NAME) return name
  const month = now.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
  return `Swipeified Mix · ${month}`
}

export const currentIndex = (state: SwipeState) => state.decisions.length

export const currentTrack = (state: SwipeState): Track | null =>
  state.tracks[currentIndex(state)] ?? null

export const nextTrack = (state: SwipeState): Track | null =>
  state.tracks[currentIndex(state) + 1] ?? null

export const isComplete = (state: SwipeState) =>
  state.tracks.length > 0 && currentIndex(state) >= state.tracks.length

export const canUndo = (state: SwipeState) => state.decisions.length > 0

function tracksWith(state: SwipeState, decision: Decision): Track[] {
  const ids = new Set(state.decisions.filter((entry) => entry.decision === decision).map((entry) => entry.trackId))
  return state.sourceTracks.filter((track) => ids.has(track.id))
}

/** Kept tracks, in the source playlist's order (even when swiped shuffled). */
export const keptTracks = (state: SwipeState): Track[] => tracksWith(state, 'keep')

/** Skipped tracks, in the source playlist's order. */
export const skippedTracks = (state: SwipeState): Track[] => tracksWith(state, 'skip')

export function sessionStats(state: SwipeState) {
  const kept = state.decisions.filter((entry) => entry.decision === 'keep').length
  return {
    kept,
    skipped: state.decisions.length - kept,
    unseen: state.tracks.length - state.decisions.length,
    total: state.tracks.length,
  }
}
