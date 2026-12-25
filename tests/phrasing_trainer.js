'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const filename = 'cmd/stoin-srs-web/static/phrasing-trainer.js';
const script = new vm.Script(readFileSync(filename, 'utf8'), { filename });

function element() {
	return {
		value: '', classList: { add() {}, remove() {}, toggle() {} },
		addEventListener() {}, appendChild() {}, focus() {}, querySelectorAll() { return []; },
	};
}

async function loadTrainer(data) {
	const elements = {};
	const trainer = {
		URL,
		window: { location: { href: 'http://localhost/phrasing' } },
		fetch: async () => ({ ok: true, json: async () => data }),
		document: {
			createElement: element,
			getElementById(id) { return elements[id] || (elements[id] = element()); },
		},
	};
	await script.runInNewContext(trainer);
	assert.notEqual(elements['phrase-prompt'].textContent, 'Could not load phrasing data.',
		elements['phrase-status'].textContent);
	return trainer;
}

function compareSuggestions(trainer, path) {
	const fields = execFileSync(process.argv[2], [path], {
		encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
	}).split('\0');
	assert.equal(fields.pop(), '');
	const lookup = trainer.allPhrasingPromptLookup();
	assert.equal(lookup.size, fields.length / 3, path);
	for (let i = 0; i < fields.length; i += 3) {
		const text = fields[i + 2];
		const prompt = lookup.get(trainer.normalizeAnswer(text));
		assert.ok(prompt, 'Missing phrase ' + text);
		assert.equal(prompt.phrase, text);
		assert.equal(prompt.stroke, fields[i + 1], text);
		assert.equal(trainer.promptLessonRank(prompt) + 1, Number(fields[i]), text);
	}
	console.log(path + ' matched all ' + lookup.size + ' engine suggestions');
}

async function testBanks() {
	const data = JSON.parse(readFileSync('tests/test-phrasing.json', 'utf8'));
	const trainer = await loadTrainer(data);
	compareSuggestions(trainer, 'tests/test-phrasing.json');

	// Select only the empty starter, simple form, both nonmodal operators and "go".
	const family = 'final_verbs';
	const keys = [trainer.familyKey(family), trainer.bankKey(family, 'starters', ''),
		trainer.bankKey(family, 'structures', ''), trainer.bankKey(family, 'operators', ''),
		trainer.bankKey(family, 'operators', '*')];
	data.final_verbs.enders.forEach(function(ender, index) {
		if (ender.verb === 'go') keys.push(trainer.bankKey(family, 'enders', String(index)));
	});
	const focus = trainer.document.getElementById('phrase-focus-list');
	focus.querySelectorAll = () => keys.map(value => ({ value, checked: true }));
	trainer.syncFocusSelectionFromInputs();
	const selected = () => Array.from(trainer.generateFinalVerbPrompts(true), p => [p.stroke, p.phrase]);
	assert.deepEqual(selected(), [['*UG', 'does not go'], ['*UGD', 'did not go']]);

	const starter = data.final_verbs.starters[0];
	delete starter.allow_negative_without_modal;
	assert.deepEqual(selected(), []);
	starter.allow_negative_without_modal = false;
	assert.deepEqual(selected(), []);
	starter.allow_negative_without_modal = 'true';
	assert.throws(() => trainer.validatePhraseData(data), /allow_negative_without_modal.*boolean/);
	delete starter.allow_negative_without_modal;

	assert.equal(trainer.combineStrokeParts(['S', 'A', '-P']), 'SAP');
	assert.equal(trainer.combineStrokeParts(['R', '-R']), 'R-R');
	assert.equal(trainer.combineStrokeParts(['TKA-EURB']), 'TKAEURB');
	assert.equal(trainer.combineStrokeParts(['#-5', '-P']), '#AP');
	assert.throws(() => trainer.parseStrokeBits('5'), /invalid stroke/);

	const enders = data.final_verbs.enders;
	function rejectEnder(ender, error) {
		enders.push(ender);
		assert.throws(() => trainer.validatePhraseData(data), error);
		enders.pop();
	}
	rejectEnder({ stroke: 'B' }, /duplicates/); // Same bits as -B.
	rejectEnder({ stroke: 'U' }, /overlaps/);
	rejectEnder({ stroke: '-F' }, /overlaps/);
	rejectEnder({ stroke: '-Z', verb: 'missing' }, /unknown verb/);

	data.initial_verbs.stems = [
		{ stroke: 'S', forms: [{ stroke: 'T', text: 'first' }] },
		{ stroke: 'ST', forms: [{ stroke: '', text: 'second' }] },
	];
	trainer.validatePhraseData(data);
	const prompts = trainer.generateInitialVerbPrompts(false);
	assert.equal(prompts.length, data.initial_verbs.tails.length);
	assert.ok(prompts.every(p => p.phrase.startsWith('first ')));
	focus.querySelectorAll = () => [{ value: trainer.bankKey('initial_verbs', 'stems', 'S'), checked: false }];
	trainer.syncFocusSelectionFromInputs();
	assert.equal(trainer.generateInitialVerbPrompts(true).length, 0);

	data.initial_verbs.stems = [{ stroke: 'TW', forms: [{ stroke: 'E', text: 'collision' }] }];
	assert.throws(() => trainer.validatePhraseData(data), /conflicts with an E-marked nonverb/);
	delete data.nonverbs;
	trainer.validatePhraseData(data);
}

async function main() {
	await testBanks();
	const data = JSON.parse(readFileSync('phrasing.json', 'utf8'));
	const trainer = await loadTrainer(data);
	compareSuggestions(trainer, 'phrasing.json');
	trainer.document.getElementById('phrase-pasted-list').value =
		'Does not work\ndid not work\nhow were\nhow were not\nhow was\nhow was going\nput on';
	assert.deepEqual(Array.from(trainer.pastedPhrasePool(), p => p.stroke),
		['*URBG', '*URBGD', 'SHREUD', 'SHR*EUD', 'SHRUBD', 'SHREUGD', 'STPHOPBD']);

	data.nonverbs.tails[0].text = 'different';
	assert.throws(() => trainer.validatePhraseData(data), /Shared IV\/NV tails/);
	data.nonverbs.tails[0].text = data.initial_verbs.tails[0].text;
	data.final_verbs.starters[0].shared = true;
	assert.throws(() => trainer.validatePhraseData(data), /Shared FV\/NV starters/);
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
