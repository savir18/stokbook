// Turning the app's short written lines into something a voice reads well: rupees, signs, percentages,
// financial years and the little symbols the pages use.

const num = (s: string) => s.replace(/,/g, '');

export function speakable(text: string): string {
	return (
		text
			// ₹1,23,456.78 → 123457 rupees (whole rupees above 100)
			.replace(/(?:([+−-])\s?)?₹\s?([\d,]+(?:\.\d+)?)/g, (_, sign: string | undefined, n: string) => {
				const v = Number(num(n));
				const said = v >= 100 ? String(Math.round(v)) : String(v);
				return `${sign === '+' ? 'plus ' : sign ? 'minus ' : ''}${said} rupees`;
			})
			.replace(/FY\s?(\d{4})-(\d{2})/g, 'financial year $1 to $2')
			.replace(/([+−-])(\d[\d,.]*)\s?%/g, (_, sign: string, n: string) => `${sign === '+' ? 'plus' : 'minus'} ${num(n)} percent`)
			.replace(/(\d[\d,.]*)\s?%/g, (_, n: string) => `${num(n)} percent`)
			.replace(/(\d{1,2}:\d{2})\s?[–-]\s?(\d{1,2}:\d{2})/g, '$1 to $2')
			.replace(/\s?[·•|]\s?/g, ', ')
			.replace(/\s?[→]\s?/g, ' to ')
			.replace(/(\d+(?:\.\d+)?)×/g, '$1 times')
			.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
			.replace(/\n+/g, '. ')
			.replace(/\.\s*\./g, '.')
			.replace(/\s{2,}/g, ' ')
			.trim()
	);
}

/** Splits into sentences: some browsers stop long speech after about 15 seconds. */
export function chunks(text: string, max = 220): string[] {
	const out: string[] = [];
	for (const s of text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?;])\s+/)) {
		if (!s) continue;
		const last = out.at(-1);
		if (last && last.length + s.length + 1 <= max) out[out.length - 1] = `${last} ${s}`;
		else if (s.length <= max) out.push(s);
		else for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max));
	}
	return out;
}
