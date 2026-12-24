// Stands in for the price site: the same answers in the same shape, from invented prices.
import http from 'node:http';
import { PRICES } from '../sample.mjs';

const last = Object.fromEntries(PRICES.map(([s, p]) => [`${s}.NS`, p]));
last['^NSEI'] = 25120.4;
const DAY = 86400;
export function start(port = 0) {
	const seen = [];
	const server = http.createServer((req, res) => {
		const u = new URL(req.url, 'http://x');
		const sym = decodeURIComponent(u.pathname.split('/').pop());
		seen.push(sym);
		const end = last[sym];
		if (!end) return res.writeHead(404, { 'content-type': 'application/json' }).end('{"chart":{"result":null,"error":{"code":"Not Found"}}}');
		const range = u.searchParams.get('range') ?? '3y';
		const step = { '5m': 300, '15m': 900, '1d': DAY, '1wk': 7 * DAY, '1mo': 30 * DAY }[u.searchParams.get('interval')];
		const span = { '1d': 0.25, '5d': 5, '1mo': 31, '3mo': 92, '1y': 366, '3y': 1096, '5y': 1827, max: 3650 }[range] * DAY;
		const now = Math.floor(Date.now() / 1000 / DAY) * DAY + 13500; // 09:15 IST
		const t = [], q = { open: [], high: [], low: [], close: [], volume: [] };
		let seed = [...sym].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 1000;
		for (let x = now - span; x <= now; x += step) {
			const wd = new Date((x + 19800) * 1000).getUTCDay();
			if (step === DAY && (wd === 0 || wd === 6)) continue;
			const age = (now - x) / DAY;
			const c = end * (1 - age * 0.0004) * (1 + (0.06 * Math.sin((age + seed) / 23) - 0.06 * Math.sin(seed / 23)) * Math.min(1, age / 5) + 0.012 * Math.sin(age * 1.7 + seed) * Math.min(1, age));
			t.push(x);
			const gap = t.length === 4; // the real site has holes
			q.open.push(gap ? null : c * 0.996); q.high.push(gap ? null : c * 1.012); q.low.push(gap ? null : c * 0.985); q.close.push(gap ? null : c); q.volume.push(gap ? null : 1e6 + ((seed * x) % 7e5));
		}
		const ev = {};
		const ex = (d) => Date.parse(`${d}T03:45:00Z`) / 1000;
		if (sym === 'ITC.NS') ev.dividends = { a: { amount: 6.5, date: ex('2025-02-12') }, b: { amount: 7.85, date: ex('2026-05-28') } };
		if (sym === 'HDFCBANK.NS') ev.splits = { a: { date: ex('2025-08-26'), numerator: 2, denominator: 1, splitRatio: '2:1' } };
		res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ chart: { result: [{ meta: { symbol: sym, regularMarketPrice: end, regularMarketTime: Math.floor(Date.now() / 1000) - 90, chartPreviousClose: Math.round(end * 99) / 100, regularMarketDayHigh: end * 1.01, regularMarketDayLow: end * 0.98, regularMarketVolume: 1234567, fiftyTwoWeekHigh: end * 1.2, fiftyTwoWeekLow: end * 0.7, longName: `${sym.replace('.NS', '')} Limited` }, timestamp: t, events: ev, indicators: { quote: [q] } }], error: null } }));
	});
	return new Promise((r) => server.listen(port, '127.0.0.1', () => r({ url: `http://127.0.0.1:${server.address().port}`, seen, stop: () => server.close() })));
}
