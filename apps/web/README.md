# Web dashboard

Live demo: [evalgate-three.vercel.app](https://evalgate-three.vercel.app)

The web dashboard is a Next.js App Router application. It reads the committed files in `suites/` and uses the same check logic as `evalgate check`. It needs no API key and does not call models or tools.

- `/`: overview of EvalGate
- `/traces`: list of suites, with links to each current trace and its baseline
- `/checks`: safe versus vulnerable agents, prompt change versus control, and regressions by scorer

Run from the repository root:

```sh
pnpm install
pnpm --filter @evalgate/web dev
```

Open http://localhost:3000.

```sh
pnpm --filter @evalgate/web build
python3 -m http.server 8000 --directory apps/web/out
```

The build writes a static site to `apps/web/out`. For a Vercel deployment, use the root directory `apps/web` and the Next.js framework preset.
