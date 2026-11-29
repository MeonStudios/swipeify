import type { Playlist, Track } from '../types/music'

/** Whether anyone besides the user added songs to these tracks' playlists. */
export const hasOtherContributors = (tracks: Track[]) =>
  tracks.some((track) => track.addedBy && !track.addedBy.isYou)

/**
 * Where a card's song came from: the playlist(s), when several were merged,
 * and who added it. "Added by you" only shows when `shared` (others added
 * songs too); on a playlist only you add to it would be on every card.
 * Null when there is nothing to say.
 */
export function trackOrigin(track: Track, playlists: Pick<Playlist, 'id' | 'name'>[], shared: boolean): string | null {
  const parts: string[] = []
  if (playlists.length > 1) {
    const names = (track.sourcePlaylistIds ?? [])
      .map((id) => playlists.find((p) => p.id === id)?.name)
      .filter((name): name is string => !!name)
    if (names.length > 0) parts.push(`From ${names.length <= 2 ? names.join(' + ') : `${names[0]} + ${names.length - 1} more`}`)
  }
  const adder = track.addedBy
  if (adder && (!adder.isYou || shared)) {
    const added = `added by ${adder.isYou ? 'you' : (adder.name ?? 'a collaborator')}`
    parts.push(parts.length === 0 ? added[0].toUpperCase() + added.slice(1) : added)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}
