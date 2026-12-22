// Reading and changing Excel (.xlsx, .xlsm) and .csv files, working on the workbook's own parts.
// Reading needs only cell values and their formats, so charts, comments, pivots or anything else in the file
// can't trip it up. Writing changes only the cells that change: everything else is carried over byte for byte.
// A copy of the file is kept before every change.
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

export class FileError extends Error {}
export type Sheet = { name: string; rows: unknown[][]; nums: number[] };
export type CellValue = string | number | { day: string; mins?: number /* minutes into the day */ } | null; // null clears the cell

const isCsv = (file: string) => /\.(csv|txt)$/i.test(file);
export function checkKind(file: string) {
	if (/\.xls$/i.test(file)) throw new FileError('That is an old .xls file. In Excel, use Save As and pick "Excel Workbook (.xlsx)".');
	if (/\.xlsb$/i.test(file)) throw new FileError('That is a binary .xlsb file. In Excel, use Save As and pick "Excel Workbook (.xlsx)".');
	if (!/\.(xlsx|xlsm|csv|txt|accdb|mdb)$/i.test(file)) throw new FileError('Pick an Access (.accdb, .mdb), Excel (.xlsx) or .csv file.');
}

/** The commas (or semicolons, or tabs) and quotes of a CSV. Blank lines are left out but still counted. */
export function parseCsv(text: string): { rows: string[][]; nums: number[]; delim: string } {
	const src = text.replace(/^\uFEFF/, '');
	const first = src.split(/\r?\n/, 1)[0] ?? '';
	const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
	const rows: string[][] = [];
	const nums: number[] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	let num = 1;
	const end = () => {
		row.push(cell.trim());
		if (row.some((x) => x)) {
			rows.push(row);
			nums.push(num);
		}
		num++;
		row = [];
		cell = '';
	};
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (quoted) {
			if (c === '"' && src[i + 1] === '"') {
				cell += '"';
				i++;
			} else if (c === '"') quoted = false;
			else cell += c;
		} else if (c === '"') quoted = true;
		else if (c === delim) {
			row.push(cell.trim());
			cell = '';
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && src[i + 1] === '\n') i++;
			end();
		} else cell += c;
	}
	if (cell || row.length) end();
	return { rows, nums, delim };
}

export function readBytes(file: string): Buffer {
	try {
		return fs.readFileSync(file);
	} catch (e) {
		const code = (e as NodeJS.ErrnoException).code;
		if (code === 'ENOENT') throw new FileError(`${path.basename(file)} isn't there any more. Was it moved or renamed? Pick it again in Settings → Your files.`);
		throw new FileError(`${path.basename(file)} can't be opened right now (${code ?? 'unknown reason'}).`);
	}
}

/** Every sheet's cells. Percent cells come back as Excel shows them (1.25, not 0.0125). */
export async function readSheets(file: string): Promise<Sheet[]> {
	checkKind(file);
	const bytes = readBytes(file);
	if (isCsv(file)) {
		const { rows, nums } = parseCsv(bytes.toString('utf8'));
		return [{ name: path.basename(file), rows, nums }];
	}
	try {
		return await readXlsx(bytes);
	} catch (e) {
		if (e instanceof FileError) throw e;
		throw new FileError(`${path.basename(file)} couldn't be read as an Excel workbook. If it has a password, remove it; if Excel is still saving it, wait a moment.`);
	}
}

/** Formats that show a number as a date or time. */
const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const isDateFormat = (code: string) => /[dmyhs]/i.test(code.replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').replace(/general|standard/gi, '').split(';')[0]);
/** Some programs write <x:row> where Excel writes <row>. */
const plain = (xml: string) => {
	const p = xml.match(/<(\w+):(?:worksheet|workbook|sst|styleSheet|Relationships)\b/)?.[1];
	return p ? xml.replace(new RegExp(`<(/?)${p}:`, 'g'), '<$1') : xml;
};
const textOf = (xml: string) =>
	[...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => unesc(m[1] ?? '')).join('').replace(/_x([0-9A-F]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

export async function readXlsx(bytes: Uint8Array): Promise<Sheet[]> {
	const zip = await JSZip.loadAsync(bytes);
	const get = async (n: string) => plain((await zip.file(n)?.async('string')) ?? '');
	const wbName = relsOf(await get('_rels/.rels')).find((r) => r.type.endsWith('/officeDocument'))?.target.replace(/^\//, '') ?? 'xl/workbook.xml';
	const wb = await get(wbName);
	if (!wb) throw new FileError("That file isn't an Excel workbook.");
	const rels = relsOf(await get(`${path.posix.dirname(wbName)}/_rels/${path.posix.basename(wbName)}.rels`));
	const part = (type: string) => rels.find((r) => r.type.endsWith(type));
	const shared = part('/sharedStrings') ? [...(await get(resolveTarget(wbName, part('/sharedStrings')!.target))).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textOf(m[1] ?? '')) : [];
	const css = part('/styles') ? await get(resolveTarget(wbName, part('/styles')!.target)) : '';
	const custom = new Map([...css.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [Number(attr(m[0], 'numFmtId')), unesc(attr(m[0], 'formatCode') ?? '')]));
	const kinds = [...(css.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '').matchAll(/<xf\b[^>]*>/g)].map((m) => {
		const id = Number(attr(m[0], 'numFmtId') ?? 0);
		const code = custom.get(id);
		if (code !== undefined ? code.replace(/"[^"]*"/g, '').includes('%') : id === 9 || id === 10) return 'percent';
		return (code !== undefined ? isDateFormat(code) : DATE_IDS.has(id)) ? 'date' : '';
	});
	const epoch = Date.UTC(1899, 11, 30) + (/<workbookPr\b[^>]*\bdate1904="(1|true)"/.test(wb) ? 1462 * 86_400_000 : 0);

	const out: Sheet[] = [];
	for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
		const rel = rels.find((r) => r.id === attr(m[0], 'r:id') || r.id === m[0].match(/\s\w+:id="([^"]*)"/)?.[1]);
		if (!rel?.type.endsWith('/worksheet')) continue; // a chart sheet
		const xml = await get(resolveTarget(wbName, rel.target));
		const body = xml.slice(xml.indexOf('<sheetData'), xml.indexOf('</sheetData>') + 1 || undefined);
		const rows: unknown[][] = [];
		const nums: number[] = [];
		let n = 0;
		for (const r of body.matchAll(ROW)) {
			n = Number(attr(r[1], 'r')) || n + 1;
			const cells: unknown[] = [];
			let col = -1;
			for (const c of (r[2] ?? '').matchAll(CELL)) {
				const ref = attr(c[1], 'r');
				col = ref ? colIndex(ref) : col + 1;
				const inner = c[2] ?? '';
				const raw = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1];
				const type = attr(c[1], 't') ?? 'n';
				let v: unknown = '';
				if (type === 'inlineStr') v = textOf(inner);
				else if (raw === undefined) v = '';
				else if (type === 's') v = shared[Number(raw)] ?? '';
				else if (type === 'str') v = unesc(raw);
				else if (type === 'b') v = raw === '1';
				else if (type === 'd') v = new Date(/Z$|[+-]\d\d:/.test(raw) ? raw : `${raw}${raw.includes('T') ? '' : 'T00:00:00'}Z`);
				else if (type === 'n' && raw.trim() && Number.isFinite(Number(raw))) {
					const x = Number(raw);
					const kind = kinds[Number(attr(c[1], 's') ?? 0)];
					v = kind === 'date' ? new Date(epoch + Math.round(x * 86_400) * 1000) : kind === 'percent' ? Math.round(x * 1e8) / 1e6 : x;
				} // t="e" is #N/A and friends: left blank
				cells[col] = v;
			}
			const full = Array.from(cells, (x) => x ?? '');
			if (full.every((x) => String(x).trim() === '')) continue;
			rows.push(full);
			nums.push(n);
		}
		out.push({ name: unesc(attr(m[0], 'name') ?? ''), rows, nums });
	}
	if (!out.length) throw new FileError('That workbook has no sheets with cells in them.');
	return out;
}

// ---------- changing cells ----------
export type Edit = { row: number; cells: { col: number; value: CellValue }[] /* col from 0 */ };
export type Change = { sheet: string; edits: Edit[]; styleRow?: number /* copy the look of this row's cells */ };

export const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const colIndex = (ref: string) => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const attr = (tag: string, name: string) => tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];
const clock = (v: { day: string; mins?: number }) => v.day + (v.mins === undefined ? '' : ` ${String(Math.floor(v.mins / 60)).padStart(2, '0')}:${String(v.mins % 60).padStart(2, '0')}`);
const serial = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000);
const CANT = 'This workbook is stored in an unusual way, so the app can read it but not change it. Open it in Excel, Save As a new .xlsx, and use that one.';

type Cell = { col: number; attrs: string; xml: string };
const ROW = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
const CELL = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
const cellsOf = (inner: string): Cell[] => [...inner.matchAll(CELL)].map((m) => ({ col: colIndex(attr(m[1], 'r') ?? 'A1'), attrs: m[1], xml: m[0] }));

/** The new sheet XML. `dateStyle` makes (once) a plain date format when there is none to copy. */
export function editSheetXml(xml: string, edits: Edit[], styleRow: number | undefined, dateStyle: () => number): string {
	if (/<sheetData\s*\/>/.test(xml)) xml = xml.replace(/<sheetData\s*\/>/, '<sheetData></sheetData>');
	const start = xml.indexOf('<sheetData>');
	const stop = xml.indexOf('</sheetData>');
	if (start < 0 || stop < 0) throw new FileError(CANT);
	const body = xml.slice(start + 11, stop);
	const rows = [...body.matchAll(ROW)].map((m) => ({ n: Number(attr(m[1], 'r')), attrs: m[1], inner: m[2] ?? '', xml: m[0] }));
	if (rows.some((r) => !r.n)) throw new FileError(CANT);
	// a column formatted as a whole gives its new cells that look
	const colStyle = (col: number) => {
		const c = [...xml.slice(0, start).matchAll(/<col\b[^>]*>/g)].map((m) => m[0]).find((t) => Number(attr(t, 'min')) <= col + 1 && Number(attr(t, 'max')) >= col + 1);
		const s = c && attr(c, 'style');
		return s && s !== '0' ? s : undefined;
	};
	const like = new Map(cellsOf(rows.find((r) => r.n === styleRow)?.inner ?? '').map((c) => [c.col, c]));

	for (const e of edits) {
		let row = rows.find((r) => r.n === e.row);
		if (!row) {
			row = { n: e.row, attrs: ` r="${e.row}"`, inner: '', xml: '' };
			const at = rows.findIndex((r) => r.n > e.row);
			rows.splice(at < 0 ? rows.length : at, 0, row);
		}
		const cells = cellsOf(row.inner);
		for (const { col, value } of e.cells) {
			const at = cells.findIndex((c) => c.col === col);
			const old = at >= 0 ? cells[at] : null;
			if (old && /<f\b/.test(old.xml)) throw new FileError(`Cell ${colName(col)}${e.row} holds a formula, so the app left it alone. Change it in Excel.`);
			const model = like.get(col);
			let style = old ? attr(old.attrs, 's') : model ? attr(model.attrs, 's') : colStyle(col);
			const ref = `${colName(col)}${e.row}`;
			const s = () => (style ? ` s="${style}"` : '');
			let out: string;
			const text = (t: string) => `<c r="${ref}"${s()} t="inlineStr"><is><t xml:space="preserve">${esc(t)}</t></is></c>`;
			if (value === null) out = style ? `<c r="${ref}"${s()}/>` : '';
			else if (typeof value === 'number') {
				if (!Number.isFinite(value)) throw new FileError('That is not a number');
				out = `<c r="${ref}"${s()}><v>${value}</v></c>`;
			} else if (typeof value === 'string') out = text(value);
			else {
				// a date: written the way the column already does it (real dates, or text)
				const sample = model ?? old;
				const asText = sample && /\bt="(s|str|inlineStr)"/.test(sample.attrs);
				if (asText) out = text(clock(value));
				else {
					if (!style || !sample || !/<v>/.test(sample.xml)) style = String(dateStyle());
					out = `<c r="${ref}"${s()}><v>${serial(value.day) + (value.mins ?? 0) / 1440}</v></c>`;
				}
			}
			const cell = { col, attrs: out.match(/^<c\b([^>]*?)\/?>/)?.[1] ?? '', xml: out };
			if (at >= 0) cells[at] = cell;
			else {
				const next = cells.findIndex((c) => c.col > col);
				cells.splice(next < 0 ? cells.length : next, 0, cell);
			}
		}
		row.inner = cells.map((c) => c.xml).join('');
		row.attrs = row.attrs.replace(/\sspans="[^"]*"/, '');
		row.xml = `<row${row.attrs}>${row.inner}</row>`;
	}
	return (xml.slice(0, start + 11) + rows.map((r) => r.xml).join('') + xml.slice(stop)).replace(/<dimension\b[^>]*\/>/, '');
}

const resolveTarget = (from: string, target: string) => (target.startsWith('/') ? target.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(from), target)));
const relsOf = (xml: string) => [...xml.matchAll(/<Relationship\b[^>]*>/g)].map((m) => ({ id: attr(m[0], 'Id'), type: attr(m[0], 'Type') ?? '', target: unesc(attr(m[0], 'Target') ?? '') }));
async function part(zip: JSZip, name: string) {
	const f = zip.file(name);
	if (!f) throw new FileError(CANT);
	return f.async('string');
}

export async function editXlsx(bytes: Uint8Array, ch: Change): Promise<Buffer> {
	const zip = await JSZip.loadAsync(bytes);
	const wbXml = await part(zip, 'xl/workbook.xml');
	const wbRels = await part(zip, 'xl/_rels/workbook.xml.rels');
	const tag = [...wbXml.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => unesc(attr(t, 'name') ?? '') === ch.sheet);
	const rid = tag && attr(tag, 'r:id');
	const target = relsOf(wbRels).find((r) => r.id === rid)?.target;
	if (!target) throw new FileError(CANT);
	const sheetPath = resolveTarget('xl/workbook.xml', target);
	const before = await part(zip, sheetPath);
	if (/<sheetProtection\b[^>]*\bsheet="(1|true)"/.test(before)) throw new FileError(`The sheet "${ch.sheet}" is protected. Unprotect it in Excel (Review → Unprotect Sheet) to let the app change it.`);

	let styles: string | null = null;
	if (zip.file('xl/styles.xml')) styles = await part(zip, 'xl/styles.xml');
	let made: number | null = null;
	const dateStyle = () => {
		if (made !== null) return made;
		const m = styles?.match(/<cellXfs\b([^>]*)>([\s\S]*?)<\/cellXfs>/);
		if (!styles || !m) throw new FileError(CANT);
		made = [...m[2].matchAll(/<xf\b/g)].length;
		styles = styles.replace(m[0], () => `<cellXfs count="${made! + 1}">${m[2]}<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>`);
		return made;
	};
	zip.file(sheetPath, editSheetXml(before, ch.edits, ch.styleRow, dateStyle));
	if (made !== null && styles) zip.file('xl/styles.xml', styles);

	// a row written straight under an Excel table joins the table, as it would when typed in Excel
	const relPath = `${path.posix.dirname(sheetPath)}/_rels/${path.posix.basename(sheetPath)}.rels`;
	if (zip.file(relPath))
		for (const r of relsOf(await part(zip, relPath)).filter((x) => x.type.endsWith('/table'))) {
			const p = resolveTarget(sheetPath, r.target);
			const t = await part(zip, p);
			const m = t.match(/<table\b[^>]*?\sref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/);
			if (!m || Number(attr(t.match(/<table\b[^>]*>/)![0], 'totalsRowCount') ?? 0) > 0) continue;
			const last = Number(m[4]);
			if (!ch.edits.some((e) => e.row === last + 1 && e.cells.some((c) => c.value !== null && c.col >= colIndex(`${m[1]}1`) && c.col <= colIndex(`${m[3]}1`)))) continue;
			const was = `ref="${m[1]}${m[2]}:${m[3]}${m[4]}"`;
			zip.file(p, t.replaceAll(was, `ref="${m[1]}${m[2]}:${m[3]}${last + 1}"`));
		}

	// totals and other formulas are worked out again when Excel opens the file
	let wb = wbXml;
	if (/<calcPr\b/.test(wb)) wb = wb.replace(/<calcPr\b([^>]*?)(\/?)>/, (_, a: string, end: string) => `<calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${end}>`);
	else wb = /<\/definedNames>/.test(wb) ? wb.replace('</definedNames>', '</definedNames><calcPr fullCalcOnLoad="1"/>') : wb.replace('</sheets>', '</sheets><calcPr fullCalcOnLoad="1"/>');
	zip.file('xl/workbook.xml', wb);
	return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export function editCsv(text: string, edits: Edit[]): string {
	const { rows, nums, delim } = parseCsv(text);
	const lines = new Map(rows.map((r, i) => [nums[i], r]));
	for (const e of edits) {
		const r = lines.get(e.row) ?? [];
		for (const { col, value } of e.cells) {
			while (r.length <= col) r.push('');
			r[col] = value === null ? '' : typeof value === 'object' ? clock(value) : String(value);
		}
		if (r.some((c) => c)) lines.set(e.row, r);
		else lines.delete(e.row);
	}
	const width = Math.max(...[...lines.values()].map((r) => r.length));
	const q = (c: string) => (c.includes(delim) || /["\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
	const out = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => Array.from({ length: width }, (_, i) => q(r[i] ?? '')).join(delim));
	return (text.startsWith('\uFEFF') ? '\uFEFF' : '') + out.join('\r\n') + '\r\n';
}

/** A copy from before a change: the last 40 of each file, or 10 when it is big. */
export function keepCopy(file: string, bytes: Buffer, backups: string) {
	const name = path.basename(file);
	const keep = bytes.length > 5_000_000 ? 10 : 40;
	fs.mkdirSync(backups, { recursive: true });
	fs.writeFileSync(path.join(backups, `${new Date().toISOString().replace(/[:.]/g, '-')} ${name}`), bytes);
	const old = fs.readdirSync(backups).filter((f) => f.endsWith(` ${name}`)).sort();
	for (const f of old.slice(0, Math.max(0, old.length - keep))) fs.rmSync(path.join(backups, f), { force: true });
}
/** A new workbook with one sheet and a bold heading row; each column has a width and a number format. */
export async function newWorkbook(sheet: string, heads: { name: string; width: number; format?: string }[]): Promise<Buffer> {
	const zip = new JSZip();
	const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
	const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
	const doc = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
	const pkg = 'http://schemas.openxmlformats.org/package/2006';
	const formats = [...new Set(heads.map((h) => h.format).filter((f): f is string => !!f))];
	const style = (f?: string) => (f ? formats.indexOf(f) + 2 : 0);
	zip.file('[Content_Types].xml', `${X}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
	zip.file('_rels/.rels', `${X}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
	zip.file('xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${doc}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${doc}/styles" Target="styles.xml"/></Relationships>`);
	zip.file('xl/workbook.xml', `${X}<workbook xmlns="${main}" xmlns:r="${doc}"><sheets><sheet name="${esc(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
	zip.file('xl/styles.xml', `${X}<styleSheet xmlns="${main}"><numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f).replace(/"/g, '&quot;')}"/>`).join('')}</numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${formats.length + 2}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>${formats.map((_, i) => `<xf numFmtId="${164 + i}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')}</cellXfs></styleSheet>`);
	zip.file('xl/worksheets/sheet1.xml', `${X}<worksheet xmlns="${main}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${heads.map((h, i) => `<col min="${i + 1}" max="${i + 1}" width="${h.width}" style="${style(h.format)}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${heads.map((h, i) => `<c r="${colName(i)}1" s="1" t="inlineStr"><is><t>${esc(h.name)}</t></is></c>`).join('')}</row></sheetData></worksheet>`);
	return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** Changes the file on disk: a copy goes to `backups` first, and the new file replaces the old one in one step. */
export async function changeFile(file: string, ch: Change, backups: string): Promise<void> {
	checkKind(file);
	const bytes = readBytes(file);
	const name = path.basename(file);
	// Excel keeps an open workbook locked: find out before doing anything
	try {
		fs.closeSync(fs.openSync(file, 'r+'));
	} catch (e) {
		const code = (e as NodeJS.ErrnoException).code;
		if (code === 'EBUSY' || (code === 'EPERM' && process.platform === 'win32' && fs.existsSync(path.join(path.dirname(file), `~$${name}`)))) throw new FileError(`${name} is open in Excel. Save and close it there, then try again. Nothing was changed.`);
		throw new FileError(`${name} can't be changed: it is read-only or open in another program. Nothing was changed.`);
	}
	const next = isCsv(file) ? Buffer.from(editCsv(bytes.toString('utf8'), ch.edits), 'utf8') : await editXlsx(bytes, ch);
	keepCopy(file, bytes, backups);
	if (!fs.readFileSync(file).equals(bytes)) throw new FileError(`${name} was saved by another program just now. Try again.`);
	const tmp = path.join(path.dirname(file), `.${name}.stokbook-tmp`);
	try {
		fs.writeFileSync(tmp, next);
		fs.renameSync(tmp, file);
	} catch {
		fs.rmSync(tmp, { force: true });
		throw new FileError(`${name} is open in another program (Excel, perhaps). Close it there, then try again. Nothing was changed.`);
	}
}
