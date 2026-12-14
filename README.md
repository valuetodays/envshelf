# EnvShelf

A lightweight, self-hosted environment variable manager for developers and small teams.

**Status:** Phase 01 infrastructure implementation authorized; no executable release is available yet.

## Planned features

- Flat folders containing named collections of environment variables.
- English web UI with masked values, search, editing, clipboard actions and bulk deletion.
- Encrypted values at rest; a deployment-supplied master key.
- Equal user accounts with a protected built-in user.
- Scoped, read-only access tokens for automated dotenv exports.
- Dotenv import preview, merge and replacement; browser and curl export.
- Activity logs and SQLite backup/restore.
- One executable with embedded web UI; no external database or cache.

## Planned stack

Go, net/http, database/sql, modernc.org/sqlite, Vue 3, TypeScript, Vite, Naive UI, Vue I18n and Lucide. Native binaries and Docker distribution.

## Documentation

- [Product vision](docs/product/00-product-vision.md)
- [Requirements](docs/product/01-product-requirements.md)
- [Scope](docs/product/02-functional-scope.md)
- [Confirmed decisions](docs/product/03-product-decisions.md)
- [Domain model](docs/design/01-domain-model.md)
- [Architecture](docs/design/02-system-architecture.md)
- [Database design](docs/design/03-database-design.md)
- [API design](docs/design/04-api-design.md)
- [Security design](docs/design/05-security-design.md)
- [UI design](docs/design/06-ui-design.md)
- [Test plan](docs/testing/01-test-plan.md)
- [Acceptance criteria](docs/testing/02-acceptance-criteria.md)
- [Roadmap](docs/roadmap/01-development-roadmap.md)
- [Phase 01 implementation task](docs/tasks/phase-01-infrastructure.md)
- [Progress](PROGRESS.md)
- [Agent instructions](AGENTS.md)

## License

MIT. See [LICENSE](LICENSE).
