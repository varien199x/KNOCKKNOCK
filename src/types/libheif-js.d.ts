declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  export interface LibheifImageHandle {
    get_width(): number;
    get_height(): number;
    display(
      imageData: { data: Uint8ClampedArray; width: number; height: number },
      callback: (displayData: { data: Uint8ClampedArray; width: number; height: number } | null) => void
    ): void;
    free(): void;
  }

  export interface LibheifDecoderInstance {
    decode(data: Uint8Array): LibheifImageHandle[];
  }

  export interface LibheifModule {
    HeifDecoder: new () => LibheifDecoderInstance;
  }

  const initLibheif: () => LibheifModule;
  export default initLibheif;
}
