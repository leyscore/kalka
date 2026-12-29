"use client"

import { useEffect, useState, type ReactNode } from "react"
import { motion } from "motion/react"
import { Anchor, Mail, type LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

interface Person {
  name: string
  role: string
  photo?: string
  tags: string[]
}
const people: Person[] = [
  { name: "Ada", role: "Skipper", photo: "/harbor.svg", tags: ["boats", "maps"] },
  { name: "Ben", role: "Cook", tags: ["soup"] },
]
const steps = ["Look", "Choose", "Sail"]
const numbers: { value: string; label: string }[] = [
  { value: "12k", label: "nights at sea" },
  { value: "98%", label: "came back happy" },
]
const contact: Record<string, string> = { Email: "crew@harbor.example", Port: "Quay 4" }

const fade = { hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0 } }

function Section({ id, title, intro, children, dark = false }: { id: string; title: string; intro?: string; children: ReactNode; dark?: boolean }) {
  return (
    <section id={id} className={cn("px-6 py-16", dark ? "bg-black text-white" : "bg-white")}>
      <div className="mx-auto max-w-4xl">
        <h2 className="text-3xl font-bold">{title}</h2>
        {intro && <p className="mt-2 opacity-70">{intro}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </section>
  )
}

const Stat = ({ value, label }: { value: string; label: string }) => (
  <div className="text-center">
    <div className="text-5xl font-black">{value}</div>
    <div className="text-sm">{label}</div>
  </div>
)

function Point({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <Icon className="size-5" />
      <span>{children}</span>
    </li>
  )
}

const Face = ({ person, index }: { person: Person; index: number }) => {
  if (!person.photo) {
    return (
      <Card className="border-dashed">
        <CardContent>
          <strong>{person.name}</strong> has no picture yet
        </CardContent>
      </Card>
    )
  }
  return (
    <motion.div initial="hidden" animate="visible" variants={fade} transition={{ delay: index * 0.1 }} className="rounded-xl border">
      <img src={person.photo} alt={person.name} className="h-24 w-full object-cover" />
      <CardHeader>
        <CardTitle>{person.name}</CardTitle>
      </CardHeader>
      <p className="px-6 text-sm">{person.role}</p>
      <div className="flex gap-1 p-6">
        {person.tags.map((tag) => (
          <Badge key={tag} variant="secondary">
            {tag}
          </Badge>
        ))}
      </div>
    </motion.div>
  )
}

export function Lab() {
  const [tab, setTab] = useState<"first" | "second">("first")
  const [boats, setBoats] = useState<string[]>([])
  useEffect(() => {
    const t = setTimeout(() => setBoats(["Mistral", "Zephyr"]), 5)
    return () => clearTimeout(t)
  }, [])
  const year = new Date().getFullYear()

  const badge = <Badge className="mb-4">Since 2019</Badge>

  return (
    <div className="min-h-screen">
      <motion.header initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="relative bg-linear-to-r from-sky-500 to-blue-700 py-24 text-white">
        {badge}
        <h1 className="text-6xl font-extrabold tracking-tight">
          Set sail <br />
          <span className="text-yellow-300">with us</span>
        </h1>
        <p className="mt-4">{`Open all year`}</p>
        <div className="mt-6 flex gap-4">
          <Button size="lg">
            Book a boat <Anchor className="ml-2" />
          </Button>
          <Button size="lg" variant="outline" onClick={() => setTab("second")}>
            Ask us
          </Button>
        </div>
      </motion.header>

      <Section id="numbers" title="In numbers">
        <div className="grid grid-cols-2">
          {numbers.map((n) => (
            <Stat key={n.label} {...n} />
          ))}
        </div>
      </Section>

      <Section id="people" title="The crew" intro="They know the sea." dark>
        <div className="grid gap-6 md:grid-cols-2">
          {people.map((p, i) => (
            <Face key={p.name} person={p} index={i} />
          ))}
        </div>
      </Section>

      <Section id="how" title="How it works">
        <ol className="flex gap-4">
          {steps.map((step, i) => (
            <li key={step} className="rounded border p-4">
              {i + 1}. {step}
            </li>
          ))}
        </ol>
        <ul className="mt-6">
          <Point icon={Anchor}>Moor <em>anywhere</em></Point>
          <Point icon={Mail}>Write to us</Point>
        </ul>
        <div className="mt-6">
          {tab === "first" ? <p className="italic">Morning tour</p> : <p className="italic">Evening tour</p>}
        </div>
        <p style={{ color: "teal", fontSize: 18 }}>With style</p>
        {boats.length > 0 && (
          <ul>
            {boats.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="write" title="Write to us">
        <form className="grid gap-4" onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="mail">Your email</label>
          <Input id="mail" type="email" placeholder="you@example.com" />
          <Button type="submit" className="w-full">
            Send
          </Button>
        </form>
        <dl>
          {Object.entries(contact).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <small>&copy; {year} Harbor</small>
      </Section>
    </div>
  )
}
