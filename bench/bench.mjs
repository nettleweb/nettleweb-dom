import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";
import { JSDOM } from "jsdom";
import { parseHTML as linkedomParseHTML } from "linkedom";

const require = createRequire(import.meta.url);
const nettle = require("..");

const jsdomVersion = require("./node_modules/jsdom/package.json").version;
const linkedomVersion = require("./node_modules/linkedom/package.json").version;
const nettleVersion = require("../package.json").version;

// ---------------------------------------------------------------------------
// Realistic Fixtures
// ---------------------------------------------------------------------------

function makeSmallHTML() {
	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Sample Page &amp; Demo</title>
</head>
<body>
	<header id="top" class="site-header sticky">
		<nav aria-label="Main">
			<a href="/" class="logo">Nettle</a>
			<ul class="nav-list">
				<li><a href="/docs">Docs</a></li>
				<li><a href="/api">API</a></li>
				<li><a href="/bench">Benchmarks</a></li>
			</ul>
		</nav>
	</header>
	<main id="main" class="content">
		<article data-id="42" class="post featured">
			<h1>Hello &ldquo;World&rdquo; &mdash; 2026!</h1>
			<p class="lead">Fast <strong>zero-dependency</strong> DOM &amp; HTML5 parser.</p>
		</article>
	</main>
	<footer><p>&copy; 2026 NettleWeb</p></footer>
</body>
</html>`;
}

function makeCard(i) {
	return `<article class="card item-${i % 7}${i % 5 === 0 ? " featured" : ""}" id="card-${i}" data-index="${i}" data-category="cat-${i % 4}">
	<header class="card-header">
		<h3 class="title"><a href="/items/${i}?a=1&amp;b=2" rel="noopener">Item #${i}: Performance &amp; Compliance</a></h3>
		<span class="badge ${i % 2 === 0 ? "badge-new" : "badge-std"}">${i % 2 === 0 ? "New" : "Std"}</span>
	</header>
	<div class="card-body">
		<p>Description for item ${i} with entities: &lt;tag&gt;, &quot;quoted&quot;, &nbsp;&mdash;&nbsp;&#x2713;.</p>
		<ul class="tags">
			<li class="tag">html5</li>
			<li class="tag">dom</li>
			<li class="tag">perf-${i % 10}</li>
		</ul>
	</div>
	<footer class="card-footer">
		<button type="button" class="btn primary" data-action="open">Open</button>
		<img src="/img/${i}.png" alt="Preview ${i}" loading="lazy">
	</footer>
</article>`;
}

function makeTableRows(count) {
	let s = "";
	for (let i = 0; i < count; i++) {
		s += `<tr class="row${i % 2 === 0 ? " even" : " odd"}" data-row="${i}"><td>${i}</td><td class="name">Metric ${i}</td><td>${(i * 1.25).toFixed(2)} ms</td><td><span class="status ok">PASS</span></td></tr>`;
	}
	return s;
}

function makeHTML(cardCount, rowCount) {
	let cards = "";
	for (let i = 0; i < cardCount; i++) cards += makeCard(i);
	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="description" content="Benchmark document with ${cardCount} cards and ${rowCount} table rows">
	<title>Benchmark Document &mdash; DOM Suite</title>
	<style>body { margin: 0; font-family: system-ui; } .card { border: 1px solid #ddd; }</style>
	<script>const BENCH_DATA = { cards: ${cardCount}, rows: ${rowCount}, check: "a < b && c > d" };</script>
</head>
<body>
	<header id="site-header" class="header main-nav">
		<div class="container">
			<a href="/" class="brand">NettleDOM</a>
			<nav><a href="#cards">Cards</a><a href="#table">Table</a><a href="#svg">SVG</a></nav>
		</div>
	</header>
	<main id="app" class="container">
		<section id="cards" class="grid">${cards}</section>
		<section id="table-section" class="panel">
			<table id="metrics" class="data-table">
				<thead><tr><th>#</th><th>Name</th><th>Value</th><th>Status</th></tr></thead>
				<tbody>${makeTableRows(rowCount)}</tbody>
			</table>
		</section>
		<section id="target-section" class="panel">
			<div id="deep-target" class="target highlight" data-role="anchor">Target Element</div>
		</section>
		<section id="svg-section">
			<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
				<defs><linearGradient id="g"><stop offset="0%" stop-color="#0af"/><stop offset="100%" stop-color="#05a"/></linearGradient></defs>
				<circle cx="50" cy="50" r="40" fill="url(#g)"/>
				<text x="50" y="55" text-anchor="middle">OK</text>
			</svg>
		</section>
		<!-- trailing benchmark comment -->
		<form id="filter-form" action="/search" method="get">
			<input type="text" name="q" value="dom" placeholder="Search...">
			<input type="checkbox" name="featured" checked>
			<select name="sort"><option value="asc">Asc</option><option value="desc" selected>Desc</option></select>
			<button type="submit">Apply</button>
		</form>
	</main>
	<footer id="site-footer"><p>Copyright &copy; 2026</p></footer>
</body>
</html>`;
}

const SMALL_HTML = makeSmallHTML();
const MEDIUM_HTML = makeHTML(30, 40);
const LARGE_HTML = makeHTML(300, 400);
const FRAGMENT_HTML = Array.from({ length: 40 }, (_, i) => makeCard(i)).join("\n");

const XML_DOC = `<?xml version="1.0" encoding="UTF-8"?>
<catalog xmlns:xlink="http://www.w3.org/1999/xlink">
${Array.from(
	{ length: 150 },
	(_, i) =>
		`\t<item id="xml-${i}" category="c${i % 5}"><title>Item ${i} &amp; Notes</title><price currency="USD">${(10 + i * 0.5).toFixed(2)}</price><desc><![CDATA[Raw <data> ${i}]]></desc></item>`,
).join("\n")}
</catalog>`;

// ---------------------------------------------------------------------------
// Adapters
// ---------------------------------------------------------------------------

const nettleParser = new nettle.DOMParser();
const nettleSerializer = new nettle.XMLSerializer();
const jsdomSharedWindow = new JSDOM("").window;
const jsdomXMLSerializer = new jsdomSharedWindow.XMLSerializer();

const libs = [
	{
		name: `@nettleweb/dom`,
		parseHTML: (html) => nettleParser.parseFromString(html, "text/html"),
		parseXML: (xml) => nettleParser.parseFromString(xml, "application/xml"),
		serializeXML: (doc) => nettleSerializer.serializeToString(doc),
	},
	{
		name: `linkedom`,
		parseHTML: (html) => linkedomParseHTML(html).document,
		parseXML: null,
		serializeXML: null,
	},
	{
		name: `jsdom`,
		parseHTML: (html) => new JSDOM(html).window.document,
		parseXML: (xml) =>
			new jsdomSharedWindow.DOMParser().parseFromString(xml, "application/xml"),
		serializeXML: (doc) => jsdomXMLSerializer.serializeToString(doc),
	},
];

// ---------------------------------------------------------------------------
// Benchmark Runner
// ---------------------------------------------------------------------------

let sink = 0;

function measure(fn, warmupMs = 120, minMs = 350, minRounds = 5) {
	// Warmup
	const warmEnd = performance.now() + warmupMs;
	let warmIters = 0;
	while (performance.now() < warmEnd || warmIters < 3) {
		const r = fn();
		if (typeof r === "number") sink += r;
		else if (typeof r === "string") sink += r.length;
		else if (r !== null && r !== undefined) sink += 1;
		warmIters++;
	}

	// Calibrate batch size so each round takes ~40-60ms
	const perIterMs = warmupMs / Math.max(warmIters, 1);
	const batch = Math.max(1, Math.min(50000, Math.round(40 / Math.max(perIterMs, 0.001))));

	const samples = [];
	const totalStart = performance.now();
	while (samples.length < minRounds || performance.now() - totalStart < minMs) {
		const t0 = performance.now();
		for (let i = 0; i < batch; i++) {
			const r = fn();
			if (typeof r === "number") sink += r;
			else if (typeof r === "string") sink += r.length;
			else if (r !== null && r !== undefined) sink += 1;
		}
		const dt = performance.now() - t0;
		samples.push((batch * 1000) / Math.max(dt, 1e-6));
		if (samples.length >= 15) break;
	}
	samples.sort((a, b) => a - b);
	return samples[samples.length >> 1]; // median ops/sec
}

function fmtOps(ops) {
	if (ops >= 1e6) return `${(ops / 1e6).toFixed(2)}M`;
	if (ops >= 1e4) return `${(ops / 1e3).toFixed(1)}k`;
	if (ops >= 100) return `${ops.toFixed(0)}`;
	if (ops >= 10) return `${ops.toFixed(1)}`;
	return `${ops.toFixed(2)}`;
}

// ---------------------------------------------------------------------------
// Suites
// ---------------------------------------------------------------------------

const filter = process.argv[2] ? new RegExp(process.argv[2], "i") : null;

const suites = [
	{
		name: `parse small HTML (${(SMALL_HTML.length / 1024).toFixed(1)} KB)`,
		make: (lib) => () => lib.parseHTML(SMALL_HTML),
	},
	{
		name: `parse medium HTML (${(MEDIUM_HTML.length / 1024).toFixed(1)} KB)`,
		make: (lib) => () => lib.parseHTML(MEDIUM_HTML),
	},
	{
		name: `parse large HTML (${(LARGE_HTML.length / 1024).toFixed(1)} KB)`,
		make: (lib) => () => lib.parseHTML(LARGE_HTML),
	},
	{
		name: `parse XML (${(XML_DOC.length / 1024).toFixed(1)} KB)`,
		make: (lib) => (lib.parseXML ? () => lib.parseXML(XML_DOC) : null),
	},
	{
		name: `serialize XML`,
		make: (lib) => {
			if (!lib.parseXML || !lib.serializeXML) return null;
			const doc = lib.parseXML(XML_DOC);
			return () => lib.serializeXML(doc);
		},
	},
	{
		name: `outerHTML (medium)`,
		make: (lib) => {
			const doc = lib.parseHTML(MEDIUM_HTML);
			const el = doc.documentElement;
			return () => el.outerHTML;
		},
	},
	{
		name: `innerHTML get (medium)`,
		make: (lib) => {
			const doc = lib.parseHTML(MEDIUM_HTML);
			const el = doc.body;
			return () => el.innerHTML;
		},
	},
	{
		name: `innerHTML set (${(FRAGMENT_HTML.length / 1024).toFixed(1)} KB)`,
		make: (lib) => {
			const doc = lib.parseHTML("<!DOCTYPE html><html><body><div id='host'></div></body></html>");
			const host = doc.getElementById("host");
			return () => {
				host.innerHTML = FRAGMENT_HTML;
				return host.childNodes.length;
			};
		},
	},
	{
		name: `getElementById (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => {
				const a = doc.getElementById("card-0");
				const b = doc.getElementById("card-150");
				const c = doc.getElementById("card-299");
				const d = doc.getElementById("deep-target");
				const e = doc.getElementById("nonexistent-id");
				return (a ? 1 : 0) + (b ? 1 : 0) + (c ? 1 : 0) + (d ? 1 : 0) + (e ? 1 : 0);
			};
		},
	},
	{
		name: `getElementsByTagName (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => {
				const list = doc.getElementsByTagName("td");
				return list.length;
			};
		},
	},
	{
		name: `getElementsByClassName (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => {
				const list = doc.getElementsByClassName("card featured");
				return list.length;
			};
		},
	},
	{
		name: `querySelector #id (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => (doc.querySelector("#deep-target") ? 1 : 0);
		},
	},
	{
		name: `querySelector compound (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => (doc.querySelector("article.card.featured[data-category='cat-0'] button.btn") ? 1 : 0);
		},
	},
	{
		name: `querySelectorAll tag (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => doc.querySelectorAll("li").length;
		},
	},
	{
		name: `querySelectorAll class (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => doc.querySelectorAll(".featured").length;
		},
	},
	{
		name: `querySelectorAll attr (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => doc.querySelectorAll("a[href^='/items/']").length;
		},
	},
	{
		name: `querySelectorAll descendant (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => doc.querySelectorAll("article.card ul.tags li.tag").length;
		},
	},
	{
		name: `querySelectorAll :nth-child (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			return () => doc.querySelectorAll("tbody tr:nth-child(2n+1)").length;
		},
	},
	{
		name: `textContent read (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			const el = doc.body;
			return () => el.textContent.length;
		},
	},
	{
		name: `sibling walk (large)`,
		make: (lib) => {
			const doc = lib.parseHTML(LARGE_HTML);
			const cards = doc.getElementById("cards");
			return () => {
				let n = 0;
				for (let c = cards.firstChild; c !== null; c = c.nextSibling) n++;
				return n;
			};
		},
	},
	{
		name: `getAttribute / hasAttribute`,
		make: (lib) => {
			const doc = lib.parseHTML(MEDIUM_HTML);
			const cards = Array.from(doc.querySelectorAll("article.card"));
			return () => {
				let n = 0;
				for (let i = 0; i < cards.length; i++) {
					const el = cards[i];
					if (el.hasAttribute("data-category")) n++;
					const id = el.getAttribute("id");
					const cls = el.getAttribute("class");
					if (id && cls) n++;
				}
				return n;
			};
		},
	},
	{
		name: `createElement + append (200 nodes)`,
		make: (lib) => {
			const doc = lib.parseHTML("<!DOCTYPE html><html><body></body></html>");
			return () => {
				const ul = doc.createElement("ul");
				for (let i = 0; i < 200; i++) {
					const li = doc.createElement("li");
					li.setAttribute("class", i % 2 === 0 ? "even" : "odd");
					li.setAttribute("data-i", String(i));
					li.textContent = "Item " + i;
					ul.appendChild(li);
				}
				return ul.childNodes.length;
			};
		},
	},
	{
		name: `cloneNode(true) (medium)`,
		make: (lib) => {
			const doc = lib.parseHTML(MEDIUM_HTML);
			const section = doc.getElementById("cards");
			return () => section.cloneNode(true);
		},
	},
	{
		name: `classList add/contains/toggle/remove`,
		make: (lib) => {
			const doc = lib.parseHTML("<!DOCTYPE html><html><body><div id='x' class='a b c'></div></body></html>");
			const el = doc.getElementById("x");
			return () => {
				const cl = el.classList;
				let n = 0;
				for (let i = 0; i < 50; i++) {
					cl.add("d", "e");
					if (cl.contains("d")) n++;
					cl.toggle("b");
					cl.remove("d", "e");
					cl.toggle("b");
				}
				return n;
			};
		},
	},
	{
		name: `DOM mutation (append/remove 100)`,
		make: (lib) => {
			const doc = lib.parseHTML("<!DOCTYPE html><html><body><div id='box'></div></body></html>");
			const box = doc.getElementById("box");
			const nodes = Array.from({ length: 100 }, (_, i) => {
				const d = doc.createElement("div");
				d.setAttribute("id", "n-" + i);
				return d;
			});
			return () => {
				for (let i = 0; i < nodes.length; i++) box.appendChild(nodes[i]);
				for (let i = nodes.length - 1; i >= 0; i--) box.removeChild(nodes[i]);
				return box.childNodes.length;
			};
		},
	},
];

// ---------------------------------------------------------------------------
// Execute & Report
// ---------------------------------------------------------------------------

const isBun = typeof Bun !== "undefined";
const runtime = isBun ? `Bun ${Bun.version}` : `Node ${process.version}`;

console.log(`DOM Performance Benchmark (ops/sec, higher is better)`);
console.log(`Runtime: ${runtime}`);
console.log(`Versions: @nettleweb/dom ${nettleVersion} | linkedom ${linkedomVersion} | jsdom ${jsdomVersion}`);
console.log("");

const header = "| " + [
	"Benchmark".padEnd(40),
	"@nettleweb/dom".padStart(14),
	"linkedom".padStart(12),
	"jsdom".padStart(12),
	"vs linkedom".padStart(12),
	"vs jsdom".padStart(12),
].join(" | ") + " |";
console.log(header);
console.log("-".repeat(header.length));

const results = [];
for (const suite of suites) {
	if (filter && !filter.test(suite.name)) continue;
	const row = {};
	for (const lib of libs) {
		const fn = suite.make(lib);
		row[lib.name] = fn ? measure(fn) : null;
	}
	results.push({ name: suite.name, ...row });
	const n = row["@nettleweb/dom"];
	const l = row["linkedom"];
	const j = row["jsdom"];
	const vsL = l !== null ? `${(n / l).toFixed(2)}x` : "n/a";
	const vsJ = j !== null ? `${(n / j).toFixed(2)}x` : "n/a";
	console.log("| " + [
		suite.name.padEnd(40),
		fmtOps(n).padStart(14),
		(l !== null ? fmtOps(l) : "n/a").padStart(12),
		(j !== null ? fmtOps(j) : "n/a").padStart(12),
		vsL.padStart(12),
		vsJ.padStart(12),
	].join(" | ") + " |");
}

console.log(`\n(sink=${sink})`);
