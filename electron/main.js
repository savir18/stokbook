// Stokbook for Windows: runs the app's server inside this process and shows it in its own window.
// It stays in the tray so alerts and reminders keep coming with the window closed.
import { app, BrowserWindow, dialog, Menu, nativeImage, Notification, session, shell, Tray } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ICON = path.join(HERE, 'icon.png');
const SMOKE = process.env.STOKBOOK_SMOKE === '1'; // automated check: load, tick, quit
if (process.env.STOKBOOK_DIR) app.setPath('userData', process.env.STOKBOOK_DIR);
const DATA = app.getPath('userData');
const token = crypto.randomBytes(24).toString('hex');

let win = null;
let tray = null;
let origin = '';
let quitting = false;
let told = fs.existsSync(path.join(DATA, 'settings.json')); // "still running" is only said to new users

const log = (kind) => (e) => {
	try {
		fs.mkdirSync(DATA, { recursive: true });
		fs.appendFileSync(path.join(DATA, 'errors.log'), `\n[${new Date().toISOString()}] ${kind}\n${e?.stack || e}\n`);
	} catch {
		/* nothing more to do */
	}
};
process.on('uncaughtException', log('uncaught exception'));
process.on('unhandledRejection', log('unhandled rejection'));

async function startServer() {
	process.env.STOKBOOK_DIR = DATA;
	process.env.STOKBOOK_TOKEN = token;
	process.env.BODY_SIZE_LIMIT = '64M'; // a backup with years of prices in it is over the server's usual 512 KB
	// what the pages may ask Windows for: a file dialog, and opening one of your two files
	globalThis.stokbook = {
		documents: app.getPath('documents'),
		pickFile: async (title) => {
			const { canceled, filePaths } = await dialog.showOpenDialog(win, { title, defaultPath: app.getPath('documents'), properties: ['openFile'], filters: [{ name: 'Access, Excel or CSV', extensions: ['accdb', 'mdb', 'xlsx', 'xlsm', 'csv'] }] });
			return canceled ? null : (filePaths[0] ?? null);
		},
		open: (file) => shell.openPath(file)
	};
	const listen = (port) =>
		new Promise((ok, no) => {
			const s = http.createServer();
			s.once('error', no);
			s.listen(port, '127.0.0.1', () => ok(s)); // this computer only, never the network
		});
	const server = await listen(47120).catch(() => listen(0));
	origin = `http://127.0.0.1:${server.address().port}`;
	process.env.ORIGIN = origin;
	const { handler } = await import(pathToFileURL(path.join(HERE, '..', 'build', 'handler.js')).href);
	server.on('request', (req, res) => handler(req, res));
}

function openWindow(at = '') {
	if (win) {
		if (win.isMinimized()) win.restore();
		win.show();
		win.focus();
		if (at) win.loadURL(origin + at);
		return;
	}
	win = new BrowserWindow({ width: 1320, height: 860, minWidth: 440, minHeight: 500, show: false, title: 'Stokbook', icon: ICON, backgroundColor: '#f6f6f4', autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
	win.loadURL(origin + at);
	win.once('ready-to-show', () => !SMOKE && win.show());
	// the app's own pages stay here; anything else opens in your browser
	const outside = (url) => {
		if (new URL(url).origin === origin) return false;
		if (/^https:\/\//i.test(url)) shell.openExternal(url);
		return true;
	};
	win.webContents.setWindowOpenHandler(({ url }) => (outside(url), { action: 'deny' }));
	win.webContents.on('will-navigate', (e, url) => outside(url) && e.preventDefault());
	win.on('close', (e) => {
		if (quitting) return;
		e.preventDefault();
		win.hide();
		if (!told) {
			told = true;
			notify({ title: 'Stokbook is still running', body: 'It stays in the tray, by the clock, so alerts and reminders keep coming. Right-click it there to quit.', page: '' });
		}
	});
}

function notify({ title, body, page }) {
	if (!Notification.isSupported()) return;
	const n = new Notification({ title, body, icon: ICON });
	n.on('click', () => openWindow(page));
	n.show();
}

/** Reads text aloud with Windows' own voice. The words go in on stdin, never into the command line. */
let voice = null;
function speak({ text, rate }) {
	if (process.platform !== 'win32') return;
	try {
		voice?.kill();
	} catch {
		/* already finished */
	}
	const r = Math.max(-10, Math.min(10, Math.round((rate - 1) * 10)));
	voice = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::InputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = ${r}; $s.Speak([Console]::In.ReadToEnd())`], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
	voice.on('error', () => {});
	voice.stdin.on('error', () => {});
	voice.stdin.end(String(text).slice(0, 4000));
}

let ticking = false;
async function tick() {
	if (ticking) return;
	ticking = true;
	try {
		const r = await fetch(`${origin}/api/tick`, { headers: { 'x-app-token': token }, signal: AbortSignal.timeout(60_000) });
		if (!r.ok) throw new Error(`tick answered ${r.status}`);
		const { notes, speak: words } = await r.json();
		if (notes.length > 4) notify({ title: `${notes.length} alerts`, body: notes.map((n) => n.title).join('. ').slice(0, 300), page: '/' });
		else notes.forEach(notify);
		if (words) speak(words);
		return true;
	} catch (e) {
		log('background check')(e);
	} finally {
		ticking = false;
	}
}

function buildTray() {
	tray = new Tray(nativeImage.createFromPath(path.join(HERE, 'tray.png')));
	tray.setToolTip('Stokbook');
	const draw = () =>
		tray.setContextMenu(
			Menu.buildFromTemplate([
				{ label: 'Open Stokbook', click: () => openWindow() },
				{ label: 'Important dates', click: () => openWindow('/dates') },
				{ type: 'separator' },
				{ label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin, click: (i) => (app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--hidden'] }), draw()) },
				{ label: 'Open the data folder', click: () => shell.openPath(DATA) },
				{ label: 'Open the error log', click: () => { const f = path.join(DATA, 'errors.log'); if (fs.existsSync(f)) shell.openPath(f); else notify({ title: 'No errors', body: 'Nothing has gone wrong so far.', page: '' }); } },
				{ type: 'separator' },
				{ label: 'Quit Stokbook', click: () => { quitting = true; app.quit(); } }
			])
		);
	draw();
	tray.on('click', () => openWindow());
}

async function smoke() {
	const out = process.env.STOKBOOK_SMOKE_OUT || path.join(app.getPath('temp'), 'stokbook-smoke.png');
	await new Promise((r) => (win.webContents.isLoading() ? win.webContents.once('did-finish-load', r) : r()));
	await new Promise((r) => setTimeout(r, 1500));
	const at = win.webContents.getURL();
	const words = await win.webContents.executeJavaScript('document.body.innerText');
	fs.writeFileSync(out, (await win.webContents.capturePage()).toPNG());
	const ok = /\/welcome$/.test(at) && /Make your login/.test(words) && (await tick()) === true;
	console.log(`SMOKE ${ok ? 'ok' : 'FAILED'} ${at} ${out}`);
	quitting = true;
	app.exit(ok ? 0 : 1);
}

if (!app.requestSingleInstanceLock()) app.quit(); // already running: that one shows its window
else {
	app.on('second-instance', () => openWindow());
	app.setAppUserModelId('com.stokbook.app');
	Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }, { role: 'viewMenu' }]));
	app.whenReady().then(async () => {
		session.defaultSession.setPermissionRequestHandler((_w, _p, done) => done(false)); // pages need no camera, location…
		try {
			await startServer();
		} catch (e) {
			log('start')(e);
			dialog.showErrorBox('Stokbook could not start', String(e?.message || e));
			return app.exit(1);
		}
		if (!process.argv.includes('--hidden')) openWindow();
		buildTray();
		if (SMOKE) return smoke();
		setTimeout(tick, 3000);
		setInterval(tick, 10_000);
	});
	app.on('window-all-closed', () => {}); // stay in the tray
	app.on('before-quit', () => (quitting = true));
}
