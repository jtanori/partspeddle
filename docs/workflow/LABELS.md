# Governance Labels

These labels support the advisory workflow. They are not hard CI blockers.

## Status Labels

- `status:spec`
- `status:ready`
- `status:in-progress`
- `status:in-review`
- `status:merged`
- `status:verified`

## Blockers

- `blocked:spec`
- `blocked:deps`
- `needs:context`
- `needs:evidence`

## Drift / Amendments

- `drift:trivial`
- `drift:moderate`
- `drift:severe`
- `amended`
- `spec:lightweight`

## Existing Domain Labels

Keep existing labels such as:

- `P0-critical`
- `P1-high`
- `tech:rust`
- `tech:ts`
- `tech:nextjs`
- `domain:*`

## Optional GitHub CLI Bootstrap

Run manually if desired:

```bash
gh label create "status:spec" --color "d4c5f9" --description "Issue is being specified" --force
gh label create "status:ready" --color "0e8a16" --description "Issue passed readiness gate" --force
gh label create "status:in-progress" --color "fbca04" --description "Work is active" --force
gh label create "status:in-review" --color "1d76db" --description "PR is open" --force
gh label create "status:merged" --color "5319e7" --description "PR merged" --force
gh label create "status:verified" --color "2e7d32" --description "Verified after merge/staging" --force
gh label create "blocked:spec" --color "b60205" --description "Issue lacks required context" --force
gh label create "blocked:deps" --color "b60205" --description "Dependencies are not complete" --force
gh label create "needs:context" --color "e99695" --description "More issue context needed" --force
gh label create "needs:evidence" --color "e99695" --description "PR or issue lacks proof" --force
gh label create "drift:trivial" --color "c5def5" --description "Minor plan drift" --force
gh label create "drift:moderate" --color "fef2c0" --description "Moderate plan drift" --force
gh label create "drift:severe" --color "d93f0b" --description "Severe architecture/scope/security drift" --force
gh label create "amended" --color "bfd4f2" --description "Issue amended after discovery" --force
gh label create "spec:lightweight" --color "ededed" --description "Intentional lightweight issue" --force
```
