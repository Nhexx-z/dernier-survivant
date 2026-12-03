// Passe de combat : paliers, récompenses, changement de saison.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PASS_TIERS, PASS_STEP, newPass, sanitizePass, addPassPoints, claimTier, claimable, passTier, rollSeason, runPoints, seasonId, seasonLeft, seasonName, tierReward } from '../../client/src/game/pass.js';

const save = (d) => ({ coins: 0, gems: 0, pass: newPass(d) });
const dec = new Date(2026, 11, 3, 15), jan = new Date(2027, 0, 2, 9);

test('saison mensuelle', () => {
  assert.equal(seasonId(dec), '2026-12');
  assert.equal(seasonName('2026-12'), 'Saison décembre 2026');
  assert.equal(seasonLeft(new Date(2026, 11, 31, 23, 0)), 3600000);
});
test('points, paliers et récompenses', () => {
  const s = save(dec);
  assert.deepEqual(addPassPoints(s, 250, dec), [1, 2]);
  assert.equal(passTier(s.pass), 2);
  assert.deepEqual(claimable(s.pass), [1, 2]);
  const r = claimTier(s, 1);
  assert.deepEqual(r, tierReward(1));
  assert.equal(s.coins, tierReward(1).coins);
  assert.equal(claimTier(s, 1), null); // pas deux fois
  assert.equal(claimTier(s, 3), null); // pas atteint
  assert.deepEqual(claimable(s.pass), [2]);
  addPassPoints(s, 1e9, dec);
  assert.equal(s.pass.pts, PASS_TIERS * PASS_STEP); // plafonné au dernier palier
  assert.equal(claimable(s.pass).length, PASS_TIERS - 1);
  assert.deepEqual(addPassPoints(s, 50, dec), []);
});
test('récompenses non récupérées versées au changement de saison', () => {
  const s = save(dec);
  addPassPoints(s, 320, dec); claimTier(s, 1);
  const got = rollSeason(s, jan);
  assert.equal(got.tiers, 2);
  assert.equal(got.coins + got.gems, tierReward(2).coins + tierReward(3).coins + tierReward(2).gems + tierReward(3).gems);
  assert.equal(s.pass.season, '2027-01');
  assert.equal(s.pass.pts, 0);
  assert.equal(rollSeason(s, jan), null);
});
test('sauvegarde corrompue ou trafiquée', () => {
  const p = sanitizePass({ season: 'x', pts: -5, claimed: [1, 1, 99, 'a', 2.5] }, dec);
  assert.deepEqual(p, { season: '2026-12', pts: 0, claimed: [1] });
  assert.equal(sanitizePass({ pts: 1e12 }, dec).pts, PASS_TIERS * PASS_STEP);
  assert.equal(sanitizePass(null, dec).season, '2026-12');
});
test('points par partie bornés', () => {
  assert.equal(runPoints({ time: 300, kills: 400, boss: 1 }), 50 + 20 + 10);
  assert.equal(runPoints({ time: 1e6 }), 120);
  assert.equal(runPoints({}), 0);
});
