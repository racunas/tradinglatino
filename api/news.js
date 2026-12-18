// Titulares para el panel de fundamentales (RSS de Google News).
// En Vercel se publica como función en /api/news; en local la usa server.js.
const https = require('https');

const QUERIES = {
  btc: 'Bitcoin precio OR ETF OR regulación',
  eth: 'Ethereum precio OR ETF OR actualización',
  xau: 'precio del oro onza',
  macro: 'Reserva Federal tasas de interés OR inflación Estados Unidos OR dólar DXY',
  tl: 'TradingLatino OR "Jaime Merino" Bitcoin',
};
const cache = new Map();

function get(url, redirects = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (rss-reader)' }, timeout: 10000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).href, redirects - 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve(body));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).trim();
const tag = (xml, t) => { const m = xml.match(new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>')); return m ? decode(m[1]) : ''; };

async function news(topic) {
  const hit = cache.get(topic);
  if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.items;
  const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(QUERIES[topic] + ' when:3d') + '&hl=es-419&gl=MX&ceid=MX:es-419';
  const xml = await get(url);
  const items = (xml.match(/<item>[\s\S]*?<\/item>/g) || []).map((it) => {
    const source = tag(it, 'source');
    let title = tag(it, 'title');
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
    return { title, link: tag(it, 'link'), date: tag(it, 'pubDate'), source };
  }).filter((i) => i.title && /^https?:\/\//.test(i.link))
    .sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 12);
  cache.set(topic, { t: Date.now(), items });
  return items;
}

module.exports = async (req, res) => {
  const topic = new URL(req.url, 'http://localhost').searchParams.get('topic');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!QUERIES[topic]) { res.statusCode = 400; return res.end('{}'); }
  try {
    const items = await news(topic);
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.statusCode = 200;
    res.end(JSON.stringify({ items }));
  } catch (e) {
    res.statusCode = 502;
    res.end(JSON.stringify({ error: String(e.message || e) }));
  }
};
