(function () {
	"use strict";

	// -------------------- Config --------------------
	const CONFIG = {
		// Default API key (can be overridden via Settings or ?key=...)
		apiKey: "a668a94a107d48938ca722e8238ed0f3",
		// Default endpoint: top-headlines
		endpoint: (location.hostname === "localhost" || location.hostname === "127.0.0.1")
			? "/api/top-headlines"
			: "https://newsapi.org/v2/top-headlines",
		// Endpoint used when performing a text search
		searchEndpoint: (location.hostname === "localhost" || location.hostname === "127.0.0.1")
			? "/api/everything"
			: "https://newsapi.org/v2/everything",
		// Fallback demo query if API blocked
		fallbackQuery: (location.hostname === "localhost" || location.hostname === "127.0.0.1")
			? "/api/everything?q=technology&sortBy=publishedAt"
			: "https://newsapi.org/v2/everything?q=technology&sortBy=publishedAt",
		country: "us",
		category: "business",
		pageSize: 30,
		cacheMinutes: 10,
		proxy: ""
	};

	// Known public CORS proxies (best effort only; availability may vary)
	const AUTO_PROXIES = [
		"https://cors.isomorphic-git.org/",
		"https://thingproxy.freeboard.io/fetch/",
		"https://api.allorigins.win/raw?url=" // special: expects ?url= or raw?url=
	];

	// -------------------- Utils --------------------
	const $ = (sel) => document.querySelector(sel);
	const grid = $("#grid");
	const statusBar = $("#statusBar");
	const searchInput = $("#searchInput");
	const categorySelect = $("#categorySelect");
	const countrySelect = $("#countrySelect");
	const refreshBtn = $("#refreshBtn");
	const randomBtn = $("#randomBtn");
	const themeToggle = $("#themeToggle");
	const settingsBtn = $("#settingsBtn");

	const modal = $("#articleModal");
	const modalClose = $("#modalClose");
	const modalImage = $("#modalImage");
	const modalTitle = $("#modalTitle");
	const modalDesc = $("#modalDesc");
	const modalSource = $("#modalSource");
	const modalDate = $("#modalDate");
	const modalLink = $("#modalLink");

	const settingsModal = $("#settingsModal");
	const settingsClose = $("#settingsClose");
	const settingsForm = $("#settingsForm");
	const apiKeyInput = $("#apiKeyInput");
	const endpointSelect = $("#endpointSelect");
	const pageSizeInput = $("#pageSizeInput");
	const proxyInput = $("#proxyInput");

	function formatDate(iso) {
		try {
			const d = new Date(iso);
			return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
		} catch {
			return "";
		}
	}

	function shuffleInPlace(array) {
		for (let i = array.length - 1; i > 0; i -= 1) {
			const j = Math.floor(Math.random() * (i + 1));
			[array[i], array[j]] = [array[j], array[i]];
		}
	}

	function setStatus(text) {
		statusBar.textContent = text || "";
	}

	function getCachedKey(params) {
		return `news-cache::${params.country}::${params.category}::${params.q || ""}`;
	}

	function saveCache(key, payload) {
		const entry = { data: payload, ts: Date.now() };
		try { localStorage.setItem(key, JSON.stringify(entry)); } catch {}
	}

	function loadCache(key, maxMinutes) {
		try {
			const raw = localStorage.getItem(key);
			if (!raw) return null;
			const entry = JSON.parse(raw);
			const ageMin = (Date.now() - entry.ts) / 60000;
			if (ageMin <= maxMinutes) return entry.data;
			return null;
		} catch {
			return null;
		}
	}

	function ensureApiKey() {
		if (CONFIG.apiKey) return CONFIG.apiKey;
		const saved = localStorage.getItem("newsapi_key");
		if (saved) {
			CONFIG.apiKey = saved;
			return saved;
		}
		const urlKey = new URLSearchParams(location.search).get("key");
		if (urlKey) {
			localStorage.setItem("newsapi_key", urlKey);
			CONFIG.apiKey = urlKey;
			return urlKey;
		}
		const provided = ""; // Optionally prefill here
		if (provided) {
			localStorage.setItem("newsapi_key", provided);
			CONFIG.apiKey = provided;
			return provided;
		}
		return null;
	}

	function buildUrl(params) {
		const useSearch = Boolean(params.q && params.q.trim().length > 0);
		const base = useSearch ? CONFIG.searchEndpoint : CONFIG.endpoint;
		const url = base.startsWith("http")
			? new URL(base)
			: new URL(base, location.origin);
		if (useSearch) {
			url.searchParams.set("q", params.q.trim());
			url.searchParams.set("pageSize", String(CONFIG.pageSize));
			url.searchParams.set("sortBy", "publishedAt");
			url.searchParams.set("language", "en");
		} else {
			if (params.category) url.searchParams.set("category", params.category);
			if (params.country) url.searchParams.set("country", params.country);
			url.searchParams.set("pageSize", String(CONFIG.pageSize));
		}
		let finalUrl = url.toString();
		if (CONFIG.proxy) {
			// Common proxies: https://cors.isomorphic-git.org/ or your own
			finalUrl = CONFIG.proxy.replace(/\/$/, "") + "/" + finalUrl;
		}
		return finalUrl;
	}

	function wrapWithProxy(proxy, rawUrl) {
		const cleanProxy = proxy.replace(/\/$/, "");
		if (cleanProxy.includes("allorigins")) {
			return `${cleanProxy}?url=${encodeURIComponent(rawUrl)}`
				.replace("raw?url=?url=", "raw?url=");
		}
		return `${cleanProxy}/${rawUrl}`;
	}

	async function requestNews(url, apiKey) {
		const resp = await fetch(url, {
			headers: { "X-Api-Key": apiKey }
		});
		let data;
		try {
			data = await resp.json();
		} catch {
			// not JSON, throw generic
			if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
			return { status: "ok", articles: [] };
		}
		if (!resp.ok) {
			const msg = data && (data.message || data.error || JSON.stringify(data));
			throw new Error(`HTTP ${resp.status} - ${msg}`);
		}
		if (data.status && data.status !== "ok") {
			throw new Error(data.message || "API error");
		}
		return data;
	}

	function normalizeArticles(apiData) {
		if (!apiData || !apiData.articles) return [];
		return apiData.articles
			.filter(a => a && a.title && a.url)
			.map(a => ({
				title: a.title,
				description: a.description || "",
				url: a.url,
				image: a.urlToImage || "",
				source: (a.source && a.source.name) || "",
				publishedAt: a.publishedAt || ""
			}));
	}

	// Offline sample to ensure UI renders if API fails
	const OFFLINE_SAMPLE = [
		{
			title: "Sample: Global markets seek direction amid rate uncertainty",
			description: "Investors weigh bond yields and earnings as volatility returns.",
			url: "https://example.com/sample-markets",
			image: "",
			source: "Pulse Demo",
			publishedAt: new Date().toISOString()
		},
		{
			title: "Sample: Breakthrough in clean energy storage announced",
			description: "New battery chemistry promises higher density with lower costs.",
			url: "https://example.com/sample-energy",
			image: "",
			source: "Pulse Demo",
			publishedAt: new Date().toISOString()
		}
	];

	function renderArticles(articles) {
		grid.innerHTML = "";
		const tpl = document.getElementById("cardTemplate");
		const frag = document.createDocumentFragment();
		articles.forEach((a) => {
			const node = tpl.content.cloneNode(true);
			const img = node.querySelector(".thumb");
			const headline = node.querySelector(".headline");
			const summary = node.querySelector(".summary");
			const source = node.querySelector(".source");
			const time = node.querySelector(".time");
			const openBtn = node.querySelector(".open-btn");
			const moreBtn = node.querySelector(".more-btn");

			img.src = a.image || "https://picsum.photos/seed/" + encodeURIComponent(a.title) + "/640/360";
			img.alt = a.title;
			headline.textContent = a.title;
			summary.textContent = a.description || "";
			source.textContent = a.source || "Unknown";
			time.textContent = a.publishedAt ? formatDate(a.publishedAt) : "";
			openBtn.href = a.url;

			moreBtn.addEventListener("click", () => openModal(a));
			frag.appendChild(node);
		});
		grid.appendChild(frag);
	}

	function openModal(article) {
		modalImage.src = article.image || "https://picsum.photos/seed/" + encodeURIComponent(article.title) + "/800/600";
		modalImage.alt = article.title;
		modalTitle.textContent = article.title;
		modalDesc.textContent = article.description || "";
		modalSource.textContent = article.source || "";
		modalDate.textContent = article.publishedAt ? formatDate(article.publishedAt) : "";
		modalLink.href = article.url;
		if (typeof modal.showModal === "function") modal.showModal();
		else modal.classList.remove("hidden");
	}

	function closeModal() {
		if (typeof modal.close === "function") modal.close();
		else modal.classList.add("hidden");
	}

	modalClose.addEventListener("click", closeModal);
	modal.addEventListener("click", (e) => {
		const rect = modal.querySelector(".modal");
		if (e.target === modal) closeModal();
	});

	function applyTheme(theme) {
		const html = document.documentElement;
		if (theme === "light") {
			html.classList.add("light");
			themeToggle.textContent = "🌙";
		} else {
			html.classList.remove("light");
			themeToggle.textContent = "🌞";
		}
		localStorage.setItem("theme", theme);
	}

	function initTheme() {
		const saved = localStorage.getItem("theme");
		if (saved) return applyTheme(saved);
		const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
		applyTheme(prefersLight ? "light" : "dark");
	}

	async function loadHeadlines(params) {
		const key = getCachedKey(params);
		const cached = loadCache(key, CONFIG.cacheMinutes);
		if (cached) {
			setStatus(`Showing cached ${cached.length} headlines`);
			const items = [...cached];
			shuffleInPlace(items);
			renderArticles(items);
			return;
		}

		const apiKey = ensureApiKey();
		if (!apiKey) {
			setStatus("Add your API key to load headlines.");
			return;
		}

		const url = buildUrl(params);
		setStatus("Loading headlines...");
		try {
			const data = await requestNews(url, apiKey);
			let items = normalizeArticles(data);
			if (!items.length) throw new Error("No articles");
			shuffleInPlace(items);
			renderArticles(items);
			saveCache(key, items);
			setStatus(`Loaded ${items.length} headlines`);
		} catch (err) {
			// If network/CORS related, retry through known proxies automatically
			const useSearch = Boolean(params.q && params.q.trim().length > 0);
			const base = useSearch ? CONFIG.searchEndpoint : CONFIG.endpoint;
			const baseUrl = base.startsWith("http") ? new URL(base) : new URL(base, location.origin);
			if (useSearch) {
				baseUrl.searchParams.set("q", params.q.trim());
				baseUrl.searchParams.set("pageSize", String(CONFIG.pageSize));
				baseUrl.searchParams.set("sortBy", "publishedAt");
				baseUrl.searchParams.set("language", "en");
			} else {
				if (params.category) baseUrl.searchParams.set("category", params.category);
				if (params.country) baseUrl.searchParams.set("country", params.country);
				baseUrl.searchParams.set("pageSize", String(CONFIG.pageSize));
			}
			const rawUrl = baseUrl.toString();
			for (const proxy of AUTO_PROXIES) {
				try {
					setStatus(`Retrying via proxy: ${new URL(proxy).hostname} ...`);
					const proxiedUrl = wrapWithProxy(proxy, rawUrl);
					const dataP = await requestNews(proxiedUrl, apiKey);
					let itemsP = normalizeArticles(dataP);
					if (itemsP.length) {
						shuffleInPlace(itemsP);
						renderArticles(itemsP);
						setStatus(`Loaded ${itemsP.length} via proxy: ${new URL(proxy).hostname}`);
						return;
					}
				} catch {}
			}
			// Try fallback query (everything endpoint) to increase chances of results
			try {
				const qUrl = `${CONFIG.fallbackQuery}&pageSize=${CONFIG.pageSize}`;
				const data2 = await requestNews(qUrl, apiKey);
				let items2 = normalizeArticles(data2);
				shuffleInPlace(items2);
				renderArticles(items2);
				setStatus(`Fallback loaded ${items2.length} headlines`);
			} catch (e2) {
				// Surface exact error to help diagnose
				const msg = (err && err.message) ? err.message : "Unknown error";
				setStatus(`Failed to load headlines: ${msg}`);
				// Render offline sample so UI still works
				const sample = [...OFFLINE_SAMPLE];
				shuffleInPlace(sample);
				renderArticles(sample);
			}
		}
	}

	function handleSearch() {
		const q = searchInput.value.trim();
		const params = {
			country: countrySelect.value,
			category: categorySelect.value,
			q
		};
		loadHeadlines(params);
	}

	function handleRefresh() {
		const params = {
			country: countrySelect.value,
			category: categorySelect.value,
			q: searchInput.value.trim()
		};
		// bust cache by saving empty stale entry
		saveCache(getCachedKey(params), []);
		loadHeadlines(params);
	}

	function handleRandom() {
		const seeds = ["economy", "ai", "startup", "space", "energy", "crypto", "health", "sports", "movies", "music", "election"];
		const q = seeds[Math.floor(Math.random() * seeds.length)];
		searchInput.value = q;
		handleSearch();
	}

	function initControls() {
		searchInput.addEventListener("keydown", (e) => {
			if (e.key === "Enter") handleSearch();
		});
		categorySelect.addEventListener("change", handleSearch);
		countrySelect.addEventListener("change", handleSearch);
		refreshBtn.addEventListener("click", handleRefresh);
		randomBtn.addEventListener("click", handleRandom);
		themeToggle.addEventListener("click", () => {
			const next = document.documentElement.classList.contains("light") ? "dark" : "light";
			applyTheme(next);
		});
		settingsBtn.addEventListener("click", () => {
			apiKeyInput.value = ensureApiKey() || "";
			endpointSelect.value = CONFIG.endpoint;
			pageSizeInput.value = String(CONFIG.pageSize);
			proxyInput.value = CONFIG.proxy || "";
			if (typeof settingsModal.showModal === "function") settingsModal.showModal();
			else settingsModal.classList.remove("hidden");
		});
		settingsClose.addEventListener("click", () => {
			if (typeof settingsModal.close === "function") settingsModal.close();
			else settingsModal.classList.add("hidden");
		});
		settingsForm.addEventListener("submit", (e) => {
			e.preventDefault();
			const key = apiKeyInput.value.trim();
			const endpoint = endpointSelect.value;
			const pageSize = Math.max(5, Math.min(100, parseInt(pageSizeInput.value || "30", 10)));
			const proxy = proxyInput.value.trim();
			if (key) {
				localStorage.setItem("newsapi_key", key);
				CONFIG.apiKey = key;
			}
			CONFIG.endpoint = endpoint;
			CONFIG.pageSize = pageSize;
			CONFIG.proxy = proxy;
			if (typeof settingsModal.close === "function") settingsModal.close();
			else settingsModal.classList.add("hidden");
			handleSearch();
		});
	}

	// -------------------- Init --------------------
	initTheme();
	initControls();

	// Prefill key from global injected value if present
	if (window.NEWSAPI_KEY) {
		localStorage.setItem("newsapi_key", window.NEWSAPI_KEY);
		CONFIG.apiKey = window.NEWSAPI_KEY;
	}

	// Initial load
	loadHeadlines({ country: CONFIG.country, category: CONFIG.category });
})();


