import { Anchor, Compass, Waves } from "lucide-react"

const features = [
  { icon: Anchor, title: "Stays where it is", text: "Nothing moves unless you ask." },
  { icon: Compass, title: "Finds its way", text: "Each word knows where it comes from." },
  { icon: Waves, title: "Goes with the flow", text: "Works with what you already have." },
]

function Feature({ icon: Icon, title, text }: { icon: typeof Anchor; title: string; text: string }) {
  return (
    <li className="rounded-lg border p-6">
      <Icon className="size-6 text-primary" />
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p className="mt-2 text-sm text-muted-foreground">{text}</p>
    </li>
  )
}

export default function Features() {
  return (
    <section className="mx-auto max-w-5xl px-6 py-16">
      <h2 className="text-3xl font-bold">Why people stay</h2>
      <ul className="mt-8 grid gap-6 md:grid-cols-3">
        {features.map((f) => (
          <Feature key={f.title} {...f} />
        ))}
      </ul>
    </section>
  )
}
