/* Simple NewsAPI proxy + static server to avoid browser CORS issues */
const path = require('path');
const express = require('express');

// Use built-in fetch if available (Node 18+), otherwise fall back
let fetchFn = global.fetch;
if (!fetchFn) {
	fetchFn = (...args) => import('node-fetch').then(({default: fetch}) => fetch(...args));
}

const app = express();
const PORT = process.env.PORT || 5173;
const NEWSAPI_KEY = process.env.NEWSAPI_KEY || 'a668a94a107d48938ca722e8238ed0f3';

// Serve static files from current directory
app.use(express.static(__dirname, { extensions: ['html'] }));

function buildNewsUrl(base, params) {
	const url = new URL(base);
	Object.entries(params).forEach(([k, v]) => {
		if (v !== undefined && v !== null && String(v).length) url.searchParams.set(k, String(v));
	});
	return url.toString();
}

async function forwardToNewsApi(req, res, pathname) {
	try {
		const { country, category, q, pageSize = '30', sortBy } = req.query;
		const base = pathname === '/api/everything'
			? 'https://newsapi.org/v2/everything'
			: 'https://newsapi.org/v2/top-headlines';
		const newsUrl = buildNewsUrl(base, { country, category, q, pageSize, sortBy });
		const resp = await fetchFn(newsUrl, { headers: { 'X-Api-Key': NEWSAPI_KEY } });
		const text = await resp.text();
		res.status(resp.status);
		res.set('Content-Type', resp.headers.get('content-type') || 'application/json');
		res.send(text);
	} catch (err) {
		res.status(502).json({ status: 'error', message: 'Proxy error', detail: String(err && err.message || err) });
	}
}

app.get('/api/top-headlines', (req, res) => forwardToNewsApi(req, res, '/api/top-headlines'));
app.get('/api/everything', (req, res) => forwardToNewsApi(req, res, '/api/everything'));

app.listen(PORT, () => {
	console.log(`Pulse News server running at http://localhost:${PORT}`);
});


