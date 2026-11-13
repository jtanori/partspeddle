# 🏷 Labels

**Last reconciled:** 2026-11-12, against `gh api repos/jtanori/partspeddle/labels?per_page=100 --jq '.[].name'`.

The previous version of this document named labels that did not exist. An agent
following it would attach a label, get a failure, and either stop or invent a
workaround. Both are worse than the label not being documented at all.

Every label in §1 exists. `domain:auth` was created after the first pass; it is
applied to issue #2 and belongs in §1, not §2. The reconciliation updates this document to match the labels observed via the
GitHub API; it does not itself create labels.

## 1. Labels that exist

- Kind: `type:bug`, `type:feature`, `type:security`.
- Surface: `tech:ts`, `tech:rust`, `tech:nextjs`.
- Product area: `domain:fitment`, `domain:logistics`, `domain:payments`,
  `domain:chat`, `domain:auth`.
- Priority: `P0-critical`, `P1-high`, `P2-medium`.
- Process: `governance`, `documentation`, `amended`.
- Status: `status:ready`, `status:spec`, `status:in-progress`,
  `status:in-review`, `status:merged`, `status:verified`.
- Blockers: `blocked:deps`, `blocked:spec`, `needs:evidence`, `needs:context`.
- Plan drift: `drift:trivial`, `drift:severe`, `spec:lightweight`.
- GitHub defaults, inherited: `enhancement`, `bug`, `question`, `help wanted`,
  `good first issue`, `duplicate`, `invalid`, `wontfix`, `accessibility`.

## 2. Labels this repo references but has not created

None. Every label named in `docs/workflow/*`,
`.github/ISSUE_TEMPLATE/feature.yml` and `.github/pull_request_template.md`
exists and is listed in §1. Remove a row by creating the label and adding it to
§1, or by deleting the reference in the docs. Do not leave a third state.

## 3. Rule

`docs/workflow/*`, `.github/ISSUE_TEMPLATE/feature.yml` and
`.github/pull_request_template.md` may only reference labels listed in §1 or §2.
Adding a label to a document without adding it here is how the gap above happened.

Negative control: for every label named in those files,
`gh api repos/jtanori/partspeddle/labels/<name>` must return HTTP 200. A 404 is a
failure, not a warning. Run it before citing a label in a doc, PR or review.
