export function decoder(): Promise<{ decode(bytes: Uint8Array): unknown; flush(): unknown; free(): void }>;
export default decoder;
