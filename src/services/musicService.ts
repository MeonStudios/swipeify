import { LIKED_SONGS_ID, type Playlist, type SavedPlaylist, type Track } from '../types/music'

/** Reports loading progress for long track lists: `total` may grow as pages arrive. */
export type ProgressCallback = (loaded: number, total: number) => void

/**
 * Everything the screens need from a music provider. Pages depend on this
 * interface only, never on Spotify directly.
 */
export interface MusicService {
  /** Liked Songs first, then the user's playlists (readable ones before followed ones). */
  getPlaylists(): Promise<Playlist[]>
  getPlaylist(playlistId: string): Promise<Playlist | null>
  /**
   * All playable tracks, without episodes, local files, unavailable tracks or
   * duplicates. Tracks someone else added carry `addedBy`; its name is only
   * known for people whose playlist was loaded first (via `getPlaylists` or
   * `getPlaylist`).
   */
  getPlaylistTracks(playlistId: string, onProgress?: ProgressCallback): Promise<Track[]>
  /**
   * Creates a private playlist with `trackUris`. Pass the `progress` of a
   * failed attempt (from `PlaylistSaveError`) to add only the missing tracks
   * to the playlist that attempt already created, instead of making a duplicate.
   */
  createPlaylist(name: string, trackUris: string[], resume?: SaveProgress): Promise<SavedPlaylist>
  /**
   * Adds `trackUris` to one of the user's own or collaborative playlists,
   * leaving out tracks it already contains. Safe to call again after a
   * `PlaylistSaveError`: pass its `progress` and only what is still missing is added.
   */
  addToPlaylist(playlist: Playlist, trackUris: string[], resume?: SaveProgress): Promise<SavedPlaylist>
}

/** Playlists `addToPlaylist` accepts: ones the user owns or collaborates on (not Liked Songs). */
export const canAddTo = (playlist: Playlist) => playlist.readable && playlist.id !== LIKED_SONGS_ID

/** How far a playlist save got before it failed. */
export interface SaveProgress {
  playlist: SavedPlaylist
  /** This many of the tracks being saved are in the playlist so far. */
  added: number
}

/** Saving failed after the playlist was created; `progress` resumes it. */
export class PlaylistSaveError extends Error {
  readonly progress: SaveProgress

  constructor(cause: unknown, progress: SaveProgress) {
    super(cause instanceof Error ? cause.message : 'Could not add all tracks to the playlist.', { cause })
    this.name = 'PlaylistSaveError'
    this.progress = progress
  }
}
