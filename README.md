# Token Launch Radar

A make.fun competition entry ("Build the best token launch radar"). From a sealed DefiLlama
snapshot it identifies the protocols that still record no token — excluding wrapped, staked and
other derivative products of tokens that already trade — ranks them by the value a launch would
carry on their current record, and gives each a concrete farm plan.

## Run

Node 22+, standard library only, no network:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# then open out/dashboard/index.html in a browser (works offline, file:// is fine)
```

In the grader's container the defaults apply: the snapshot is read from `/input/snapshot.json`
and everything is written to `/output` (`board.json`, `data.js`, `dashboard/`, `screenshots/`,
`dossier.json`). The program is deterministic: same snapshot in, same bytes out.

## Layout

- `main.ts` — entrypoint: reads the snapshot, writes the outputs, seals the dossier last.
- `lib/model.ts` — the tokenless filter and the implied-value model, plus the dashboard payload.
- `lib/farm.ts` — per-protocol farm plans (playbooks by category, protocol-specific overrides).
- `dashboard/` — static page (board, filters, detail drawer, methodology); renders from `data.js`.
- `screenshots/` — the three hand-in screenshots, taken from the real rendered dashboard.
- `vendor/makefun-board.ts` — the competition's board/dossier module, used as provided.

## The model, briefly

Implied value = TVL × multiple × momentum × seasoning × breadth.

- **Multiple** — market-cap/TVL of launched comparables in the same snapshot: a category's own
  median counts only from three launched comparables up (below that the family median prices it),
  shrunk toward its family median and the global median, so thin evidence borrows strength
  instead of pretending precision. Staking/restaking form their own family — those tokens price
  against staked principal and trade far below trading venues. The dashboard shows the band
  (family quartiles) and the nearest-to-median comparable protocols for every row.
- **Momentum** — the 7-day TVL change, clamped to ±50% and weighted 0.4.
- **Seasoning** — 0.95× at listing rising to 1.24× at four years running with no token.
- **Breadth** — +2% per chain beyond the first, capped at ten.

The dashboard recomputes every row from the raw snapshot inputs and checks it against the
board, so the arithmetic a reader sees is the arithmetic that produced the ranking.

## Limits

The snapshot has no fees or revenue, so TVL is the only scale available; the multiple absorbs
some of that difference, not all. Implied values are market-cap-style claims (circulating value),
not fully diluted ones. "Records no token" is DefiLlama's record, not proof none exists — the
dashboard flags the cases that need a reader's caution. Nothing here is financial advice.

## License

MIT — see `LICENSE`.
