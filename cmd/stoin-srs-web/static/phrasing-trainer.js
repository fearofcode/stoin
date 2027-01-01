const phraseLookup = document.getElementById('phrase-lookup');
const phraseResults = document.getElementById('phrase-results');

const phraseCountInput = document.getElementById('phrase-count');
const phraseOrderSelect = document.getElementById('phrase-order');
const phraseSourceSelect = document.getElementById('phrase-source');
const phraseBankSource = document.getElementById('phrase-bank-source');
const phrasePastedSource = document.getElementById('phrase-pasted-source');
const phrasePastedList = document.getElementById('phrase-pasted-list');
const phrasePastedStatus = document.getElementById('phrase-pasted-status');
const phraseFocusList = document.getElementById('phrase-focus-list');
const phraseFilterInput = document.getElementById('phrase-filter');
const phraseShowOutlines = document.getElementById('phrase-show-outlines');
const phraseSelectAll = document.getElementById('phrase-select-all');
const phraseSelectNone = document.getElementById('phrase-select-none');
const phraseHintsSelect = document.getElementById('phrase-hints');
const phraseRestart = document.getElementById('phrase-restart');
const phraseReroll = document.getElementById('phrase-reroll');
const phraseSetSummary = document.getElementById('phrase-set-summary');
const phraseProgress = document.getElementById('phrase-progress');
const phraseBankName = document.getElementById('phrase-bank-name');
const phrasePrompt = document.getElementById('phrase-prompt');
const phraseHint = document.getElementById('phrase-hint');
const phraseAnswer = document.getElementById('phrase-answer');
const phraseStatus = document.getElementById('phrase-status');
let phraseQueue = [];
let phraseIndex = 0;
let phraseMistake = false;
let pastedPromptLookup = null;
let pastedPhraseLineCount = 0;
let pastedUnmatchedPhrases = [];
const phraseCheckedByKey = new Map();
const phraseStorageKey = 'stoin.phrasingTrainer.v15';

let banks = [];
let prompts = [];

const phraseClasses = ['TW', 'TW + U', 'SK', 'SK + U', 'WH', 'WH + U', 'Dictionary'];

const dictionaryRank = phraseClasses.length - 1;

function phraseClass(stroke) {
	// TW takes precedence when both pairs occur on the left. Right T
	// (as in SKWH-T) must never influence the choice of starter.
	const left = stroke.match(/^[STKPWHR]*/)[0];
	const u = stroke.includes('U') ? 1 : 0;
	if (left.includes('T') && left.includes('W')) return u;
	if (left.includes('S') && left.includes('K')) return 2 + u;
	if (left.includes('W') && left.includes('H')) return 4 + u;
	throw new Error('Expected TW, SK or WH in phrase stroke ' + stroke);
}

function optionChecked(key, defaultChecked) {
	return phraseCheckedByKey.has(key) ? phraseCheckedByKey.get(key) : defaultChecked;
}

function buildBanks(data) {
	if (!data || !data.phrases || !data.dictionary) throw new Error('Missing phrase dictionary.');
	pastedPromptLookup = null;
	prompts = [];
	banks = [];
	// Keep all outlines searchable, but practice the best one per text in each class.
	const groups = phraseClasses.map(() => new Map());
	const first = [
		'have a', 'has a', 'had a', 'have the', 'are a', 'is a', 'were a', 'was a',
		'do it', 'does it', 'did it', 'he is a', 'she had', 'had she', 'she had the', 'if the',
	];
	const intro = new Map();
	const had = new Map();
	function addStroke(stroke, phrase, rank) {
		const prompt = { stroke, phrase, rank, lesson: phraseClasses[rank] };
		prompts.push(prompt);
		keepPreferred(groups[rank], phrase, prompt);
		if (rank === dictionaryRank) return;
		if (first.includes(phrase)) keepPreferred(intro, phrase, prompt);
		if (/^(had (I|you|he|she|it|we|they)|(I|you|he|she|it|we|they) had)$/.test(phrase)) {
			keepPreferred(had, phrase, prompt);
		}
	}
	for (const [stroke, phrase] of Object.entries(data.phrases)) addStroke(stroke, phrase, phraseClass(stroke));
	for (const [stroke, phrase] of Object.entries(data.dictionary)) addStroke(stroke, phrase, dictionaryRank);
	function add(key, title, entries) {
		if (!entries.length) return;
		const detail = entries[0].phrase + ' · ' + entries[0].stroke;
		banks.push({ key, title: title + ' (' + entries.length + ')', detail, entries,
			searchText: title + ' ' + detail, defaultChecked: banks.length === 0 });
	}
	add('tw-intro', 'First TW phrases', first.map(key => intro.get(key)).filter(Boolean));
	function initialVerbs(verb, phrases) {
		const entries = phrases.map(phrase => groups[0].get(phrase)).filter(Boolean);
		add('tw-' + verb, 'Verb first · “' + verb + '”', entries);
	}
	initialVerbs('be', [
		'are a', 'is a', 'were a', 'was a', 'are an', 'is an', 'were an', 'was an',
		'are the', 'is the', 'were the', 'was the', 'are you', 'were you',
		'is that', 'was that', 'be a', 'be the', 'be there',
	]);
	initialVerbs('have', [
		'have a', 'has a', 'had a', 'have an', 'has an', 'had an',
		'have the', 'has the', 'had the', 'have you', 'had you', 'has she', 'had she',
		'have not', 'has not', 'had not',
	]);
	initialVerbs('do', [
		'do a', 'does a', 'did a', 'do the', 'does the', 'did the',
		'do it', 'does it', 'did it', 'do I', 'did I', 'do you', 'did you',
		'does he', 'did he', 'does she', 'did she', 'do not', 'does not', 'did not',
	]);
	add('tw-had', 'Both orders of “had”', [...had.values()]);
	if (!banks.length) add('start', 'Short phrases', prompts.filter(row => row.phrase.split(' ').length === 2).slice(0, 20));
	groups.forEach((entries, i) => add('class:' + phraseClasses[i], phraseClasses[i], [...entries.values()]));
}

function focusSections() {
	return [{title: 'Practice sets', options: banks}];
}

function selectedPromptPool() {
	const pool = new Set();
	for (const bank of banks) {
		if (optionChecked(bank.key, bank.defaultChecked)) {
			for (const entry of bank.entries) pool.add(entry);
		}
	}
	return [...pool];
}

function compareHints(a, b) {
	if (a.rank !== b.rank) return a.rank - b.rank;
	const size = a.stroke.replace('-', '').length - b.stroke.replace('-', '').length;
	if (size) return size;
	return a.stroke < b.stroke ? -1 : a.stroke > b.stroke ? 1 : 0;
}

function keepPreferred(lookup, key, prompt) {
	const current = lookup.get(key);
	if (!current || compareHints(prompt, current) < 0) lookup.set(key, prompt);
}

function allPhrasingPromptLookup() {
	if (pastedPromptLookup) return pastedPromptLookup;
	pastedPromptLookup = new Map();
	for (const prompt of prompts) {
		keepPreferred(pastedPromptLookup, normalizeAnswer(prompt.phrase), prompt);
	}
	return pastedPromptLookup;
}

function showMatches() {
	const query = normalizeAnswer(phraseLookup.value);
	phraseResults.replaceChildren();
	if (!query) return;
	const exact = [], partial = [];
	for (const prompt of prompts) {
		const text = normalizeAnswer(prompt.phrase);
		const stroke = prompt.stroke.toLowerCase();
		if (text === query || stroke === query) exact.push(prompt);
		else if (partial.length < 12 && (text.includes(query) || stroke.includes(query))) partial.push(prompt);
	}
	for (const prompt of exact.sort(compareHints).concat(partial).slice(0, 12)) {
		const item = document.createElement('li');
		item.textContent = prompt.phrase + ' · ' + prompt.stroke + ' · ' + prompt.lesson;
		phraseResults.appendChild(item);
	}
	if (!phraseResults.childElementCount) phraseResults.textContent = 'No matching phrase.';
}

function pastedPhraseLines() {
	return phrasePastedList.value.split(/\r?\n/).map(function(line) {
		return line.trim();
	}).filter(function(line) {
		return line !== '';
	});
}

function pastedPhrasePool() {
	const lines = pastedPhraseLines();
	const lookup = allPhrasingPromptLookup();
	const prompts = [];
	const unmatched = [];
	lines.forEach(function(line) {
		const prompt = lookup.get(normalizeAnswer(line));
		if (prompt) prompts.push(prompt);
		else unmatched.push(line);
	});
	pastedPhraseLineCount = lines.length;
	pastedUnmatchedPhrases = unmatched;
	return prompts;
}

function currentPool() {
	if (phraseSourceSelect.value === 'pasted') return pastedPhrasePool();
	pastedPhraseLineCount = 0;
	pastedUnmatchedPhrases = [];
	return selectedPromptPool();
}

function shuffle(items) {
	const out = items.slice();
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		const tmp = out[i];
		out[i] = out[j];
		out[j] = tmp;
	}
	return out;
}

function repeatedShuffledPasses(pool, repetitions) {
	if (!pool.length || repetitions <= 0) return [];
	const out = [];
	for (let i = 0; i < repetitions; i++) {
		const pass = shuffle(pool);
		for (let j = 0; j < pass.length; j++) {
			out.push(pass[j]);
		}
	}
	return out;
}

function randomPrompts(pool, repetitions) {
	if (!pool.length || repetitions <= 0) return [];
	const out = [];
	const count = pool.length * repetitions;
	for (let i = 0; i < count; i++) {
		out.push(pool[Math.floor(Math.random() * pool.length)]);
	}
	return out;
}

function repeatedPromptBlocks(pool, repetitions) {
	if (!pool.length || repetitions <= 0) return [];
	const out = [];
	pool.forEach(function(prompt) {
		for (let i = 0; i < repetitions; i++) {
			out.push(prompt);
		}
	});
	return out;
}

function repetitionCount() {
	const count = Number(phraseCountInput.value || '7');
	if (!Number.isFinite(count)) return 7;
	return Math.max(1, Math.min(100, Math.round(count)));
}

function localStorageGet(key) {
	try {
		return window.localStorage.getItem(key);
	} catch (error) {
		return null;
	}
}

function localStorageSet(key, value) {
	try {
		window.localStorage.setItem(key, value);
	} catch (error) {
		// Ignore storage failures; the trainer should still work without persistence.
	}
}

function optionExists(select, value) {
	for (let i = 0; i < select.options.length; i++) {
		if (select.options[i].value === value) return true;
	}
	return false;
}

function loadSavedPhraseSettings() {
	const raw = localStorageGet(phraseStorageKey);
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === 'object' ? parsed : null;
	} catch (error) {
		return null;
	}
}

function savePhraseSettings() {
	syncFocusSelectionFromInputs();
	const settings = {
		repetitions: repetitionCount(),
		order: phraseOrderSelect.value,
		source: phraseSourceSelect.value,
		hints: phraseHintsSelect.value,
		showOutlines: phraseShowOutlines.checked,
		pastedPhrases: phrasePastedList.value,
		checkedByKey: Array.from(phraseCheckedByKey.entries()),
	};
	localStorageSet(phraseStorageKey, JSON.stringify(settings));
}

function restorePhraseSettings() {
	const settings = loadSavedPhraseSettings();
	if (!settings) return;

	if (typeof settings.repetitions === 'number' && Number.isFinite(settings.repetitions)) {
		phraseCountInput.value = String(Math.max(1, Math.min(100, Math.round(settings.repetitions))));
	}
	if (typeof settings.order === 'string' && optionExists(phraseOrderSelect, settings.order)) {
		phraseOrderSelect.value = settings.order;
	}
	if (typeof settings.source === 'string' && optionExists(phraseSourceSelect, settings.source)) {
		phraseSourceSelect.value = settings.source;
	}
	if (typeof settings.hints === 'string' && optionExists(phraseHintsSelect, settings.hints)) {
		phraseHintsSelect.value = settings.hints;
	}
	if (typeof settings.showOutlines === 'boolean') {
		phraseShowOutlines.checked = settings.showOutlines;
	}
	if (typeof settings.pastedPhrases === 'string') {
		phrasePastedList.value = settings.pastedPhrases;
	}
	if (Array.isArray(settings.checkedByKey)) {
		phraseCheckedByKey.clear();
		settings.checkedByKey.forEach(function(entry) {
			if (Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && typeof entry[1] === 'boolean') {
				if (banks.some(bank => bank.key === entry[0])) phraseCheckedByKey.set(entry[0], entry[1]);
			}
		});
	}
}

function normalizePromptFilter(text) {
	return text.trim().toLowerCase().replaceAll('’', "'");
}

function optionMatchesFilter(option, filter) {
	if (!filter) return true;
	return option.searchText.toLowerCase().includes(filter);
}

function syncFocusSelectionFromInputs() {
	phraseFocusList.querySelectorAll('input[type="checkbox"]').forEach(function(input) {
		phraseCheckedByKey.set(input.value, input.checked);
	});
}

function appendFocusSection(section, filter, showOutlines) {
	const visibleOptions = section.options.filter(function(option) { return optionMatchesFilter(option, filter); });
	if (!visibleOptions.length) return 0;

	const wrapper = document.createElement('section');
	wrapper.className = 'phrase-bank';

	const title = document.createElement('h2');
	title.textContent = section.title;
	wrapper.appendChild(title);

	const grid = document.createElement('div');
	grid.className = 'phrase-bank-options';
	visibleOptions.forEach(function(option) {
		const input = document.createElement('input');
		input.type = 'checkbox';
		input.value = option.key;
		input.checked = optionChecked(option.key, option.defaultChecked);

		const text = document.createElement('span');
		text.textContent = showOutlines && option.detail ? option.title + ' - ' + option.detail : option.title;

		const label = document.createElement('label');
		label.appendChild(input);
		label.appendChild(text);
		grid.appendChild(label);
	});
	wrapper.appendChild(grid);
	phraseFocusList.appendChild(wrapper);
	return visibleOptions.length;
}

function populateFocusOptions() {
	const filter = normalizePromptFilter(phraseFilterInput.value || '');
	const showOutlines = phraseShowOutlines.checked;
	const sections = focusSections();
	let visibleCount = 0;
	phraseFocusList.textContent = '';
	sections.forEach(function(section) {
		visibleCount += appendFocusSection(section, filter, showOutlines);
	});
	if (!visibleCount) {
		const empty = document.createElement('div');
		empty.className = 'small';
		empty.textContent = 'No bank options match.';
		phraseFocusList.appendChild(empty);
	}
}

function updatePromptSourceVisibility() {
	const pasted = phraseSourceSelect.value === 'pasted';
	phraseBankSource.hidden = pasted;
	phrasePastedSource.hidden = !pasted;
}

function updatePastedPhraseStatus(poolLength) {
	if (phraseSourceSelect.value !== 'pasted') return;
	if (pastedPhraseLineCount === 0) {
		phrasePastedStatus.textContent = 'Paste phrases, then choose Restart.';
		return;
	}
	if (pastedUnmatchedPhrases.length === 0) {
		phrasePastedStatus.textContent = 'Matched all ' + poolLength + ' pasted phrase'
			+ (poolLength === 1 ? '.' : 's.');
		return;
	}
	const preview = pastedUnmatchedPhrases.slice(0, 5).join(' / ');
	const remaining = pastedUnmatchedPhrases.length - Math.min(5, pastedUnmatchedPhrases.length);
	phrasePastedStatus.textContent = 'Matched ' + poolLength + ' of ' + pastedPhraseLineCount
		+ '. Not found in the phrase system: ' + preview
		+ (remaining > 0 ? ' / +' + remaining + ' more' : '');
}

function rebuildPhraseQueue() {
	syncFocusSelectionFromInputs();
	updatePromptSourceVisibility();
	populateFocusOptions();
	const pool = currentPool();
	updatePastedPhraseStatus(pool.length);
	const repetitions = repetitionCount();
	const order = phraseOrderSelect.value;
	if (order === 'selected') {
		phraseQueue = repeatedPromptBlocks(pool, repetitions);
	} else if (order === 'random') {
		phraseQueue = randomPrompts(pool, repetitions);
	} else {
		phraseQueue = repeatedShuffledPasses(pool, repetitions);
	}
	phraseIndex = 0;
	phraseMistake = false;
	phraseAnswer.value = '';
	const promptKind = phraseSourceSelect.value === 'pasted' ? 'matched pasted prompt' : 'prompt';
	if (order === 'selected') {
		phraseSetSummary.textContent = pool.length + ' ' + promptKind
			+ (pool.length === 1 ? '' : 's')
			+ ' x ' + repetitions + ' each'
			+ ' = ' + phraseQueue.length + ' exercises';
	} else {
		phraseSetSummary.textContent = pool.length + ' ' + promptKind
			+ (pool.length === 1 ? '' : 's')
			+ ' x ' + repetitions
			+ ' = ' + phraseQueue.length + ' exercises';
	}
	renderPhraseTrainer();
}

function normalizeAnswer(text) {
	return text.trim().toLowerCase().replaceAll('’', "'");
}

function normalizedPromptPhrase(prompt) {
	return normalizeAnswer(prompt.phrase);
}

function currentPhrase() {
	return phraseIndex < phraseQueue.length ? phraseQueue[phraseIndex] : null;
}

function hintShouldShow(prompt) {
	if (!prompt) return false;
	if (phraseHintsSelect.value === 'on') return true;
	return phraseHintsSelect.value === 'after' && phraseMistake;
}

function answerPrefixOk(prompt, answer) {
	if (!prompt || answer === '') return true;
	return normalizedPromptPhrase(prompt).startsWith(answer);
}

function renderPhraseTrainer() {
	const prompt = currentPhrase();
	phraseAnswer.classList.remove('wrong');
	if (!phraseQueue.length) {
		phraseProgress.textContent = '0 / 0';
		phraseBankName.textContent = '';
		phrasePrompt.textContent = 'No phrases available.';
		phraseHint.textContent = '';
		phraseHint.classList.add('hidden');
		phraseStatus.textContent = '';
		phraseAnswer.disabled = true;
		return;
	}
	if (!prompt) {
		phraseProgress.textContent = phraseQueue.length + ' / ' + phraseQueue.length;
		phraseBankName.textContent = '';
		phrasePrompt.textContent = 'Done.';
		phraseHint.textContent = '';
		phraseHint.classList.add('hidden');
		phraseStatus.innerHTML = '<span class="phrase-done">Finished this set.</span>';
		phraseAnswer.disabled = true;
		return;
	}
	const typed = normalizeAnswer(phraseAnswer.value);
	phraseProgress.textContent = (phraseIndex + 1) + ' / ' + phraseQueue.length;
	phraseBankName.textContent = prompt.lesson;
	phrasePrompt.textContent = prompt.phrase;
	phraseHint.textContent = prompt.stroke;
	phraseHint.classList.toggle('hidden', !hintShouldShow(prompt));
	phraseStatus.textContent = '';
	phraseAnswer.disabled = false;
	if (!answerPrefixOk(prompt, typed)) {
		phraseAnswer.classList.add('wrong');
	}
	phraseAnswer.focus({ preventScroll: true });
}

function advancePhraseIfCorrect() {
	const prompt = currentPhrase();
	if (!prompt) return;
	const typed = normalizeAnswer(phraseAnswer.value);
	if (typed === normalizedPromptPhrase(prompt)) {
		phraseIndex++;
		phraseMistake = false;
		phraseAnswer.value = '';
		renderPhraseTrainer();
		return;
	}
	if (typed !== '' && !answerPrefixOk(prompt, typed)) {
		phraseMistake = true;
	}
	renderPhraseTrainer();
}

function showPhraseLoadError(message) {
	phraseProgress.textContent = '0 / 0';
	phraseBankName.textContent = '';
	phrasePrompt.textContent = 'Could not load phrasing data.';
	phraseHint.textContent = '';
	phraseHint.classList.add('hidden');
	phraseStatus.textContent = message;
	phraseAnswer.disabled = true;
	phraseFocusList.textContent = '';
	phraseSetSummary.textContent = '';
}

async function loadPhraseData() {
	try {
		const dataURL = new URL('/phrasing-data.json', window.location.href);
		dataURL.searchParams.set('_', Date.now() + '-' + Math.random());
		const response = await fetch(dataURL, {
			cache: 'no-store',
			headers: {
				'Cache-Control': 'no-cache',
				'Pragma': 'no-cache'
			}
		});
		if (!response.ok) {
			throw new Error('phrasing-data.json returned HTTP ' + response.status);
		}
		const data = await response.json();
		buildBanks(data);
		showMatches();
		restorePhraseSettings();
		rebuildPhraseQueue();
	} catch (error) {
		showPhraseLoadError(error.message || String(error));
	}
}

phraseLookup.addEventListener('input', showMatches);
phraseCountInput.addEventListener('change', function() {
	rebuildPhraseQueue();
	savePhraseSettings();
});
phraseOrderSelect.addEventListener('change', function() {
	rebuildPhraseQueue();
	savePhraseSettings();
});
phraseSourceSelect.addEventListener('change', function() {
	rebuildPhraseQueue();
	savePhraseSettings();
});
phrasePastedList.addEventListener('input', function() {
	phrasePastedStatus.textContent = 'Choose Restart to use the updated list.';
});
phrasePastedList.addEventListener('change', function() {
	savePhraseSettings();
});
phraseFocusList.addEventListener('change', function() {
	rebuildPhraseQueue();
	savePhraseSettings();
});
phraseFilterInput.addEventListener('input', function() {
	syncFocusSelectionFromInputs();
	populateFocusOptions();
});
phraseShowOutlines.addEventListener('change', function() {
	syncFocusSelectionFromInputs();
	populateFocusOptions();
	savePhraseSettings();
});
phraseSelectAll.addEventListener('click', function() {
	phraseFocusList.querySelectorAll('input[type="checkbox"]').forEach(function(input) {
		input.checked = true;
	});
	rebuildPhraseQueue();
	savePhraseSettings();
});
phraseSelectNone.addEventListener('click', function() {
	phraseFocusList.querySelectorAll('input[type="checkbox"]').forEach(function(input) {
		input.checked = false;
	});
	rebuildPhraseQueue();
	savePhraseSettings();
});
phraseHintsSelect.addEventListener('change', function() {
	savePhraseSettings();
	renderPhraseTrainer();
});
phraseRestart.addEventListener('click', function() {
	rebuildPhraseQueue();
	savePhraseSettings();
});
phraseReroll.addEventListener('click', rebuildPhraseQueue);
phraseAnswer.addEventListener('input', advancePhraseIfCorrect);
phraseAnswer.addEventListener('keydown', function(event) {
	if (event.key === 'Enter' && phraseIndex >= phraseQueue.length) {
		rebuildPhraseQueue();
	}
});
loadPhraseData();
