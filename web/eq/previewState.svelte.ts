// What the preview shows and what its level slider is set to, shared with the volume change preview.
export const preview = $state<{ view: "response" | "volume"; follow: boolean; slider: number | null }>({ view: "response", follow: false, slider: null });
