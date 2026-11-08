/**
 * search.js — Simple, resilient web and knowledge search
 */
import { fetch } from 'sdk';

export async function searchWeb(query) {
  if (!query || !query.trim()) return '';
  const q = query.trim();

  try {
    // 1. Try Persian Wikipedia Search API first (very fast, rich snippets)
    const wikiUrl = `https://fa.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&utf8=1`;
    const res = await fetch(wikiUrl);
    if (res.ok) {
      const data = await res.json();
      const results = (data?.query?.search || []).slice(0, 3);
      if (results.length > 0) {
        return results
          .map((r) => `• ${r.title}: ${r.snippet.replace(/<[^>]+>/g, '').trim()}`)
          .join('\n');
      }
    }
  } catch (err) {
    console.warn('Wiki search failed, trying fallback:', err);
  }

  try {
    // 2. DuckDuckGo Instant Answer API fallback
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(ddgUrl);
    if (res.ok) {
      const data = await res.json();
      if (data?.AbstractText) {
        return `• ${data.Heading || q}: ${data.AbstractText}`;
      }
    }
  } catch (err) {
    console.warn('DDG search failed:', err);
  }

  return 'نتیجه مستقیمی برای این جستجو یافت نشد.';
}
