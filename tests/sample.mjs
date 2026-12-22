// Makes two invented Excel files to try the app with. No real person's holdings.   node tests/sample.mjs <folder>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ExcelJS from 'exceljs';

export const TRADES = [
	['TCS', '2024-02-12', 'Buy', 12, 2050, 24], ['TCS', '2025-03-04', 'Buy', 8, 2410, 18], ['INFY', '2023-11-20', 'Buy', 40, 1040, 40], ['ITC', '2025-01-15', 'Buy', 150, 318, 35],
	['HDFCBANK', '2024-06-05', 'Buy', 30, 1540, 30], ['SUNPHARMA', '2026-02-10', 'Buy', 20, 1710, 22], ['M&M', '2026-05-18', 'Buy', 10, 2980, 20], ['TATAPOWER', '2025-08-22', 'Buy', 100, 392, 28],
	['INFY', '2026-07-14', 'Sell', 15, 1525, 21], ['TATAPOWER', '2026-04-20', 'Sell', 40, 355, 14], ['TCS', '2025-12-10', 'Sell', 4, 2890, 11]
];
export const PRICES = [
	['NIFTY 50', 25120.4, 25010.1], ['SENSEX', 82110, 81790], ['TCS', 2507.4, 2513.7], ['INFY', 1498.2, 1476.5], ['ITC', 296.1, 299.4], ['HDFCBANK', 1722.6, 1705], ['SUNPHARMA', 1804.9, 1790.2], ['M&M', 3110.5, 3180],
	['TATAPOWER', 371.3, 368.8], ['RELIANCE', 1388.6, 1402.2], ['SBIN', 842.7, 828.1], ['LT', 3702, 3690.4], ['WIPRO', 241.9, 249.3], ['TITAN', 3460.1, 3420]
];
export async function writePrices(file, rows = PRICES) {
	const wb = new ExcelJS.Workbook();
	const ws = wb.addWorksheet('Prices', { views: [{ state: 'frozen', ySplit: 1 }] });
	ws.columns = [{ header: 'Stock', width: 16 }, { header: 'Price', width: 12, style: { numFmt: '#,##0.00' } }, { header: 'Previous close', width: 14, style: { numFmt: '#,##0.00' } }];
	ws.addRows(rows);
	ws.getRow(1).font = { bold: true };
	fs.writeFileSync(file, Buffer.from(await wb.xlsx.writeBuffer()));
}
export async function writeList(file, rows = TRADES) {
	const wb = new ExcelJS.Workbook();
	const ws = wb.addWorksheet('Trades', { views: [{ state: 'frozen', ySplit: 1 }] });
	ws.columns = [{ header: 'Stock', width: 16 }, { header: 'Date', width: 13, style: { numFmt: 'dd-mmm-yyyy' } }, { header: 'Type', width: 8 }, { header: 'Quantity', width: 10 }, { header: 'Price', width: 12, style: { numFmt: '#,##0.00' } }, { header: 'Charges', width: 10 }];
	ws.addRows(rows.map(([s, d, ...rest]) => [s, new Date(`${d}T00:00:00Z`), ...rest]));
	ws.getRow(1).font = { bold: true };
	fs.writeFileSync(file, Buffer.from(await wb.xlsx.writeBuffer()));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const dir = path.resolve(process.argv[2] ?? 'sample');
	fs.mkdirSync(dir, { recursive: true });
	await writeList(path.join(dir, 'My stocks.xlsx'));
	await writePrices(path.join(dir, 'Stock prices.xlsx'));
	console.log(`Made My stocks.xlsx and Stock prices.xlsx in ${dir}`);
}
