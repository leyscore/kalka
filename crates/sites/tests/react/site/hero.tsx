import { ArrowRight } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

type Props = { title: string; children: React.ReactNode }

export const Hero = ({ title, children }: Props) => (
  <section className="mx-auto max-w-3xl px-6 py-24 text-center">
    <Badge variant="secondary">New this week</Badge>
    <h1 className="mt-6 text-5xl font-bold tracking-tight">{title}</h1>
    <p className="mt-4 text-lg text-muted-foreground">{children}</p>
    <div className="mt-8 flex justify-center gap-3">
      <Button size="lg">
        Start now <ArrowRight />
      </Button>
      <Button size="lg" variant="outline" asChild>
        <a href="/about">Read our story</a>
      </Button>
    </div>
    <img src="/harbor.svg" alt="A harbor at dawn" className="mt-16 w-full rounded-xl" />
  </section>
)
