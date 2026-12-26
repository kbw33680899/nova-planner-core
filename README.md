# NOVA — Planner Core

Portfolio source snapshot of a personal, AI-assisted Korean-language assistant prototype (NOVA 0.57).

This repository contains the existing deterministic planning, to-do, memory-validation and response-preference modules and selected unit tests. It is not the full NOVA application, does not deploy a server or connect to external accounts, and contains no personal records, credentials, research archive or investment experiments.

## Modules

- `demo/planner.mjs`: scheduling proposals, time-slot and deadline checks, local planning.
- `demo/todos.mjs`: revision-aware task changes, queries and focus controls.
- `demo/memories.mjs`: validated memory changes and text checks.
- `demo/profile.mjs`, `demo/answer-style.mjs`: profile and response preference validation.

## Tests

Requires Node.js 24 or later. No external credentials or npm packages are needed.

```sh
npm test
```

The tests cover these isolated components; live device sync and external-service integrations are outside this snapshot.