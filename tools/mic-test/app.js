import { EDGES, HOP_MS, Trigger, calibrate, match } from './detector.mjs';

const $ = id => document.getElementById(id);
const sounds = document.querySelectorAll('.sounds button');
const profiles = new Map();
const tips = {
	sh: 'A soft “sh” as in “shoe”, without the vowel.',
	ss: 'A short “ss” as in “see”, without the vowel.',
	ff: 'A quiet “ff” as in “fast”. Keep the air gentle.',
	mm: 'Hum with closed lips. Let the volume dip between quick “mm” sounds.',
	Other: 'Name any sound you can repeat comfortably, then teach it to the detector.',
};
let choice = 'sh';
let capture = null;
let lastInput = '';
let session = null;
let trigger = new Trigger();
let count = 0;
let flashUntil = 0;
let lastFrame = null;
let lastScore = 0;
const cue = () => choice === 'Other' ? $('other').value.trim() : choice;
const profile = () => profiles.get(cue());
const listening = () => Boolean(capture?.track);
const threshold = () => Number($('threshold').value);
const hold = () => Number($('hold').value);
const humming = () => cue() === 'mm';
const repeatDip = () => humming() ? Number($('dip').value) : 0;
const pattern = () => Number($('pattern').value);
const trace = [];
const traceLength = 3000 / HOP_MS;

function message(text = '') {
	$('error').textContent = text;
	$('error').hidden = !text;
}

function prompt(title, detail, phase = 'Live monitor') {
	$('phase').textContent = phase;
	$('instruction').textContent = title;
	$('detail').textContent = detail;
}

function resetCount() {
	trigger = new Trigger(repeatDip());
	trace.length = 0;
	count = 0;
	flashUntil = 0;
	lastScore = 0;
	$('count').textContent = '0';
}

function updateControls() {
	const live = listening();
	const ready = live && !capture.track.muted;
	const learning = session?.kind === 'learn';
	const testing = session?.kind === 'test';
	const name = cue();
	$('mic').classList.toggle('on', Boolean(capture));
	$('mic').querySelector('span').textContent = capture ? (live ? 'Stop mic' : 'Cancel') : 'Start mic';
	$('device').disabled = !!session || (!!capture && !live);
	$('guide').disabled = !!session;
	$('state').classList.toggle('on', ready);
	$('state').lastElementChild.textContent = ready ? 'Listening' : live ? 'Muted' : capture ? 'Connecting' : 'Mic off';
	for (const button of sounds) button.disabled = !!session;
	$('other').disabled = !!session;
	$('calibrate').disabled = !ready || !name || testing;
	$('calibrate').textContent = learning ? 'Cancel calibration' :
		(profile() ? 'Recalibrate' : 'Calibrate') + (name ? ' “' + name + '”' : '');
	$('threshold').disabled = !profile() || !!session;
	$('hold').disabled = !!session;
	$('dip').disabled = !!session;
	$('pattern').disabled = !!session;
	$('repeats').hidden = !humming();
	$('axis').hidden = humming();
	$('legend').hidden = !humming();
	$('spectrum').setAttribute('aria-label', humming() ? 'Last three seconds of level, match and triggers' : 'Input energy by frequency');
	$('thresholdText').value = threshold();
	$('holdText').value = hold() + ' ms';
	$('mark').style.left = threshold() + '%';
	$('run').disabled = !ready || !profile() || learning;
	$('run').querySelector('span').textContent = testing ? 'Cancel test' : 'Run test';
	$('reset').disabled = !ready || !profile() || !!session;
	$('clock').hidden = !session;
	$('progress').hidden = !testing;
	if (session) return;
	$('testInfo').textContent = '10 seconds of normal writing, then 10 prompts for ' +
		(pattern() === 1 ? 'one sound each.' : pattern() + ' sounds each.') + (profile() ? '' : ' Calibrate first.');
	if (!capture) prompt('Waiting for input', profile() ? 'Restart the same mic to use your calibration.' : 'Start your mic, then calibrate with a few short sounds.');
	else if (!live) prompt('Connecting…', 'Allow microphone access in your browser.');
	else if (!ready) prompt('Microphone muted', 'Unmute your headset or select another input.');
	else if (!name) prompt('Choose a sound', 'Enter a short name for your custom sound.');
	else if (!profile()) prompt('Mic check', 'Try “' + name + '”. Watch the input level, then start calibration.');
	else prompt('Listening for “' + name + '”', 'Try a few cues or write normally to check for stray triggers.');
}

function selectSound() {
	for (const button of sounds) button.setAttribute('aria-pressed', button.textContent === choice);
	$('other').hidden = choice !== 'Other';
	$('tip').textContent = tips[choice];
	$('threshold').value = profile()?.threshold ?? 65;
	$('hold').value = profile()?.hold ?? 40;
	$('dip').value = profile()?.dip ?? 6;
	message();
	resetCount();
	updateControls();
	if (!listening()) draw();
}

for (const button of sounds) {
	button.onclick = () => {
		choice = button.textContent;
		selectSound();
		if (choice === 'Other') $('other').focus();
	};
}
$('other').oninput = selectSound;
$('guide').onclick = () => $('help').showModal();
$('reset').onclick = resetCount;
$('clear').onclick = () => {
	$('results').hidden = true;
	document.querySelector('tbody').replaceChildren();
};
$('pattern').onchange = updateControls;
$('threshold').oninput = $('hold').oninput = $('dip').onchange = () => {
	if (profile()) Object.assign(profile(), { threshold: threshold(), hold: hold(), dip: repeatDip() });
	resetCount();
	updateControls();
};

const trials = 10;
const cueMs = 1100;
const gapMs = 500;

function startSession(kind) {
	// A space emitted by the steno app must not press the cancel button.
	document.activeElement?.blur();
	message();
	resetCount();
	const steps = [{ type: 'keys', ms: kind === 'learn' ? 4000 : 10000 }];
	if (kind === 'learn') {
		for (let i = 0; i < 3; i++) {
			steps.push({ type: 'rest', ms: 1100 }, { type: 'example', ms: 1500, i });
		}
	} else {
		$('progress').replaceChildren(...Array.from({ length: trials }, () => document.createElement('i')));
		for (let i = 0; i < trials; i++) steps.push({ type: 'cue', ms: cueMs + gapMs, i });
	}
	session = { kind, steps, target: pattern(), background: [], bursts: [[], [], []], falseFires: 0, hits: 0, extras: 0 };
	updateControls();
	nextStep();
}

function nextStep() {
	const s = session;
	s.step = s.steps.shift();
	s.elapsed = 0;
	s.fires = 0;
	s.hitsInCue = 0;
	if (!s.step) {
		finishSession();
		return;
	}
	const { type, i } = s.step;
	const phase = s.kind === 'learn' ? 'Calibration' : 'Reliability test';
	if (type === 'keys') {
		prompt('Write normally', 'Use your steno machine without making the sound.', phase);
		if (s.kind === 'test') $('testInfo').textContent = 'Checking for accidental triggers while you write.';
	} else if (type === 'rest') {
		prompt('Get ready', 'Pause the keys. Wait for the cue.', phase);
	} else if (type === 'example') {
		prompt('Make “' + cue() + '”', 'One short sound, then silence.', phase + ' · ' + (i + 1) + ' / 3');
	} else {
		$('testInfo').textContent = 'Keep writing. Triggers during pauses count as extras.';
		const title = 'Make “' + cue() + '”' + (s.target === 1 ? '' : ' × ' + s.target);
		prompt(title, s.target === 1 ? 'Make the sound once now.' : 'Make ' + s.target + ' quick pulses now.',
			'Prompt ' + (i + 1) + ' / ' + trials);
	}
}

function sessionFrame(frame, fired) {
	const s = session;
	const { type, i, ms } = s.step;
	if (type === 'keys') {
		if (s.kind === 'learn') s.background.push(frame);
		else if (fired) s.falseFires++;
	}
	if (type === 'example') s.bursts[i].push(frame);
	if (type === 'cue') {
		if (fired) {
			s.fires++;
			if (s.elapsed < cueMs && s.hitsInCue < s.target) s.hitsInCue++;
		}
		if (s.elapsed + HOP_MS === cueMs) {
			prompt(s.hitsInCue + ' / ' + s.target + ' detected', 'Wait for the next prompt.', 'Prompt ' + (i + 1) + ' / ' + trials);
		}
		if (s.elapsed + HOP_MS >= ms) {
			s.hits += s.hitsInCue;
			s.extras += s.fires - s.hitsInCue;
			$('progress').children[i].className = s.hitsInCue < s.target ? 'missed' : s.fires > s.target ? 'extra' : 'hit';
		}
	}
	s.elapsed += HOP_MS;
	if (s.elapsed >= ms) nextStep();
}

function finishSession() {
	const s = session;
	session = null;
	if (s.kind === 'learn') {
		try {
			const learned = calibrate(s.background, s.bursts, hold());
			profiles.set(cue(), { ...learned, hold: hold(), dip: repeatDip() });
			$('threshold').value = learned.threshold;
			if (learned.overlap) message('Key noise also matched during calibration. Try a higher threshold, longer duration or a different sound.');
		} catch (error) {
			message(error.message + (profile() ? ' Your previous calibration is still active.' : ''));
		}
		resetCount();
	} else {
		const row = document.querySelector('tbody').insertRow(0);
		const total = trials * s.target;
		for (const value of [cue(), s.hits + ' / ' + total, total - s.hits, s.extras, s.falseFires,
			threshold(), hold() + ' ms', repeatDip() ? repeatDip() + ' dB' : 'Off', capture.track.label || 'System microphone']) {
			row.insertCell().textContent = value;
		}
		$('results').hidden = false;
	}
	updateControls();
	if (s.kind === 'test') {
		$('testInfo').textContent = '“' + cue() + '” detected on ' + s.hits + ' of ' + trials * s.target +
			' cues · ' + s.extras + ' extra · ' + s.falseFires + ' while writing without a cue';
	}
}

function cancelSession() {
	session = null;
	resetCount();
	updateControls();
}

$('calibrate').onclick = () => session ? cancelSession() : startSession('learn');
$('run').onclick = () => session ? cancelSession() : startSession('test');

function onFrame(frame) {
	lastFrame = frame;
	const model = profile();
	const detect = model && session?.kind !== 'learn';
	lastScore = detect ? match(frame, model) : 0;
	const fired = detect && trigger.update(lastScore, threshold(), hold(), frame.db);
	if (humming()) {
		trace.push({ db: frame.db, score: lastScore, fired });
		if (trace.length > traceLength) trace.shift();
	}
	if (fired) {
		$('count').textContent = ++count;
		flashUntil = performance.now() + (humming() ? 110 : 260);
	}
	if (session) sessionFrame(frame, fired);
}

async function listMics() {
	if (!navigator.mediaDevices?.enumerateDevices) return;
	const devices = await navigator.mediaDevices.enumerateDevices();
	const id = capture?.track?.getSettings().deviceId || $('device').value;
	const options = [new Option('System microphone', '')];
	for (const device of devices) {
		if (device.kind === 'audioinput' && device.deviceId) {
			options.push(new Option(device.label || 'Microphone ' + options.length, device.deviceId));
		}
	}
	$('device').replaceChildren(...options);
	if (options.some(item => item.value === id)) $('device').value = id;
}

function stop(reason = '') {
	const previous = capture;
	capture = null;
	if (previous) {
		clearInterval(previous.watch);
		previous.node?.disconnect();
		previous.source?.disconnect();
		previous.track?.stop();
		previous.context?.close().catch(() => {});
	}
	lastFrame = null;
	cancelSession();
	message(reason);
	$('streamInfo').textContent = 'Choose your headset after granting microphone access.';
	draw();
}

async function start() {
	message();
	if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode || !window.AudioContext) {
		message('Open the local URL in a recent desktop browser with microphone access and Web Audio support.');
		return;
	}
	const id = $('device').value;
	const current = {};
	capture = current;
	updateControls();
	try {
		current.context = new AudioContext({ latencyHint: 'interactive' });
		await current.context.resume();
		await current.context.audioWorklet.addModule('./input.js');
		if (capture !== current) return;
		const stream = await navigator.mediaDevices.getUserMedia({
			audio: {
				...(id ? { deviceId: { exact: id } } : {}),
				channelCount: { ideal: 1 }, autoGainControl: false, echoCancellation: false, noiseSuppression: false,
			},
		});
		const track = stream.getAudioTracks()[0];
		if (capture !== current) {
			track.stop();
			return;
		}
		current.track = track;
		const settings = track.getSettings();
		const identity = settings.deviceId || track.label;
		if (lastInput !== identity) {
			profiles.clear();
			lastInput = identity;
			$('threshold').value = 65;
			$('hold').value = 40;
		}
		current.source = current.context.createMediaStreamSource(stream);
		current.node = new AudioWorkletNode(current.context, 'mic-input', { channelCount: 1, channelCountMode: 'explicit' });
		current.source.connect(current.node).connect(current.context.destination);
		current.node.port.onmessage = event => {
			if (capture !== current || track.muted) return;
			current.lastAudio = performance.now();
			onFrame(event.data);
		};
		const failed = () => {
			if (capture === current) stop('The audio stream stopped. Check your headset and start the mic again.');
		};
		current.node.onprocessorerror = track.onended = failed;
		track.onmute = track.onunmute = () => {
			if (capture !== current) return;
			current.lastAudio = performance.now();
			lastFrame = null;
			cancelSession();
		};
		current.lastAudio = performance.now();
		current.watch = setInterval(() => {
			if (!track.muted && performance.now() - current.lastAudio > 3000) failed();
		}, 1000);
		$('streamInfo').textContent = (track.label || 'System microphone') +
			(settings.noiseSuppression === undefined ? '' : ' · Browser noise suppression ' + (settings.noiseSuppression ? 'on' : 'off'));
		updateControls();
		listMics().catch(() => {});
		draw();
	} catch (error) {
		if (capture !== current) return;
		const errors = {
			NotAllowedError: 'Microphone access was denied. Allow the mic for this page in your browser and system settings.',
			NotFoundError: 'No microphone found. Connect a headset and try again.',
			OverconstrainedError: 'The selected microphone is unavailable. Choose another input.',
			NotReadableError: 'The microphone could not start. Check whether it is in use by another app.',
		};
		stop(errors[error.name] || 'Could not start the microphone. ' + error.message);
	}
}

$('mic').onclick = () => capture ? stop() : start();
$('device').onchange = () => {
	const restart = listening();
	stop();
	profiles.clear();
	selectSound();
	if (restart) start();
};
window.addEventListener('pagehide', () => stop());
document.addEventListener('visibilitychange', () => {
	if (document.hidden && session) {
		cancelSession();
		message('The timed exercise was cancelled because the tab was hidden. Keep it visible during prompts.');
	}
});
navigator.mediaDevices?.addEventListener('devicechange', () => listMics().catch(() => {}));
listMics().catch(() => {});

const canvas = $('spectrum');
const bars = new Float32Array(EDGES.length - 1);
for (const index of [0, 3, 6, 9, 12, 15, 18]) {
	const hz = EDGES[index];
	const label = document.createElement('span');
	label.textContent = hz < 1000 ? hz + ' Hz' : hz / 1000 + 'k';
	$('axis').append(label);
}

function drawTrace(ctx, w, h) {
	const x = i => w * (traceLength - trace.length + i) / traceLength;
	function line(color, value) {
		ctx.strokeStyle = color;
		ctx.lineWidth = 1.7;
		ctx.beginPath();
		trace.forEach((frame, i) => {
			const height = Math.max(0, Math.min(1, value(frame)));
			ctx.lineTo(x(i), h - 2 - height * (h - 4));
		});
		ctx.stroke();
	}
	if (profile() && session?.kind !== 'learn') {
		ctx.fillStyle = '#8bbcff88';
		const y = h - 2 - threshold() * (h - 4) / 100;
		for (let i = 0; i < w; i += 8) ctx.fillRect(i, y, 4, 1);
		line('#8bbcff', f => f.score / 100);
	}
	line('#64ecd1', f => (f.db + 80) / 80);
	ctx.fillStyle = '#ffcf77';
	trace.forEach((frame, i) => {
		if (frame.fired) ctx.fillRect(x(i), 0, 2, h);
	});
}

let animation;
function draw() {
	cancelAnimationFrame(animation);
	if (listening()) animation = requestAnimationFrame(draw);
	const ratio = window.devicePixelRatio || 1;
	const w = canvas.clientWidth;
	const h = canvas.clientHeight;
	if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
		canvas.width = Math.round(w * ratio);
		canvas.height = Math.round(h * ratio);
	}
	const ctx = canvas.getContext('2d');
	ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
	ctx.clearRect(0, 0, w, h);
	const flash = performance.now() < flashUntil;
	$('monitor').classList.toggle('fired', flash);
	if (listening() && !capture.track.muted) {
		const status = flash ? 'Triggered' : trigger.active ? 'Held' : 'Listening';
		if ($('state').lastElementChild.textContent !== status) $('state').lastElementChild.textContent = status;
	}
	$('level').textContent = lastFrame ? (lastFrame.db < -95 ? '−∞' : Math.round(lastFrame.db)) : '—';
	$('score').textContent = lastFrame && profile() && session?.kind !== 'learn' ? lastScore : '—';
	$('fill').style.width = lastScore + '%';
	if (session) {
		const inCue = session.step.type === 'cue';
		const waiting = inCue && session.elapsed >= cueMs;
		const duration = inCue ? (waiting ? gapMs : cueMs) : session.step.ms;
		const remaining = duration - session.elapsed + (waiting ? cueMs : 0);
		$('clock').style.setProperty('--remaining', remaining / duration * 100 + '%');
		$('clock').firstElementChild.textContent = (remaining / 1000).toFixed(1);
	}
	ctx.fillStyle = '#29444a';
	for (let i = 0; i < 5; i++) ctx.fillRect(0, Math.round(i * (h - 1) / 4), w, 1);
	if (humming()) return drawTrace(ctx, w, h);
	const stride = w / bars.length;
	for (let b = 0; b < bars.length; b++) {
		const level = lastFrame ? lastFrame.db + 20 * Math.log10(lastFrame.bands[b]) : -Infinity;
		bars[b] = Math.max(0, lastFrame ? bars[b] - 0.035 : 0, Math.min(1, (level + 85) / 75));
		const height = Math.max(3, bars[b] * h);
		ctx.fillStyle = !lastFrame ? '#53767a' : flash ? '#ecffb2' : '#64ecd1';
		ctx.fillRect(b * stride + 2, h - height, stride - 4, height);
	}
}

new ResizeObserver(draw).observe(canvas);
selectSound();
