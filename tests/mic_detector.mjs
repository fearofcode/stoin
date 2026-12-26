import assert from 'node:assert/strict';
import { Spectrum, Trigger, calibrate, match } from '../tools/mic-test/detector.mjs';

// Deterministic band-limited bursts exercise sample framing, classification
// and edge detection together. No device, recordings or audio playback needed.
function frames(rate, events) {
	const samples = new Float32Array(rate * 1.2);
	let seed = 42;
	const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
	for (let i = 0; i < samples.length; i++) samples[i] = (random() - 0.5) * 0.001;
	for (const [start, length, low, high, gain] of events) {
		const frequencies = Array.from({ length: 64 }, () => low + random() * (high - low));
		for (const freq of frequencies) {
			const phase = random() * Math.PI * 2;
			for (let i = Math.round(start * rate); i < (start + length) * rate; i++) {
				samples[i] += gain / 8 * Math.sin(2 * Math.PI * freq * i / rate + phase);
			}
		}
	}
	return analyze(rate, samples);
}

function analyze(rate, samples) {
	const spectrum = new Spectrum(rate);
	const result = [];
	for (let start = 0; start < samples.length; start += 128) {
		spectrum.push(samples.subarray(start, start + 128), frame => result.push(frame));
	}
	assert.equal(result.length, 119);
	return result;
}

function count(frames, profile, dip = 0, hold = 40) {
	const trigger = new Trigger(dip);
	return frames.filter(frame => trigger.update(match(frame, profile), profile.threshold, hold, frame.db)).length;
}

// A continuously voiced hum with two short dips, 150 ms apart. These
// dips leave the spectral match high even between the three accents.
function pulsedHum(rate, depth) {
	const samples = new Float32Array(rate * 1.2);
	for (let i = 0; i < samples.length; i++) {
		const t = i / rate;
		const gap = (t >= 0.10 && t < 0.15) || (t >= 0.25 && t < 0.30);
		samples[i] = 0.06 * Math.sin(2 * Math.PI * 200 * t) * (gap ? 10 ** (-depth / 20) : 1);
	}
	return analyze(rate, samples);
}

for (const rate of [8000, 16000, 44100, 48000, 96000]) {
	const hiss = (start, length, gain) => [start, length, 1900, 3250, gain];
	const keys = frames(rate, [[0.1, 0.006, 150, 3200, 0.09], [0.5, 0.01, 100, 3000, 0.2]]);
	const examples = [0.04, 0.06, 0.05].map(gain => frames(rate, [hiss(0.3, 0.12, gain)]));
	const profile = calibrate(keys, examples, 40);
	assert.equal(profile.overlap, false);
	assert.equal(count(keys, profile), 0);
	assert.equal(count(frames(rate, []), profile), 0);
	assert.equal(count(frames(rate, [hiss(0.15, 0.008, 0.2)]), profile), 0, 'short click');
	assert.equal(count(frames(rate, [hiss(0.2, 0.65, 0.03)]), profile), 1, 'sustained hiss');
	assert.equal(count(frames(rate, [hiss(0.2, 0.1, 0.04), hiss(0.32, 0.1, 0.04)]), profile), 1, 'brief gap');
	assert.equal(count(frames(rate, [hiss(0.2, 0.1, 0.03), hiss(0.49, 0.12, 0.07)]), profile), 2, 'separate cues');
	const hums = [195, 210, 225].map(hz => frames(rate, [[0.3, 0.2, hz, hz + 8, 0.035]]));
	assert.equal(count(hums[0], profile), 0);
	const humProfile = calibrate(keys, hums, 40);
	assert.equal(count(hums[1], humProfile), 1);
	assert.equal(count(examples[1], humProfile), 0);
	const steady = pulsedHum(rate, 0);
	const model = calibrate(keys, [steady, steady, steady], 40);
	const pulses = pulsedHum(rate, 9);
	assert.ok(pulses.every(f => match(f, model) >= model.threshold));
	assert.equal(count(pulses, model), 1, 'legacy release merges the accents');
	assert.equal(count(pulses, model, 6), 3, 'three accents in a continuous hum');
	assert.equal(count(pulses, model, 12), 1, 'large dip required');
	assert.equal(count(steady, model, 3), 1, 'no automatic repeats on a held hum');
	assert.equal(count(pulsedHum(rate, 4), model, 6), 1, 'ignore small variations');
	assert.equal(count(pulsedHum(rate, 4), model, 3), 3, 'sensitive setting for compressed input');
	assert.equal(count(keys, model, 6), 0, 'repeat mode still requires a match');
	assert.throws(() => calibrate(keys, [examples[0], examples[1], frames(rate, [])], 40), /quiet/);
	assert.throws(() => calibrate(keys, [examples[0], examples[1], hums[0]], 40), /different/);
	console.log('Mic detector passed at ' + rate + ' Hz');
}

function pulsesFor(...segments) {
	const trigger = new Trigger(6);
	let fires = 0;
	for (const [ms, db, score = 95] of segments) {
		for (let i = 0; i < ms; i += 10) {
			if (trigger.update(score, 70, 40, db)) fires++;
		}
	}
	return fires;
}

const hum = [100, -25];
assert.equal(pulsesFor(hum, [10, -50], hum), 1, 'ignore one-frame dropouts');
assert.equal(pulsesFor(hum, [30, -34], [30, -25]), 1, 'repeat requires full attack');
assert.equal(pulsesFor(hum, [30, -34], [90, -25, 40]), 1, 'louder unrelated noise is not a repeat');
assert.equal(pulsesFor(hum, [40, -25, 10], hum), 2, 'short match break rearms even at a steady level');
assert.equal(pulsesFor(hum, [60, -34], [80, -30]), 1, 'drop without sufficient recovery');
