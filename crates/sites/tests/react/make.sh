#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# Makes the projects of the trials in an empty folder, out of this repository: one small site of ours, three times, as
# Lovable makes them now (`start`, TanStack Start), as v0 does (`next`) and as Lovable did before (`spa`, Vite alone).
#   sh make.sh <folder>
# It takes npm and the network. The buttons, cards and so on are shadcn/ui's (MIT), as both tools put them in what they
# make: they are fetched, and are not in this repository.
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
cd "$1"
export CI=1 TANSTACK_CLI_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1
npx -y @tanstack/cli@latest create start --framework react --deployment nitro --package-manager npm --no-git -y
npx -y create-next-app@latest next --ts --tailwind --app --no-src-dir --no-eslint --import-alias "@/*" --use-npm --disable-git --yes
npx -y create-vite@latest spa --template react-ts --no-interactive
uses="class-variance-authority clsx lucide-react motion radix-ui tailwind-merge"

# put <project> <where its code is> <where links come from>
put() {
    code="$1/$2"
    mkdir -p "$1/public" "$code/components/site" "$code/components/ui" "$code/lib"
    cp "$here"/site/*.tsx "$code/components/site/"
    sed -i.bak "s#LINK#$3#" "$code/components/site/header.tsx"
    if [ "$1" = next ]; then
        sed -i.bak -e 's/import { Link }/import Link/' -e 's/<Link\(.*\) to=/<Link\1 href=/' "$code/components/site/header.tsx"
    fi
    rm "$code/components/site/header.tsx.bak"
    for one in accordion badge button card input; do
        curl -sfL "https://raw.githubusercontent.com/shadcn-ui/ui/main/apps/v4/registry/new-york-v4/ui/$one.tsx" | sed -e 's#from "cn"#from "@/lib/utils"#' -e 's#@/registry/new-york-v4/#@/components/#' > "$code/components/ui/$one.tsx"
    done
    printf 'import { clsx, type ClassValue } from "clsx"\nimport { twMerge } from "tailwind-merge"\n\nexport function cn(...inputs: ClassValue[]) {\n  return twMerge(clsx(inputs))\n}\n' > "$code/lib/utils.ts"
    cp "$here/plans.ts" "$code/lib/"
    cp "$here/harbor.svg" "$1/public/"
}
style() {
    printf '@import "tailwindcss";\n' | cat - "$here/theme.css" > "$1"
}

rm -rf start/src/components
put start src @tanstack/react-router
rm -rf start/src/routes/* start/src/routeTree.gen.ts
style start/src/styles.css
cp "$here/root.tsx" start/src/routes/__root.tsx
printf 'import { createFileRoute } from "@tanstack/react-router"\nimport { Lab } from "@/components/site/lab"\n\nexport const Route = createFileRoute("/lab")({ component: Lab })\n' > start/src/routes/lab.tsx
for page in / /about; do
    from=home.tsx; to=index.tsx; name=Page
    if [ $page = /about ]; then from=about.tsx; to=about.tsx; name=About; fi
    {
        printf 'import { createFileRoute } from "@tanstack/react-router"\n'
        sed "s#^export default function #export const Route = createFileRoute(\"$page\")({ component: $name })\n\nfunction #" "$here/$from"
    } > start/src/routes/$to
done
(cd start && npm install --no-audit --no-fund $uses)

put next . next/link
style next/app/globals.css
mkdir -p next/app/lab "next/app/(info)/about"
cp "$here/layout.tsx" next/app/layout.tsx
cp "$here/home.tsx" next/app/page.tsx
cp "$here/about.tsx" "next/app/(info)/about/page.tsx"
printf 'import type { Metadata } from "next"\nimport { Lab } from "@/components/site/lab"\n\nexport const metadata: Metadata = { title: "Lab" }\n\nexport default function Page() {\n  return <Lab />\n}\n' > next/app/lab/page.tsx
(cd next && npm install --no-audit --no-fund $uses)

put spa src react-router-dom
style spa/src/index.css
mkdir -p spa/src/pages
cp "$here/home.tsx" spa/src/pages/Index.tsx
cp "$here/about.tsx" spa/src/pages/About.tsx
cp "$here/App.tsx" spa/src/App.tsx
cp "$here/vite.config.ts" spa/vite.config.ts
rm -f spa/src/App.css
sed -i.bak 's#"compilerOptions": {#&\n    "paths": { "@/*": ["./src/*"] },#' spa/tsconfig.app.json
rm spa/tsconfig.app.json.bak
(cd spa && npm install --no-audit --no-fund $uses react-router-dom tailwindcss @tailwindcss/vite)
