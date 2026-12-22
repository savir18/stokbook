// Reading things aloud with the device's own voices (Web Speech). Nothing leaves the device.
// Your voice, speed and captions choice are kept in this browser; the laptop app's spoken reminders use
// the speed in Settings. While it speaks, the caption box (VoiceCaptions) shows the words as they are said.

import { chunks } from './speech.ts';

const KEY = 'stocks.voice';
export const RATE = { min: 0.6, max: 2, default: 1.25 };
export type VoicePrefs = { voice: string; rate: number; captions: boolean };
const DEFAULTS: VoicePrefs = { voice: '', rate: RATE.default, captions: true };

const okRate = (r: unknown) => (Number(r) >= RATE.min && Number(r) <= RATE.max ? Number(r) : null);
function loadPrefs(): VoicePrefs {
	try {
		const p = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return { voice: typeof p.voice === 'string' ? p.voice : '', rate: okRate(p.rate) ?? RATE.default, captions: p.captions !== false };
	} catch {
		return { ...DEFAULTS };
	}
}

export const voice = $state({
	supported: false,
	/** which Listen button is speaking (so only that one shows Stop) */
	owner: '',
	/** what is being read, for the caption box */
	title: '',
	speaking: false,
	paused: false,
	/** the text in pieces, the piece being said, and where in it the voice is */
	parts: [] as string[],
	index: 0,
	char: 0,
	/** false when this voice doesn't report words, so the whole piece is highlighted */
	words: false,
	voices: [] as { name: string; lang: string }[],
	prefs: { ...DEFAULTS } as VoicePrefs
});

let started = false;
let run = 0;
/** Call from the browser (onMount). Safe to call many times. */
export function initVoice() {
	if (started || typeof window === 'undefined') return;
	started = true;
	voice.supported = 'speechSynthesis' in window;
	voice.prefs = loadPrefs();
	if (!voice.supported) return;
	const list = () => (voice.voices = speechSynthesis.getVoices().map((v) => ({ name: v.name, lang: v.lang })));
	list();
	speechSynthesis.addEventListener?.('voiceschanged', list);
}

export function setVoicePrefs(p: Partial<VoicePrefs>) {
	voice.prefs = { ...voice.prefs, ...p };
	try {
		localStorage.setItem(KEY, JSON.stringify(voice.prefs));
	} catch {
		/* private window: keep it for this visit only */
	}
}

/** Your chosen voice, else an Indian English one, else any English one. */
function pick(): SpeechSynthesisVoice | null {
	const all = speechSynthesis.getVoices();
	return all.find((v) => v.name === voice.prefs.voice) ?? all.find((v) => v.lang === 'en-IN') ?? all.find((v) => v.lang === 'en-GB') ?? all.find((v) => v.lang.startsWith('en')) ?? null;
}

function done(mine: number) {
	if (run !== mine) return;
	voice.speaking = false;
	voice.paused = false;
	voice.owner = '';
}

/** Says the pieces from `from` on (used to start, and to change speed part-way). */
function sayFrom(from: number) {
	speechSynthesis.cancel();
	const mine = ++run;
	const v = pick();
	voice.speaking = true;
	voice.paused = false;
	voice.index = from;
	voice.char = 0;
	voice.parts.slice(from).forEach((part, k) => {
		const i = from + k;
		const u = new SpeechSynthesisUtterance(part);
		if (v) {
			u.voice = v;
			u.lang = v.lang;
		} else u.lang = 'en-IN';
		u.rate = voice.prefs.rate;
		u.onstart = () => {
			if (run !== mine) return;
			voice.index = i;
			voice.char = 0;
		};
		u.onboundary = (e) => {
			if (run !== mine || e.name !== 'word') return;
			voice.words = true;
			voice.index = i;
			voice.char = e.charIndex;
		};
		if (i === voice.parts.length - 1) u.onend = u.onerror = () => done(mine);
		speechSynthesis.speak(u);
	});
}

export function speak(text: string, owner = 'any', title = '') {
	initVoice();
	if (!voice.supported || !text.trim()) return;
	voice.parts = chunks(text, 120); // about a sentence each: a caption at a time
	voice.owner = owner;
	voice.title = title;
	voice.words = false;
	sayFrom(0);
}

/** A new speed applies at once: the piece being said starts again at that speed. */
export function setRate(rate: number) {
	setVoicePrefs({ rate: okRate(rate) ?? RATE.default });
	if (voice.speaking) sayFrom(voice.index);
}

export function pauseSpeaking() {
	if (!voice.speaking) return;
	if (voice.paused) speechSynthesis.resume();
	else speechSynthesis.pause();
	voice.paused = !voice.paused;
}

export function stopSpeaking() {
	run++;
	if (voice.supported) speechSynthesis.cancel();
	voice.speaking = false;
	voice.paused = false;
	voice.owner = '';
}
