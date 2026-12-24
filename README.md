# NettleWeb DOM
A high-performance, standards-compliant, zero-dependency Web DOM API implementation in pure JavaScript.

## Install
```sh
npm install @nettleweb/dom@latest
```

## Example
```js
import { DOMParser } from "@nettleweb/dom";

var parser = new DOMParser();
var document = parser.parseFromString(`<!DOCTYPE html><html lang="en">
	<head>
		<meta charset="utf-8" />
		<title>HTML5 Demo</title>
	</head>
	<body>
		<div>Hello World!</div>
	</body>
</html>`, "text/html");

console.log(document.querySelector("div").textContent);
console.log(document.documentElement.outerHTML);
```

## Features
 - [X] `DOMParser` and `XMLSerializer`
 - [X] HTML5/SVG/XML support
 - [X] CSSOM
 - [X] Fully standard compliant
 - [X] Optimized for performance

## Implemented Standards
 - [DOM](https://dom.spec.whatwg.org/)
 - [CSSOM](https://www.w3.org/TR/cssom-view-1/)
 - [DOM Parsing](https://www.w3.org/TR/DOM-Parsing/)

## Benchmarks
Runtime: Node v24.22.3
Versions: @nettleweb/dom 0.1.0 | linkedom 0.18.15 | jsdom 31.3.0

| Benchmark                                | @nettleweb/dom |     linkedom |        jsdom |  vs linkedom |     vs jsdom |
| - | - | - | - | - | - |
| parse small HTML (0.8 KB)                |          41.5k |        15.1k |          359 |        2.75x |      115.53x |
| parse medium HTML (28.7 KB)              |           1272 |          495 |          124 |        2.57x |       10.26x |
| parse large HTML (273.2 KB)              |            138 |         51.7 |         21.4 |        2.68x |        6.46x |
| parse XML (21.9 KB)                      |           1746 |          n/a |          343 |          n/a |        5.09x |
| serialize XML                            |           6365 |          n/a |          495 |          n/a |       12.85x |
| outerHTML (medium)                       |           7557 |         2261 |         5068 |        3.34x |        1.49x |
| innerHTML get (medium)                   |           7576 |         2358 |         5056 |        3.21x |        1.50x |
| innerHTML set (28.4 KB)                  |           1465 |          372 |          228 |        3.94x |        6.43x |
| getElementById (large)                   |         21.82M |          442 |        1.16M |    49362.45x |       18.75x |
| getElementsByTagName (large)             |         12.93M |         1645 |        2.98M |     7856.70x |        4.34x |
| getElementsByClassName (large)           |         12.78M |          925 |        2.89M |    13819.45x |        4.42x |
| querySelector #id (large)                |         35.27M |          967 |        2.69M |    36476.86x |       13.13x |
| querySelector compound (large)           |          5.05M |       215.4k |       702.6k |       23.46x |        7.19x |
| querySelectorAll tag (large)             |          1.08M |          768 |        36.5k |     1399.68x |       29.49x |
| querySelectorAll class (large)           |          9.64M |          900 |       252.0k |    10712.55x |       38.26x |
| querySelectorAll attr (large)            |          85.2k |          756 |         8507 |      112.75x |       10.02x |
| querySelectorAll descendant (large)      |          12.2k |         1273 |         2781 |        9.62x |        4.40x |
| querySelectorAll :nth-child (large)      |          38.6k |          157 |        13.8k |      245.94x |        2.80x |
| textContent read (large)                 |           3687 |         1597 |         2607 |        2.31x |        1.41x |
| sibling walk (large)                     |          1.07M |       246.6k |        73.5k |        4.35x |       14.60x |
| getAttribute / hasAttribute              |         392.9k |       173.8k |       143.4k |        2.26x |        2.74x |
| createElement + append (200 nodes)       |           8319 |         1837 |          989 |        4.53x |        8.41x |
| cloneNode(true) (medium)                 |           3663 |          531 |          658 |        6.89x |        5.57x |
| classList add/contains/toggle/remove     |          40.6k |        20.6k |         5471 |        1.97x |        7.41x |
| DOM mutation (append/remove 100)         |         213.3k |       167.8k |         4985 |        1.27x |       42.78x |

### Running benchmark locally
Clone the repository and running the commands below:
```sh
# Install build tools
npm install

# Compile TypeScript source code
npm run build

# Run benchmark tests
cd bench
npm install
npm run bench
```

## License
This repository is licensed under the MIT + NO CLAUDE License (`MITNC-1.0`). You are free to modify or redistribute this project under the terms stated in `LICENSE.md`.
