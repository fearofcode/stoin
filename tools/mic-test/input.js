import { Spectrum } from './detector.mjs';

class MicInput extends AudioWorkletProcessor {
	constructor() {
		super();
		this.spectrum = new Spectrum(sampleRate);
		this.send = frame => this.port.postMessage(frame);
	}

	process(inputs) {
		const mono = inputs[0][0];
		if (mono) this.spectrum.push(mono, this.send);
		// No microphone audio is copied into the output.
		return true;
	}
}

registerProcessor('mic-input', MicInput);
