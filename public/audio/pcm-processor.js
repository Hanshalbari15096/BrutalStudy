class Pcm16kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._targetSampleRate = 16000;
    this._chunkSamples = 320; // 20ms at 16kHz
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channelData = input[0];
    const ratio = sampleRate / this._targetSampleRate;

    if (Math.abs(ratio - 1) < 0.01) {
      for (let i = 0; i < channelData.length; i += 1) {
        this._buffer.push(channelData[i]);
      }
    } else {
      // Linear downsampling to 16kHz when hardware context runs at 44.1kHz / 48kHz
      const outLength = Math.floor(channelData.length / ratio);
      for (let i = 0; i < outLength; i += 1) {
        const srcPos = i * ratio;
        const idx0 = Math.floor(srcPos);
        const idx1 = Math.min(idx0 + 1, channelData.length - 1);
        const frac = srcPos - idx0;
        const sample =
          channelData[idx0] * (1 - frac) + channelData[idx1] * frac;
        this._buffer.push(sample);
      }
    }

    while (this._buffer.length >= this._chunkSamples) {
      const slice = this._buffer.splice(0, this._chunkSamples);
      const pcm16 = new Int16Array(this._chunkSamples);
      let sumSquares = 0;

      for (let i = 0; i < this._chunkSamples; i += 1) {
        const clamped = Math.max(-1, Math.min(1, slice[i]));
        sumSquares += clamped * clamped;
        pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      }

      const rms = Math.sqrt(sumSquares / this._chunkSamples);
      this.port.postMessage(
        {
          pcmBuffer: pcm16.buffer,
          rms,
        },
        [pcm16.buffer]
      );
    }

    return true;
  }
}

registerProcessor("pcm-16k-processor", Pcm16kProcessor);
