// Microsoft Access databases (.accdb, .mdb). Reading needs nothing installed: mdb-reader opens the file itself,
// even while Access has it open. Writing goes through Microsoft's own database engine (it comes with Access),
// inside one transaction, so either every record is saved or none is, and Access's own rules, indexes and locks are respected.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import MDBReader from 'mdb-reader';
import { FileError, keepCopy, type Sheet } from './excel.ts';

export const isAccess = (file: string) => /\.(accdb|mdb)$/i.test(file);
export type Col = { name: string; type: 'text' | 'number' | 'date' | 'other'; auto: boolean };
export type Table = Sheet & { cols: Col[] };

const NUMBER = new Set(['byte', 'integer', 'long', 'float', 'double', 'currency', 'numeric', 'bigint']);
const DATE = new Set(['datetime', 'datetimextended']);

/** Every table as rows under a heading row. A row's number is its AutoNumber when the table has one. */
export function readAccess(file: string, bytes: Buffer): Table[] {
	let db: MDBReader;
	try {
		db = new MDBReader(bytes);
	} catch (e) {
		if (/password/i.test(String((e as Error).message))) throw new FileError(`${path.basename(file)} has a password, so it can't be read. In Access, open it exclusively, then File → Info → Decrypt Database.`);
		throw new FileError(`${path.basename(file)} couldn't be read as an Access database. If Access is compacting or saving it, wait a moment.`);
	}
	const names = db.getTableNames().filter((n) => !/^(~|MSys)/i.test(n));
	if (!names.length) throw new FileError(`${path.basename(file)} has no tables of its own. If its data is linked from another file, choose that file instead.`);
	return names.map((name) => {
		const t = db.getTable(name);
		const cols: Col[] = t.getColumns().map((c) => ({ name: c.name, type: NUMBER.has(c.type) ? 'number' : DATE.has(c.type) ? 'date' : c.type === 'text' || c.type === 'memo' ? 'text' : 'other', auto: c.autoLong }));
		const key = cols.find((c) => c.auto)?.name;
		const data = t.getData({ ignoreCorruptValues: false });
		return {
			name,
			cols,
			rows: [
				cols.map((c) => c.name),
				...data.map((r) =>
					cols.map((c) => {
						const v = r[c.name];
						if (v === null || v === undefined || c.type === 'other') return '';
						return c.type === 'number' ? Number(v) : v; // currency comes as text, to keep every paisa
					})
				)
			],
			nums: [0, ...data.map((r, i) => (key ? Number(r[key]) : i + 1))]
		};
	});
}

// ---------- writing ----------
type Arg = { type: 'text' | 'number' | 'date'; value: string | number };
export type Step = { sql: string; args: Arg[] };
export type Order = { file: string; steps: Step[] };
export type Answer = { rows?: number; error?: 'provider' | 'sql'; detail?: string };
const br = (n: string) => {
	if (/[[\]]/.test(n)) throw new FileError(`The app can't write to "${n}" because of the brackets in its name.`);
	return `[${n}]`;
};
export type Value = { name: string; arg: Arg };
export const insertSql = (table: string, vals: Value[]): Step => ({ sql: `INSERT INTO ${br(table)} (${vals.map((v) => br(v.name)).join(', ')}) VALUES (${vals.map(() => '?').join(', ')})`, args: vals.map((v) => v.arg) });
export const updateSql = (table: string, set: Value[], where: Value): Step => ({ sql: `UPDATE ${br(table)} SET ${set.map((v) => `${br(v.name)} = ?`).join(', ')} WHERE ${br(where.name)} = ?`, args: [...set.map((v) => v.arg), where.arg] });
export const deleteSql = (table: string, where: Value): Step => ({ sql: `DELETE FROM ${br(table)} WHERE ${br(where.name)} = ?`, args: [where.arg] });

// The script never changes: the file, the SQL and the values go in on stdin as data. It saves only if every
// step touched exactly one record. Single quotes only, so nothing needs escaping on the command line.
export const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$job = [Console]::In.ReadToEnd() | ConvertFrom-Json
$db = $null
$why = ''
foreach ($p in @('Microsoft.ACE.OLEDB.16.0', 'Microsoft.ACE.OLEDB.12.0')) {
  try {
    $b = New-Object System.Data.OleDb.OleDbConnectionStringBuilder
    $b['Provider'] = $p
    $b['Data Source'] = [string]$job.file
    $db = New-Object System.Data.OleDb.OleDbConnection $b.ConnectionString
    $db.Open()
    break
  } catch {
    $db = $null
    if ($why -eq '' -or $_.Exception.Message -notmatch 'not registered') { $why = $_.Exception.Message }
  }
}
if ($db -eq $null) {
  $kind = 'sql'
  if ($why -match 'not registered') { $kind = 'provider' }
  @{ error = $kind; detail = $why } | ConvertTo-Json -Compress
  exit 0
}
try {
  $t = $db.BeginTransaction()
  $n = 1
  foreach ($s in $job.steps) {
    $c = $db.CreateCommand()
    $c.Transaction = $t
    $c.CommandText = [string]$s.sql
    foreach ($a in $s.args) {
      $q = $c.CreateParameter()
      if ($a.type -eq 'number') { $q.OleDbType = [System.Data.OleDb.OleDbType]::Double; $q.Value = [double]$a.value }
      elseif ($a.type -eq 'date') { $q.OleDbType = [System.Data.OleDb.OleDbType]::Date; $q.Value = [datetime]::ParseExact([string]$a.value, 'yyyy-MM-dd HH:mm:ss', [System.Globalization.CultureInfo]::InvariantCulture) }
      else { $q.OleDbType = [System.Data.OleDb.OleDbType]::VarWChar; $q.Value = [string]$a.value }
      [void]$c.Parameters.Add($q)
    }
    $n = $c.ExecuteNonQuery()
    if ($n -ne 1) { break }
  }
  if ($n -eq 1) { $t.Commit() } else { $t.Rollback() }
  @{ rows = $n } | ConvertTo-Json -Compress
} catch {
  @{ error = 'sql'; detail = $_.Exception.Message } | ConvertTo-Json -Compress
} finally {
  $db.Close()
}
`;
function powershell(exe: string, order: Order): Promise<Answer> {
	return new Promise((done) => {
		const p = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
		let out = '';
		let err = '';
		const timer = setTimeout(() => p.kill(), 30_000 + order.steps.length * 50);
		p.stdout.on('data', (d) => (out += d));
		p.stderr.on('data', (d) => (err += d));
		p.stdin.on('error', () => {});
		p.on('error', (e) => (clearTimeout(timer), done({ error: 'sql', detail: e.message })));
		p.on('close', () => {
			clearTimeout(timer);
			try {
				done(JSON.parse(out.trim().split('\n').at(-1) ?? ''));
			} catch {
				done({ error: 'sql', detail: (err || out || 'Windows gave no answer').trim().slice(0, 300) });
			}
		});
		p.stdin.end(JSON.stringify(order));
	});
}
async function runOnWindows(order: Order): Promise<Answer> {
	if (process.platform !== 'win32') return { error: 'provider', detail: 'only on Windows' };
	const root = process.env.SystemRoot ?? 'C:\\Windows';
	const first = await powershell(path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), order);
	// Office can be the 32-bit kind, and then only the 32-bit PowerShell can see its engine
	const small = path.join(root, 'SysWOW64', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
	return first.error === 'provider' && fs.existsSync(small) ? powershell(small, order) : first;
}
export const engine = { run: runOnWindows, read: readAccess }; // tests put a stand-in here

export async function changeAccess(file: string, steps: Step[], backups: string): Promise<void> {
	keepCopy(file, fs.readFileSync(file), backups);
	const a = await engine.run({ file, steps });
	const name = path.basename(file);
	if (a.error === 'provider') throw new FileError(`Windows has no Access engine the app can use to write to ${name}. Make this change in Access itself; it shows up here by itself. Nothing was changed.`);
	if (a.error) throw new FileError(`Access didn't accept that change to ${name}: ${(a.detail ?? '').replace(/\s+/g, ' ').slice(0, 250)} Nothing was changed.`);
	if (a.rows !== 1) throw new FileError(a.rows ? `More than one record in ${name} matches, so nothing was changed. Do it in Access.` : `That record isn't in ${name} any more. Nothing was changed.`);
}
