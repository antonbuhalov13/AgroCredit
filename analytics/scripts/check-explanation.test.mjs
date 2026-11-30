import assert from 'node:assert/strict';
import test from 'node:test';
import { createExplanationEngine } from '../analytics/explanation.mjs';
import { scenarios } from './lib/explanation-cases.mjs';

const readable = text => text.replace(/[\u00a0\u202f]/g, ' ');
assert.equal(scenarios.filter(({ id }) => id.startsWith('D')).length, 12);
assert.equal(scenarios.filter(({ id }) => id.startsWith('E')).length, 36);
assert.equal(new Set(scenarios.map(({ id }) => id)).size, 48);

for (const { id, description, steps, datasetKind = 'synthetic', minimumGroupSize } of scenarios) {
  test(`${id} ${description}`, async () => {
    const engine = createExplanationEngine({ datasetKind, minimumGroupSize, timeoutMs: 15, context: 'signals' });
    for (const step of steps) {
      let seen;
      let requestSignal;
      const selectFacts = step.provider && ((input, { signal }) => {
        seen = input;
        requestSignal = signal;
        if (step.provider === 'error') throw new Error('CLIENT_SECRET');
        if (step.provider === 'timeout') return new Promise(() => {});
        return step.reply;
      });

      const result = await engine.explain(step.input, selectFacts);
      assert.equal(result.contract_version, 'analytics-explanation-v1');
      assert.equal(result.status, step.expected.status);
      assert.equal(result.source, step.expected.source);
      assert.equal(result.reason, step.expected.reason ?? (step.expected.status === 'not_available' ? 'NO_PUBLISHABLE_FACTS' : null));
      const output = readable(result.paragraphs.join(' '));
      assert.doesNotMatch(output, /CLIENT_SECRET|999|Кредит одобрен/);
      if (result.status === 'not_available') assert.deepEqual(result.paragraphs, []);
      else assert.ok(result.paragraphs.length >= 1 && result.paragraphs.length <= 3);
      if (step.text) assert.ok(output.includes(step.text), output);
      if (step.paragraphs) {
        assert.equal(result.paragraphs.length, step.paragraphs.length);
        step.paragraphs.forEach((part, index) => assert.ok(readable(result.paragraphs[index]).includes(part)));
      }
      if (step.provider === 'never') assert.equal(seen, undefined);
      else if (step.provider) {
        assert.deepEqual(Object.keys(seen).sort(), ['facts', 'locale', 'schema']);
        assert.equal(seen.locale, 'ru-RU');
        assert.doesNotMatch(JSON.stringify(seen), /CLIENT_SECRET|1234\.56|1000\.25|765432|ratio_excluded/);
        assert.ok(seen.facts.every(fact => Object.keys(fact).sort().join(',') === 'id,label,signals' &&
          Array.isArray(fact.signals)));
        assert.deepEqual(seen.schema.properties.fact_ids.items.enum, seen.facts.map(fact => fact.id));
        if (step.absent) assert.ok(seen.facts.every(fact => fact.id !== step.absent));
      }
      if (step.provider === 'timeout') assert.equal(requestSignal.aborted, true);
    }
  });
}
