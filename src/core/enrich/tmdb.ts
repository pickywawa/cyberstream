import type { Person, TmdbListItem } from '../types';
import { tmdb_result } from '../../rust/generated/cyberstream';

export const TMDB_IMG = 'https://image.tmdb.org/t/p/';
export const img = (path: string | null | undefined, size: 'w92' | 'w185' | 'w300' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original') =>
  path ? `${TMDB_IMG}${size}${path}` : undefined;

/** Rewrites a stored TMDB image url to another size (we store w342 posters / w1280 backdrops) */
export function resizeTmdb(url: string | undefined, size: string): string | undefined {
  if (!url) return url;
  // the whole size segment: providers store "w600_and_h900_bestv2" style urls (not valid with another size prefix)
  return url.replace(/(image\.tmdb\.org\/t\/p\/)[^/]+/, `$1${size}`);
}

export interface TmdbDetails {
  tmdbId: number;
  title: string;
  year?: number;
  poster?: string;
  backdrop?: string;
  logo?: string;
  plot?: string;
  rating?: number;
  genres?: string[];
  cast?: string[];
  director?: string;
  trailer?: string;
  durationSec?: number;
  origLang?: string;
  imdbId?: string;
  cert?: string;
  certAge?: number;
  recos?: number[];
  people?: Person[];
  collection?: { id: number; name: string };
}

export interface TmdbCollection {
  id: number;
  name: string;
  overview?: string;
  backdrop?: string;
  parts: { tmdbId: number; title: string; year?: number; poster?: string }[];
}

export interface TmdbPerson {
  id: number;
  name: string;
  bio?: string;
  birthday?: string;
  deathday?: string;
  place?: string;
  photo?: string;
  knownFor?: string;
  credits: { kind: 'movie' | 'tv'; tmdbId: number; title: string; year?: number; character?: string; job?: string; popularity: number }[];
}

type Kind = 'movie' | 'tv';

/** Minimal TMDB v3 client: accepts either a v4 read token (JWT) or a v3 api key */
export class Tmdb {
  private queue: Promise<unknown> = Promise.resolve();
  private last = 0;
  constructor(private token: string, private lang = 'fr-FR', private minGapMs = 60) {}
  /** language tag of every answer ("en-GB") */
  get language(): string {
    return this.lang;
  }
  /** ISO country of the language tag ("pt-BR" → BR): release dates, ratings, streaming offers */
  get region(): string {
    return this.lang.split('-')[1] || 'US';
  }

  /**
   * urgent: a page the user is waiting for (actor page) skips the queue of background enrichment;
   * that queue runs one request at a time, so a page used to wait behind it on a TV.
   */
  async get<T>(path: string, params: Record<string, string | number | undefined> = {}, urgent = false): Promise<T> {
    const q = new URLSearchParams();
    q.set('language', this.lang);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
    const isV3Key = /^[a-f0-9]{32}$/i.test(this.token.trim());
    if (isV3Key) q.set('api_key', this.token.trim());
    const headers: Record<string, string> = { accept: 'application/json' };
    if (!isV3Key) headers.authorization = `Bearer ${this.token.trim()}`;
    // simple global rate limiting (TMDB soft limit ≈ 40-50 req/s)
    const run = async () => {
      const wait = this.last + this.minGapMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.last = Date.now();
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await fetch(`https://api.themoviedb.org/3${path}?${q}`, { headers });
        if (res.status === 429) {
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
          continue;
        }
        if (!res.ok) throw new Error(`TMDB ${res.status}`);
        return res.json();
      }
      throw new Error('TMDB rate limited');
    };
    if (urgent) return run() as Promise<T>;
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p as Promise<T>;
  }

  async validate(): Promise<boolean> {
    try {
      await this.get('/configuration');
      return true;
    } catch {
      return false;
    }
  }

  private parse<T>(action: string, data: unknown, kind: Kind = 'movie'): T {
    return JSON.parse(tmdb_result(action, kind, this.lang, JSON.stringify(data)));
  }

  async list(kind: Kind, list: string, pages = 2): Promise<TmdbListItem[]> {
    const out: TmdbListItem[] = [];
    for (let page = 1; page <= pages; page++) {
      const path = list.startsWith('trending') ? `/trending/${kind}/${list.split(':')[1] || 'week'}` : `/${kind}/${list}`;
      const r = await this.get<any>(path, { page, region: this.region });
      out.push(...this.parse<TmdbListItem[]>('list', r, kind));
    }
    return out;
  }

  /** /discover with filters (platform, genre, origin…), best first */
  async discover(kind: Kind, params: Record<string, string | number>, pages = 2): Promise<TmdbListItem[]> {
    const out: TmdbListItem[] = [];
    for (let page = 1; page <= pages; page++) {
      const r = await this.get<any>(`/discover/${kind}`, { include_adult: 'false', ...params, page });
      out.push(...this.parse<TmdbListItem[]>('list', r, kind));
      if (page >= (r.total_pages || 1)) break;
    }
    return out;
  }

  async search(kind: Kind, query: string, year?: number): Promise<TmdbListItem | null> {
    const r = await this.get<any>(`/search/${kind}`, {
      query,
      [kind === 'movie' ? 'year' : 'first_air_date_year']: year,
      include_adult: 'false',
    });
    let res = r.results || [];
    if (!res.length && year) {
      const r2 = await this.get<any>(`/search/${kind}`, { query, include_adult: 'false' });
      res = r2.results || [];
    }
    return res.length ? this.parse<TmdbListItem[]>('list', { results: [res[0]] }, kind)[0] : null;
  }

  async details(kind: Kind, id: number): Promise<TmdbDetails> {
    const langShort = this.lang.slice(0, 2);
    const r = await this.get<any>(`/${kind}/${id}`, {
      append_to_response: `images,credits,videos,external_ids,recommendations,${kind === 'movie' ? 'release_dates' : 'content_ratings'}`,
      include_image_language: `${langShort},en,null`,
      include_video_language: `${langShort},en`,
    });
    const d = this.parse<TmdbDetails>('details', r, kind);
    // no French / English trailer: any YouTube video of the title (original language…)
    if (!d.trailer) d.trailer = await this.trailer(kind, id).catch(() => undefined);
    return d;
  }

  /** a YouTube trailer in any language (the profile's and English first) */
  async trailer(kind: Kind, id: number): Promise<string | undefined> {
    return (await this.trailers(kind, id))[0];
  }

  /**
   * YouTube videos of the title, best first: trailers, teasers, then the rest; the profile's language,
   * English, then any. In the profile's language the dubbed version comes before the subtitled one
   * (TMDB files a "[VOSTFR]" trailer, English sound, under French). A series without a trailer in the
   * profile's language, or only subtitled ones, also gets its latest season's videos (TMDB often
   * lists the recent dubbed trailers there).
   */
  async trailers(kind: Kind, id: number): Promise<string[]> {
    const langShort = this.lang.slice(0, 2);
    const yt = (r: any) => ((r?.results || []) as any[]).filter((v) => v.site === 'YouTube' && v.key);
    const params = { include_video_language: `${langShort},en,null,fr,es,de,it,ja,ko,pt,hi,zh` };
    let list = yt(await this.get<any>(`/${kind}/${id}/videos`, params));
    if (!list.length) list = yt(await this.get<any>(`/${kind}/${id}/videos`, { language: 'en-US' }));
    const type = (v: any) => (v.type === 'Trailer' ? 0 : v.type === 'Teaser' ? 1 : 2);
    const clip = (v: any) => (type(v) < 2 ? 0 : 1);
    const lang = (v: any) => (v.iso_639_1 === langShort ? 0 : v.iso_639_1 === 'en' ? 1 : 2);
    const dub = (v: any) => (langShort === 'en' || v.iso_639_1 !== langShort ? 1 : dubbing(String(v.name || '')));
    const best = (v: any) => clip(v) === 0 && lang(v) === 0 && dub(v) < 2;
    if (kind === 'tv' && !list.some(best)) {
      const show = await this.get<any>(`/tv/${id}`).catch(() => null);
      const last = Number(show?.number_of_seasons) || 0;
      if (last > 0) list = [...list, ...yt(await this.get<any>(`/tv/${id}/season/${last}/videos`, params).catch(() => null))];
    }
    // trailers and teasers before other videos; among them the profile's language first (a French
    // teaser before an English trailer), dubbed before subtitled, then the kind
    list.sort((a, b) => clip(a) - clip(b) || lang(a) - lang(b) || dub(a) - dub(b) || type(a) - type(b));
    return [...new Set(list.map((v) => `https://www.youtube.com/watch?v=${v.key}`))].slice(0, 5);
  }

  async collection(id: number): Promise<TmdbCollection> {
    const r = await this.get<any>(`/collection/${id}`);
    return this.parse('collection', r);
  }

  async person(id: number): Promise<TmdbPerson> {
    const r = await this.get<any>(`/person/${id}`, { append_to_response: 'combined_credits' }, true);
    // biographies are often missing in French: fall back to English
    let bio: string | undefined = r.biography || undefined;
    if (!bio && !this.lang.startsWith('en')) {
      try {
        bio = (await new Tmdb(this.token, 'en-US', this.minGapMs).get<any>(`/person/${id}`, {}, true)).biography || undefined;
      } catch {
        /* no bio */
      }
    }
    r.biography = bio;
    return this.parse('person', r);
  }

  async seasonStills(tvId: number, season: number): Promise<Record<number, { still?: string; plot?: string; title?: string }>> {
    const r = await this.get<any>(`/tv/${tvId}/season/${season}`);
    return this.parse('season', r);
  }
}

/** dubbed (0), not said (1) or subtitled (2), from a video's title ("[VF]", "VOSTFR", "OmU", "subtitulado"…) */
const SUBBED = /\b(vost\w*|vose|vosi|vos|omu|ov|sub|subs|subbed|subtitled|subtitulad[oa]|sottotitolat[oa]|legendado|sous[- ]?titr\w*|untertitel\w*)\b/i;
const DUBBED = /\b(vf|vff|vfq|version fran[cç]aise|doubl[ée]e?|dubbed|doblad[oa]|castellano|doppiat[oa]|dublado|deutsch|synchronisiert)\b/i;
function dubbing(title: string): number {
  if (SUBBED.test(title)) return 2;
  return DUBBED.test(title) ? 0 : 1;
}
