import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { DoneCard } from '../components/DoneCard'
import { MusicPlayer } from '../components/MusicPlayer'
import { ProgressBar } from '../components/ProgressBar'
import { Screen } from '../components/Screen'
import { SwipeButtons } from '../components/SwipeButtons'
import { SwipeCard } from '../components/SwipeCard'
import { TrackCardFace } from '../components/TrackCardFace'
import { useTrackPlayback } from '../hooks/useTrackPlayback'
import { musicService } from '../services'
import {
  canUndo,
  currentIndex,
  currentTrack,
  isComplete,
  MAX_MERGED_PLAYLISTS,
  nextTrack,
  sessionKey,
  sessionStats,
  sessionTitle,
  type Decision,
} from '../state/swipeSession'
import { hasOtherContributors, trackOrigin } from '../lib/trackOrigin'
import { getShufflePreference } from '../state/preferences'
import { useSwipeSession } from '../state/SwipeSessionContext'

/** Shift+arrow jumps this far through the song. */
const SEEK_STEP_MS = 10_000

/**
 * The card gets the height left over after the header and the controls, so the
 * screen does not scroll, also on short phones. A size container lets the card
 * measure that space (cqw/cqh); it needs a fixed screen height (`h-full`), not
 * only a minimum. The minimum height keeps the card usable on very small
 * screens; there the page scrolls instead.
 */
const CARD_AREA = 'flex min-h-72 flex-1 flex-col items-center [container-type:size]'
/** The square cover plus about 11rem of song text below it must fit in the card area. */
const CARD_WIDTH = 'w-[min(100cqw,calc(100cqh-11rem))]'

export default function Swipe() {
  const { playlistIds } = useParams<{ playlistIds: string }>()
  // Normalised so `a,,a` and `a` are the same session.
  const key = [...new Set((playlistIds ?? '').split(',').filter(Boolean))].join(',')
  const navigate = useNavigate()
  const { state, dispatch } = useSwipeSession()
  // Tagged with the session they belong to, so switching playlists never shows a stale one.
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null)
  /** 1 = keep (card flies right), -1 = skip (card flies left), 0 = undo (card fades in place). */
  const [exitDirection, setExitDirection] = useState(1)
  /**
   * True once the user swiped on this visit. Finishing then auto-continues to
   * results; coming back from results shows the static done card instead.
   */
  const [swipedThisVisit, setSwipedThisVisit] = useState(false)
  const [loadProgress, setLoadProgress] = useState<{ key: string; loaded: number; total: number } | null>(null)

  const ready = !!key && sessionKey(state.playlists) === key
  const error = loadError && !ready && loadError.key === key ? loadError.message : null
  const progress = loadProgress?.key === key ? loadProgress : null
  const merged = state.playlists.length > 1
  const shared = useMemo(() => hasOtherContributors(state.sourceTracks), [state.sourceTracks])

  // Load the playlists unless this session is already running (e.g. back from results).
  useEffect(() => {
    if (!key || ready) return
    let cancelled = false
    const ids = key.split(',')
    const single = ids.length === 1
    // Loaded / total songs per playlist, summed for one progress line.
    const counts = new Map<string, { loaded: number; total: number }>()
    const report = (id: string, loaded: number, total: number) => {
      if (cancelled) return
      counts.set(id, { loaded, total })
      const sum = [...counts.values()].reduce((a, c) => ({ loaded: a.loaded + c.loaded, total: a.total + c.total }))
      setLoadProgress({ key, ...sum })
    }

    // The playlist loads before its tracks so the service knows the owner's name for "added by".
    const loadSource = async (id: string) => {
      const playlist = await musicService.getPlaylist(id)
      if (!playlist) throw new Error(single ? 'This playlist could not be found.' : 'One of these playlists could not be found.')
      if (!playlist.readable) {
        throw new Error(
          single
            ? 'Spotify only lets Swipeify read playlists you own or collaborate on.'
            : `Spotify only lets Swipeify read playlists you own or collaborate on, and “${playlist.name}” isn’t one.`,
        )
      }
      report(id, 0, playlist.trackCount)
      const tracks = await musicService.getPlaylistTracks(id, (loaded, total) => report(id, loaded, total))
      return { playlist, tracks }
    }

    Promise.resolve()
      .then(() => {
        if (ids.length > MAX_MERGED_PLAYLISTS) throw new Error(`You can combine up to ${MAX_MERGED_PLAYLISTS} playlists at once.`)
        return Promise.all(ids.map(loadSource))
      })
      .then((sources) => {
        if (cancelled) return
        if (sources.every((s) => s.tracks.length === 0)) {
          setLoadError({ key, message: `There are no playable songs in ${single ? 'this playlist' : 'these playlists'}.` })
        } else {
          dispatch({ type: 'start', sources, shuffleSeed: getShufflePreference() ? `${key}/${Date.now()}` : undefined })
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError({ key, message: e instanceof Error ? e.message : 'Something went wrong' })
      })
    return () => {
      cancelled = true
    }
  }, [key, ready, dispatch])

  const track = ready ? currentTrack(state) : null
  const peek = ready ? nextTrack(state) : null
  const complete = ready && isComplete(state)
  const justFinished = complete && swipedThisVisit
  const { availability, hasStarted, isPlaying, positionMs, durationMs, volume, unlock, toggle, replay, seekTo, seekBy, setVolume } =
    useTrackPlayback(track)

  const decide = useCallback(
    (decision: Decision) => {
      if (!track) return
      setExitDirection(decision === 'keep' ? 1 : -1)
      setSwipedThisVisit(true)
      unlock()
      dispatch({ type: 'decide', decision })
    },
    [track, unlock, dispatch],
  )

  const undoable = ready && canUndo(state)
  const undo = useCallback(() => {
    if (!undoable) return
    setExitDirection(0)
    unlock()
    dispatch({ type: 'undo' })
  }, [undoable, unlock, dispatch])

  // Keyboard: ← skip, → keep, Shift+←/→ jump 10 s, space play/pause, Z or Backspace undo.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const pressed = event.key.toLowerCase()
      if (!['arrowleft', 'arrowright', ' ', 'z', 'backspace'].includes(pressed)) return
      event.preventDefault()
      if (event.shiftKey && (pressed === 'arrowleft' || pressed === 'arrowright')) {
        // Holding Shift+arrow keeps scrubbing, like in most players.
        seekBy(pressed === 'arrowleft' ? -SEEK_STEP_MS : SEEK_STEP_MS)
        return
      }
      // Holding a key must not decide (or undo) track after track.
      if (event.repeat) return
      if (pressed === 'arrowleft') decide('skip')
      else if (pressed === 'arrowright') decide('keep')
      else if (pressed === ' ') toggle()
      else undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [decide, toggle, undo, seekBy])

  const stats = sessionStats(state)

  return (
    <Screen className="h-full gap-5">
      <header className="flex items-center justify-between gap-3">
        <Link
          to="/playlists"
          aria-label="Back to playlists"
          className="-ml-2 grid size-9 shrink-0 place-items-center rounded-full text-muted hover:text-cream"
        >
          <ChevronLeft size={20} />
        </Link>
        <p className="eyebrow truncate" title={ready && merged ? state.playlists.map((p) => p.name).join(', ') : undefined}>
          {ready ? sessionTitle(state.playlists) : 'Loading'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/results')}
          disabled={!ready || complete}
          className="shrink-0 text-xs font-medium tracking-wide text-champagne transition-opacity hover:text-cream disabled:opacity-0"
        >
          Finish
        </button>
      </header>

      {error ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <p className="font-serif text-2xl">{error}</p>
          <Link to="/playlists" className="mt-4 text-sm text-champagne">
            Choose {key.includes(',') ? 'other playlists' : 'another playlist'}
          </Link>
        </div>
      ) : !ready ? (
        <div className="flex flex-1 flex-col gap-5">
          <div className="h-px bg-line" />
          <div className={CARD_AREA}>
            <div className="grid aspect-[4/5] w-[min(100cqw,80cqh)] place-items-center rounded-[28px] bg-surface">
              <p className="animate-pulse text-xs tabular-nums tracking-wide text-muted">
                {progress && progress.total > 0
                  ? `Loading ${progress.loaded.toLocaleString()} / ${progress.total.toLocaleString()}`
                  : 'Loading songs…'}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <>
          <ProgressBar value={currentIndex(state)} total={state.tracks.length} />

          <div className={`relative z-10 ${CARD_AREA}`}>
            <div className={`relative grid grid-cols-1 ${CARD_WIDTH}`}>
              {complete && (
                <DoneCard
                  kept={stats.kept}
                  total={stats.total}
                  autoContinue={justFinished}
                  onReview={() => navigate('/results')}
                  onRestart={() => {
                    setSwipedThisVisit(false)
                    dispatch({ type: 'restart' })
                  }}
                  onChooseAnother={() => navigate('/playlists')}
                />
              )}

              {peek && (
                <motion.div
                  key={`peek-${peek.id}`}
                  aria-hidden
                  className="pointer-events-none z-0 min-w-0 [grid-area:1/1]"
                  initial={{ opacity: 0, scale: 0.9, y: 24 }}
                  animate={{ opacity: 0.55, scale: 0.94, y: 14 }}
                  transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                >
                  <TrackCardFace track={peek} origin={trackOrigin(peek, state.playlists, shared)} />
                </motion.div>
              )}

              <AnimatePresence custom={exitDirection}>
                {track && (
                  <SwipeCard key={track.id} track={track} origin={trackOrigin(track, state.playlists, shared)} onDecide={decide} />
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="flex w-full flex-col gap-6">
            {!complete && (
              <MusicPlayer
                availability={availability}
                hasStarted={hasStarted}
                isPlaying={isPlaying}
                positionMs={positionMs}
                durationMs={durationMs}
                volume={volume}
                externalUrl={track?.externalUrl ?? null}
                onToggle={toggle}
                onReplay={replay}
                onSeek={seekTo}
                onVolume={setVolume}
              />
            )}
            <SwipeButtons onDecide={decide} onUndo={undo} disabled={complete} undoDisabled={!undoable} />
            <p className="hidden text-center text-[11px] tracking-wide text-muted/70 sm:block">
              ← skip · keep → · space play/pause · ⇧←/→ ±10s · Z undo
            </p>
          </div>
        </>
      )}
    </Screen>
  )
}
