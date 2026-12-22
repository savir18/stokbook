declare global {
	namespace App {}
	const __VERSION__: string;
	/** Set by the desktop app: a real Windows file dialog, and opening a file in its own program. */
	var stokbook: { pickFile(title: string): Promise<string | null>; open(file: string): Promise<string>; documents: string } | undefined;
}
export {};
