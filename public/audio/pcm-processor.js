class Pcm16kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._targetSampleRate = 16000;
    this._chunkSamples = 320; // 20ms at 16kHz
    this._readPos = 0; // continuous fractional phase across process() blocks
    this._prevSample = 0;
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
      // Seamless linear resampling with continuous fractional phase accumulator
      // prevents dropped samples, pitch wobble, and crackle at 44.1kHz / 48kHz.
      let pos = this._readPos;
      const len = channelData.length;

      while (pos < len) {
        const idx0 = Math.floor(pos);
        const frac = pos - idx0;
        const s0 = idx0 < 0 ? this._prevSample : channelData[idx0];
        const idx1 = idx0 + 1;
        const s1 =
          idx1 < len
            ? channelData[idx1]
            : channelData[len - 1];
        this._buffer.push(s0 * (1 - frac) + s1 * frac);
        pos += ratio;
      }

      this._readPos = pos - len;
      this._prevSample = channelData[len - 1];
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
