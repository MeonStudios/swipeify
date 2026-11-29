// Domain types for music data. They mirror the shape of the Spotify Web API
// (camelCased) so the Spotify service only needs a thin mapping layer.

export interface Image {
  url: string
  width: number | null
  height: number | null
}

export interface Artist {
  id: string
  name: string
}

export interface Album {
  id: string
  name: string
  images: Image[]
}

export interface Track {
  id: string
  /** Spotify URI, e.g. `spotify:track:...`; used for playback and when adding tracks to a playlist. */
  uri: string
  name: string
  artists: Artist[]
  album: Album
  durationMs: number
  /** Link that opens the track in Spotify. */
  externalUrl: string
  /**
   * Who added the track to the playlist (playlist tracks only, not Liked
   * Songs). `name` is null when Spotify doesn't tell us; `isYou` marks the
   * user's own additions (absent in sessions saved before it existed, which
   * only recorded other people).
   */
  addedBy?: { id: string; name: string | null; isYou?: boolean }
  /** Ids of the session's playlists this track appears in (set when a session starts). */
  sourcePlaylistIds?: string[]
}

/** Id of the pseudo-playlist that stands for the user's Liked Songs. */
export const LIKED_SONGS_ID = 'liked-songs'

export interface Playlist {
  id: string
  uri: string
  name: string
  description: string
  images: Image[]
  ownerName: string
  trackCount: number
  /**
   * Whether Swipeify may read the tracks. Spotify only exposes the contents of
   * playlists the user owns or collaborates on (and Liked Songs).
   */
  readable: boolean
  /** Link that opens the playlist in Spotify. */
  externalUrl: string
}

/** A playlist Swipeify saved tracks to: one it created, or an existing one it added to. */
export interface SavedPlaylist {
  id: string
  name: string
  /** How many tracks this save put into the playlist. */
  trackCount: number
  /** Tracks that were left out because the playlist already had them (always 0 for a new playlist). */
  alreadyThere: number
  /** Link to open the playlist in Spotify. */
  url: string
}
