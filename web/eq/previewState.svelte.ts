// What the preview shows and what its level slider is set to, shared with the volume change preview. earId: the Set by ear result drawn as dots (null = the newest, "" = none).
export const preview = $state<{ view: "response" | "volume"; follow: boolean; slider: number | null; earId: string | null }>({ view: "response", follow: false, slider: null, earId: null });
