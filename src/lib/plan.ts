// Sizing a buy: how many shares, from what you want to spend or what you could stand to lose.
export type PlanInput = { price: number; by: 'money' | 'loss'; amount: number; stop: number | null; target: number | null; heldQty: number; heldCost: number /* of the shares held */; portfolio: number /* worth of everything now */; stockWorth: number };
export type Plan = { qty: number; cost: number; average: number; share: number; loss: number | null; lossPct: number | null; gain: number | null; ratio: number | null };
export function planBuy(p: PlanInput): Plan | { problem: string } {
	if (!(p.price > 0)) return { problem: 'Enter the price' };
	if (p.stop !== null && p.stop >= p.price) return { problem: 'The stop-loss must be below the price' };
	if (p.target !== null && p.target <= p.price) return { problem: 'The target must be above the price' };
	if (!(p.amount > 0)) return { problem: p.by === 'money' ? 'Enter how much to spend' : 'Enter how much you could lose' };
	if (p.by === 'loss' && p.stop === null) return { problem: 'Sizing by loss needs a stop-loss price' };
	const qty = Math.floor((p.by === 'money' ? p.amount / p.price : p.amount / (p.price - p.stop!)) + 1e-9);
	if (qty < 1) return { problem: p.by === 'money' ? 'That is less than the price of one share' : 'One share would already risk more than that' };
	const cost = qty * p.price;
	const loss = p.stop === null ? null : qty * (p.price - p.stop);
	const gain = p.target === null ? null : qty * (p.target - p.price);
	return { qty, cost, average: (p.heldCost + cost) / (p.heldQty + qty), share: (p.stockWorth + cost) / (p.portfolio + cost), loss, lossPct: loss === null || !(p.portfolio + cost) ? null : loss / (p.portfolio + cost), gain, ratio: gain !== null && loss ? gain / loss : null };
}
