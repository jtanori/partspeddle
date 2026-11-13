# 🏷 Labels

**Last reconciled:** 2026-11-12, against `gh label list --limit 100`. Re-check before citing: `domain:auth` was created after the first pass and the first pass therefore listed it as missing.

The previous version of this document named labels that do not exist. An agent
following it would attach a label, get a failure, and either stop or invent a
workaround. Both are worse than the label not being documented at all.

## 1. Labels that exist

| Label                                                                                                                                     | Use                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `type:bug` `type:feature` `type:security`                                                                                                 | What kind of change the issue needs |
| `tech:ts` `tech:rust` `tech:nextjs`                                                                                                       | Surface the work touches            |
| `domain:fitment` `domain:logistics` `domain:payments` `domain:chat`                                                                       | Product area                        |
| `P0-critical` `P1-high` `P2-medium`                                                                                                       | Priority                            |
| `governance`                                                                                                                              | Process, templates, workflow        |
| `documentation`                                                                                                                           | Docs only                           |
| `status:ready`                                                                                                                            | Spec complete; may be picked up     |
| `enhancement` `bug` `documentation` `question` `help wanted` `good first issue` `duplicate` `invalid` `wontfix` `accessibility` `amended` | GitHub defaults, inherited          |

## 2. Labels this repo references but has not created

Remove a row by creating the label, or by deleting the reference in the docs.
Do not leave a third state.

| Referenced in                    | Label                          | Create with                                                                                                                                                                    |
| -------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `feature.yml` default, lifecycle | `status:spec`                  | `gh label create status:spec --color FBCA04 --description "Spec in progress"`                                                                                                  |
| lifecycle                        | `status:in-progress`           | `gh label create status:in-progress --color 0E8A16 --description "Actively being worked"`                                                                                      |
| lifecycle                        | `blocked:deps`                 | `gh label create blocked:deps --color B60205 --description "Waiting on an unmerged dependency"`                                                                                |
| lifecycle                        | `needs:evidence`               | `gh label create needs:evidence --color D93F0B --description "DoD claims lack EXECUTED evidence"`                                                                              |
| lifecycle                        | `spec:lightweight`             | `gh label create spec:lightweight --color C5DEF5 --description "Deliberately minimal spec"`                                                                                    |
| issue #1                         | `domain:auth`                  | `gh label create domain:auth --color 1D76DB --description "Auth service"`                                                                                                      |
| PR review                        | `drift:trivial` `drift:severe` | `gh label create drift:trivial --color EDEDED --description "Plan drift, no risk"` / `gh label create drift:severe --color B60205 --description "Plan drift, needs re-review"` |

## 3. Rule

`docs/workflow/*` may only reference labels listed in §1 or §2. Adding a label to
a document without adding it here is how the gap above happened.
