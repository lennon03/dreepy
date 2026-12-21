// Stub. `bun run build` overwrites this with embedded assets while compiling the exe, then restores it.
export const embedded: { web: Record<string, { type: string; file: string }>; data: Record<string, string>; openjoc: string } | null = null;
export const build: { version: string; commit: string; time: number } | null = null;
