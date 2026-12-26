// One 20 ms Hann window every 10 ms, regardless of the browser's sample rate.
// Compare broad frequency bands rather than requiring energy above a fixed cutoff.
export const HOP_MS = 10;
export const EDGES = [80, 180, 300, 450, 650, 900, 1200, 1600, 2000, 2450,
	2900, 3400, 4000, 4700, 5500, 6500, 7700, 9100, 11000];

export class Spectrum {
	constructor(rate) {
		this.hop = Math.round(rate * HOP_MS / 1000);
		this.samples = new Float32Array(2 * this.hop);
		this.offset = 0;
		this.window = this.samples.map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (this.samples.length - 1)));
		const n = 2 ** Math.ceil(Math.log2(this.samples.length));
		this.re = new Float32Array(n);
		this.im = new Float32Array(n);
		this.cos = new Float32Array(n / 2).map((_, i) => Math.cos(2 * Math.PI * i / n));
		this.sin = new Float32Array(n / 2).map((_, i) => -Math.sin(2 * Math.PI * i / n));
		this.bin = EDGES.map(hz => Math.min(n / 2, Math.ceil(hz * n / rate)));
		this.reverse = new Uint32Array(n);
		for (let i = 1; i < n; i++) {
			this.reverse[i] = (this.reverse[i >> 1] >> 1) | ((i & 1) * n / 2);
		}
	}

	push(input, onFrame) {
		for (const sample of input) {
			this.samples[this.offset++] = sample;
			if (this.offset === this.samples.length) {
				onFrame(this.analyze());
				this.samples.copyWithin(0, this.hop);
				this.offset = this.hop;
			}
		}
	}

	analyze() {
		const { re, im, reverse, samples, window, bin } = this;
		const n = re.length;
		let energy = 0;
		re.fill(0);
		im.fill(0);
		for (let i = 0; i < samples.length; i++) {
			energy += samples[i] * samples[i];
			re[reverse[i]] = samples[i] * window[i];
		}
		// In-place radix-2 FFT. All tables and scratch buffers are reused.
		for (let size = 2; size <= n; size *= 2) {
			const half = size / 2;
			for (let start = 0; start < n; start += size) {
				for (let i = start, k = 0; i < start + half; i++, k += n / size) {
					const j = i + half;
					const x = re[j] * this.cos[k] - im[j] * this.sin[k];
					const y = im[j] * this.cos[k] + re[j] * this.sin[k];
					re[j] = re[i] - x;
					im[j] = im[i] - y;
					re[i] += x;
					im[i] += y;
				}
			}
		}
		const bands = new Float32Array(bin.length - 1);
		let total = 0;
		for (let b = 0; b < bands.length; b++) {
			let power = 0;
			for (let i = bin[b]; i < bin[b + 1]; i++) power += re[i] ** 2 + im[i] ** 2;
			bands[b] = Math.sqrt(power);
			total += power;
		}
		const norm = Math.sqrt(total) || 1;
		for (let b = 0; b < bands.length; b++) bands[b] /= norm;
		return { db: 10 * Math.log10(Math.max(1e-10, energy / samples.length)), bands };
	}
}

function similarity(a, b) {
	let dot = 0;
	for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
	return dot;
}

function averageShape(frames) {
	const shape = new Float32Array(EDGES.length - 1);
	for (const { bands } of frames) {
		for (let i = 0; i < shape.length; i++) shape[i] += bands[i];
	}
	const length = Math.hypot(...shape) || 1;
	return shape.map(x => x / length);
}

const clamp = value => Math.min(1, Math.max(0, value));

export function match(frame, profile) {
	const level = clamp((frame.db - profile.floor) / 8);
	const shape = clamp((similarity(frame.bands, profile.shape) - 0.65) / 0.35);
	return Math.round(100 * Math.min(level, shape));
}

// Find the strongest sustained part of a prompted sound, ignoring isolated peaks.
function example(frames) {
	const length = 6;
	let best = -Infinity;
	let start = 0;
	for (let i = 0; i + length <= frames.length; i++) {
		let sum = 0;
		for (let j = i; j < i + length; j++) sum += frames[j].db;
		if (sum / length > best) {
			best = sum / length;
			start = i;
		}
	}
	return { db: best, shape: averageShape(frames.slice(start, start + length)) };
}

// Highest threshold at which these frames could produce a trigger.
function sustainedScore(frames, profile, holdMs) {
	const scores = frames.map(frame => match(frame, profile));
	const length = Math.ceil(holdMs / HOP_MS);
	let peak = 0;
	for (let i = 0; i + length <= scores.length; i++) {
		peak = Math.max(peak, Math.min(...scores.slice(i, i + length)));
	}
	return peak;
}

export function calibrate(background, bursts, holdMs) {
	const levels = background.map(f => f.db).sort((a, b) => a - b);
	const ambient = levels[Math.floor(levels.length / 2)];
	const samples = bursts.map(example);
	const quietest = Math.min(...samples.map(s => s.db));
	if (!levels.length || samples.length < 3 || quietest < Math.max(-78, ambient + 5)) {
		throw new Error('One or more cues were too quiet. Check the input meter, try a longer sound or switch to “mm”.');
	}
	const shape = averageShape(samples.map(s => ({ bands: s.shape })));
	if (samples.some(s => similarity(s.shape, shape) < 0.82)) {
		throw new Error('The examples sounded different. Pause the keys and repeat the same sound three times.');
	}
	const profile = { shape, floor: Math.max(-84, ambient + 2, quietest - 20) };
	const weak = Math.min(...bursts.map(frames => sustainedScore(frames, profile, holdMs)));
	const noise = sustainedScore(background, profile, holdMs);
	if (weak < 20) throw new Error('Try a longer cue or reduce the minimum duration before calibrating again.');
	// Leave room for variation between examples. Flag overlapping distributions
	// rather than promising that the score is a probability of a correct trigger.
	profile.threshold = Math.round(Math.max(15, Math.min(90, weak - 5, Math.max(weak - 20, noise + 8))));
	profile.overlap = noise >= profile.threshold;
	return profile;
}

export class Trigger {
	// Zero preserves the original one-trigger-per-sound behaviour.
	constructor(repeatDipDb = 0) {
		this.dip = repeatDipDb;
		this.active = false;
		this.held = 0;
		this.quiet = 0;
		this.previous = -Infinity;
		this.beforePrevious = -Infinity;
	}

	update(score, threshold, holdMs, db) {
		const matched = score >= threshold;
		// A high point must last three frames, a low point two. A single
		// click or dropout should not create a new pulse in a continuous hum.
		const high = Math.min(db, this.previous, this.beforePrevious);
		const low = Math.max(db, this.previous);
		this.beforePrevious = this.previous;
		this.previous = db;

		if (this.active) {
			this.quiet = score < threshold - 8 ? this.quiet + HOP_MS : 0;
			if (this.quiet >= (this.dip ? 40 : 80)) {
				this.active = false;
				this.held = 0;
				return false;
			}
			if (!this.dip) return false;

			// The spectral match can saturate throughout "mm-mm". Listen for a
			// fall and a fresh attack in level, even when the score stays high.
			if (this.trough === Infinity) {
				if (low <= this.peak - this.dip) this.trough = low;
				else if (matched) this.peak = Math.max(this.peak, high);
				return false;
			}
			this.trough = Math.min(this.trough, low);
			if (db < this.trough + this.dip) {
				this.held = 0;
				return false;
			}
		}

		// Both the initial onset and every repeat must match for the full hold.
		this.held = matched ? this.held + HOP_MS : 0;
		if (this.held < holdMs) return false;
		this.active = true;
		this.held = 0;
		this.quiet = 0;
		this.peak = high;
		this.trough = Infinity;
		return true;
	}
}
