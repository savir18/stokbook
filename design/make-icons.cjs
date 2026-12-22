// Draws every icon: a red cloth-bound account book, as Indian traders have used for centuries, with a price
// line going up across its cover.   node design/make-icons.cjs   (needs playwright)
const { chromium } = require('playwright');
const fs = require('fs');
const [RED, SPINE, LINE, DOT] = ['#a3262a', '#7c1a1e', '#fbf3e4', '#f2b441'];
const svg = (small) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><clipPath id="c"><rect width="64" height="64" rx="14"/></clipPath><g clip-path="url(#c)"><rect width="64" height="64" fill="${RED}"/><rect width="${small ? 11 : 10}" height="64" fill="${SPINE}"/></g><path d="${small ? 'M20 45 L31 32 L39 40 L51 22' : 'M20 44 L31 32 L39.5 39.5 L51 23'}" fill="none" stroke="${LINE}" stroke-width="${small ? 7.5 : 5}" stroke-linecap="round" stroke-linejoin="round"/><circle cx="51.500" cy="21.500" r="${small ? 6.5 : 5}" fill="${DOT}"/></svg>\n`;
fs.writeFileSync('design/icon.svg', svg(false));
fs.writeFileSync('src/lib/assets/favicon.svg', svg(true));
(async () => {
	const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
	const p = await b.newPage();
	for (const [f, n, s] of [['electron/icon.png', 512, svg(false)], ['electron/tray.png', 32, svg(true)], ['electron/tray@2x.png', 64, svg(true)]]) {
		await p.setViewportSize({ width: n, height: n });
		await p.setContent(`<body style="margin:0;background:transparent"><img width="${n}" height="${n}" style="display:block" src="data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}">`);
		await p.screenshot({ path: f, omitBackground: true });
	}
	await b.close();
})();
