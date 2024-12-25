# The made-up taps of the contract

A copy of the two taps of the made-up family in `schema/examples/` of [octolab/hugs](https://github.com/octolab/hugs): `example/homebrew-tap`, a member of the family, and `acme/homebrew-tap`, a tap outside it. Each holds `hugs.json`, the cards in `catalog/`, the files of the versions in `history/` and the Formula. No name of OctoLab is in them, so a test that passes on them takes no tap or site for granted.

The files are as the source holds them, byte for byte; the family's lists beside the taps (`family.json`, `family.lock.json`) are not copied, a tap does not hold them. Each tap also holds an `ownership.yml` of its own, which the source does not have: the line of its one name, seeded from its card, as the check of a tap requires.

Used by `tests/e2e-hub.test.mjs` (the check of the tap passes on both) and `tests/fake.mjs` (the `hugs.json` of the fake tap). When the contract moves to the next number, copy them again.
