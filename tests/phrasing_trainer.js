'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const filename = 'cmd/stoin-srs-web/static/phrasing-trainer.js';
const script = new vm.Script(readFileSync(filename, 'utf8'), { filename });

function element() {
	return {
		value: '', classList: { add() {}, remove() {}, toggle() {} },
		addEventListener(event, handler) { this['on' + event] = handler; },
		replaceChildren() {}, appendChild() {}, focus() {}, querySelectorAll() { return []; },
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

async function test() {
	const data = {
		phrases: {
			STWHUFD: 'she had', STWHUFSDZ: 'she had', 'TWH-RBD': 'had she', TWHBD: 'had a',
			STWUFD: 'someone had', 'SKWH-T': 'with the', SKPRUT: 'up the', 'KPWH-S': 'who is', KPWHUT: 'what the',
		},
		dictionary: { 'HA*': 'had a', 'H-RB': 'had she', TWH: 'when it', 'TPH-T': 'in the', 'W-T': 'with the', 'WH': 'who is' },
	};
	const trainer = await loadTrainer(data);
	const lookup = trainer.allPhrasingPromptLookup();
	assert.equal(lookup.get('she had').stroke, 'STWHUFD');
	assert.equal(lookup.get('when it').lesson, 'Dictionary');
	assert.equal(lookup.get('someone had').lesson, 'TW + U');
	assert.equal(lookup.get('with the').lesson, 'SK');
	assert.equal(lookup.get('up the').lesson, 'SK + U');
	assert.equal(lookup.get('who is').lesson, 'WH');
	assert.equal(lookup.get('what the').lesson, 'WH + U');
	assert.equal(trainer.phraseClass('STKWHU'), 1);
	assert.equal(trainer.selectedPromptPool().length, 3);
	trainer.document.getElementById('phrase-pasted-list').value = 'She had\nhad she\nmissing\nhad she';
	assert.equal(trainer.pastedPhrasePool().map(row => row.stroke).join(), 'STWHUFD,TWH-RBD,TWH-RBD');
	assert.equal(trainer.repeatedPromptBlocks([1,2],2).join(), '1,1,2,2');
	assert.equal(trainer.repeatedShuffledPasses([1,2],2).length, 4);
	const plain = await loadTrainer({phrases:{},dictionary:{'TPH-T':'in the'}});
	assert.equal(plain.currentPhrase().stroke, 'TPH-T');

	const verbs = await loadTrainer({
		phrases: JSON.parse(readFileSync('stoin-phrases.json', 'utf8')),
		dictionary: {'RA*': 'are a', 'HA*': 'had a'},
	});
	const banks = new Map(verbs.focusSections()[0].options.map(bank => [bank.key, bank.entries]));
	const strokes = (key, n) => banks.get(key).slice(0, n).map(row => row.stroke).join();
	assert.equal(strokes('tw-intro', 8), 'TWHB,TWHBS,TWHBD,TWH-T,TWRB,TWRBS,TWRBD,TWRBSD');
	assert.equal(strokes('tw-be', 4), 'TWRB,TWRBS,TWRBD,TWRBSD');
	assert.equal(strokes('tw-have', 3), 'TWHB,TWHBS,TWHBD');
	assert.equal(strokes('tw-do', 9), 'TKWHB,TKWHBS,TKWHBD,TKWH-T,TKWH-TS,TKWH-TD,TKWH-P,TKWH-PS,TKWH-PD');
	assert.equal(banks.get('class:TW').filter(row => row.phrase === 'are a').length, 1);
	verbs.document.getElementById('phrase-pasted-list').value = 'are a\nhave a\nhas a\nhad a\nhe is a\ndo you\ndid I';
	assert.equal(verbs.pastedPhrasePool().map(row => row.stroke).join(), 'TWRB,TWHB,TWHBS,TWHBD,TWHUBS,TKWH-RP,TKWHOPD');

	const get = id => trainer.document.getElementById('phrase-' + id);
	get('source').value = 'pasted';
	get('hints').value = 'on';
	get('order').value = 'selected';
	get('count').value = '1';
	get('pasted-list').value = 'Had a\nhad she\nshe had\nsomeone had\nwith the\nup the\nin the';
	get('restart').onclick();
	for (const hint of ['TWHBD', 'TWH-RBD', 'STWHUFD', 'STWUFD', 'SKWH-T', 'SKPRUT', 'TPH-T']) {
		assert.equal(get('hint').textContent, hint);
		get('answer').value = get('prompt').textContent;
		get('answer').oninput();
	}
	assert.equal(get('prompt').textContent, 'Done.');
	assert.throws(() => trainer.buildBanks({phrases:{'H-RB':'had she'}, dictionary:{}}), /Expected TW, SK or WH/);
}
test().catch(error => { console.error(error); process.exitCode = 1; });
