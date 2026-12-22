import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

export default defineConfig({
	define: { __VERSION__: JSON.stringify(version) },
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: { runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true) },
			adapter: adapter({ out: 'build' }),
			csrf: { trustedOrigins: ['*'] } // checked in hooks.server.ts
		})
	],
	test: { include: ['src/**/*.test.ts'] }
});
