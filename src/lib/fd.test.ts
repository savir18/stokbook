import { describe, expect, it } from 'vitest';
import { addMonths, estimate, interestByBank, interestInYear, maturityAmount, valueOn, type Fd } from './fd.ts';
import { dueReminders, nextOf, upcoming, type OwnDate } from './dates.ts';
import { holdings, replay, taxForYear, taxYears, type Trade } from './stocks.ts';

const fd = (o: Partial<Fd> = {}): Fd => ({ id: 'a', bank: 'SBI', label: '1234', amount: 100_000, rate: 7, start: '2026-01-10', maturity: '2027-01-10', payout: 'maturity', matures: null, remind: 15, note: '', status: 'open', doneOn: null, from: null, ...o });

describe('fixed deposits', () => {
	it('compounds every quarter, as Indian banks do', () => {
		expect(estimate(fd())).toBe(107_185.9); // 1,00,000 × 1.0175⁴
		expect(estimate(fd({ maturity: '2026-05-10' }))).toBeCloseTo(100_000 * 1.0175 * (1 + (0.07 * 30) / 365), 1);
		expect(estimate(fd({ payout: 'quarterly' }))).toBe(100_000);
	});
	it("uses the receipt's amount when given", () => {
		const f = fd({ matures: 107_200 });
		expect([maturityAmount(f), valueOn(f, '2027-01-10'), valueOn(f, '2026-01-10')]).toEqual([107_200, 107_200, 100_000]);
	});
	it('splits interest between tax years, and the parts add up', () => {
		const f = fd();
		const a = interestInYear(f, '2025-26');
		const b = interestInYear(f, '2026-27');
		expect(a).toBeGreaterThan(1500);
		expect(a + b).toBeCloseTo(7185.9, 1);
		expect(interestInYear(f, '2027-28')).toBe(0);
	});
	it('flags a bank that will deduct tax, adding up its deposits', () => {
		const big = [fd({ amount: 500_000 }), fd({ id: 'b', bank: 'sbi ', amount: 500_000 }), fd({ id: 'c', bank: 'HDFC', amount: 10_000 })];
		expect(interestByBank(big, '2026-27').map((x) => [x.bank, x.tds])).toEqual([['SBI', true], ['HDFC', false]]);
	});
	it('keeps month ends', () => expect([addMonths('2027-01-31', 1), addMonths('2026-11-30', 3)]).toEqual(['2027-02-28', '2027-02-28']));
});

const t = (side: 'buy' | 'sell', symbol: string, date: string, qty: number, price: number): Trade => ({ id: `${side}${date}${qty}`, symbol, date, side, qty, price, charges: 0 });
describe('the tax return', () => {
	const real = (list: Trade[]) => replay(list).realized;
	it('carries a loss into later years and uses it before the exemption', () => {
		const r = real([t('buy', 'A', '2023-05-01', 100, 3000), t('sell', 'A', '2025-05-02', 50, 1000), t('sell', 'A', '2026-06-01', 50, 8000)]);
		const [y26, y25] = taxYears(r);
		expect(y25).toMatchObject({ fy: '2025-26', longGain: -100_000, total: 0, carryLong: [{ fy: '2025-26', amount: 100_000 }] });
		expect(y26).toMatchObject({ fy: '2026-27', longGain: 250_000, broughtLong: 100_000, exemptionUsed: 125_000, taxableLong: 25_000, tax: 3125, cess: 125, total: 3250, carryLong: [] });
	});
	it('drops a loss after eight years', () => {
		const r = real([t('buy', 'A', '2017-05-01', 10, 1000), t('sell', 'A', '2017-06-01', 10, 100), t('buy', 'B', '2026-05-01', 10, 1000), t('sell', 'B', '2026-06-01', 10, 2000)]);
		expect(taxYears(r)[0]).toMatchObject({ fy: '2026-27', broughtShort: 0, taxableShort: 10_000 });
		const ok = real([t('buy', 'A', '2018-05-01', 10, 1000), t('sell', 'A', '2018-06-01', 10, 100), t('buy', 'B', '2026-05-01', 10, 1000), t('sell', 'B', '2026-06-01', 10, 2000)]);
		expect(taxYears(ok)[0]).toMatchObject({ broughtShort: 9000, taxableShort: 1000 });
	});
	it('sets unused basic exemption against the gains only when other income is given', () => {
		const r = real([t('buy', 'A', '2026-04-10', 100, 1000), t('sell', 'A', '2026-08-01', 100, 4000)]);
		expect(taxForYear(r, '2026-27').total).toBe(62_400); // 3,00,000 × 20% + 4%
		expect(taxForYear(r, '2026-27', 0, undefined, { otherIncome: 0, regime: 'new' })).toMatchObject({ basicUsed: 300_000, total: 0 });
		expect(taxForYear(r, '2026-27', 0, undefined, { otherIncome: 200_000, regime: 'new' })).toMatchObject({ basicUsed: 200_000, taxableShort: 100_000, tax: 20_000 });
		expect(taxForYear(r, '2026-27', 0, undefined, { otherIncome: 900_000, regime: 'new' }).basicUsed).toBe(0);
	});
	it('sorts gains into the periods the return asks for', () => {
		const r = real([t('buy', 'A', '2026-04-10', 30, 100), t('sell', 'A', '2026-06-15', 10, 110), t('sell', 'A', '2026-06-16', 10, 120), t('sell', 'A', '2027-03-31', 10, 130)]);
		expect(taxForYear(r, '2026-27').byPeriod.map((p) => p.short)).toEqual([100, 200, 0, 0, 300]);
	});
});

describe('important dates', () => {
	const base = { own: [] as OwnDate[], held: [], years: [], hasIntraday: () => false };
	it('lists tax dates, deposits and overdue deposits', () => {
		const list = upcoming({ ...base, today: '2026-12-22', fds: [fd(), fd({ id: 'late', maturity: '2026-12-01' }), fd({ id: 'x', status: 'closed' })] });
		expect(list[0]).toMatchObject({ key: 'fd-late', days: -21 });
		const get = (k: string) => list.find((i) => i.key === k);
		expect(get('fd-a')).toMatchObject({ date: '2027-01-10', days: 19 });
		expect(get('adv-2027-03-15')?.title).toContain('100%');
		expect(get('itr-2026-27')?.date).toBe('2027-07-31');
		expect(get('late-2025-26')?.date).toBe('2026-12-31');
		expect(list.some((i) => i.key === 'fd-x')).toBe(false);
	});
	it('says when shares turn long-term', () => {
		const held = holdings(replay([t('buy', 'TCS', '2026-01-15', 5, 100)]), '2026-12-22');
		expect(upcoming({ ...base, held, today: '2026-12-22', fds: [] }).find((i) => i.kind === 'stock')).toMatchObject({ date: '2027-01-16', title: '5 TCS turn long-term' });
	});
	it('reminds at the lead time, the day before, on the day, and once when missed', () => {
		const at = (today: string, told: string[] = []) => dueReminders(upcoming({ ...base, today, fds: [fd()] }).filter((i) => i.kind === 'fd'), told).map((r) => r.mark.split('|')[2]);
		expect(at('2026-12-22')).toEqual([]);
		expect(at('2026-12-26')).toEqual(['15']);
		expect(at('2027-01-03')).toEqual(['15']); // laptop was off: still said
		expect(at('2027-01-03', ['fd-a|2027-01-10|15'])).toEqual([]);
		expect(at('2027-01-09')).toEqual(['1']);
		expect(at('2027-01-10')).toEqual(['0']);
		expect(at('2027-01-20')).toEqual(['-1']);
	});
	it('repeats your own dates and skips the ones done', () => {
		const o: OwnDate = { id: 'o', title: 'SIP', date: '2026-10-31', repeat: 'monthly', remind: 1, note: '', doneTo: null };
		expect(nextOf(o)).toBe('2026-10-31');
		expect(nextOf({ ...o, doneTo: '2026-11-30' })).toBe('2026-12-31');
		expect(nextOf({ ...o, repeat: 'no', doneTo: '2026-10-31' })).toBe(null);
	});
});
