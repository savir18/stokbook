import { expect, it } from 'vitest';
import { planBuy, type PlanInput } from './plan.ts';
const base: PlanInput = { price: 500, by: 'money', amount: 26_000, stop: 460, target: 600, heldQty: 48, heldCost: 19_200, portfolio: 200_000, stockWorth: 24_000 };
it('sizes by money: whole shares, new average, share of everything', () => {
	expect(planBuy(base)).toEqual({ qty: 52, cost: 26_000, average: 452, share: 50_000 / 226_000, loss: 2080, lossPct: 2080 / 226_000, gain: 5200, ratio: 2.5 });
});
it('sizes by what you could lose', () => expect(planBuy({ ...base, by: 'loss', amount: 2000 })).toMatchObject({ qty: 50, loss: 2000 }));
it('is exact when it divides evenly in paise', () => expect(planBuy({ ...base, price: 0.3, amount: 0.9, stop: null, target: null })).toMatchObject({ qty: 3 }));
it('says what is missing', () => {
	expect(planBuy({ ...base, by: 'loss', stop: null })).toEqual({ problem: 'Sizing by loss needs a stop-loss price' });
	expect(planBuy({ ...base, stop: 500 })).toHaveProperty('problem');
	expect(planBuy({ ...base, target: 400 })).toHaveProperty('problem');
	expect(planBuy({ ...base, amount: 499 })).toHaveProperty('problem');
	expect(planBuy({ ...base, price: NaN })).toEqual({ problem: 'Enter the price' });
});
