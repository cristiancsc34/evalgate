# EvalGate

Reliability CI for TypeScript agents: capture, replay, step-level diff, and a PR gate.

**Status:** work in progress, MACHINE AGE hackathon

## Packages

| Path | Purpose |
| --- | --- |
| `packages/sdk` | Captures agent execution steps |
| `packages/engine` | Replays traces and compares agent steps |
| `packages/cli` | Command-line regression gate |
| `apps/web` | Web dashboard (placeholder) |

## Development

Requires Node.js 24 and pnpm 10.

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm test
```

## Dependency licenses

There are no third-party runtime dependencies. The following development dependencies are shared by the workspace.

| Dependency | Version | Type | License |
| --- | --- | --- | --- |
| `@eslint/js` | 10.0.1 | dev | MIT |
| `@types/node` | 24.19.5 | dev | MIT |
| `eslint` | 10.17.0 | dev | MIT |
| `turbo` | 2.11.19 | dev | MIT |
| `typescript` | 5.9.3 | dev | Apache-2.0 |
| `typescript-eslint` | 8.79.0 | dev | MIT |
| `vitest` | 5.1.2 | dev | MIT |
| `@evalgate/engine` (used by `@evalgate/cli`) | 0.0.0 | internal runtime | MIT |

No code from any `ee/` folder is used.

## License

[MIT](LICENSE), copyright Cristian Crispim.
