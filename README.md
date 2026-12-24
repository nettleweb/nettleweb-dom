# NettleWeb DOM
A high-performance, standards-compliant, zero-dependency Web DOM API implementation in pure JavaScript.

## Install
```sh
npm install @nettleweb/dom@latest
```

## Example
```js
import dom from "@nettleweb/dom";

var parser = new dom.DOMParser();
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

## Implemented Standards
 - [DOM](https://dom.spec.whatwg.org/)
 - [CSSOM](https://www.w3.org/TR/cssom-view-1/)
 - [DOM Parsing](https://www.w3.org/TR/DOM-Parsing/)

## Benchmarks
TODO
