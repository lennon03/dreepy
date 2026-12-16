// The few AudioWorkletGlobalScope names worklet.ts uses (the DOM lib does not have them).
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare const sampleRate: number;
