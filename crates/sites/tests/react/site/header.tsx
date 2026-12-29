import { Link } from "LINK"
import { Button } from "@/components/ui/button"

const links = [
  { to: "/", label: "Home" },
  { to: "/about", label: "About us" },
]

export function Header() {
  return (
    <header className="flex items-center justify-between border-b px-6 py-4">
      <Link to="/" className="text-lg font-bold">
        Harbor
      </Link>
      <nav className="flex gap-6">
        {links.map((l) => (
          <Link key={l.to} to={l.to} className="text-sm text-muted-foreground hover:text-foreground">
            {l.label}
          </Link>
        ))}
      </nav>
      <Button size="sm">Sign in</Button>
    </header>
  )
}
