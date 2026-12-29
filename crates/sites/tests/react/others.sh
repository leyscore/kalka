#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# The site of `make.sh`, as four other tools leave it in the projects they make: Bolt (`bolt`: no list of addresses, no
# short names), Base44 (`base44`: JavaScript, a list of pages of its own), Replit now (`replit`: a workspace of pnpm,
# the site in `artifacts/web`) and Replit before (`replit-old`: the site in `client`, beside its server).
#   sh others.sh <folder>
# It takes npm and the network. The buttons, cards and so on are shadcn/ui's (MIT), as they were for Tailwind 3 or as
# they are for Tailwind 4: they are fetched, and are not in this repository.
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
cd "$1"
export CI=1
both="class-variance-authority clsx lucide-react motion tailwind-merge"
radix="@radix-ui/react-accordion @radix-ui/react-slot"
three="tailwindcss@3 postcss autoprefixer"

# put <project> <where its code is> <where links come from> <3 or 4, for Tailwind>
put() {
    code="$1/$2"
    mkdir -p "$code/components/site" "$code/components/ui" "$code/lib" "$code/pages" "$1/$2/../public"
    cp "$here"/site/*.tsx "$code/components/site/"
    sed -i.bak "s#LINK#$3#" "$code/components/site/header.tsx"
    rm "$code/components/site/header.tsx.bak"
    from="main/apps/v4/registry/new-york-v4"
    [ "$4" = 3 ] && from="shadcn%402.3.0/apps/www/registry/new-york"
    for one in accordion badge button card input; do
        curl -sfL "https://raw.githubusercontent.com/shadcn-ui/ui/$from/ui/$one.tsx" | sed -e 's#from "cn"#from "@/lib/utils"#' -e 's#@/registry/new-york[-v4]*/#@/components/#' > "$code/components/ui/$one.tsx"
    done
    printf 'import { clsx, type ClassValue } from "clsx"\nimport { twMerge } from "tailwind-merge"\n\nexport function cn(...inputs: ClassValue[]) {\n  return twMerge(clsx(inputs))\n}\n' > "$code/lib/utils.ts"
    cp "$here/plans.ts" "$code/lib/"
    cp "$here/harbor.svg" "$1/$2/../public/"
    if [ "$4" = 3 ]; then
        cp "$here/others/theme3.css" "$code/index.css"
    else
        printf '@import "tailwindcss";\n' | cat - "$here/theme.css" > "$code/index.css"
    fi
}
main() {
    printf 'import { createRoot } from "react-dom/client"\nimport App from "./App"\nimport "./index.css"\n\ncreateRoot(document.getElementById("root")!).render(<App />)\n' > "$1"
}
page() {
    printf '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>Harbor</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/%s"></script>\n  </body>\n</html>\n' "$2" > "$1/index.html"
}

mkdir -p bolt/.bolt
printf '{\n  "template": "bolt-vite-react-ts"\n}\n' > bolt/.bolt/config.json
printf '{\n  "name": "vite-react-typescript-starter",\n  "private": true,\n  "version": "0.0.0",\n  "type": "module",\n  "scripts": { "dev": "vite", "build": "vite build" }\n}\n' > bolt/package.json
put bolt src react 3
main bolt/src/main.tsx
page bolt main.tsx
cp "$here/others/bolt.App.tsx" bolt/src/App.tsx
cp "$here/home.tsx" bolt/src/pages/Home.tsx
cp "$here/about.tsx" bolt/src/pages/About.tsx
cp "$here/others/tailwind.config.js" "$here/others/postcss.config.js" bolt/
# Its links are only links, and its files call each other by where they are.
sed -i.bak -e '/import { Link }/d' -e 's/<Link\(.*\) to=/<a\1 href=/' -e 's#</Link>#</a>#' bolt/src/components/site/header.tsx
sed -i.bak 's#"@/#"../../#' bolt/src/components/site/*.tsx bolt/src/components/ui/*.tsx
sed -i.bak 's#"@/#"../#' bolt/src/pages/*.tsx
find bolt/src -name '*.bak' -delete
printf 'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\n\nexport default defineConfig({\n  plugins: [react()],\n  optimizeDeps: {\n    exclude: ["lucide-react"],\n  },\n});\n' > bolt/vite.config.ts
printf '{ "compilerOptions": { "target": "ES2020", "module": "ESNext", "moduleResolution": "bundler", "jsx": "react-jsx", "strict": true, "noEmit": true, "skipLibCheck": true }, "include": ["src"] }\n' > bolt/tsconfig.json
(cd bolt && npm install --no-audit --no-fund $both $radix react@18 react-dom@18 && npm install --no-audit --no-fund -D $three vite@5 @vitejs/plugin-react@4 typescript@5 @types/react@18)

mkdir -p base44
printf '{\n  "name": "base44-app",\n  "private": true,\n  "version": "0.0.0",\n  "type": "module",\n  "scripts": { "dev": "vite", "build": "vite build" }\n}\n' > base44/package.json
put base44 src react-router-dom 3
cp "$here/home.tsx" base44/src/pages/Home.tsx
cp "$here/about.tsx" base44/src/pages/About.tsx
printf 'import { Lab } from "@/components/site/lab"\n\nexport default Lab\n' > base44/src/pages/Lab.tsx
# In JavaScript, as it writes: only the types go.
cat > plain.cjs <<'J'
const ts = require(process.argv[2]), fs = require('fs'), path = require('path')
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
  const p = path.join(d, e.name)
  if (e.isDirectory()) return walk(p)
  if (!/\.tsx?$/.test(p)) return
  const o = ts.transpileModule(fs.readFileSync(p, 'utf8'), { fileName: p, compilerOptions: { target: 99, module: 99, jsx: 1, newLine: 1 } })
  fs.writeFileSync(p.replace(/\.ts(x?)$/, '.js$1'), o.outputText)
  fs.unlinkSync(p)
})
walk(process.argv[3])
J
node plain.cjs "$PWD/bolt/node_modules/typescript" base44/src
rm plain.cjs
for one in App.jsx Layout.jsx pages.config.js; do cp "$here/others/base44.$one" base44/src/$one; done
cp "$here/others/base44.AuthContext.jsx" base44/src/lib/AuthContext.jsx
printf 'import React from "react"\nimport ReactDOM from "react-dom/client"\nimport App from "@/App.jsx"\nimport "@/index.css"\n\nReactDOM.createRoot(document.getElementById("root")).render(<App />)\n' > base44/src/main.jsx
page base44 main.jsx
cp "$here/others/tailwind.config.js" "$here/others/postcss.config.js" base44/
printf 'import base44 from "@base44/vite-plugin"\nimport react from "@vitejs/plugin-react"\nimport { defineConfig } from "vite"\n\nexport default defineConfig({\n  logLevel: "error",\n  plugins: [base44({ legacySDKImports: false }), react()],\n})\n' > base44/vite.config.js
printf '{\n  "compilerOptions": {\n    "baseUrl": ".",\n    "paths": {\n      "@/*": ["./src/*"]\n    },\n    "jsx": "react-jsx"\n  },\n  "include": ["src"]\n}\n' > base44/jsconfig.json
(cd base44 && npm install --no-audit --no-fund $both $radix react@18 react-dom@18 react-router-dom@6 @base44/sdk @base44/vite-plugin && npm install --no-audit --no-fund -D $three vite@6 @vitejs/plugin-react@4)

web=replit/artifacts/web
mkdir -p $web/.replit-artifact replit/lib/names/src replit/attached_assets
printf '{\n  "name": "workspace",\n  "version": "0.0.0",\n  "private": true\n}\n' > replit/package.json
# Only for the machines it runs on: on any other, what these packages need does not come. Here none is wanted, so that
# the trial says the same everywhere.
printf 'packages:\n  - artifacts/*\n  - lib/*\n\ncatalog:\n  react: ^19.1.0\n  react-dom: ^19.1.0\n  tailwindcss: ^4.1.14\n  "@tailwindcss/vite": ^4.1.14\n  vite: ^7.3.0\n  "@vitejs/plugin-react": ^5.0.4\n\noverrides:\n' > replit/pnpm-workspace.yaml
for a in linux-x64 linux-arm64 darwin-x64 darwin-arm64 win32-x64 win32-arm64; do
    l=$a; w=$a; m=""
    case $a in linux-*) l=$a-gnu; m="$a-musl" ;; win32-*) w=$a-msvc; l=$w ;; esac
    printf '  "esbuild>@esbuild/%s": "-"\n  "rollup>@rollup/rollup-%s": "-"\n  "lightningcss>lightningcss-%s": "-"\n  "@tailwindcss/oxide>@tailwindcss/oxide-%s": "-"\n' $a $l $l $l
done >> replit/pnpm-workspace.yaml
printf '{\n  "compilerOptions": { "target": "es2022", "module": "esnext", "moduleResolution": "bundler", "strict": true, "skipLibCheck": true }\n}\n' > replit/tsconfig.base.json
printf 'schema = 1\n\n[[artifacts]]\nid = "artifacts/web"\n' > replit/.replit
printf 'kind = "web"\npreviewPath = "/"\ntitle = "Harbor"\nversion = "1.0.0"\nid = "artifacts/web"\nrouter = "path"\n' > $web/.replit-artifact/artifact.toml
printf '{\n  "name": "@workspace/names",\n  "version": "0.0.0",\n  "private": true,\n  "type": "module",\n  "exports": { ".": "./src/index.ts" }\n}\n' > replit/lib/names/package.json
printf 'export const town: string = "Marseille"\n' > replit/lib/names/src/index.ts
cp "$here/harbor.svg" replit/attached_assets/quay.svg
put $web src wouter 4
main $web/src/main.tsx
page $web main.tsx
cp "$here/others/replit.App.tsx" $web/src/App.tsx
cp "$here/home.tsx" $web/src/pages/home.tsx
cp "$here/others/replit.not-found.tsx" $web/src/pages/not-found.tsx
cp "$here/others/replit.vite.config.ts" $web/vite.config.ts
# One page takes a picture and some words from the rest of the workspace.
sed -e '1i import quay from "@assets/quay.svg"\nimport { town } from "@workspace/names"\n' -e 's#on the old port.</p>#on the old port of {town}.</p>\n      <img src={quay} alt="The quay" />#' "$here/about.tsx" > $web/src/pages/about.tsx
printf '{\n  "extends": "../../tsconfig.base.json",\n  "include": ["src/**/*"],\n  "compilerOptions": {\n    "noEmit": true,\n    "jsx": "preserve",\n    "lib": ["esnext", "dom", "dom.iterable"],\n    "types": ["vite/client"],\n    "paths": {\n      "@/*": ["./src/*"],\n      "@assets/*": ["../../attached_assets/*"]\n    }\n  },\n  "references": [{ "path": "../../lib/names" }]\n}\n' > $web/tsconfig.json
printf '{\n  "extends": "../../tsconfig.base.json",\n  "compilerOptions": { "composite": true },\n  "include": ["src"]\n}\n' > replit/lib/names/tsconfig.json
cat > $web/package.json <<'J'
{
  "name": "@workspace/web",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": { "dev": "vite --config vite.config.ts --host 0.0.0.0" },
  "devDependencies": {
    "@tailwindcss/vite": "catalog:",
    "@vitejs/plugin-react": "catalog:",
    "@workspace/names": "workspace:*",
    "class-variance-authority": "^0.7.1",
    "clsx": "^2.1.1",
    "lucide-react": "^0.545.0",
    "motion": "^12.0.0",
    "radix-ui": "^1.4.0",
    "react": "catalog:",
    "react-dom": "catalog:",
    "tailwind-merge": "^3.3.1",
    "tailwindcss": "catalog:",
    "vite": "catalog:",
    "wouter": "^3.3.5"
  }
}
J
(cd replit && npm exec --yes -- pnpm@10 install --no-frozen-lockfile --ignore-scripts)
# What Kalka brings itself for the computer it is on, in a folder of its own (`replit.native`).
mkdir -p replit.native
node -e '
const fs = require("fs"), at = "replit/node_modules/.pnpm/", here = `${process.platform}-${process.arch}`, all = new Set()
for (const d of fs.readdirSync(at)) for (const n of ["esbuild", "rollup", "lightningcss", "@tailwindcss/oxide"])
  if (d.startsWith(n.replace("/", "+") + "@")) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(`${at}${d}/node_modules/${n}/package.json`)).optionalDependencies))
    if (k.includes(here) && !k.endsWith("musl")) all.add(`${k}@${v}`)
console.log([...all].join("\n"))' > replit.native/list
printf '{}' > replit.native/package.json
(cd replit.native && npm install --no-save --no-package-lock --no-audit --no-fund $(cat list) && rm list)

mkdir -p replit-old/server replit-old/shared replit-old/attached_assets
printf '{\n  "name": "rest-express",\n  "version": "1.0.0",\n  "type": "module",\n  "scripts": { "dev": "NODE_ENV=development tsx server/index.ts" }\n}\n' > replit-old/package.json
printf 'export const plansAddress = "/api/plans"\n' > replit-old/shared/schema.ts
printf 'import express from "express"\n\nexpress().listen(5000)\n' > replit-old/server/index.ts
cp "$here/harbor.svg" replit-old/attached_assets/quay.svg
put replit-old client/src wouter 3
main replit-old/client/src/main.tsx
page replit-old/client main.tsx
cp "$here/others/replit.App.tsx" replit-old/client/src/App.tsx
sed -i.bak '/BASE_URL/s/.*/    <>/; s#</WouterRouter>#</>#; s/, Router as WouterRouter//' replit-old/client/src/App.tsx
rm replit-old/client/src/App.tsx.bak
cp "$here/home.tsx" replit-old/client/src/pages/home.tsx
sed -e '1i import quay from "@assets/quay.svg"\n' -e 's#on the old port.</p>#&\n      <img src={quay} alt="The quay" />#' "$here/about.tsx" > replit-old/client/src/pages/about.tsx
cp "$here/others/replit.not-found.tsx" replit-old/client/src/pages/not-found.tsx
cp "$here/others/replit-old.vite.config.ts" replit-old/vite.config.ts
sed 's#"./index.html", "./src/#"./client/index.html", "./client/src/#' "$here/others/tailwind.config.js" > replit-old/tailwind.config.ts
cp "$here/others/postcss.config.js" replit-old/
printf '{\n  "include": ["client/src/**/*", "shared/**/*", "server/**/*"],\n  "compilerOptions": {\n    "noEmit": true,\n    "module": "ESNext",\n    "jsx": "preserve",\n    "moduleResolution": "bundler",\n    "baseUrl": ".",\n    "paths": {\n      "@/*": ["./client/src/*"],\n      "@shared/*": ["./shared/*"]\n    }\n  }\n}\n' > replit-old/tsconfig.json
(cd replit-old && npm install --no-audit --no-fund $both $radix react@18 react-dom@18 wouter@3 express@4 && npm install --no-audit --no-fund -D $three vite@5 @vitejs/plugin-react@4 typescript@5)
