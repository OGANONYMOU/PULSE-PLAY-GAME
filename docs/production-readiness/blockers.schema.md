# blockers.json — schema

Machine-readable blocker manifest. Consumed by `scripts/readiness-check.mjs`.
Kept in sync with `02-launch-readiness-final.md` and `03-internal-closure-report.md`.

```
{
  generated: "YYYY-MM-DD",
  states:  ["open", "implemented_unverified", "verified", "external_dependency"],
  blockers: [ Blocker, ... ]
}

Blocker {
  id:              string            // "B1".."Bn", stable
  title:           string
  severity:        "P0" | "P1" | "P2"
  category:        "migrations"|"ledger"|"payments"|"payouts"|"security"|"compliance"|"auth"|"observability"|"testing"|"types"|"seo"|"backend"
  owner:           string            // team/role
  type:            "internal" | "environment" | "external"
                                     //  internal    = fixable in the repo now
                                     //  environment = needs a Postgres/Supabase/Docker environment to verify
                                     //  external    = needs a vendor / legal / business decision
  status:          one of `states`
  evidence:        string            // what proves the current status (commit, file, script output)
  resolution:      string            // the exact action that moves it to `verified`
  verify:          string            // command / procedure that confirms resolution
  blocks_beta:       boolean         // true => a play-money BETA deploy is not "verified" while this is unresolved
  blocks_real_money: boolean         // true => real-money GO is impossible while this is unresolved
}
```

## readiness-check.mjs gate logic

- `--beta` FAILs if any blocker with `severity=="P0" && blocks_beta && status!="verified"`.
- `--real-money` FAILs if any blocker with `blocks_real_money && status!="verified"`.
- `status` values `open`, `implemented_unverified`, `external_dependency` all count as "not verified".
