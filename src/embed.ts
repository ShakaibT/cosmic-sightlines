/** Embed mode: `?embed=1` shows the simulation alone, with a small credit that links back, for use in a frame on another page. */
export const isEmbedSearch = (search: string): boolean => new URLSearchParams(search).get('embed') === '1';
export const EMBED: boolean = typeof window !== 'undefined' && isEmbedSearch(window.location.search);
