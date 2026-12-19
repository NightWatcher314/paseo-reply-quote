# Reply Quote

- Read [docs/overview.md](docs/overview.md) first: it describes the parts, flows, data and release of this plugin.
- When a task changes what the plugin is made of, how it is released, or behavior a reader relies on, update `docs/overview.md` in the same change.
- `README.md` is the entry page (what it is, install, user-facing usage). `OVERVIEW.md` and `OVERVIEW.zh-CN.md` are the plugin listing page shipped in the package; keep the pair in step.
- Design principles live in `docs/principles.md` and are written only after the owner confirms them.
- This repository is public: no personal machine paths, hostnames, account names or credentials.

Verify:

```bash
npm run typecheck
npm test
```
