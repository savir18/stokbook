import { describe, expect, it } from 'vitest';
import { speakable } from './speech.ts';

describe('speakable', () => {
	it('reads money, signs and percentages', () => {
		expect(speakable('Your stocks are up ₹1,23,456.78 (+2.50%) today')).toBe('Your stocks are up 123457 rupees (plus 2.50 percent) today');
		expect(speakable('Today −₹727.44 · loss of ₹95.5')).toBe('Today minus 727 rupees, loss of 95.5 rupees');
		expect(speakable('Worst: B -5.00%. Tax FY 2026-27')).toBe('Worst: B minus 5.00 percent. Tax financial year 2026 to 27');
	});
	it('reads times, lines and symbols', () => {
		expect(speakable('Planned: 09:30–10:40 Session\nTraded 3.0× its usual volume 📈')).toBe('Planned: 09:30 to 10:40 Session. Traded 3.0 times its usual volume');
	});
});

describe('chunks', () => {
	it('groups sentences into short pieces a browser will read without stopping', async () => {
		const { chunks } = await import('./speech.ts');
		expect(chunks('One. Two!  Three?')).toEqual(['One. Two! Three?']);
		expect(chunks('A long first sentence here. Second one.', 30)).toEqual(['A long first sentence here.', 'Second one.']);
		expect(chunks('x'.repeat(50), 20)).toEqual(['x'.repeat(20), 'x'.repeat(20), 'x'.repeat(10)]);
		expect(chunks('  ')).toEqual([]);
	});
});
