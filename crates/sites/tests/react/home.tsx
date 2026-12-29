import Features from "@/components/site/features"
import { Hero } from "@/components/site/hero"
import { Pricing } from "@/components/site/pricing"
import { Faq } from "@/components/site/faq"

export default function Page() {
  return (
    <main>
      <Hero title="Your work, safe in harbor">
        A quiet place for the sites you look after, <em>open day and night</em>.
      </Hero>
      <Features />
      <Pricing />
      <Faq />
    </main>
  )
}
