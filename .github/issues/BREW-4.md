---
code: BREW-4
id: I_kwDOWCkIs88AAAABpwMD_A
databaseId: 7096959996
number: 11
url: https://github.com/octomation/brew-action/issues/11
title: "check: the tap is read without a token and fails on the rate limit of the runner"
issueType: Bug
labels:
  - "scope: code"
  - "scope: test"
  - "type: bug"
  - "severity: major"
  - "impact: medium"
  - "effort: easy"
assignees:
  - kamilsk
milestone: null
parent: null
issueFields: {}
state: OPEN
stateReason: null
duplicateOf: null
createdAt: 2026-12-18T07:36:48Z
updatedAt: 2026-12-25T11:04:13Z
lastEditedAt: 2026-12-25T11:04:13Z
closedAt: null
---

# check: the tap is read without a token and fails on the rate limit of the runner

## Problem

`command: check` reads the package of the name from the tap (`GET /repos/<tap>/contents/Formula/<name>.rb`) with the client of the input `token`. The step of CI gives no `token`: a check writes nothing, and the token of the tap is minted only for `publish`. So the read goes out anonymously, and GitHub counts it against the address of the runner, 60 requests an hour shared by every job that leaves from it. When the address is spent the API answers 403 and the step fails, though the project is in order.

It failed the CI of octomation/go-tool twice in two days, on commits that changed only documents: runs [50089796268](https://github.com/octomation/go-tool/actions/runs/50089796268) and [50244285647](https://github.com/octomation/go-tool/actions/runs/50244285647), job `Hubs`, step `Check brew`. The steps of the other hubs in the same job passed in the first run and did not run in the second; a rerun, or the next push, is green.

```text
GET /repos/octolab/homebrew-tap/contents/Formula/go-tool.rb: 403 {"message":"API rate limit exceeded for 3.42.157.28. (But here's the good news: Authenticated requests get a higher rate limit. ...
```

The same client reads `ownership.yml` of the tap through the API when the raw read is not available, so that read can fail the same way.

## PoC

```yaml
# a step of CI as the skill writes it: no token of the tap
- name: Check brew
  uses: octomation/brew-action@<sha> # vX.Y.Z
  with:
    command: check
    catalog-repository: octolab/homebrew-tap
    name: go-tool
```

```bash
# the same from a terminal, in a checkout of octomation/go-tool: with no
# token in the environment the tap is read as the step reads it
$ env -u GITHUB_TOKEN node <brew-action>/bin/brew-action.mjs check --catalog octolab/homebrew-tap --name go-tool
# on an address whose anonymous quota is spent:
# GET /repos/octolab/homebrew-tap/contents/Formula/go-tool.rb: 403 {"message":"API rate limit exceeded for ...
```

`scripts/action.mjs` builds the clients with `token: input('token')` and `githubToken: input('github-token')`; `clientsFromEnv` in `scripts/offline.mjs` makes the tap client `client(token)`, and `scripts/check.mjs` reads the package through `deps.catalogClient.rest` whatever `github-token` holds. The command line is not affected while `GITHUB_TOKEN` is set: `scripts/cli.mjs` gives it to both clients.

## Expected behavior

A check of a public tap never reads the API anonymously while the workflow has a token. Without the input `token`, the reads of the tap go with `github-token`, the workflow's own token by default: it reads any public repository and has a quota of its own. Writes keep using `token` only, so a check still cannot write to the tap.

When a read of the tap is refused by a rate limit after all, the step does not fail on it. Both reads are optional to a check: without the package file the declared kind is just not compared with it, and a file `ownership.yml` that cannot be read is a warning already. So a read that a limit refused is a warning too: it says which read, that it is a limit and not a defect of the project, what was not compared, and that a rerun compares it. A refusal of the project still fails the step.

## Acceptance criteria

- [ ] `check` without `token` reads the package file and `ownership.yml` of the tap with `github-token`; no request to the API leaves without an `Authorization` header while `github-token` is set. A test holds it with the local stand-in of the API.
- [x] `publish` and `link` are unchanged: the tap is written with `token` only, and a run without `token` writes nothing.
- [ ] A 403 or 429 of a rate limit on a read of the tap is a warning, not a failure of the step: it names the request, says that it is a limit, what was not compared, and that a rerun compares it. A refusal of the project still fails the step. A test holds both with the local stand-in of the API.
- [ ] The step `Check brew` that the skill writes needs no new input, and a project connected with an earlier version passes after it moves its pin.
- [ ] `README.md` says which token reads the tap in `check`.

## Out of scope

- The same reads in install-action, vanity-action, skills-action and changelog-action: each is looked at in its own repository.
- Retries of a rate limit with a wait: the limit of an anonymous address resets in an hour, longer than a job should wait.
- The limit of the workflow's token itself.
