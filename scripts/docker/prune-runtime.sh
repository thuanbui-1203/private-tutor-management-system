#!/bin/sh
# Shrinks a `pnpm deploy --prod` output to what a backend service needs at run time
# (docs/06 §10). Called by every backend Dockerfile on /out before the runtime stage copies it.
#
# `pnpm deploy --prod` drops devDependencies, but @prisma/client lists the Prisma CLI as an
# (optional) peer dependency, so the CLI and its own tree came along: Prisma Studio, PGlite,
# Effect, TypeScript, React... about 200 MB that only `prisma generate` / `migrate` use. The
# client is generated in the build stage (src/generated, compiled into dist) and migrations run
# from the build-stage image (scripts/vps/migrate.sh), so the runtime image needs none of it.
set -eu
OUT="${1:-/out}"
STORE="$OUT/node_modules/.pnpm"
test -d "$STORE"

# 1. The Prisma CLI and what only it uses. Never @prisma/client, @prisma/adapter-pg, the
#    driver adapters or @prisma/client-runtime-utils: the generated client loads those.
for pattern in \
  'prisma@*' \
  '@prisma+studio-core@*' \
  '@prisma+dev@*' \
  '@prisma+engines@*' \
  '@prisma+engines-version@*' \
  '@prisma+fetch-engine@*' \
  '@prisma+get-platform@*' \
  '@prisma+streams-local@*' \
  '@prisma+query-plan-executor@*' \
  '@prisma+config@*' \
  '@electric-sql+*' \
  'effect@*' \
  'typescript@*' \
  'react@*' \
  'react-dom@*' \
  'elkjs@*' \
  'valibot@*' \
  'mysql2@*' \
  'fast-check@*' \
  '@visx+*' \
  'csstype@*' \
  'jiti@*' \
  '@types+*'; do
  # shellcheck disable=SC2086
  rm -rf "$STORE"/$pattern
done

# 2. The Prisma query compiler for the other databases: only PostgreSQL is used (ADR-0003).
find "$STORE" -path '*/@prisma/client/runtime/*' \
  \( -name '*sqlite*' -o -name '*mysql*' -o -name '*sqlserver*' -o -name '*cockroachdb*' \) \
  -type f -delete

# 3. Files no running program reads: source maps, type declarations, docs, tests.
find "$OUT/node_modules" -type f \( \
  -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.tsbuildinfo' \
  -o -iname 'README*' -o -iname 'CHANGELOG*' -o -iname 'HISTORY*' -o -name '*.markdown' \
  \) -delete
find "$OUT/dist" -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.tsbuildinfo' \) -delete 2>/dev/null || true

# 4. Links left pointing at removed packages would only confuse a reader of the image.
find "$OUT/node_modules" -type l | while read -r link; do
  [ -e "$link" ] || rm -f "$link"
done

du -sh "$OUT/node_modules"
