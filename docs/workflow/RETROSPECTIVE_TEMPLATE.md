# 🔁 Retrospective — PR #<number>

> **Trigger:** a PR review reaches a **third** request-for-changes. At that point
> the review stops and this document is filled in _in situ_, before any fourth
> round. Rounds 1–2 are normal review. Round 3 is a signal that the process, the
> issue, or the reviewer's mental model is wrong — not that the author needs to
> try harder.

## 1. What the review was actually about

For each round, one line: what the reviewer asked for, and what class of defect
it was.

| Round | Requested change | Class (spec gap / wiring / test vacuity / style / misunderstanding) |
| ----- | ---------------- | ------------------------------------------------------------------- |
| 1     |                  |                                                                     |
| 2     |                  |                                                                     |
| 3     |                  |                                                                     |

## 2. Where the cost came from

Rank the causes by round-trips caused. Be specific: "the issue did not say which
service owned the route" beats "communication".

1.
2.
3.

## 3. Which gate should have caught this before review

A defect found in review is a gate that did not exist, or existed and could not
fail. Name the gate for each cause above.

| Cause | Gate that should have caught it | Exists today? |
| ----- | ------------------------------- | ------------- |
|       |                                 |               |

## 4. Would the negative control have caught it?

For each cause, state the observation that would have contradicted it, and
whether anyone ran it.

## 5. Changes to make

- [ ] Issue template / spec change — link the issue created for it
- [ ] Gate change — link the PR
- [ ] Documentation change — link the PR
- [ ] Explicitly NOT changing: (say why)

## 6. Retrospective of the retrospective

Did this document surface something the third review round did not? If not, the
retro is ceremony and should be removed rather than repeated.
